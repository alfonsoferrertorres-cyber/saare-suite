(() => {
  if (window.__SAARE_L7_CONTENT_SCRIPT_INSTALLED__) {
    return;
  }
  window.__SAARE_L7_CONTENT_SCRIPT_INSTALLED__ = true;

  const EXT_SOURCE = 'SAARE_L7_AGNOSTIC_INTERCEPTOR';
  window.addEventListener('message', (event) => {
    try {
      if (event.source !== window) return;
      if (event.origin && event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.source !== 'SAARE_CONSOLE_WEB' || data.type !== 'SAARE_INJECT_L7_NODE_CONFIG') return;

      const cfgPayload = data.payload && typeof data.payload === 'object' ? data.payload : data;
      const resolvedKey = String(cfgPayload.apiKey ?? cfgPayload.licenseKey ?? data.apiKey ?? data.licenseKey ?? '').trim();
      const resolvedTenant = String(cfgPayload.tenantId ?? data.tenantId ?? '').trim();
      const resolvedEmail = String(cfgPayload.userEmail ?? data.userEmail ?? '').trim();
      const resolvedGateway = String(cfgPayload.gatewayUrl ?? cfgPayload.apiUrl ?? data.gatewayUrl ?? '').trim();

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

  const inspectedSignatures = new Map();
  const bypassedBodiesSet = new Set();
  const replayingElements = new WeakSet();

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

  const triggerAlarmUi = (verdict, originalPrompt = '') => {
    if (typeof window.SAARE_L7_ALARM?.show === 'function') {
      try {
        window.SAARE_L7_ALARM.show(verdict, { originalPrompt });
      } catch {
        // Ignorar errores visuales sin interrumpir el flujo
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
      'form, [role="form"], main, [data-testid*="composer" i], [class*="composer" i], [class*="input" i]'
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
    const allEditables = document.querySelectorAll('textarea, [contenteditable="true"]');
    for (let i = allEditables.length - 1; i >= 0; i -= 1) {
      if (readElementValue(allEditables[i]).trim()) return allEditables[i];
    }
    return null;
  };

  const wakeServiceWorkerConfig = () =>
    new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          resolve(false);
          return;
        }
        chrome.runtime.sendMessage(
          { source: EXT_SOURCE, action: 'GET_NODE_CONFIG' },
          (res) => {
            if (chrome.runtime?.lastError) {
              resolve(false);
              return;
            }
            resolve(Boolean(res?.success));
          }
        );
      } catch {
        resolve(false);
      }
    });

  const sendInspectionAttempt = (clean, userAction, originalText) =>
    new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          resolve({
            __transportError: true,
            decision: 'DENY',
            verdict: 'FAIL_CLOSED_BLOCKED',
            sanitizedPrompt: originalText,
            error: 'chrome.runtime.sendMessage no disponible'
          });
          return;
        }
        chrome.runtime.sendMessage(
          {
            source: EXT_SOURCE,
            action: 'INSPECT_PROMPT_EX_ANTE',
            payload: clean,
            prompt: clean,
            userAction,
            origin: window.location.hostname
          },
          (response) => {
            if (chrome.runtime?.lastError || !response || !response.success) {
              const failClosed = response?.failClosed !== false;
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
                error: chrome.runtime?.lastError?.message || response?.error || 'Sin respuesta del nodo L7'
              });
              return;
            }
            resolve(response.verdict || { decision: 'ALLOW', sanitizedPrompt: originalText });
          }
        );
      } catch (err) {
        resolve({
          __transportError: true,
          decision: 'DENY',
          verdict: 'FAIL_CLOSED_BLOCKED',
          sanitizedPrompt: originalText,
          error: err?.message || 'Excepción al contactar con el nodo L7'
        });
      }
    });

  const isSimpleTestMessage = (raw) => {
    const t = normalizeText(raw).trim().toLowerCase();
    if (!t || t.length < 2) return true;
    const greetings = new Set(['hola','hola!','hola.','buenas','test','prueba','ok','vale','hey','hi','hello','ping','me recibes','me recibir']);
    if (greetings.has(t)) return true;
    if (t.length <= 12 && /^[a-záéíóúüñ0-9\s!?.,-]+$/i.test(t) && !/\b\d{6,}\b/.test(t)) return true;
    return false;
  };

  const inspectExAnte = async (text, userAction) => {
    const clean = normalizeText(text).trim();
    if (!clean || clean.length < 2 || isSimpleTestMessage(clean)) {
      return { decision: 'ALLOW', sanitizedPrompt: text };
    }

    let verdict = await sendInspectionAttempt(clean, userAction, text);
    if (verdict?.__transportError) {
      await wakeServiceWorkerConfig();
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
    if (!editor || replayingElements.has(editor)) return;

    const rawPrompt = readElementValue(editor);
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
      console.warn('[S.A.A.R.E. L7] Envío bloqueado ex-ante:', verdict?.verdict || decision);
      return;
    }

    if (sanitized !== rawPrompt) {
      writeElementValue(editor, sanitized);
    }

    replayingElements.add(editor);
    markInspected(sanitized);
    setTimeout(() => replayingElements.delete(editor), 450);

    if (userAction === 'AGNOSTIC_KEY_ENTER') {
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
    } else if (userAction === 'AGNOSTIC_FORM_SUBMIT') {
      const form = editor.closest?.('form');
      if (form) {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        } else if (typeof form.submit === 'function') {
          form.submit();
        }
      }
    } else if (userAction === 'AGNOSTIC_SEND_CLICK') {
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
      void handleUiSendInterception(event, 'AGNOSTIC_KEY_ENTER');
    },
    true
  );

  window.addEventListener(
    'submit',
    (event) => {
      void handleUiSendInterception(event, 'AGNOSTIC_FORM_SUBMIT');
    },
    true
  );

  window.addEventListener(
    'click',
    (event) => {
      const sendBtn = event.target?.closest?.(
        'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]'
      );
      if (!sendBtn) return;
      void handleUiSendInterception(event, 'AGNOSTIC_SEND_CLICK');
    },
    true
  );

  const extractAndReplacePromptInJson = (obj, replacerFn, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 5) return { changed: false, original: '' };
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

  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = async (...args) => {
      try {
        const [input, init] = args;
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
            const verdict = await inspectExAnte(foundPrompt, 'AGNOSTIC_FETCH_JSON');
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
              rememberBodyBypass(nextBody);
              markInspected(verdict.sanitizedPrompt);
              const nextInit = { ...(init || {}), body: nextBody };
              return nativeFetch(input, nextInit);
            }
          }
        }
      } catch {
        // Cuerpos no JSON o errores de parseo pasan al flujo nativo
      }
      return nativeFetch(...args);
    };
  }

  const nativeXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function patchedSend(body) {
    try {
      if (
        typeof body === 'string' &&
        body.length > 0 &&
        body.length < 262144 &&
        !bypassedBodiesSet.has(body)
      ) {
        const parsed = JSON.parse(body);
        let foundPrompt = '';
        extractAndReplacePromptInJson(parsed, (p) => {
          foundPrompt = p;
          return p;
        });
        if (foundPrompt && !wasRecentlyInspected(foundPrompt, 600)) {
          markInspected(foundPrompt);
          void inspectExAnte(foundPrompt, 'AGNOSTIC_XHR_JSON').then((verdict) => {
            const decision = String(verdict?.decision || 'ALLOW').toUpperCase();
            if (
              Boolean(verdict?.alarm?.triggered) ||
              decision === 'DENY' ||
              decision === 'BLOCK'
            ) {
              triggerAlarmUi(verdict, foundPrompt);
            }
          });
        }
      }
    } catch {
      // Ignorar cuerpos no JSON
    }
    return nativeXhrSend.apply(this, arguments);
  };
})();
