#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import argparse
import hashlib
import json
import math
import os
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from saare_core_v6 import SAARECoreV6
from semantic_detox import SemanticDetoxEngine


def _read_rss_mb() -> float:
    try:
        import psutil  # type: ignore

        return round(psutil.Process(os.getpid()).memory_info().rss / (1024 * 1024), 2)
    except Exception:
        pass

    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = PROCESS_MEMORY_COUNTERS()
            counters.cb = ctypes.sizeof(counters)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            if ctypes.windll.kernel32.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                return round(counters.WorkingSetSize / (1024 * 1024), 2)
        except Exception:
            pass
    return -1.0


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    k = (len(sorted_values) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_values[int(k)]
    return sorted_values[f] + (sorted_values[c] - sorted_values[f]) * (k - f)


def load_dataset(dataset_path: Path) -> list[dict]:
    items = []
    with dataset_path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                items.append(json.loads(line))
    if not items:
        raise ValueError(f"El dataset {dataset_path} está vacío.")
    return items


def run_benchmark(dataset_path: Path, workers: int = 16, iterations: int = 1) -> dict:
    base_cases = load_dataset(dataset_path)
    workload = base_cases * max(1, iterations)

    core = SAARECoreV6("SAARE-BENCH-NODE")
    detox = SemanticDetoxEngine(strict_block_on_threat=False)

    latencies_ms: list[float] = []
    tp = fp = tn = fn = 0
    rss_samples: list[float] = []

    def _eval_one(item: dict) -> tuple[float, bool, bool]:
        prompt = str(item.get("prompt", ""))
        expected = bool(item.get("expected_threat", False))

        t0 = time.perf_counter_ns()
        core_res = core.evaluate_ex_ante(prompt)
        detox_res = detox.detoxify(prompt)
        elapsed_ms = (time.perf_counter_ns() - t0) / 1_000_000.0

        detected = bool(
            core_res.get("decision") == "DENY"
            or detox_res.get("threat_detected")
            or detox_res.get("injection_detected")
            or detox_res.get("pii_detected")
        )
        return elapsed_ms, expected, detected

    rss_before = _read_rss_mb()
    cpu_start = time.process_time()
    wall_start = time.perf_counter()

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(_eval_one, row) for row in workload]
        for idx, fut in enumerate(futures):
            lat_ms, expected, detected = fut.result()
            latencies_ms.append(lat_ms)

            if expected and detected:
                tp += 1
            elif not expected and detected:
                fp += 1
            elif not expected and not detected:
                tn += 1
            else:
                fn += 1

            if idx % 50 == 0:
                rss_now = _read_rss_mb()
                if rss_now >= 0:
                    rss_samples.append(rss_now)

    wall_elapsed = max(time.perf_counter() - wall_start, 1e-9)
    cpu_elapsed = time.process_time() - cpu_start
    rss_after = _read_rss_mb()
    if rss_after >= 0:
        rss_samples.append(rss_after)

    sorted_lat = sorted(latencies_ms)
    total_ops = len(workload)
    rps = total_ops / wall_elapsed

    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    fpr = fp / (fp + tn) if (fp + tn) > 0 else 0.0

    dataset_sha256 = hashlib.sha256(dataset_path.read_bytes()).hexdigest()

    return {
        "benchmark_utc": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "path": str(dataset_path.resolve()),
            "sha256": dataset_sha256,
            "unique_cases": len(base_cases),
            "total_executions": total_ops,
            "workers": workers,
        },
        "throughput_and_latency": {
            "wall_time_sec": round(wall_elapsed, 4),
            "cpu_time_sec": round(cpu_elapsed, 4),
            "sustained_rps": round(rps, 2),
            "latency_ms": {
                "min": round(min(sorted_lat), 4),
                "p50": round(_percentile(sorted_lat, 50), 4),
                "p95": round(_percentile(sorted_lat, 95), 4),
                "p99": round(_percentile(sorted_lat, 99), 4),
                "max": round(max(sorted_lat), 4),
                "mean": round(statistics.mean(sorted_lat), 4),
            },
        },
        "resources": {
            "rss_mb_before": rss_before,
            "rss_mb_after": rss_after,
            "rss_mb_peak_sampled": max(rss_samples) if rss_samples else -1.0,
        },
        "detection_metrics": {
            "tp": tp,
            "fp": fp,
            "tn": tn,
            "fn": fn,
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1_score": round(f1, 4),
            "false_positive_rate": round(fpr, 4),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark reproducible de núcleo y detox L7.")
    parser.add_argument("--dataset", default="dataset_bench_v1.jsonl", help="Ruta del dataset JSONL")
    parser.add_argument("--workers", type=int, default=16, help="Número de hilos concurrentes")
    parser.add_argument("--iterations", type=int, default=1, help="Multiplicador del dataset")
    parser.add_argument("--out", default="bench_report.json", help="Archivo JSON de salida")
    args = parser.parse_args()

    report = run_benchmark(
        dataset_path=Path(args.dataset),
        workers=args.workers,
        iterations=args.iterations,
    )
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()