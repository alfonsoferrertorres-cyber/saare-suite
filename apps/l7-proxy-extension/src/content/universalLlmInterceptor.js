const SAARE_U_DNI_MAP = "TRWAGMYFPDXBNJZSQVHLCKE";
function saareVerifySpanishIdU(token) {
  const clean = String(token || "").trim().toUpperCase().replace(/[\s-]/g, "");
  const dniMatch = /^(\d{8})([A-Z])$/.exec(clean);
  if (dniMatch) {
    return SAARE_U_DNI_MAP[Number.parseInt(dniMatch[1], 10) % 23] === dniMatch[2];
  }
  const nieMatch = /^([XYZ])(\d{7})([A-Z])$/.exec(clean);
  if (nieMatch) {
    const mapPrefix = { X: "0", Y: "1", Z: "2" };
    const full = Number.parseInt(`${mapPrefix[nieMatch[1]]}${nieMatch[2]}`, 10);
    return SAARE_U_DNI_MAP[full % 23] === nieMatch[3];
  }
  return false;
}
function saareLocalIsoScanU(text) {
  const src = String(text || "");
  const findings = [];
  for (const m of src.matchAll(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g)) {
    findings.push({
      type: /^[XYZxyz]/i.test(m[0]) ? "NIE" : "DNI",
      value: m[0],
      isoValid: saareVerifySpanishIdU(m[0]),
      iso42001_control: "A.6.2.6 / ISO-27701-PII",
      rule: "DLP_PII_ID_ES"
    });
  }
  for (const m of src.matchAll(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g)) {
    findings.push({
      type: "IBAN",
      value: m[0],
      isoValid: true,
      iso42001_control: "A.6.2.6 / ISO-27001-A8.12",
      rule: "DLP_PII_IBAN"
    });
  }
  return findings;
}
function saareLocalIsoRedactU(text) {
  return String(text || "")
    .replace(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g, "[ID_SANITIZADO_ISO]")
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, "[IBAN_SANITIZADO_ISO]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL_SANITIZADO_ISO]")
    .replace(/\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, "[TEL_SANITIZADO_ISO]");
}
function saareCollectEditablesDeepU(rootNode, out = []) {
  if (!rootNode) return out;
  const nodes = rootNode.querySelectorAll ? rootNode.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]') : [];
  for (const el of nodes) out.push(el);
  const all = rootNode.querySelectorAll ? rootNode.querySelectorAll('*') : [];
  for (const host of all) {
    if (host && host.shadowRoot) saareCollectEditablesDeepU(host.shadowRoot, out);
  }
  return out;
}
function saareFindSendButtonDeepU(event) {
  const selectors = 'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]';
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
}
(() => {
  if (window.__SAARE_UNIVERSAL_LLM_INTERCEPTOR_INSTALLED__) {
    return;
  }
  window.__SAARE_UNIVERSAL_LLM_INTERCEPTOR_INSTALLED__ = true;

  const EXT_SOURCE = 'SAARE_L7_UNIVERSAL_LLM_INTERCEPTOR';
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
    return up === 'DEVELOPER' || up === 'DEV' || up === 'EQUIVALENT' || up === 'PSEUDONYMIZE'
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
          chrome.runtime.sendMessage({ action: 'GET_NODE_CONFIG' }, (resp) => {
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
      }
      return false;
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
    const localFindings = saareLocalIsoScanU(originalPrompt);
    verdict = {
      ...verdict,
      sanitizedPrompt: verdict?.sanitizedPrompt || (localFindings.length ? saareLocalIsoRedactU(originalPrompt) : ''),
      alarm: {
        ...(verdict?.alarm || {}),
        triggered: Boolean(verdict?.alarm?.triggered) || localFindings.length > 0,
        severity: localFindings.length > 0 ? 'HIGH' : (verdict?.alarm?.severity || 'MEDIUM'),
        iso42001_controls: Array.from(new Set([
          ...((verdict?.alarm?.iso42001_controls) || []),
          ...localFindings.map((f) => f.iso42001_control)
        ])),
        findings: [
          ...((verdict?.alarm?.findings) || []),
          ...localFindings
        ]
      }
    };
    if (typeof window.SAARE_L7_ALARM?.show === 'function') {
      try {
        window.SAARE_L7_ALARM.show(verdict, {
          originalPrompt,
          tenantId: activeNodeConfig.tenantId
        });
      } catch {
        // No romper el flujo si falla el overlay
      }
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

  const findPromptEditor = (target) => {
    if (!target) return null;
    if (
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'INPUT' ||
      target.isContentEditable ||
      target.getAttribute?.('contenteditable') === 'true'
    ) {
      return target;
    }
    const container = target.closest?.(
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
        document.activeElement.isContentEditable ||
        document.activeElement.getAttribute?.('contenteditable') === 'true')
    ) {
      return document.activeElement;
    }
    const allEditables = saareCollectEditablesDeepU(document);
    for (let i = allEditables.length - 1; i >= 0; i -= 1) {
      if (readElementValue(allEditables[i]).trim()) return allEditables[i];
    }
    return null;
  };

  const sendInspectionAttempt = (clean, userAction, originalText) =>
    new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          const failClosed = activeNodeConfig.failClosed !== false;
          resolve({
            __transportError: true,
            decision: failClosed ? 'DENY' : 'ALLOW',
            verdict: failClosed ? 'FAIL_CLOSED_BLOCKED' : 'FAIL_OPEN_ALLOWED',
            sanitizedPrompt: originalText,
            alarm: {
              triggered: failClosed,
              severity: failClosed ? 'HIGH' : 'INFO',
              iso42001_controls: failClosed ? ['A.6.2', 'A.9.4'] : [],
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
            failClosed: activeNodeConfig.failClosed,
            origin: window.location.hostname
          },
          (response) => {
            if (chrome.runtime?.lastError || !response || !response.success) {
              const failClosed =
                response?.failClosed !== undefined
                  ? Boolean(response.failClosed)
                  : activeNodeConfig.failClosed !== false;
              resolve({
                __transportError: true,
                decision: failClosed ? 'DENY' : 'ALLOW',
                verdict: failClosed ? 'FAIL_CLOSED_BLOCKED' : 'FAIL_OPEN_ALLOWED',
                sanitizedPrompt: originalText,
                alarm: {
                  triggered: failClosed,
                  severity: failClosed ? 'HIGH' : 'INFO',
                  iso42001_controls: failClosed ? ['A.6.2', 'A.9.4'] : [],
                  rulesTriggered: failClosed ? ['AIMS_FAIL_CLOSED_TRIGGERED'] : []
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
      } catch {
        const failClosed = activeNodeConfig.failClosed !== false;
        resolve({
          __transportError: true,
          decision: failClosed ? 'DENY' : 'ALLOW',
          verdict: failClosed ? 'FAIL_CLOSED_BLOCKED' : 'FAIL_OPEN_ALLOWED',
          sanitizedPrompt: originalText,
          alarm: {
            triggered: failClosed,
            severity: failClosed ? 'HIGH' : 'INFO',
            iso42001_controls: failClosed ? ['A.6.2', 'A.9.4'] : [],
            rulesTriggered: failClosed ? ['AIMS_FAIL_CLOSED_TRIGGERED'] : []
          }
        });
      }
    });

  // Doble check: si la primera llamada falla por suspensión del worker o red transitoria, rehidrata config y reintenta una vez más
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

  const handleUiSendInterception = async (event, userAction) => {
    const editor = findPromptEditor(event.target);
    if (editor && replayingElements.has(editor)) return;

    const activeEl = document.activeElement;
    const rawPrompt =
      (editor ? readElementValue(editor) : '') ||
      readElementValue(activeEl) ||
      saareCollectEditablesDeepU(document).map((el) => readElementValue(el)).find((t) => saareLocalIsoScanU(t).length > 0) ||
      '';
    const localFindings = saareLocalIsoScanU(rawPrompt);
    if (localFindings.length > 0) {
      event.preventDefault();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      event.stopPropagation();
      try {
        window.SAARE_L7_ALARM?.show?.({
          decision: 'BLOCK',
          verdict: 'RECHAZADO',
          alarm: {
            triggered: true,
            severity: 'HIGH',
            findings: localFindings,
            iso42001_controls: localFindings.map((f) => f.iso42001_control)
          },
          sanitizedPrompt: saareLocalIsoRedactU(rawPrompt)
        }, { originalPrompt: rawPrompt, tenantId: activeNodeConfig.tenantId });
      } catch {}
      return;
    }

    if (!editor) return;
    if (!rawPrompt.trim() || rawPrompt.trim().length < 2) return;
    if (wasRecentlyInspected(rawPrompt)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    markInspected(rawPrompt);

    const verdict = await inspectExAnte(rawPrompt, userAction);
    const decision = String(verdict?.decision || 'ALLOW').toUpperCase();
    const sanitized =
      typeof verdict?.sanitizedPrompt === 'string' && verdict.sanitizedPrompt.trim()
        ? verdict.sanitizedPrompt
        : rawPrompt;

    if (
      Boolean(verdict?.alarm?.triggered) ||
      decision === 'DENY' ||
      decision === 'BLOCK' ||
      sanitized !== rawPrompt
    ) {
      triggerAlarmUi(verdict, rawPrompt);
    }

    if (decision === 'DENY' || decision === 'BLOCK' || decision === 'CANCEL') {
      return;
    }

    if (sanitized !== rawPrompt) {
      writeElementValue(editor, sanitized);
    }

    replayingElements.add(editor);
    markInspected(sanitized);
    setTimeout(() => replayingElements.delete(editor), 450);

    if (userAction === 'LLM_KEY_ENTER') {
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
    } else if (userAction === 'LLM_FORM_SUBMIT') {
      const form = editor.closest?.('form');
      if (form) {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        } else if (typeof form.submit === 'function') {
          form.submit();
        }
      }
    } else if (userAction === 'LLM_SEND_CLICK') {
      const sendBtn = event.target?.closest?.(
        'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]'
      );
      if (sendBtn && typeof sendBtn.click === 'function') {
        sendBtn.click();
      }
    }
  };

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      void handleUiSendInterception(event, 'LLM_KEY_ENTER');
    },
    true
  );

  window.addEventListener(
    'submit',
    (event) => {
      void handleUiSendInterception(event, 'LLM_FORM_SUBMIT');
    },
    true
  );

  window.addEventListener(
    'click',
    (event) => {
      const sendBtn = saareFindSendButtonDeepU(event);
      if (!sendBtn) return;
      void handleUiSendInterception(event, 'LLM_SEND_CLICK');
    },
    true
  );
  window.addEventListener(
    'pointerdown',
    (event) => {
      const sendBtn = saareFindSendButtonDeepU(event);
      if (!sendBtn) return;
      void handleUiSendInterception(event, 'LLM_SEND_POINTERDOWN');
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
                { status: 403, headers: { 'Content-Type': 'application/json' } }
              );
            }
            if (
              typeof verdict?.sanitizedPrompt === 'string' &&
              verdict.sanitizedPrompt !== foundPrompt
            ) {
              extractAndReplacePromptInJson(parsed, () => verdict.sanitizedPrompt);
              const nextBody = JSON.stringify(parsed);
              rememberBodyBypass(bodyStr);
              rememberBodyBypass(nextBody);
              markInspected(verdict.sanitizedPrompt);
              const nextInit = applyNodeHeadersToInit({ ...(init || {}), body: nextBody });
              return nativeFetch(input, nextInit);
            }
            rememberBodyBypass(bodyStr);
          }
        }

        if (isSaareTarget && init) {
          return nativeFetch(input, applyNodeHeadersToInit(init));
        }
      } catch {
        // Cuerpos no JSON pasan al flujo nativo
      }
      return nativeFetch(...args);
    };
  }
})();

