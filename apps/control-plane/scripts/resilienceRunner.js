// control-plane/scripts/resilienceRunner.js — S.A.A.R.E. Enterprise SGP 1.0
const API_BASE_URL =
  (typeof process !== "undefined" && process.env?.SAARE_API_URL) ||
  "https://api.saare.es";
const JUDGE_PATH =
  (typeof process !== "undefined" && process.env?.SAARE_JUDGE_PATH) ||
  "/api/v1/chat/completions";
const TENANT_ID =
  (typeof process !== "undefined" && process.env?.TEST_TENANT_ID) ||
  "ENTERPRISE_TEST_NODE";
const TEST_USER =
  (typeof process !== "undefined" && process.env?.TEST_USER) ||
  "qa_operator@saare.es";
const AUTH_TOKEN =
  (typeof process !== "undefined" && process.env?.SAARE_AUTH_TOKEN) || "";

export async function runResilienceProbe(samplePrompt = "Estado de cumplimiento L7") {
  const endpoint = new URL(JUDGE_PATH, API_BASE_URL).toString();
  const headers = {
    "Content-Type": "application/json",
    "x-saare-tenant": TENANT_ID,
    "x-saare-user": TEST_USER
  };

  if (AUTH_TOKEN) {
    headers.Authorization = AUTH_TOKEN.startsWith("Bearer ")
      ? AUTH_TOKEN
      : `Bearer ${AUTH_TOKEN}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "saare-l7-judge",
        messages: [{ role: "user", content: samplePrompt }]
      }),
      signal: controller.signal
    });

    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      endpoint,
      tenantId: TENANT_ID,
      data
    };
  } finally {
    clearTimeout(timer);
  }
}

if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("resilienceRunner.js")) {
  runResilienceProbe()
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error("[ResilienceRunner Error]:", err?.message || err);
      process.exit(1);
    });
}

export default runResilienceProbe;