// saare-l7-proxy-extension/contentScript.js
(() => {
  const DEFAULT_GATEWAY = 'https://api.saare.es/v1/chat/completions';
  const CONSOLE_SOURCE = 'SAARE_CONSOLE_WEB';
  const EXT_SOURCE = 'SAARE_L7_EXTENSION';
  const PAGE_EVENT_IN = 'saare:console:bridge';
  const PAGE_EVENT_OUT = 'saare:extension:bridge';

  const ALLOWED_ORIGINS = new Set([
    'https://console.saare.es',
    'https://app.saare.es',
    'http://localhost:5173',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
    'http://localhost:3000'
  ]);

  const isTrustedOrigin = (origin = '') => {
    if (!origin) return false;
    if (ALLOWED_ORIGINS.has(origin)) return true;
    try {
      const parsed = new URL(origin);
      return parsed.protocol === 'https:' && /(?:^|\.)saare\.es$/i.test(parsed.hostname);
    } catch {
      return false;
    }
  };

  const sanitizeTenant = (id = '') =>
    String(id || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .slice(0, 32);

  const normalizeGateway = (rawUrl = '') => {
    const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return DEFAULT_GATEWAY;
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  };

  const toPublicNodeSummary = (cfg = {}) => ({
    gatewayUrl: normalizeGateway(cfg.gatewayUrl || cfg.apiUrl || DEFAULT_GATEWAY),
    apiUrl: normalizeGateway(cfg.apiUrl || cfg.gatewayUrl || DEFAULT_GATEWAY),
    tenantId: sanitizeTenant(cfg.tenantId || ''),
    browserProfile: String(cfg.browserProfile || 'Profile_Default_01').trim(),
    clientProfile: String(cfg.clientProfile || 'Audit_Profile_L7').trim(),
    userEmail: String(cfg.userEmail || '').trim().toLowerCase(),
    failClosed: cfg.failClosed !== false,
    synced: Boolean(cfg.synced),
    syncedAt: cfg.syncedAt || '',
    linkedAt: cfg.linkedAt || cfg.injectedAt || ''
  });

  const emitToPage = (type, payload = {}, targetOrigin = window.location.origin) => {
    const safeOrigin = isTrustedOrigin(targetOrigin) ? targetOrigin : window.location.origin;
    const message = {
      source: EXT_SOURCE,
      type,
      ...payload,
      timestamp: new Date().toISOString()
    };

    try {
      window.postMessage(message, safeOrigin);
    } catch {
      // Ignorar si la ventana no acepta el origen especificado
    }

    try {
      window.dispatchEvent(new CustomEvent(PAGE_EVENT_OUT, { detail: message }));
    } catch {
      // Ignorar errores de despacho de evento personalizado
    }
  };

  const sendRuntimeMessage = (msg) =>
    new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          resolve({ success: false, error: 'chrome.runtime no disponible' });
          return;
        }
        chrome.runtime.sendMessage(msg, (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              success: false,
              error: chrome.runtime.lastError.message || 'Error de comunicación con service worker'
            });
            return;
          }
          resolve(response || { success: true });
        });
      } catch (err) {
        resolve({ success: false, error: err?.message || 'Fallo al enviar mensaje a extensión' });
      }
    });

  const appendEvidenceTraceToCache = async (traceEntry, tenantHint = '') => {
    if (!traceEntry || typeof traceEntry !== 'object') return [];
    const targetTenant = sanitizeTenant(traceEntry.tenant_id || traceEntry.tenant || tenantHint);
    const normalizedTrace = {
      id: traceEntry.trace_id || traceEntry.id || `EV-L7-${Date.now()}`,
      evidence_id: traceEntry.evidence_id || traceEntry.trace_id || traceEntry.id || `EV-L7-${Date.now()}`,
      tenant_id: targetTenant,
      timestamp: traceEntry.timestamp || new Date().toISOString(),
      decision: traceEntry.decision || (traceEntry.verdict === 'RECHAZADO' ? 'DENY' : 'ALLOW'),
      verdict: traceEntry.verdict || traceEntry.decision || 'PERMITIDO',
      cat: traceEntry.cat || 'EX_ANTE_L7',
      prompt: traceEntry.prompt || traceEntry.sanitizedPrompt || '',
      ms3v_hash: traceEntry.ms3v_hash || traceEntry.hash || '',
      source: traceEntry.source || 'content_bridge',
      raw: traceEntry
    };

    return new Promise((resolve) => {
      chrome.storage.local.get(['saareEvidenceTraces'], (res) => {
        const prev = Array.isArray(res?.saareEvidenceTraces) ? res.saareEvidenceTraces : [];
        const deduped = prev.filter(
          (item) => (item?.evidence_id || item?.id) !== normalizedTrace.evidence_id
        );
        const nextList = [normalizedTrace, ...deduped].slice(0, 200);
        chrome.storage.local.set({ saareEvidenceTraces: nextList }, () => {
          resolve(nextList);
        });
      });
    });
  };

  const handleInjectNodeConfig = async (rawPayload = {}, origin = window.location.origin) => {
    const gateway = normalizeGateway(rawPayload.gatewayUrl || rawPayload.apiUrl || DEFAULT_GATEWAY);
    const cleanTenant = sanitizeTenant(rawPayload.tenantId || rawPayload.tenant || '');

    const incoming = {
      gatewayUrl: gateway,
      apiUrl: gateway,
      tenantId: cleanTenant,
      browserProfile: String(rawPayload.browserProfile || 'Profile_Default_01').trim(),
      clientProfile: String(rawPayload.clientProfile || 'Audit_Profile_L7').trim(),
      apiKey: rawPayload.apiKey !== undefined ? String(rawPayload.apiKey || '').trim() : undefined,
      userEmail: String(rawPayload.userEmail || rawPayload.email || '').trim().toLowerCase(),
      failClosed: rawPayload.failClosed !== false,
      injectedAt: rawPayload.linkedAt || new Date().toISOString(),
      synced: Boolean(rawPayload.synced),
      syncedAt: rawPayload.syncedAt || ''
    };

    const currentStorage = await new Promise((resolve) => {
      chrome.storage.local.get(['saareL7NodeConfig', 'saareConfig'], (res) => resolve(res || {}));
    });

    const existing = {
      ...(currentStorage.saareConfig || {}),
      ...(currentStorage.saareL7NodeConfig || {})
    };

    const merged = {
      ...existing,
      ...incoming,
      apiKey:
        incoming.apiKey !== undefined ? incoming.apiKey : String(existing.apiKey || '').trim()
    };

    await new Promise((resolve) => {
      chrome.storage.local.set(
        {
          saareL7NodeConfig: merged,
          saareConfig: merged
        },
        () => resolve()
      );
    });

    const bgResponse = await sendRuntimeMessage({
      action: 'LINK_NODE_L7',
      payload: merged
    });

    const publicSummary = toPublicNodeSummary(merged);

    emitToPage(
      'SAARE_INJECT_L7_NODE_ACK',
      {
        tenantId: publicSummary.tenantId,
        config: publicSummary,
        runtimeSynced: Boolean(bgResponse?.success)
      },
      origin
    );
  };

  const handleGetNodeConfig = async (rawPayload = {}, origin = window.location.origin) => {
    const requestedTenant = sanitizeTenant(rawPayload?.tenantId || rawPayload?.tenant || '');
    const bgResponse = await sendRuntimeMessage({
      action: 'GET_NODE_CONFIG',
      tenantId: requestedTenant
    });

    if (bgResponse?.success && bgResponse?.config) {
      const publicSummary = toPublicNodeSummary(bgResponse.config);
      emitToPage(
        'SAARE_NODE_CONFIG_STATE',
        {
          tenantId: publicSummary.tenantId,
          config: publicSummary,
          lastDetoxStatus: bgResponse.lastDetoxStatus || null
        },
        origin
      );
      return;
    }

    chrome.storage.local.get(['saareL7NodeConfig', 'saareConfig', 'lastDetoxStatus'], (res) => {
      const cfg = toPublicNodeSummary(res?.saareL7NodeConfig || res?.saareConfig || {});
      emitToPage(
        'SAARE_NODE_CONFIG_STATE',
        {
          tenantId: cfg.tenantId,
          config: cfg,
          lastDetoxStatus: res?.lastDetoxStatus || null
        },
        origin
      );
    });
  };

  const handleGetEvidenceTraces = async (rawPayload = {}, origin = window.location.origin) => {
    const requestedTenant = sanitizeTenant(rawPayload?.tenantId || rawPayload?.tenant || '');

    chrome.storage.local.get(
      ['saareEvidenceTraces', 'lastDetoxStatus', 'saareL7NodeConfig', 'saareConfig'],
      (res) => {
        const activeCfg = res?.saareL7NodeConfig || res?.saareConfig || {};
        const effectiveTenant = requestedTenant || sanitizeTenant(activeCfg.tenantId || '');
        const allTraces = Array.isArray(res?.saareEvidenceTraces) ? res.saareEvidenceTraces : [];

        const filteredTraces = effectiveTenant
          ? allTraces.filter((item) => {
              const itemTenant = sanitizeTenant(item?.tenant_id || item?.tenant || '');
              return itemTenant === effectiveTenant;
            })
          : allTraces;

        emitToPage(
          'SAARE_EVIDENCE_TRACES_STATE',
          {
            tenantId: effectiveTenant,
            traces: filteredTraces,
            lastDetoxStatus: res?.lastDetoxStatus || null
          },
          origin
        );
      }
    );
  };

  const handleInspectPrompt = async (rawPayload = {}, origin = window.location.origin) => {
    const prompt = String(rawPayload?.prompt ?? rawPayload?.payload ?? '');
    const tenantFromReq = sanitizeTenant(rawPayload?.tenantId || rawPayload?.tenant || '');
    const bgResponse = await sendRuntimeMessage({
      action: 'INSPECT_PROMPT_EX_ANTE',
      payload: prompt,
      prompt,
      tenantId: tenantFromReq,
      attachment_content: rawPayload?.attachment_content || '',
      attachment_name: rawPayload?.attachment_name || '',
      userAction: rawPayload?.userAction || 'CONSOLE_BRIDGE_INSPECTION',
      origin: rawPayload?.origin || window.location.hostname
    });

    const verdict = bgResponse?.verdict || null;
    const tenantFromCfg = sanitizeTenant(
      tenantFromReq || verdict?.tenant_id || verdict?.alarm?.tenant || ''
    );

    if (verdict) {
      const traceRecord = {
        id: verdict.evidence_id || verdict.trace_id || `EV-L7-${Date.now()}`,
        evidence_id: verdict.evidence_id || verdict.trace_id || `EV-L7-${Date.now()}`,
        tenant_id: tenantFromCfg,
        timestamp: new Date().toISOString(),
        decision: verdict.decision || 'ALLOW',
        verdict: verdict.verdict || 'PERMITIDO',
        cat: verdict.category || (verdict.decision === 'DENY' ? 'POLICY_DENY' : 'EX_ANTE_L7'),
        prompt: verdict.sanitizedPrompt || prompt,
        ms3v_hash: verdict.ms3v_hash || verdict.hash || '',
        source: window.location.hostname
      };
      await appendEvidenceTraceToCache(traceRecord, tenantFromCfg);
    }

    emitToPage(
      'SAARE_INSPECT_PROMPT_RESULT',
      {
        tenantId: tenantFromCfg,
        success: Boolean(bgResponse?.success),
        failClosed: Boolean(bgResponse?.failClosed),
        verdict,
        error: bgResponse?.error || ''
      },
      origin
    );
  };

  const handleConsoleMessage = async (data, origin) => {
    if (!data || data.source !== CONSOLE_SOURCE) return;
    const payload = data.payload && typeof data.payload === 'object' ? data.payload : data;

    switch (data.type) {
      case 'SAARE_INJECT_L7_NODE_CONFIG':
      case 'SAARE_LINK_NODE_L7':
      case 'SAARE_NODE_CONFIG_SYNCED':
        await handleInjectNodeConfig(payload, origin);
        break;
      case 'SAARE_GET_NODE_CONFIG':
      case 'GET_NODE_CONFIG':
        await handleGetNodeConfig(payload, origin);
        break;
      case 'SAARE_GET_EVIDENCE_TRACES':
      case 'SAARE_SYNC_EVIDENCE_VAULT':
        await handleGetEvidenceTraces(payload, origin);
        break;
      case 'SAARE_INSPECT_PROMPT_EX_ANTE':
        await handleInspectPrompt(payload, origin);
        break;
      case 'SAARE_RECORD_EVIDENCE_TRACE': {
        const tenantHint = sanitizeTenant(payload?.tenantId || payload?.tenant || '');
        const updatedTraces = await appendEvidenceTraceToCache(payload, tenantHint);
        emitToPage(
          'SAARE_EVIDENCE_TRACES_STATE',
          {
            tenantId: tenantHint,
            traces: updatedTraces
          },
          origin
        );
        break;
      }
      default:
        break;
    }
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (!isTrustedOrigin(event.origin)) return;
    handleConsoleMessage(event.data, event.origin);
  });

  window.addEventListener(PAGE_EVENT_IN, (event) => {
    if (!isTrustedOrigin(window.location.origin)) return;
    handleConsoleMessage(event?.detail, window.location.origin);
  });

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (!isTrustedOrigin(window.location.origin)) return;

      const nextConfigRaw =
        changes.saareL7NodeConfig?.newValue || changes.saareConfig?.newValue || null;
      if (nextConfigRaw) {
        const summary = toPublicNodeSummary(nextConfigRaw);
        emitToPage(
          summary.synced ? 'SAARE_NODE_CONFIG_SYNCED_ACK' : 'SAARE_NODE_CONFIG_STATE',
          {
            tenantId: summary.tenantId,
            config: summary
          },
          window.location.origin
        );
      }

      if (changes.lastDetoxStatus?.newValue) {
        const detox = changes.lastDetoxStatus.newValue;
        const activeTenant = sanitizeTenant(
          changes.saareL7NodeConfig?.newValue?.tenantId ||
            changes.saareConfig?.newValue?.tenantId ||
            ''
        );
        const tenantFromDetox = sanitizeTenant(
          detox?.alarm?.tenant || detox?.tenantId || detox?.tenant_id || ''
        );
        if (activeTenant && tenantFromDetox && activeTenant !== tenantFromDetox) {
          return;
        }
        const effectiveTenant = tenantFromDetox || activeTenant;

        appendEvidenceTraceToCache(
          {
            id: detox.evidence_id || detox.trace_id || `EV-L7-${Date.now()}`,
            evidence_id: detox.evidence_id || detox.trace_id || `EV-L7-${Date.now()}`,
            tenant_id: effectiveTenant,
            timestamp: detox.timestamp || new Date().toISOString(),
            decision: detox.decision || 'ALLOW',
            verdict: detox.verdict || detox.status || 'CLEAN',
            cat: detox.alarm?.triggered ? 'ALARM_ISO42001' : 'DETOX_L7',
            prompt: detox.sanitizedPrompt || '',
            source: detox.targetHost || 'browser-l7'
          },
          effectiveTenant
        ).then((traces) => {
          const scopedTraces = effectiveTenant
            ? traces.filter((t) => sanitizeTenant(t?.tenant_id || '') === effectiveTenant)
            : traces;
          emitToPage(
            'SAARE_EVIDENCE_TRACES_STATE',
            {
              tenantId: effectiveTenant,
              traces: scopedTraces,
              lastDetoxStatus: detox
            },
            window.location.origin
          );
        });
      }
    });
  }

  if (isTrustedOrigin(window.location.origin)) {
    emitToPage('SAARE_BRIDGE_READY', { origin: window.location.origin }, window.location.origin);
  }
})();