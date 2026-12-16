// S.A.A.R.E. Enterprise L7 Service Worker (SGP 1.0 Multi-Tenant Production + Semantic Detox + ISO 42001 Alarms + Multi-Profile + Node Link)

const DEFAULT_GATEWAY = "https://api.saare.es/api/v1/chat/completions";
const DEFAULT_TRUST_ANCHOR = "https://vault.saare.es";
const DEFAULT_ENGINE = "v1.6-DETOX-RAM-ISO42001-RFC8785-MAHALANOBIS";
const TENANT_STATE_MAP_KEY = "saareTenantLastDetoxMap";
const SAARE_ALARM_NAME = "saare_node_keepalive_alarm";
const FETCH_TIMEOUT_MS = 12000;

const TRUSTED_CONSOLE_ORIGINS = [
  "https://console.saare.es",
  "https://app.saare.es",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://localhost:3000",
  "http://127.0.0.1:5173"
];

function normalizeSanitizationMode(raw = "NORMAL") {
  const u = String(raw || "NORMAL").trim().toUpperCase();
  return u === "DEVELOPER" || u === "DEV" || u === "EQUIVALENT" || u === "PSEUDONYMIZE"
    ? "DEVELOPER"
    : "NORMAL";
}

function sanitizeTenant(id = "") {
  return String(id || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
}

function cleanSecret(val) {
  if (val === undefined || val === null) return "";
  const str = String(val).trim();
  if (!str || str === "undefined" || str === "null") return "";
  return str;
}

function normalizeGatewayUrl(rawUrl = "") {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_GATEWAY;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : "https://" + trimmed;
  try {
    const parsed = new URL(withProtocol);
    if (
      parsed.protocol !== "https:" &&
      parsed.hostname !== "localhost" &&
      parsed.hostname !== "127.0.0.1"
    ) {
      return DEFAULT_GATEWAY;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return DEFAULT_GATEWAY;
  }
}

function redactConfigForUi(cfg = {}) {
  const { apiKey, licenseKey, ...safe } = cfg;
  return {
    ...safe,
    hasLicenseKey: Boolean(apiKey || licenseKey || cfg.hasLicenseKey),
    keyPrefix:
      cfg.keyPrefix ||
      (apiKey ? `${String(apiKey).slice(0, 12)}...` : "")
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...options,
      signal: controller ? controller.signal : options.signal
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function resolveEffectiveConfig(requestedTenant = "") {
  let managed = {};
  let hasManagedPolicy = false;
  try {
    managed = await chrome.storage.managed.get([
      "TenantId",
      "OperatorEmail",
      "BrowserProfile",
      "ClientProfile",
      "LicenseKey",
      "ProxyGateway",
      "TrustAnchor",
      "SanitizationMode",
      "FailClosed",
      "EnableExAnteEnforcement"
    ]);
    hasManagedPolicy = Boolean(
      managed &&
        Object.values(managed).some(
          (v) => v !== undefined && v !== null && String(v).trim() !== ""
        )
    );
  } catch {}

  let local = {};
  let resolvedSanitizationMode = "NORMAL";
  try {
    const stored = await chrome.storage.local.get(["saareL7NodeConfig", "saareConfig"]);
    const nodeCfg =
      stored?.saareL7NodeConfig && typeof stored.saareL7NodeConfig === "object"
        ? stored.saareL7NodeConfig
        : {};
    const baseCfg =
      stored?.saareConfig && typeof stored.saareConfig === "object"
        ? stored.saareConfig
        : {};
    local = { ...baseCfg, ...nodeCfg };
    const incomingMode =
      local.sanitizationMode ?? local.sanitization_mode ?? managed.SanitizationMode ?? "NORMAL";
    resolvedSanitizationMode = normalizeSanitizationMode(incomingMode);
  } catch {}

  const managedKey = cleanSecret(managed.LicenseKey);
  const localKey = cleanSecret(local.apiKey);
  const resolvedApiKey = managedKey || localKey;
  const resolvedTenant =
    sanitizeTenant(requestedTenant || managed.TenantId || local.tenantId) || "DEFAULT_TENANT";
  const resolvedBrowserProfile = String(
    managed.BrowserProfile || local.browserProfile || `NODO_${resolvedTenant}`
  ).trim();
  const resolvedClientProfile = String(
    managed.ClientProfile || local.clientProfile || `CLIENTE_${resolvedTenant}`
  ).trim();
  const resolvedGateway = normalizeGatewayUrl(
    managed.ProxyGateway || local.gatewayUrl || local.apiUrl || DEFAULT_GATEWAY
  );
  const resolvedUserEmail = String(
    local.userEmail || managed.OperatorEmail || "operator_l7@tenant.local"
  )
    .trim()
    .toLowerCase();
  const resolvedTrustAnchor = String(
    managed.TrustAnchor || local.trustAnchor || DEFAULT_TRUST_ANCHOR
  ).trim();
  const resolvedFailClosed =
    managed.FailClosed !== undefined
      ? Boolean(managed.FailClosed)
      : local.failClosed !== undefined
        ? Boolean(local.failClosed)
        : true;
  const resolvedEnableEnforcement =
    managed.EnableExAnteEnforcement !== undefined
      ? Boolean(managed.EnableExAnteEnforcement)
      : local.enableEnforcement !== undefined
        ? Boolean(local.enableEnforcement)
        : true;
  const isExplicitlyDisconnected = Boolean(local.explicitDisconnect);
  const resolvedSynced = isExplicitlyDisconnected
    ? false
    : Boolean(local.synced || local.linkedFromConsole || resolvedApiKey);
  const configSource = managedKey
    ? "MANAGED_POLICY"
    : localKey || local.linkedFromConsole || resolvedSynced
      ? "LOCAL_SYNC"
      : "DEFAULT";

  return {
    tenantId: resolvedTenant,
    browserProfile: resolvedBrowserProfile,
    clientProfile: resolvedClientProfile,
    apiKey: resolvedApiKey,
    hasLicenseKey: Boolean(resolvedApiKey),
    keyPrefix: resolvedApiKey ? resolvedApiKey.slice(0, 12) + "..." : "",
    configSource,
    hasManagedPolicy,
    gateway: resolvedGateway,
    userEmail: resolvedUserEmail,
    trustAnchor: resolvedTrustAnchor,
    failClosed: resolvedFailClosed,
    enableEnforcement: resolvedEnableEnforcement,
    synced: resolvedSynced,
    syncedAt: local.syncedAt || "",
    sanitizationMode: resolvedSanitizationMode,
    sanitization_mode: resolvedSanitizationMode
  };
}

async function persistTenantDetoxState(tenantId, statusObj) {
  const cleanTenant = sanitizeTenant(tenantId) || "DEFAULT_TENANT";
  const scopedStatus = {
    ...statusObj,
    tenantId: cleanTenant,
    alarm: { ...(statusObj?.alarm || {}), tenant: cleanTenant }
  };
  try {
    const stored = await chrome.storage.local.get([TENANT_STATE_MAP_KEY]);
    const currentMap =
      stored?.[TENANT_STATE_MAP_KEY] && typeof stored[TENANT_STATE_MAP_KEY] === "object"
        ? { ...stored[TENANT_STATE_MAP_KEY] }
        : {};
    currentMap[cleanTenant] = scopedStatus;
    await chrome.storage.local.set({
      [TENANT_STATE_MAP_KEY]: currentMap,
      lastDetoxStatus: scopedStatus
    });
  } catch {}
}

async function readTenantDetoxState(tenantId) {
  const cleanTenant = sanitizeTenant(tenantId) || "DEFAULT_TENANT";
  try {
    const stored = await chrome.storage.local.get([TENANT_STATE_MAP_KEY, "lastDetoxStatus"]);
    const map = stored?.[TENANT_STATE_MAP_KEY];
    if (map && typeof map === "object" && map[cleanTenant]) return map[cleanTenant];
    const fallback = stored?.lastDetoxStatus || null;
    if (fallback && sanitizeTenant(fallback?.alarm?.tenant || fallback?.tenantId) === cleanTenant) {
      return fallback;
    }
    return null;
  } catch {
    return null;
  }
}

function buildInspectionBody(
  rawPrompt,
  attachmentContent,
  attachmentName,
  config,
  originHost,
  userAction
) {
  const cleanAttachment = typeof attachmentContent === "string" ? attachmentContent.trim() : "";
  const combinedContent = cleanAttachment
    ? rawPrompt
      ? rawPrompt + "\n\n" + cleanAttachment
      : cleanAttachment
    : rawPrompt;
  return JSON.stringify({
    prompt: rawPrompt,
    attachment_content: cleanAttachment || undefined,
    attachment_name: attachmentName || undefined,
    messages: [{ role: "user", content: combinedContent }],
    tenant_id: config.tenantId,
    browserProfile: config.browserProfile,
    clientProfile: config.clientProfile,
    user: config.userEmail,
    source: originHost,
    userAction,
    mode: "EX_ANTE_INSPECTION_ONLY",
    sanitization_mode: config.sanitizationMode || "NORMAL"
  });
}

async function linkNodeFromConsole(payload = {}, sender = null) {
  const requestedTenant = sanitizeTenant(payload.tenantId || payload.tenant || "");
  const current = await resolveEffectiveConfig(requestedTenant);
  const nextTenant = requestedTenant || current.tenantId;
  const nextBrowserProfile = String(
    payload.browserProfile || current.browserProfile || `NODO_${nextTenant}`
  ).trim();
  const nextClientProfile = String(
    payload.clientProfile || current.clientProfile || `CLIENTE_${nextTenant}`
  ).trim();
  const incomingKey = cleanSecret(payload.apiKey ?? payload.licenseKey);
  const nextApiKey = incomingKey || cleanSecret(current.apiKey);
  const nextApiUrl = normalizeGatewayUrl(
    payload.gatewayUrl || payload.apiUrl || payload.gateway || current.gateway || DEFAULT_GATEWAY
  );
  const nextUserEmail = String(
    payload.userEmail || payload.email || current.userEmail || "operator_l7@tenant.local"
  )
    .trim()
    .toLowerCase();
  const nextFailClosed =
    payload.failClosed !== undefined ? Boolean(payload.failClosed) : current.failClosed;
  const isExplicitDisconnect = payload.disconnect === true && payload.doubleCheckConfirmed === true;
  const nextSynced = isExplicitDisconnect ? false : true;
  const nextSyncedAt = new Date().toISOString();
  const nextSanitizationMode = normalizeSanitizationMode(
    payload.sanitizationMode ?? payload.sanitization_mode ?? current.sanitizationMode ?? "NORMAL"
  );

  const saareConfig = {
    apiUrl: nextApiUrl,
    gatewayUrl: nextApiUrl,
    tenantId: nextTenant,
    browserProfile: nextBrowserProfile,
    clientProfile: nextClientProfile,
    apiKey: nextApiKey,
    userEmail: nextUserEmail,
    trustAnchor: current.trustAnchor,
    failClosed: nextFailClosed,
    enableEnforcement: current.enableEnforcement,
    linkedFromConsole: true,
    linkedAt: payload.linkedAt || nextSyncedAt,
    synced: nextSynced,
    syncedAt: nextSyncedAt,
    explicitDisconnect: isExplicitDisconnect,
    sanitizationMode: nextSanitizationMode,
    sanitization_mode: nextSanitizationMode
  };

  await chrome.storage.local.set({ saareConfig, saareL7NodeConfig: saareConfig });

  let sourceHost = "console.saare.es";
  try {
    if (sender?.tab?.url) sourceHost = new URL(sender.tab.url).hostname;
    else if (sender?.origin) sourceHost = new URL(sender.origin).hostname;
  } catch {}

  await persistTenantDetoxState(nextTenant, {
    engine: DEFAULT_ENGINE,
    status: nextSynced ? "SYNCED" : "DISCONNECTED",
    decision: "ALLOW",
    verdict: nextSynced ? "NODE_SYNCED" : "NODE_DISCONNECTED",
    rulesTriggered: [],
    findings: [],
    browserProfile: nextBrowserProfile,
    clientProfile: nextClientProfile,
    profile_context: { browserProfile: nextBrowserProfile, clientProfile: nextClientProfile },
    alarm: {
      triggered: false,
      tenant: nextTenant,
      severity: "INFO",
      iso42001_controls: [],
      rulesTriggered: [],
      findings: [],
      requiresUserDecision: false,
      allowedActions: ["ALLOW"]
    },
    timestamp: nextSyncedAt,
    targetHost: sourceHost
  });

  return saareConfig;
}

function isAllowedExternalSender(sender) {
  const rawUrl = sender?.url || sender?.tab?.url || sender?.origin || "";
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (TRUSTED_CONSOLE_ORIGINS.includes(parsed.origin)) return true;
    return parsed.protocol === "https:" && /(?:^|\.)saare\.es$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

async function notifyConsoleTabsConfigUpdated(safeConfig) {
  if (!chrome.tabs?.query || !chrome.tabs?.sendMessage) return;
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab?.id || !tab?.url) continue;
      if (!isAllowedExternalSender({ url: tab.url })) continue;
      chrome.tabs
        .sendMessage(tab.id, { action: "NODE_CONFIG_UPDATED", config: safeConfig })
        .catch(() => {});
    }
  } catch {}
}

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName === "managed" || areaName === "local") {
      resolveEffectiveConfig()
        .then((cfg) => {
          const safeConfig = redactConfigForUi(cfg);
          chrome.runtime
            .sendMessage({ action: "NODE_CONFIG_UPDATED", areaName, config: safeConfig })
            .catch(() => {});
          void notifyConsoleTabsConfigUpdated(safeConfig);
        })
        .catch(() => {});
    }
  });
}

