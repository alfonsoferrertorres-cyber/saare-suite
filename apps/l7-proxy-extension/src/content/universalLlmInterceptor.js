(() => {
  if (window.__SAARE_UNIVERSAL_LLM_INTERCEPTOR_INSTALLED__) {
    return;
  }
  window.__SAARE_UNIVERSAL_LLM_INTERCEPTOR_INSTALLED__ = true;

  const EXT_SOURCE = 'SAARE_L7_UNIVERSAL_LLM_INTERCEPTOR';
  const DNI_MAP = 'TRWAGMYFPDXBNJZSQVHLCKE';
  const inspectedSignatures = new Map();
  const bypassedBodiesSet = new Set();
  const replayingElements = new WeakSet();

  let activeNodeConfig = {
    tenantId: '',
    gatewayUrl: 'https://api.saare.es/api/v1/chat/completions',
    browserProfile: 'Profile_Default_01',
    clientProfile: 'Audit_Profile_L7',
    apiKey: '',
    userEmail: '',
    sanitizationMode: 'NORMAL',
    failClosed: true
  };

  const normalizeSanitizationMode = (raw = 'NORMAL') => {
    const up = String(raw || 'NORMAL').trim().toUpperCase();
    return ['DEVELOPER', 'DEV', 'EQUIVALENT', 'PSEUDONYMIZE'].includes(up)
      ? 'DEVELOPER'
      : 'NORMAL';
  };

  const sanitizeTenant = (id = '') =>
    String(id || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 32);

  const applyConfigObject = (cfg = {}) => {
    if (!cfg || typeof cfg !== 'object') return;
    const nextMode = normalizeSanitizationMode(
      cfg.sanitizationMode ?? cfg.sanitization_mode ?? activeNodeConfig.sanitizationMode
    );
    activeNodeConfig = {
      ...activeNodeConfig,
      tenantId: sanitizeTenant(cfg.tenantId || activeNodeConfig.tenantId),
      gatewayUrl: String(
        cfg.gateway || cfg.gatewayUrl || cfg.apiUrl || activeNodeConfig.gatewayUrl
      ).trim(),
      browserProfile: String(
        cfg.browserProfile || activeNodeConfig.browserProfile
      ).trim(),
      clientProfile: String(
        cfg.clientProfile || activeNodeConfig.clientProfile
      ).trim(),
      apiKey: cfg.apiKey !== undefined ? String(cfg.apiKey || '').trim() : activeNodeConfig.apiKey,
      userEmail: String(cfg.userEmail || activeNodeConfig.userEmail || '').trim(),
      sanitizationMode: nextMode,
      failClosed:
        cfg.failClosed !== undefined ? Boolean(cfg.failClosed) : activeNodeConfig.failClosed
    };
  };

  const syncConfigFromStorageOrBackground = () =>
    new Promise((resolve) => {
      let pending = 0;
      const done = () => {
        pending -= 1;
        if (pending <= 0) resolve(activeNodeConfig);
      };

      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
          pending += 1;
          chrome.storage.local.get(['saareL7NodeConfig', 'saareConfig'], (res) => {
            try {
              const cfg = { ...(res?.saareConfig || {}), ...(res?.saareL7NodeConfig || {}) };
              applyConfigObject(cfg);
            } catch {}
            done();
          });
        }

        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          pending += 1;
          chrome.runtime.sendMessage({ source: EXT_SOURCE, action: 'GET_NODE_CONFIG' }, (resp) => {
            try {
              if (!chrome.runtime?.lastError && resp?.success && resp.config) {
                applyConfigObject(resp.config);
              }
            } catch {}
            done();
          });
        }
      } catch {
        resolve(activeNodeConfig);
        return;
      }

      if (pending === 0) resolve(activeNodeConfig);
    });

  void syncConfigFromStorageOrBackground();

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(() => {
      void syncConfigFromStorageOrBackground();
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.action === 'NODE_CONFIG_UPDATED' && msg.config) {
        applyConfigObject(msg.config);
      } else if (msg?.action === 'OPEN_MODAL_ALARM' && msg.payload) {
        if (typeof window.SAARE_MODAL_ALARM_VIEW?.open === 'function') {
          void window.SAARE_MODAL_ALARM_VIEW.open(msg.payload);
        }
      }
      return false;
    });
  }

  // Puente seguro desde consola web S.A.A.R.E. hacia la extensión
  window.addEventListener('message', (event) => {
    try {
      if (event.source !== window) return;
      if (event.origin && event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.source !== 'SAARE_CONSOLE_WEB' || data.type !== 'SAARE_INJECT_L7_NODE_CONFIG') {
        return;
      }

      const cfgPayload =
        data.payload && typeof data.payload === 'object' ? data.payload : data;
      const resolvedKey = String(
        cfgPayload.apiKey ?? cfgPayload.licenseKey ?? data.apiKey ?? data.licenseKey ?? ''
      ).trim();
      const resolvedTenant = sanitizeTenant(cfgPayload.tenantId ?? data.tenantId ?? '');
      const resolvedEmail = String(cfgPayload.userEmail ?? data.userEmail ?? '').trim();
      const resolvedGateway = String(
        cfgPayload.gatewayUrl ?? cfgPayload.apiUrl ?? data.gatewayUrl ?? ''
      ).trim();

      applyConfigObject({
        ...cfgPayload,
        tenantId: resolvedTenant,
        apiKey: resolvedKey,
        userEmail: resolvedEmail,
        ...(resolvedGateway ? { gatewayUrl: resolvedGateway } : {})
      });

      if (!chrome?.runtime?.sendMessage) return;

      chrome.runtime.sendMessage(
        {
          source: EXT_SOURCE,
          action: 'SYNC_NODE_CONFIG',
          type: 'SAARE_INJECT_L7_NODE_CONFIG',
          payload: {
            ...cfgPayload,
            tenantId: resolvedTenant,
            apiKey: resolvedKey,
            licenseKey: resolvedKey,
            userEmail: resolvedEmail,
            ...(resolvedGateway ? { gatewayUrl: resolvedGateway, apiUrl: resolvedGateway } : {}),
            synced: true,
            linkedFromConsole: true,
            syncedAt: cfgPayload.syncedAt || new Date().toISOString()
          }
        },
        (resp) => {
          if (chrome.runtime?.lastError) return;
          try {
            window.postMessage(
              {
                source: 'SAARE_L7_EXTENSION',
                type: 'SAARE_INJECT_L7_NODE_CONFIG_ACK',
                tenantId: resolvedTenant,
                synced: Boolean(resp?.success !== false),
                config: resp?.config || {
                  tenantId: resolvedTenant,
                  userEmail: resolvedEmail,
                  synced: true
                }
              },
              window.location.origin
            );
          } catch {}
        }
      );
    } catch {}
  });

  function verifySpanishId(token) {
    const clean = String(token || '').trim().toUpperCase().replace(/[\s-]/g, '');
    const dniMatch = /^(\d{8})([A-Z])$/.exec(clean);
    if (dniMatch) {
      return DNI_MAP[Number.parseInt(dniMatch[1], 10) % 23] === dniMatch[2];
    }
    const nieMatch = /^([XYZ])(\d{7})([A-Z])$/.exec(clean);
    if (nieMatch) {
      const prefix = { X: '0', Y: '1', Z: '2' };
      const full = Number.parseInt(`${prefix[nieMatch[1]]}${nieMatch[2]}`, 10);
      return DNI_MAP[full % 23] === nieMatch[3];
    }
    return false;
  }

  function scanLocalIso(text) {
    const src = String(text || '');
    const findings = [];
    if (!src.trim()) return findings;

    for (const m of src.matchAll(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g)) {
      findings.push({
        type: /^[XYZxyz]/i.test(m[0]) ? 'NIE' : 'DNI',
        value: m[0],
        isoValid: verifySpanishId(m[0]),
        iso42001_control: 'A.6.2.6 / ISO-27701-PII',
        rule: 'DLP_PII_ID_ES'
      });
    }
    for (const m of src.matchAll(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g)) {
      findings.push({
        type: 'IBAN',
        value: m[0],
        isoValid: true,
        iso42001_control: 'A.6.2.6 / ISO-27001-A8.12',
        rule: 'DLP_PII_IBAN'
      });
    }
    for (const m of src.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)) {
      findings.push({
        type: 'EMAIL',
        value: m[0],
        isoValid: true,
        iso42001_control: 'A.6.2.6 / ISO-27701-PII',
        rule: 'DLP_PII_EMAIL'
      });
    }
    for (const m of src.matchAll(/\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g)) {
      findings.push({
        type: 'PHONE_ES',
        value: m[0],
        isoValid: true,
        iso42001_control: 'A.6.2.6 / ISO-27701-PII',
        rule: 'DLP_PII_PHONE_ES'
      });
    }
    for (const m of src.matchAll(/\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{25,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g)) {
      findings.push({
        type: 'SECRET_TOKEN',
        value: m[0],
        isoValid: true,
        iso42001_control: 'A.8.24 / ISO-27001-A8.12',
        rule: 'DLP_SECRET_TOKEN'
      });
    }
    return findings;
  }

  function redactLocalIso(text) {
    return String(text || '')
      .replace(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g, '[ID_SANITIZADO_ISO]')
      .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, '[IBAN_SANITIZADO_ISO]')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL_SANITIZADO_ISO]')
      .replace(/\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, '[TEL_SANITIZADO_ISO]')
      .replace(/\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{25,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '[SECRET_SANITIZADO_ISO]');
  }

  function maskSensitiveText(raw, mode = 'ENCRYPT') {
    let out = String(raw || '');
    const replacer = (match) => {
      if (mode === 'REDACT') return '[SANEADO_RAM]';
      let h = 2166136261;
      for (let i = 0; i < match.length; i += 1) {
        h ^= match.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return `[ENC_${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}]`;
    };
    out = out.replace(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g, replacer);
    out = out.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, replacer);
    out = out.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, replacer);
    out = out.replace(/\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, replacer);
    out = out.replace(/\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{25,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, replacer);
    return out;
  }

  function openSensitiveDecisionModal(originalText, verdict = {}) {
    const localFindings = scanLocalIso(originalText);
    const sanitizedPrompt =
      verdict?.sanitizedPrompt ||
      (localFindings.length > 0 ? redactLocalIso(originalText) : '');

    const modalPayload = {
      decision: verdict?.decision || 'BLOCK',
      verdict: verdict?.verdict || 'DATO_SENSIBLE_DETECTADO',
      severity: localFindings.length > 0 ? 'HIGH' : verdict?.alarm?.severity || 'MEDIUM',
      tenantId: activeNodeConfig.tenantId,
      originalPrompt: originalText,
      sanitizedPrompt,
      message: verdict?.message || verdict?.error || '',
      rulesTriggered: [
        ...(verdict?.alarm?.rulesTriggered || []),
        ...localFindings.map((f) => f.rule)
      ],
      iso42001_controls: [
        ...(verdict?.alarm?.iso42001_controls || []),
        ...localFindings.map((f) => f.iso42001_control)
      ],
      findings: [...(verdict?.alarm?.findings || []), ...localFindings]
    };

    if (typeof window.SAARE_MODAL_ALARM_VIEW?.open === 'function') {
      return window.SAARE_MODAL_ALARM_VIEW.open(modalPayload).then((res) => {
        if (res?.action === 'APPLY_SANITIZED') {
          return { action: 'SANITIZE', text: res.text || sanitizedPrompt || originalText };
        }
        return { action: 'CANCEL', text: originalText };
      });
    }

    return new Promise((resolve) => {
      try {
        const existing = document.getElementById('saare-l7-sensitive-modal');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'saare-l7-sensitive-modal';
        overlay.style.cssText =
          'position:fixed;inset:0;z-index:2147483647;background:rgba(2,6,23,0.78);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif;';

        const card = document.createElement('div');
        card.style.cssText =
          'width:100%;max-width:440px;background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:12px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.6);';

        const title = document.createElement('div');
        title.textContent = 'Dato sensible detectado (S.A.A.R.E. L7)';
        title.style.cssText = 'font-size:14px;font-weight:700;color:#fca5a5;margin-bottom:6px;';

        const desc = document.createElement('div');
        desc.textContent = 'Elige cómo proteger el contenido antes de continuar:';
        desc.style.cssText = 'font-size:12px;color:#cbd5e1;margin-bottom:10px;';

        const preview = document.createElement('pre');
        preview.textContent = String(originalText || '').slice(0, 220);
        preview.style.cssText =
          'margin:0 0 14px 0;padding:10px;border-radius:8px;background:#020617;border:1px solid #1e293b;color:#e2e8f0;font-size:11px;white-space:pre-wrap;word-break:break-word;max-height:110px;overflow:auto;';

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;';

        const cleanup = (choice) => {
          try {
            overlay.remove();
          } catch {}
          resolve(choice);
        };

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.textContent = 'Cancelar envío';
        btnCancel.style.cssText =
          'padding:8px 12px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#f8fafc;font-size:12px;font-weight:600;cursor:pointer;';
        btnCancel.onclick = () => cleanup({ action: 'CANCEL', text: originalText });

        const btnEncrypt = document.createElement('button');
        btnEncrypt.type = 'button';
        btnEncrypt.textContent = 'Seudonimizar';
        btnEncrypt.style.cssText =
          'padding:8px 12px;border-radius:8px;border:1px solid #0284c7;background:#0369a1;color:#ffffff;font-size:12px;font-weight:600;cursor:pointer;';
        btnEncrypt.onclick = () =>
          cleanup({ action: 'ENCRYPT', text: maskSensitiveText(originalText, 'ENCRYPT') });

        const btnSanitize = document.createElement('button');
        btnSanitize.type = 'button';
        btnSanitize.textContent = 'Sanitizar ISO';
        btnSanitize.style.cssText =
          'padding:8px 12px;border-radius:8px;border:1px solid #059669;background:#10b981;color:#052e16;font-size:12px;font-weight:700;cursor:pointer;';
        btnSanitize.onclick = () =>
          cleanup({ action: 'SANITIZE', text: redactLocalIso(originalText) });

        actions.appendChild(btnCancel);
        actions.appendChild(btnEncrypt);
        actions.appendChild(btnSanitize);
        card.appendChild(title);
        card.appendChild(desc);
        card.appendChild(preview);
        card.appendChild(actions);
        overlay.appendChild(card);
        (document.body || document.documentElement).appendChild(overlay);
      } catch {
        resolve({ action: 'SANITIZE', text: redactLocalIso(originalText) });
      }
    });
  }

  const normalizeText = (raw) => String(raw || '').replace(/\r\n/g, '\n');

  const computeSignature = (text) => {
    const trimmed = normalizeText(text).trim();
    return `${trimmed.length}:${trimmed.slice(0, 160)}:${trimmed.slice(-160)}`;
  };

  const rememberBodyBypass = (bodyStr) => {
    if (typeof bodyStr !== 'string' || !bodyStr) return;
    bypassedBodiesSet.add(bodyStr);
    if (bypassedBodiesSet.size > 200) {
      const oldest = bypassedBodiesSet.values().next().value;
      bypassedBodiesSet.delete(oldest);
    }
  };

  const wasRecentlyInspected = (text, windowMs = 1500) => {
    const clean = normalizeText(text).trim();
    if (!clean || clean.length < 2) return true;
    const sig = computeSignature(clean);
    const prev = inspectedSignatures.get(sig);
    return Boolean(prev && Date.now() - prev < windowMs);
  };

  const markInspected = (text) => {
    const clean = normalizeText(text).trim();
    if (!clean || clean.length < 2) return;
    const sig = computeSignature(clean);
    inspectedSignatures.set(sig, Date.now());
    if (inspectedSignatures.size > 200) {
      const oldestKey = inspectedSignatures.keys().next().value;
      inspectedSignatures.delete(oldestKey);
    }
  };

  const triggerAlarmUi = (verdict = {}, originalPrompt = '') => {
    const localFindings = scanLocalIso(originalPrompt);
    const sanitizedPrompt =
      verdict?.sanitizedPrompt ||
      (localFindings.length > 0 ? redactLocalIso(originalPrompt) : '');

    const nextVerdict = {
      ...verdict,
      sanitizedPrompt,
      alarm: {
        ...(verdict?.alarm || {}),
        triggered: Boolean(verdict?.alarm?.triggered) || localFindings.length > 0,
        severity:
          localFindings.length > 0 ? 'HIGH' : verdict?.alarm?.severity || 'MEDIUM',
        iso42001_controls: Array.from(
          new Set([
            ...(verdict?.alarm?.iso42001_controls || []),
            ...localFindings.map((f) => f.iso42001_control)
          ])
        ),
        findings: [...(verdict?.alarm?.findings || []), ...localFindings]
      }
    };

    const payload = {
      decision: nextVerdict.decision || 'BLOCK',
      verdict: nextVerdict.verdict || 'BLOQUEO_EX_ANTE',
      severity: nextVerdict.alarm.severity,
      tenantId: activeNodeConfig.tenantId,
      originalPrompt,
      sanitizedPrompt,
      message: nextVerdict.message || nextVerdict.error || '',
      rulesTriggered: nextVerdict.alarm.rulesTriggered || [],
      iso42001_controls: nextVerdict.alarm.iso42001_controls || [],
      findings: nextVerdict.alarm.findings || []
    };

    if (typeof window.SAARE_MODAL_ALARM_VIEW?.open === 'function') {
      try {
        void window.SAARE_MODAL_ALARM_VIEW.open(payload);
        return;
      } catch {}
    }

    if (typeof window.SAARE_L7_ALARM?.show === 'function') {
      try {
        window.SAARE_L7_ALARM.show(nextVerdict, {
          originalPrompt,
          tenantId: activeNodeConfig.tenantId
        });
      } catch {}
    }
  };

  const readElementValue = (el) => {
    if (!el) return '';
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return typeof el.value === 'string' ? el.value : '';
    }
    if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true') {
      return el.innerText || el.textContent || '';
    }
    return '';
  };

  const writeElementValue = (el, newValue) => {
    if (!el) return false;
    const cleanValue = String(newValue ?? '');
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto =
        el.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(el, cleanValue);
      } else {
        el.value = cleanValue;
      }
      el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true') {
      el.focus();
      const lines = cleanValue.split('\n');
      el.textContent = '';
      lines.forEach((line, idx) => {
        if (idx > 0) {
          el.appendChild(document.createElement('br'));
        }
        el.appendChild(document.createTextNode(line));
      });
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          data: cleanValue,
          inputType: 'insertReplacementText'
        })
      );
      return true;
    }
    return false;
  };

  const collectEditablesDeep = (rootNode, out = []) => {
    if (!rootNode) return out;
    const nodes = rootNode.querySelectorAll
      ? rootNode.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]')
      : [];
    for (const el of nodes) out.push(el);
    const all = rootNode.querySelectorAll ? rootNode.querySelectorAll('*') : [];
    for (const host of all) {
      if (host && host.shadowRoot) collectEditablesDeep(host.shadowRoot, out);
    }
    return out;
  };

  const findPromptEditor = (target = null) => {
    const pathNodes = typeof target?.composedPath === 'function' ? target.composedPath() : [];
    const seed =
      pathNodes.find(
        (n) =>
          n &&
          (n.tagName === 'TEXTAREA' ||
            n.tagName === 'INPUT' ||
            n.isContentEditable ||
            n.getAttribute?.('contenteditable') === 'true')
      ) || target;

    if (
      seed &&
      (seed.tagName === 'TEXTAREA' ||
        seed.tagName === 'INPUT' ||
        seed.isContentEditable ||
        seed.getAttribute?.('contenteditable') === 'true')
    ) {
      return seed;
    }

    const container = seed?.closest?.(
      'form, [role="form"], main, [data-testid*="composer" i], [data-testid*="prompt" i], [class*="composer" i], [class*="prompt" i], [class*="input" i]'
    );
    if (container) {
      const candidates = container.querySelectorAll(
        'textarea, input[type="text"], [contenteditable="true"]'
      );
      for (let i = candidates.length - 1; i >= 0; i -= 1) {
        if (readElementValue(candidates[i]).trim()) return candidates[i];
      }
    }

    if (
      document.activeElement &&
      (document.activeElement.tagName === 'TEXTAREA' ||
        document.activeElement.tagName === 'INPUT' ||
        document.activeElement.isContentEditable ||
        document.activeElement.getAttribute?.('contenteditable') === 'true')
    ) {
      return document.activeElement;
    }

    const allEditables = collectEditablesDeep(document);
    for (let i = allEditables.length - 1; i >= 0; i -= 1) {
      if (readElementValue(allEditables[i]).trim()) return allEditables[i];
    }
    return allEditables[allEditables.length - 1] || null;
  };

  const findSendButtonDeep = (event) => {
    const selectors =
      'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]';
    const direct = event.target?.closest?.(selectors);
    if (direct) return direct;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    for (const node of path) {
      if (node && typeof node.matches === 'function' && node.matches(selectors)) return node;
      if (node && typeof node.closest === 'function') {
        const found = node.closest(selectors);
        if (found) return found;
      }
    }
    return null;
  };

  const sendInspectionAttempt = (clean, userAction, originalText) =>
    new Promise((resolve) => {
      try {
        const failClosed = activeNodeConfig.failClosed !== false;
        if (!chrome?.runtime?.sendMessage) {
          resolve({
            __transportError: true,
            decision: failClosed ? 'DENY' : 'ALLOW',
            verdict: failClosed ? 'FAIL_CLOSED_BLOCKED' : 'FAIL_OPEN_ALLOWED',
            sanitizedPrompt: originalText,
            alarm: {
              triggered: failClosed,
              severity: failClosed ? 'HIGH' : 'INFO',
              iso42001_controls: failClosed ? ['A.6.2.6', 'A.9.4'] : [],
              rulesTriggered: failClosed ? ['AIMS_FAIL_CLOSED_TRIGGERED'] : []
            },
            error: 'chrome.runtime.sendMessage no disponible'
          });
          return;
        }

        const mode = normalizeSanitizationMode(activeNodeConfig.sanitizationMode);
        chrome.runtime.sendMessage(
          {
            source: EXT_SOURCE,
            action: 'INSPECT_PROMPT_EX_ANTE',
            payload: clean,
            prompt: clean,
            userAction,
            tenantId: activeNodeConfig.tenantId,
            gatewayUrl: activeNodeConfig.gatewayUrl,
            apiKey: activeNodeConfig.apiKey,
            userEmail: activeNodeConfig.userEmail,
            sanitizationMode: mode,
            sanitization_mode: mode,
            failClosed,
            origin: window.location.hostname
          },
          (response) => {
            if (chrome.runtime?.lastError || !response || !response.success) {
              const resolvedFailClosed =
                response?.failClosed !== undefined ? Boolean(response.failClosed) : failClosed;
              resolve({
                __transportError: true,
                decision: resolvedFailClosed ? 'DENY' : 'ALLOW',
                verdict: resolvedFailClosed ? 'FAIL_CLOSED_BLOCKED' : 'FAIL_OPEN_ALLOWED',
                sanitizedPrompt: originalText,
                alarm: {
                  triggered: resolvedFailClosed,
                  severity: resolvedFailClosed ? 'HIGH' : 'INFO',
                  iso42001_controls: resolvedFailClosed ? ['A.6.2.6', 'A.9.4'] : [],
                  rulesTriggered: resolvedFailClosed ? ['AIMS_FAIL_CLOSED_TRIGGERED'] : []
                },
                error:
                  chrome.runtime?.lastError?.message ||
                  response?.error ||
                  'Sin respuesta del nodo L7'
              });
              return;
            }
            resolve(response.verdict || { decision: 'ALLOW', sanitizedPrompt: originalText });
          }
        );
      } catch (err) {
        const failClosed = activeNodeConfig.failClosed !== false;
        resolve({
          __transportError: true,
          decision: failClosed ? 'DENY' : 'ALLOW',
          verdict: failClosed ? 'FAIL_CLOSED_BLOCKED' : 'FAIL_OPEN_ALLOWED',
          sanitizedPrompt: originalText,
          error: err?.message || 'Error al contactar con el nodo L7'
        });
      }
    });

  const inspectExAnte = async (text, userAction) => {
    const clean = normalizeText(text).trim();
    if (!clean || clean.length < 2) {
      return { decision: 'ALLOW', sanitizedPrompt: text };
    }

    let verdict = await sendInspectionAttempt(clean, userAction, text);
    if (verdict?.__transportError) {
      await syncConfigFromStorageOrBackground();
      verdict = await sendInspectionAttempt(clean, userAction, text);
    }

    if (verdict && typeof verdict === 'object' && '__transportError' in verdict) {
      const { __transportError, ...cleanVerdict } = verdict;
      return cleanVerdict;
    }
    return verdict;
  };

  const replaySubmission = (editor, sendBtn, userAction) => {
    if (userAction === 'LLM_FORM_SUBMIT') {
      const form = editor?.closest?.('form') || sendBtn?.closest?.('form');
      if (form) {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
          return;
        }
        if (typeof form.submit === 'function') {
          form.submit();
          return;
        }
      }
    }
    if (sendBtn && typeof sendBtn.click === 'function') {
      sendBtn.click();
      return;
    }
    const form = editor?.closest?.('form');
    if (form && typeof form.requestSubmit === 'function') {
      form.requestSubmit();
      return;
    }
    if (editor) {
      editor.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true
        })
      );
    }
  };

  const handleUiSendInterception = async (event, userAction, sendBtn = null) => {
    const editor = findPromptEditor(event.target);
    if (editor && replayingElements.has(editor)) return;

    const rawPrompt =
      (editor ? readElementValue(editor) : '') ||
      readElementValue(document.activeElement) ||
      '';

    if (!rawPrompt.trim() || rawPrompt.trim().length < 2) return;
    if (wasRecentlyInspected(rawPrompt)) return;

    const localFindings = scanLocalIso(rawPrompt);

    event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }
    event.stopPropagation();
    markInspected(rawPrompt);

    const verdict = await inspectExAnte(rawPrompt, userAction);
    let decision = String(verdict?.decision || 'ALLOW').toUpperCase();
    let sanitized =
      typeof verdict?.sanitizedPrompt === 'string' && verdict.sanitizedPrompt.trim()
        ? verdict.sanitizedPrompt
        : localFindings.length > 0
          ? redactLocalIso(rawPrompt)
          : rawPrompt;

    const hasSensitive =
      localFindings.length > 0 ||
      Boolean(verdict?.alarm?.triggered) ||
      decision === 'DENY' ||
      decision === 'BLOCK' ||
      sanitized !== rawPrompt;

    if (hasSensitive) {
      if (decision === 'DENY' || decision === 'BLOCK') {
        triggerAlarmUi(verdict, rawPrompt);
        return;
      }
      const chosen = await openSensitiveDecisionModal(rawPrompt, verdict);
      if (chosen.action === 'CANCEL') {
        return;
      }
      sanitized = chosen.text;
      decision = 'ALLOW';
    }

    if (editor && sanitized !== rawPrompt) {
      writeElementValue(editor, sanitized);
    }

    if (editor) {
      replayingElements.add(editor);
      setTimeout(() => replayingElements.delete(editor), 500);
    }
    markInspected(sanitized);
    replaySubmission(editor, sendBtn, userAction);
  };

  window.addEventListener(
    'keydown',
    (event) => {
      if (
        event.key !== 'Enter' ||
        event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        return;
      }
      void handleUiSendInterception(event, 'LLM_KEY_ENTER', null);
    },
    true
  );

  window.addEventListener(
    'submit',
    (event) => {
      void handleUiSendInterception(event, 'LLM_FORM_SUBMIT', null);
    },
    true
  );

  window.addEventListener(
    'click',
    (event) => {
      const sendBtn = findSendButtonDeep(event);
      if (!sendBtn) return;
      void handleUiSendInterception(event, 'LLM_SEND_CLICK', sendBtn);
    },
    true
  );

  document.addEventListener(
    'change',
    async (e) => {
      const input = e?.target;
      if (!input || input.type !== 'file' || !input.files?.length) return;
      const file = input.files[0];
      if (!file || file.size > 512000) return;
      if (!/\.(txt|csv|json|md|log|xml|yaml|yml)$/i.test(file.name || '')) return;

      try {
        const content = await file.text();
        const findings = scanLocalIso(content);
        if (findings.length > 0) {
          e.preventDefault();
          if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
          }
          e.stopPropagation();

          const verdict = {
            decision: 'BLOCK',
            verdict: 'ARCHIVO_SENSIBLE',
            sanitizedPrompt: redactLocalIso(content),
            alarm: {
              triggered: true,
              severity: 'HIGH',
              findings,
              iso42001_controls: findings.map((f) => f.iso42001_control)
            }
          };

          const chosen = await openSensitiveDecisionModal(content, verdict);
          if (chosen.action === 'CANCEL') {
            input.value = '';
            return;
          }
          const editor = findPromptEditor(input);
          if (editor && chosen.text) {
            writeElementValue(editor, chosen.text);
          }
        }
      } catch {}
    },
    true
  );

  const extractAndReplacePromptInJson = (obj, replacerFn, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 6) return { changed: false, original: '' };
    const directKeys = ['prompt', 'input', 'query', 'text', 'message', 'content'];
    for (const key of directKeys) {
      if (typeof obj[key] === 'string' && obj[key].trim().length >= 2) {
        const original = obj[key];
        const next = replacerFn(original);
        if (next !== null && next !== original) {
          obj[key] = next;
          return { changed: true, original };
        }
        return { changed: false, original };
      }
    }
    if (Array.isArray(obj.messages) && obj.messages.length > 0) {
      const lastMsg = obj.messages[obj.messages.length - 1];
      if (typeof lastMsg?.content === 'string' && lastMsg.content.trim().length >= 2) {
        const original = lastMsg.content;
        const next = replacerFn(original);
        if (next !== null && next !== original) {
          lastMsg.content = next;
          return { changed: true, original };
        }
        return { changed: false, original };
      }
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        const res = extractAndReplacePromptInJson(val, replacerFn, depth + 1);
        if (res.original) return res;
      }
    }
    return { changed: false, original: '' };
  };

  const applyNodeHeadersToInit = (init = {}) => {
    const mergedHeaders = new Headers(init.headers || {});
    if (activeNodeConfig.tenantId && !mergedHeaders.has('x-saare-tenant')) {
      mergedHeaders.set('x-saare-tenant', activeNodeConfig.tenantId);
    }
    if (activeNodeConfig.browserProfile && !mergedHeaders.has('x-saare-browser-profile')) {
      mergedHeaders.set('x-saare-browser-profile', activeNodeConfig.browserProfile);
    }
    if (activeNodeConfig.clientProfile && !mergedHeaders.has('x-saare-client-profile')) {
      mergedHeaders.set('x-saare-client-profile', activeNodeConfig.clientProfile);
    }
    const activeMode = normalizeSanitizationMode(activeNodeConfig.sanitizationMode);
    if (!mergedHeaders.has('x-saare-sanitization-mode')) {
      mergedHeaders.set('x-saare-sanitization-mode', activeMode);
    }
    if (activeNodeConfig.apiKey && !mergedHeaders.has('Authorization')) {
      mergedHeaders.set('Authorization', `Bearer ${activeNodeConfig.apiKey}`);
    }
    return { ...init, headers: mergedHeaders };
  };

  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = async (...args) => {
      try {
        const [input, init] = args;
        const urlStr = typeof input === 'string' ? input : input?.url || '';
        const isSaareTarget =
          urlStr.includes('api.saare.es') ||
          (activeNodeConfig.gatewayUrl && urlStr.startsWith(activeNodeConfig.gatewayUrl));

        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr && bodyStr.length < 262144 && !bypassedBodiesSet.has(bodyStr)) {
          const parsed = JSON.parse(bodyStr);
          let foundPrompt = '';
          extractAndReplacePromptInJson(parsed, (p) => {
            foundPrompt = p;
            return p;
          });

          if (foundPrompt && !wasRecentlyInspected(foundPrompt, 600)) {
            markInspected(foundPrompt);
            const verdict = await inspectExAnte(foundPrompt, 'LLM_FETCH_JSON');
            const decision = String(verdict?.decision || 'ALLOW').toUpperCase();
            if (
              Boolean(verdict?.alarm?.triggered) ||
              decision === 'DENY' ||
              decision === 'BLOCK' ||
              (typeof verdict?.sanitizedPrompt === 'string' &&
                verdict.sanitizedPrompt !== foundPrompt)
            ) {
              triggerAlarmUi(verdict, foundPrompt);
            }
            if (decision === 'DENY' || decision === 'BLOCK') {
              return new Response(
                JSON.stringify({ error: 'Blocked by S.A.A.R.E. L7 ex-ante policy', verdict }),
                { status