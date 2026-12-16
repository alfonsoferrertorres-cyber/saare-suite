#!/usr/bin/env bash
set -euo pipefail

if ! command -v k6 &> /dev/null; then
    echo "ERROR: 'k6' no está instalado en este nodo Linux."
    exit 1
fi

if [ -z "${TARGET_URL:-}" ]; then
    echo "ERROR: Debes definir TARGET_URL. Ejemplo:"
    echo "TARGET_URL='http://127.0.0.1:8080/v1/filter' TEST_DURATION='60s' ./run_audit_linux.sh"
    exit 1
fi

TEST_DURATION="${TEST_DURATION:-60s}"
TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
AUDIT_DIR="auditoria_linux_${TIMESTAMP}"

mkdir -p "$AUDIT_DIR"
cp load_test_l7.js "$AUDIT_DIR/"

echo "=== [1/4] Capturando estado real del hardware y Kernel Linux ==="
{
    echo "Fecha UTC: $TIMESTAMP"
    echo "Hostname: $(hostname)"
    echo "Kernel: $(uname -a)"
    echo "CPU Cores detectados: $(nproc)"
    echo "--- Especificación CPU ---"
    lscpu | grep -E "Architecture|Model name|CPU\(s\)|MHz" || true
    echo "--- Estado real de HugePages en /proc/meminfo ---"
    grep -i "Huge" /proc/meminfo
} > "$AUDIT_DIR/evidencia_hardware_kernel.txt"

echo "=== [2/4] Iniciando telemetría de sistema en segundo plano ==="
vmstat 1 > "$AUDIT_DIR/evidencia_telemetria_vmstat.log" &
VMSTAT_PID=$!
trap "kill $VMSTAT_PID 2>/dev/null || true" EXIT

echo "=== [3/4] Ejecutando prueba de estrés L7 (500 RPS, $TEST_DURATION) ==="
cd "$AUDIT_DIR"
TARGET_URL="$TARGET_URL" TEST_DURATION="$TEST_DURATION" k6 run \
    --out csv=evidencia_trazas_crudas.csv \
    load_test_l7.js | tee evidencia_consola_k6.log

kill $VMSTAT_PID 2>/dev/null || true
trap - EXIT

echo "=== [4/4] Generando sellado criptográfico SHA-256 ==="
sha256sum \
    load_test_l7.js \
    evidencia_hardware_kernel.txt \
    evidencia_telemetria_vmstat.log \
    evidencia_metricas_l7.json \
    evidencia_trazas_crudas.csv \
    evidencia_consola_k6.log > MANIFIESTO_SHA256.txt

echo "Auditoría Linux completada en: ./$AUDIT_DIR/"