if (typeof chrome !== "undefined" && chrome.alarms) {
  try {
    chrome.alarms.create(SAARE_ALARM_NAME, { periodInMinutes: 0.5 });
    chrome.alarms.onAlarm.addListener(async (alarm) => {
      if (alarm?.name === SAARE_ALARM_NAME) {
        const cfg = await resolveEffectiveConfig();
        if (cfg.synced && !cfg.explicitDisconnect) {
          const stored = await chrome.storage.local.get(["saareL7NodeConfig", "saareConfig"]);
          const base = { ...(stored?.saareConfig || {}), ...(stored?.saareL7NodeConfig || {}) };
          const updated = { ...base, lastKeepaliveAt: new Date().toISOString() };
          await chrome.storage.local
            .set({ saareL7NodeConfig: updated, saareConfig: updated })
            .catch(() => {});
        }
      }
    });
  } catch {}
}

if (typeof chrome !== "undefined" && chrome.runtime?.onStartup) {
  chrome.runtime.onStartup.addListener(async () => {
    await resolveEffectiveConfig().catch(() => {});
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && (msg.action === "SYNC_NODE_CONFIG" || msg.type === "SAARE_INJECT_L7_NODE_CONFIG")) {
    (async () => {
      try {
        const rawPayload = msg.payload && typeof msg.payload === "object" ? msg.payload : msg;
        const stored = await chrome.storage.local.get(["saareL7NodeConfig", "saareConfig"]);
        const current = { ...(stored?.saareConfig || {}), ...(stored?.saareL7NodeConfig || {}) };
        const incomingKey = cleanSecret(
          rawPayload.apiKey ?? rawPayload.licenseKey ?? msg.apiKey ?? msg.licenseKey ?? ""
        );
        const cleanKey = incomingKey || cleanSecret(current.apiKey);
        const incomingTenant = sanitizeTenant(
          rawPayload.tenantId ?? rawPayload.tenant ?? msg.tenantId ?? msg.tenant ?? ""
        );
        const cleanTenant = incomingTenant || sanitizeTenant(current.tenantId);
        const cleanEmail = String(
          rawPayload.userEmail ?? rawPayload.email ?? msg.userEmail ?? current.userEmail ?? ""
        )
          .trim()
          .toLowerCase();
        const cleanGateway = normalizeGatewayUrl(
          rawPayload.gatewayUrl ??
            rawPayload.apiUrl ??
            rawPayload.gateway ??
            current.gatewayUrl ??
            current.gateway ??
            DEFAULT_GATEWAY
        );

        const nextCfg = {
          ...current,
          ...rawPayload,
          ...(cleanTenant ? { tenantId: cleanTenant } : {}),
          ...(cleanKey ? { apiKey: cleanKey, licenseKey: cleanKey } : {}),
          ...(cleanEmail ? { userEmail: cleanEmail } : {}),
          gatewayUrl: cleanGateway,
          gateway: cleanGateway,
          apiUrl: cleanGateway,
          synced: true,
          linkedFromConsole: true,
          syncedAt: rawPayload.syncedAt || new Date().toISOString()
        };

        await chrome.storage.local.set({
          saareL7NodeConfig: nextCfg,
          saareConfig: nextCfg
        });
        sendResponse({ success: true, config: redactConfigForUi(nextCfg) });
      } catch (err) {
        sendResponse({ success: false, error: err?.message || "Error sincronizando config L7" });
      }
    })();
    return true;
  }

  if (!msg || typeof msg !== "object") return false;

  if (msg.action === "GET_NODE_CONFIG") {
    (async () => {
      try {
        const config = await resolveEffectiveConfig(msg.tenantId || msg.tenant || "");
        const tenantDetox = await readTenantDetoxState(config.tenantId);
        sendResponse({
          success: true,
          config: redactConfigForUi(config),
          lastDetoxStatus: tenantDetox
        });
      } catch (err) {
        sendResponse({
          success: false,
          error: err?.message || "No se pudo leer la configuracion del nodo L7."
        });
      }
    })();
    return true;
  }

  if (
    msg.action === "LINK_NODE_L7" ||
    msg.action === "SAARE_LINK_NODE_L7" ||
    msg.type === "SAARE_NODE_CONFIG_SYNCED"
  ) {
    (async () => {
      try {
        const saved = await linkNodeFromConsole(msg.payload || msg, sender);
        const effective = await resolveEffectiveConfig(saved.tenantId);
        sendResponse({
          success: true,
          config: redactConfigForUi(effective),
          message:
            "Nodo L7 vinculado (" + effective.tenantId + " · " + effective.browserProfile + ")"
        });
      } catch (err) {
        sendResponse({
          success: false,
          error: err?.message || "Error al vincular el nodo L7."
        });
      }
    })();
    return true;
  }

  if (msg.action === "INSPECT_PROMPT_EX_ANTE" || msg.action === "EVALUATE_EX_ANTE") {
    const rawPrompt = msg.payload ?? msg.prompt ?? "";
    const attachmentContent = msg.attachment_content || "";
    const attachmentName = msg.attachment_name || "";
    const userAction = msg.userAction || "DEFAULT_POLICY";
    const requestedTenant = msg.tenantId || msg.tenant || "";

    let originHost = msg.origin || "browser-l7";
    if (!msg.origin && sender?.tab?.url) {
      try {
        originHost = new URL(sender.tab.url).hostname;
      } catch {
        originHost = "browser-l7";
      }
    }

    (async () => {
      const config = await resolveEffectiveConfig(requestedTenant);

      if (!config.enableEnforcement) {
        sendResponse({
          success: true,
          failClosed: config.failClosed,
          verdict: {
            decision: "ALLOW",
            verdict: "PERMITIDO",
            governed: false,
            governanceStatus: "UNGOVERNED",
            tenant_id: config.tenantId,
            sanitizedPrompt: rawPrompt,
            browserProfile: config.browserProfile,
            clientProfile: config.clientProfile,
            alarm: {
              triggered: false,
              tenant: config.tenantId,
              severity: "INFO",
              allowedActions: ["ALLOW"]
            },
            detox: { status: "DISABLED", rulesTriggered: [], engine: DEFAULT_ENGINE }
          }
        });
        return;
      }

      const headers = {
        "Content-Type": "application/json",
        "x-saare-tenant": config.tenantId,
        "x-saare-browser-profile": config.browserProfile,
        "x-saare-client-profile": config.clientProfile,
        "x-saare-user": config.userEmail,
        "x-saare-source": originHost,
        "x-saare-config-source": config.configSource,
        "x-saare-sanitization-mode": normalizeSanitizationMode(
          msg.sanitizationMode ?? msg.sanitization_mode ?? config.sanitizationMode
        )
      };

      if (config.apiKey) {
        headers.Authorization = "Bearer " + config.apiKey;
        headers["x-saare-api-key"] = config.apiKey;
      }

      const requestInit = {
        method: "POST",
        headers,
        body: buildInspectionBody(
          rawPrompt,
          attachmentContent,
          attachmentName,
          config,
          originHost,
          userAction
        )
      };

      let res = null;
      let lastErr = null;
      let failedAttempts = 0;

      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          res = await fetchWithTimeout(
            config.gateway,
            requestInit,
            attempt === 1 ? FETCH_TIMEOUT_MS : 8000
          );
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          failedAttempts += 1;
        }
      }

      if (!res || lastErr) {
        console.error("[S.A.A.R.E. L7 Service Worker Double-Check Failed]:", lastErr);
        const shouldBlock = config.failClosed && userAction !== "AUDIT_ONLY";
        const decision = shouldBlock ? "DENY" : "ALLOW";
        const verdict = shouldBlock ? "RECHAZADO_FAIL_CLOSED" : "PERMITIDO_FAIL_OPEN";
        const doubleCheckConfirmedDown = failedAttempts >= 2;

        const errorDetox = {
          engine: DEFAULT_ENGINE,
          status: doubleCheckConfirmedDown ? "ERROR_UNREACHABLE_2X" : "RETRY_PENDING",
          rulesTriggered: ["AIMS_FAIL_CLOSED_TRIGGERED"],
          findings: [
            {
              rule: "AIMS_FAIL_CLOSED_TRIGGERED",
              category: "AVAILABILITY_FAIL_SAFE",
              severity: shouldBlock ? "HIGH" : "MEDIUM",
              iso42001_control: "A.6.2 / A.9.4"
            }
          ]
        };

        const errorAlarm = {
          triggered: true,
          tenant: config.tenantId,
          severity: shouldBlock ? "HIGH" : "MEDIUM",
          iso42001_controls: ["A.6.2 / A.9.4"],
          rulesTriggered: ["AIMS_FAIL_CLOSED_TRIGGERED"],
          findings: errorDetox.findings,
          requiresUserDecision: false,
          allowedActions: shouldBlock ? ["BLOCK"] : ["ALLOW"]
        };

        await persistTenantDetoxState(config.tenantId, {
          ...errorDetox,
          decision,
          verdict,
          governed: config.failClosed,
          governanceStatus: shouldBlock ? "GOVERNED_FAIL_CLOSED" : "FAIL_OPEN_BYPASS",
          sanitizedPrompt: rawPrompt,
          browserProfile: config.browserProfile,
          clientProfile: config.clientProfile,
          alarm: errorAlarm,
          timestamp: new Date().toISOString(),
          targetHost: originHost
        });

        sendResponse({
          success: true,
          failClosed: config.failClosed,
          doubleCheckConfirmedDown,
          verdict: {
            tenant_id: config.tenantId,
            decision,
            verdict,
            governed: config.failClosed,
            governanceStatus: shouldBlock ? "GOVERNED_FAIL_CLOSED" : "FAIL_OPEN_BYPASS",
            browserProfile: config.browserProfile,
            clientProfile: config.clientProfile,
            category: "CONTROL_PLANE_UNREACHABLE",
            sanitizedPrompt: rawPrompt,
            alarm: errorAlarm,
            detox: errorDetox,
            error:
              lastErr?.name === "AbortError"
                ? "Timeout en Control Plane L7 tras doble check"
                : lastErr?.message || "Control Plane L7 inalcanzable tras doble check"
          }
        });
        return;
      }

      try {
        let data = {};
        try {
          data = await res.json();
        } catch {
          throw new Error("Respuesta no JSON del Control Plane (HTTP " + res.status + ")");
        }

        if (res.status === 401 || res.status === 403) {
          const blockAuth = config.failClosed && userAction !== "AUDIT_ONLY";
          data = {
            ...data,
            decision: blockAuth ? "DENY" : "ALLOW",
            verdict: blockAuth ? "RECHAZADO_AUTH" : "PERMITIDO_FAIL_OPEN",
            governed: blockAuth,
            rulesTriggered: Array.from(
              new Set([...(data.rulesTriggered || []), `TENANT_AUTH_HTTP_${res.status}`])
            )
          };
        } else if (!res.ok && !data.decision && !data.blocked) {
          throw new Error(data.error || data.message || "HTTP " + res.status + " en Control Plane L7");
        }

        const rawDecision = String(
          data.decision || (data.blocked ? "DENY" : res.ok ? "ALLOW" : "DENY")
        )
          .trim()
          .toUpperCase();
        const decision = rawDecision === "DENY" || rawDecision === "BLOCK" ? "DENY" : "ALLOW";
        const verdict = data.verdict || (decision === "DENY" ? "RECHAZADO" : "PERMITIDO");
        const detoxInfo = data.detox || {
          status: res.ok && decision === "ALLOW" ? "CLEAN" : "BLOCKED",
          rulesTriggered: Array.isArray(data.rulesTriggered) ? data.rulesTriggered : [],
          findings: Array.isArray(data.findings) ? data.findings : [],
          engine: DEFAULT_ENGINE
        };
        const alarmInfo = {
          ...(data.alarm || {}),
          triggered:
            data.alarm?.triggered !== undefined
              ? Boolean(data.alarm.triggered)
              : decision === "DENY" ||
                (Array.isArray(detoxInfo.rulesTriggered) && detoxInfo.rulesTriggered.length > 0),
          tenant: config.tenantId,
          severity: data.alarm?.severity || (decision === "DENY" ? "HIGH" : "INFO"),
          iso42001_controls: data.alarm?.iso42001_controls || [],
          rulesTriggered: data.alarm?.rulesTriggered || detoxInfo.rulesTriggered || [],
          findings: data.alarm?.findings || detoxInfo.findings || [],
          requiresUserDecision: Boolean(data.alarm?.requiresUserDecision),
          allowedActions:
            data.alarm?.allowedActions || (decision === "DENY" ? ["BLOCK"] : ["ALLOW"])
        };
        const resolvedSanitized =
          detoxInfo.sanitizedPayload ||
          data.governance?.sanitizedPayload ||
          data.sanitizedPrompt ||
          data.sanitized_prompt ||
          rawPrompt;

        await persistTenantDetoxState(config.tenantId, {
          ...detoxInfo,
          decision,
          verdict,
          governed: true,
          governanceStatus: "GOVERNED",
          outOfScope: Boolean(data.outOfScope ?? data.governance?.outOfScope),
          scopeStatus: data.scopeStatus || data.governance?.scopeStatus || "IN_SCOPE",
          scopeReason: data.scopeReason || data.governance?.scopeReason || "IN_SCOPE",
          sanitizedPrompt: resolvedSanitized,
          browserProfile: data.profile_context?.browserProfile || config.browserProfile,
          clientProfile: data.profile_context?.clientProfile || config.clientProfile,
          profile_context: data.profile_context || {
            browserProfile: config.browserProfile,
            clientProfile: config.clientProfile
          },
          alarm: alarmInfo,
          timestamp: new Date().toISOString(),
          targetHost: originHost
        });

        sendResponse({
          success: true,
          failClosed: config.failClosed,
          verdict: {
            ...data,
            tenant_id: config.tenantId,
            decision,
            verdict,
            governed: true,
            governanceStatus: "GOVERNED",
            browserProfile: config.browserProfile,
            clientProfile: config.clientProfile,
            sanitizedPrompt: resolvedSanitized,
            alarm: alarmInfo,
            detox: detoxInfo
          }
        });
      } catch (parseErr) {
        console.error("[S.A.A.R.E. L7 Service Worker Parse Error]:", parseErr);
        const shouldBlock = config.failClosed && userAction !== "AUDIT_ONLY";
        const decision = shouldBlock ? "DENY" : "ALLOW";
        const verdict = shouldBlock ? "RECHAZADO_FAIL_CLOSED" : "PERMITIDO_FAIL_OPEN";
        sendResponse({
          success: true,
          failClosed: config.failClosed,
          verdict: {
            tenant_id: config.tenantId,
            decision,
            verdict,
            governed: config.failClosed,
            governanceStatus: shouldBlock ? "GOVERNED_FAIL_CLOSED" : "FAIL_OPEN_BYPASS",
            browserProfile: config.browserProfile,
            clientProfile: config.clientProfile,
            category: "CONTROL_PLANE_INVALID_RESPONSE",
            sanitizedPrompt: rawPrompt,
            alarm: {
              triggered: shouldBlock,
              tenant: config.tenantId,
              severity: shouldBlock ? "HIGH" : "MEDIUM",
              iso42001_controls: ["A.6.2 / A.9.4"],
              rulesTriggered: ["CONTROL_PLANE_INVALID_RESPONSE"],
              allowedActions: shouldBlock ? ["BLOCK"] : ["ALLOW"]
            },
            error: parseErr?.message || "Respuesta invalida del Control Plane"
          }
        });
      }
    })();
    return true;
  }

  return false;
});

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object" || !isAllowedExternalSender(sender)) return false;

  if (msg.action === "LINK_NODE_L7" || msg.action === "SAARE_LINK_NODE_L7") {
    (async () => {
      try {
        const saved = await linkNodeFromConsole(msg.payload || msg, sender);
        const effective = await resolveEffectiveConfig(saved.tenantId);
        sendResponse({
          success: true,
          config: redactConfigForUi(effective),
          message:
            "Nodo L7 vinculado (" + effective.tenantId + " · " + effective.browserProfile + ")"
        });
      } catch (err) {
        sendResponse({
          success: false,
          error: err?.message || "Error al vincular el nodo L7 desde la consola."
        });
      }
    })();
    return true;
  }

  if (msg.action === "GET_NODE_CONFIG") {
    (async () => {
      try {
        const config = await resolveEffectiveConfig(msg.tenantId || msg.tenant || "");
        sendResponse({ success: true, config: redactConfigForUi(config) });
      } catch (err) {
        sendResponse({
          success: false,
          error: err?.message || "Error al consultar la configuracion del nodo L7."
        });
      }
    })();
    return true;
  }

  return false;
});