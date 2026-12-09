(() => {
  const EXT_SOURCE = 'SAARE_L7_AGNOSTIC_INTERCEPTOR';
  const inspectedSignatures = new Map();
  const replayingElements = new WeakSet();
  const bypassedFetchBodies = new WeakSet();

  const normalizeText = (raw) => String(raw || '').replace(/\r\n/g, '\n');

  const computeSignature = (text) => {
    const trimmed = normalizeText(text).trim();
    return `${trimmed.length}:${trimmed.slice(0, 128)}:${trimmed.slice(-128)}`;
  };

  const isRecentlyInspected = (text, windowMs = 1500) => {
    const clean = normalizeText(text).trim();
    if (!clean || clean.length < 2) return true;
    const sig = computeSignature(clean);
    const now = Date.now();
    const prev = inspectedSignatures.get(sig);
    if (prev && now - prev < windowMs) {
      return true;
    }
    inspectedSignatures.set(sig, now);
    if (inspectedSignatures.size > 200) {
      const oldestKey = inspectedSignatures.keys().next().value;
      inspectedSignatures.delete(oldestKey);
    }
    return false;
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
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto =
        el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(el, newValue);
      } else {
        el.value = newValue;
      }
      el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true') {
      el.focus();
      el.textContent = newValue;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: newValue, inputType: 'insertReplacementText' }));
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
      const candidates = container.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]');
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

  const inspectExAnte = (text, userAction) =>
    new Promise((resolve) => {
      const clean = normalizeText(text).trim();
      if (!clean || clean.length < 2) {
        resolve({ decision: 'ALLOW', sanitizedPrompt: text });
        return;
      }
      try {
        chrome.runtime?.sendMessage?.(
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
              resolve({
                decision: response?.failClosed !== false ? 'DENY' : 'ALLOW',
                sanitizedPrompt: text,
                error: chrome.runtime?.lastError?.message || response?.error
              });
              return;
            }
            resolve(response.verdict || { decision: 'ALLOW', sanitizedPrompt: text });
          }
        );
      } catch {
        resolve({ decision: 'DENY', sanitizedPrompt: text });
      }
    });

  const handleUiSendInterception = async (event, userAction) => {
    const editor = findPromptEditor(event.target);
    if (!editor || replayingElements.has(editor)) return;

    const rawPrompt = readElementValue(editor);
    if (!rawPrompt.trim() || rawPrompt.trim().length < 2) return;
    if (isRecentlyInspected(rawPrompt)) return;

    // Bloqueo ex-ante inmediato mientras se evalúa el prompt
    event.preventDefault();
    event.stopImmediatePropagation();

    const verdict = await inspectExAnte(rawPrompt, userAction);
    const decision = String(verdict?.decision || 'ALLOW').toUpperCase();
    const sanitized =
      typeof verdict?.sanitizedPrompt === 'string' && verdict.sanitizedPrompt.trim()
        ? verdict.sanitizedPrompt
        : rawPrompt;

    if (decision === 'DENY' || decision === 'BLOCK' || decision === 'CANCEL') {
      console.warn('[S.A.A.R.E. L7] Envío bloqueado ex-ante:', verdict?.verdict || decision);
      return;
    }

    if (sanitized !== rawPrompt) {
      writeElementValue(editor, sanitized);
    }

    // Marcar para evitar re-interceptación en el reenvío controlado
    replayingElements.add(editor);
    inspectedSignatures.set(computeSignature(sanitized), Date.now());
    setTimeout(() => replayingElements.delete(editor), 400);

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
      if (form) form.requestSubmit ? form.requestSubmit() : form.submit();
    } else if (userAction === 'AGNOSTIC_SEND_CLICK') {
      const sendBtn = event.target?.closest?.(
        'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]'
      );
      sendBtn?.click?.();
    }
  };

  // 1. Enter (sin modificadores)
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      handleUiSendInterception(event, 'AGNOSTIC_KEY_ENTER');
    },
    true
  );

  // 2. Submit de formularios
  window.addEventListener(
    'submit',
    (event) => {
      handleUiSendInterception(event, 'AGNOSTIC_FORM_SUBMIT');
    },
    true
  );

  // 3. Clic en botón de envío
  window.addEventListener(
    'click',
    (event) => {
      const sendBtn = event.target?.closest?.(
        'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]'
      );
      if (!sendBtn) return;
      handleUiSendInterception(event, 'AGNOSTIC_SEND_CLICK');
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

  // 4. Hook fetch ex-ante con espera y sustitución si aplica
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = async (...args) => {
      try {
        const [input, init] = args;
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr && bodyStr.length < 262144 && !bypassedFetchBodies.has(bodyStr)) {
          const parsed = JSON.parse(bodyStr);
          let foundPrompt = '';
          extractAndReplacePromptInJson(parsed, (p) => {
            foundPrompt = p;
            return p;
          });

          if (foundPrompt && !isRecentlyInspected(foundPrompt, 600)) {
            const verdict = await inspectExAnte(foundPrompt, 'AGNOSTIC_FETCH_JSON');
            const decision = String(verdict?.decision || 'ALLOW').toUpperCase();
            if (decision === 'DENY' || decision === 'BLOCK') {
              return new Response(
                JSON.stringify({ error: 'Blocked by S.A.A.R.E. L7 ex-ante policy', verdict }),
                { status: 403, headers: { 'Content-Type': 'application/json' } }
              );
            }
            if (typeof verdict?.sanitizedPrompt === 'string' && verdict.sanitizedPrompt !== foundPrompt) {
              extractAndReplacePromptInJson(parsed, () => verdict.sanitizedPrompt);
              const nextBody = JSON.stringify(parsed);
              bypassedFetchBodies.add(nextBody);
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

  // 5. Hook XMLHttpRequest ex-ante
  const nativeXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function patchedSend(body) {
    try {
      if (typeof body === 'string' && body.length > 0 && body.length < 262144) {
        const parsed = JSON.parse(body);
        let foundPrompt = '';
        extractAndReplacePromptInJson(parsed, (p) => {
          foundPrompt = p;
          return p;
        });
        if (foundPrompt && !isRecentlyInspected(foundPrompt, 600)) {
          // Dispara inspección ex-ante inmediata para registro/alerta L7
          inspectExAnte(foundPrompt, 'AGNOSTIC_XHR_JSON');
        }
      }
    } catch {
      // Ignorar cuerpos no JSON
    }
    return nativeXhrSend.apply(this, arguments);
  };
})();