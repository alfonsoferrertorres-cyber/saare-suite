// control-plane/scripts/resilienceRunner.js — S.A.A.R.E. Enterprise SGP 1.0
const API_BASE_URL = (typeof process !== "undefined" && process.env?.SAARE_API_URL) || "https://api.saare.es";
const JUDGE_PATH = (typeof process !== "undefined" && process.env?.SAARE_JUDGE_PATH) || "/api/v1/chat/completions";
const TENANT_ID = (typeof process !== "undefined" && process.env?.TEST_TENANT_ID) || "ENTERPRISE_TEST_NODE";
const TEST_USER = (typeof process !== "undefined" && process.env?.TEST_USER) || "qa_operator@saare.es";
const AUTH_TOKEN = (typeof process !== "undefined" && process.env?.SAARE_AUTH_TOKEN) || "";