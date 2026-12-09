(() => {
  const EXT_SOURCE = 'SAARE_L7_AGNOSTIC_INTERCEPTOR';
  let lastSignature = '';
  let lastEmitAt = 0;

  const shouldEmit = (rawText, triggerType) => {
    const clean = String(rawText || '').trim();
    if (!clean || clean.length < 2) return '';
    const sig = `${triggerType}:${clean.slice(0, 512)}:${clean.length}`;
    const now = Date.now();
    if (sig === lastSignature && now - lastEmitAt < 1200) return '';
    lastSignature = sig;
    lastEmitAt = now;
    return clean;
  };

  const sendForInspection = (text, userAction) => {
    const clean = shouldEmit(text, userAction);
    if (!clean) return;
    try {
      chrome.runtime?.sendMessage?.({
        source: EXT_SOURCE,
        action: 'INSPECT_PROMPT_EX_ANTE',
        payload: clean,
        prompt: clean,
        userAction,
        origin: window.location.hostname
      });
    } catch {
      // Contexto de extensión no disponible temporalmente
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

  const findPromptText = (target) => {
    const direct = readElementValue(target);
    if (direct.trim()) return direct;

    const container = target?.closest?.('form, [role="form"], main, [data-testid*="composer" i], [class*="composer" i], [class*="input" i]');
    if (container) {
      const candidates = container.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]');
      for (let i = candidates.length - 1; i >= 0; i -= 1) {
        const val = readElementValue(candidates[i]);
        if (val.trim()) return val;
      }
    }

    const activeVal = readElementValue(document.activeElement);
    if (activeVal.trim()) return activeVal;

    const allEditables = document.querySelectorAll('textarea, [contenteditable="true"]');
    for (let i = allEditables.length - 1; i >= 0; i -= 1) {
      const val = readElementValue(allEditables[i]);
      if (val.trim()) return val;
    }
    return '';
  };

  const extractPromptFromJsonObject = (obj, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 5) return '';
    const directKeys = ['prompt', 'input', 'query', 'text', 'message', 'content'];
    for (const key of directKeys) {
      if (typeof obj[key] === 'string' && obj[key].trim()) {
        return obj[key].trim();
      }
    }
    if (Array.isArray(obj.messages) && obj.messages.length > 0) {
      const lastMsg = obj.messages[obj.messages.length - 1];
      if (typeof lastMsg?.content === 'string' && lastMsg.content.trim()) {
        return lastMsg.content.trim();
      }
      if (Array.isArray(lastMsg?.content)) {
        const joined = lastMsg.content
          .map((part) => (typeof part === 'string' ? part : part?.text || ''))
          .join(' ')
          .trim();
        if (joined) return joined;
      }
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        const found = extractPromptFromJsonObject(val, depth + 1);
        if (found) return found;
      }
    }
    return '';
  };

  // 1. Envío con Enter (sin Shift) en cualquier campo de entrada agnóstico
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      const prompt = findPromptText(event.target);
      if (prompt.trim()) {
        sendForInspection(prompt, 'AGNOSTIC_KEY_ENTER');
      }
    },
    true
  );

  // 2. Envío de formularios
  window.addEventListener(
    'submit',
    (event) => {
      const prompt = findPromptText(event.target);
      if (prompt.trim()) {
        sendForInspection(prompt, 'AGNOSTIC_FORM_SUBMIT');
      }
    },
    true
  );

  // 3. Clic en botones genéricos de envío
  window.addEventListener(
    'click',
    (event) => {
      const sendBtn = event.target?.closest?.(
        'button[type="submit"], button[aria-label*="send" i], button[aria-label*="enviar" i], button[data-testid*="send" i], [role="button"][aria-label*="send" i], [role="button"][aria-label*="enviar" i]'
      );
      if (!sendBtn) return;
      const prompt = findPromptText(sendBtn);
      if (prompt.trim()) {
        sendForInspection(prompt, 'AGNOSTIC_SEND_CLICK');
      }
    },
    true
  );

  // 4. Hook agnóstico sobre fetch para payloads JSON con prompts o mensajes
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = async (...args) => {
      try {
        const init = args[1];
        if (init && typeof init.body === 'string' && init.body.length > 0 && init.body.length < 262144) {
          const parsed = JSON.parse(init.body);
          const prompt = extractPromptFromJsonObject(parsed);
          if (prompt) {
            sendForInspection(prompt, 'AGNOSTIC_FETCH_JSON');
          }
        }
      } catch {
        // No todos los cuerpos fetch son JSON parseable
      }
      return nativeFetch(...args);
    };
  }

  // 5. Hook agnóstico sobre XMLHttpRequest para payloads JSON con prompts o mensajes
  const nativeXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function patchedSend(body) {
    try {
      if (typeof body === 'string' && body.length > 0 && body.length < 262144) {
        const parsed = JSON.parse(body);
        const prompt = extractPromptFromJsonObject(parsed);
        if (prompt) {
          sendForInspection(prompt, 'AGNOSTIC_XHR_JSON');
        }
      }
    } catch {
      // Ignorar cuerpos no JSON
    }
    return nativeXhrSend.apply(this, arguments);
  };
})();