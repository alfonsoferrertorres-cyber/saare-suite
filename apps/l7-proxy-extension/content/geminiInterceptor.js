// saare-l7-extension/src/content/geminiInterceptor.js
(() => {
  if (window.__SAARE_GEMINI_INTERCEPTOR_LOADED__) return;
  window.__SAARE_GEMINI_INTERCEPTOR_LOADED__ = true;

  let bypassNextSend = false;
  let inspectionInFlight = false;

  const findPromptElement = () => {
    return (
      document.querySelector('rich-textarea div[contenteditable="true"]') ||
      document.querySelector('div[contenteditable="true"][role="textbox"]') ||
      document.querySelector('div[contenteditable="true"]') ||
      document.querySelector('textarea')
    );
  };

  const readPromptText = (el) => {
    if (!el) return '';
    if (typeof el.value === 'string') return el.value.trim();
    return String(el.innerText || el.textContent || '').trim();
  };

  const writePromptText = (el, nextText) => {
    if (!el) return;
    if (typeof el.value === 'string') {
      el.value = nextText;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    el.focus();
    el.textContent = nextText;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText }));
  };

  const findSendButton = () => {
    return (
      document.querySelector('button[aria-label*="Enviar" i]') ||
      document.querySelector('button[aria-label*="Send" i]') ||
      document.querySelector('button.send-button') ||
      document.querySelector('button[data-testid*="send" i]')
    );
  };

  const showBanner = (message, isError = true) => {
    const existing = document.getElementById('saare-l7-banner');
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = 'saare-l7-banner';
    banner.textContent = `S.A.A.R.E. L7: ${message}`;
    Object.assign(banner.style, {
      position: 'fixed',
      bottom: '84px',
      right: '20px',
      zIndex: '999999',
      maxWidth: '420px',
      padding: '10px 14px',
      borderRadius: '8px',
      fontSize: '12px',
      fontWeight: '700',
      fontFamily: 'system-ui, sans-serif',
      background: isError ? '#5C231E' : '#1F3A2D',
      color: '#F6F6F5',
      border: isError ? '1px solid #B88984' : '1px solid #7C9487',
      boxShadow: '0 4px 14px rgba(0,0,0,0.25)'
    });

    document.body.appendChild(banner);
    setTimeout(() => banner.remove(), 5000);
  };

  const inspectBeforeSend = (promptText, triggerEl, event) => {
    if (bypassNextSend) {
      bypassNextSend = false;
      return;
    }

    if (!promptText) return;

    event.preventDefault();
    event.stopImmediatePropagation();

    if (inspectionInFlight) return;
    inspectionInFlight = true;

    chrome.runtime.sendMessage(
      {
        action: 'INSPECT_PROMPT_EX_ANTE',
        prompt: promptText,
        payload: promptText,
        origin: window.location.hostname,
        userAction: 'GEMINI_UI_SEND'
      },
      (response) => {
        inspectionInFlight = false;

        if (chrome.runtime.lastError) {
          showBanner('Error de comunicación con el nodo L7 (bloqueado).', true);
          return;
        }

        const verdict = response?.verdict || {};
        const decision = String(verdict.decision || 'DENY').toUpperCase();

        if (decision === 'DENY') {
          showBanner(
            verdict.error || verdict.message || 'Envío bloqueado por política ex-ante.',
            true
          );
          return;
        }

        if (
          (decision === 'SANITIZED' || decision === 'REDACT') &&
          typeof verdict.sanitizedPrompt === 'string' &&
          verdict.sanitizedPrompt.trim()
        ) {
          writePromptText(triggerEl, verdict.sanitizedPrompt.trim());
          showBanner('Prompt saneado en memoria antes del envío.', false);
        }

        bypassNextSend = true;
        const sendBtn = findSendButton();
        if (sendBtn && !sendBtn.disabled) {
          sendBtn.click();
        } else if (triggerEl) {
          triggerEl.focus();
          triggerEl.dispatchEvent(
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
      }
    );
  };

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      const editor = findPromptElement();
      if (!editor) return;
      const active = document.activeElement;
      if (active !== editor && !editor.contains(active)) return;

      const text = readPromptText(editor);
      if (!text) return;
      inspectBeforeSend(text, editor, event);
    },
    true
  );

  document.addEventListener(
    'click',
    (event) => {
      const btn = event.target?.closest?.('button');
      if (!btn) return;
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.className || ''}`.toLowerCase();
      if (!label.includes('enviar') && !label.includes('send')) return;

      const editor = findPromptElement();
      const text = readPromptText(editor);
      if (!text) return;
      inspectBeforeSend(text, editor, event);
    },
    true
  );
})();