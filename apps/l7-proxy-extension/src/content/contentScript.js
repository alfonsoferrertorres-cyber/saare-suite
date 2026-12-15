const SAARE_ISO_DNI_MAP = "TRWAGMYFPDXBNJZSQVHLCKE";
function saareVerifySpanishId(token) {
  const clean = String(token || "").trim().toUpperCase().replace(/[\s-]/g, "");
  const dniMatch = /^(\d{8})([A-Z])$/.exec(clean);
  if (dniMatch) {
    return SAARE_ISO_DNI_MAP[Number.parseInt(dniMatch[1], 10) % 23] === dniMatch[2];
  }
  const nieMatch = /^([XYZ])(\d{7})([A-Z])$/.exec(clean);
  if (nieMatch) {
    const mapPrefix = { X: "0", Y: "1", Z: "2" };
    const full = Number.parseInt(`${mapPrefix[nieMatch[1]]}${nieMatch[2]}`, 10);
    return SAARE_ISO_DNI_MAP[full % 23] === nieMatch[3];
  }
  return false;
}
function saareLocalIsoScan(text) {
  const src = String(text || "");
  const findings = [];
  for (const m of src.matchAll(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g)) {
    findings.push({
      type: /^[XYZxyz]/i.test(m[0]) ? "NIE" : "DNI",
      value: m[0],
      isoValid: saareVerifySpanishId(m[0]),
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
function saareLocalIsoRedact(text) {
  return String(text || "")
    .replace(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g, "[ID_SANITIZADO_ISO]")
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, "[IBAN_SANITIZADO_ISO]");
}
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
  };  const detectSensitiveData = (raw) => {
    const txt = String(raw || '');
    if (!txt.trim()) return false;
    return (
      /\b\d{8}[A-Z]\b/i.test(txt) ||
      /\b[XYZ]\d{7}[A-Z]\b/i.test(txt) ||
      /\b(?:\d[ -]*?){13,16}\b/.test(txt) ||
      /\bES\d{2}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{2}[\s-]?\d{10}\b/i.test(txt) ||
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(txt) ||
      /\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/.test(txt)
    );
  };const saareIsoSanitizeText = (raw) => {
  let out = String(raw || '');
  out = out.replace(/\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g, '[ID_SANITIZADO_ISO]');
  out = out.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, '[IBAN_SANITIZADO_ISO]');
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_SANITIZADO_ISO]');
  out = out.replace(/\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, '[TEL_SANITIZADO_ISO]');
  return out;
};


  const maskSensitiveText = (raw, mode = 'ENCRYPT') => {
    let out = String(raw || '');
    const replacer = (match) => {
      if (mode === 'ENCRYPT') {
        let h = 0;
        for (let i = 0; i < match.length; i += 1) {
          h = ((h << 5) - h + match.charCodeAt(i)) | 0;
        }
        return `[ENC_${Math.abs(h).toString(16).toUpperCase().padStart(8, '0')}]`;
      }
      let h = 0; for (let i = 0; i < match.length; i += 1) { h = ((h << 5) - h + match.charCodeAt(i)) | 0; } return '[ENC_' + Math.abs(h).toString(16).toUpperCase().padStart(8, '0') + ']';
    };
    out = out.replace(/\b\d{8}[A-Z]\b/gi, replacer);
    out = out.replace(/\b[XYZ]\d{7}[A-Z]\b/gi, replacer);
    out = out.replace(/\b(?:\d[ -]*?){13,16}\b/g, (m) => (m.replace(/\D/g, '').length >= 13 ? replacer(m) : m));
    out = out.replace(/\bES\d{2}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{2}[\s-]?\d{10}\b/gi, replacer);
    out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, replacer);
    out = out.replace(/\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, replacer);
    return out;
  };

  const openSensitiveDecisionModal = (originalText, verdict = {}) =>
    new Promise((resolve) => {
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
        title.textContent = 'Dato sensible detectado en traza (S.A.A.R.E. L7)';
        title.style.cssText = 'font-size:14px;font-weight:700;color:#fca5a5;margin-bottom:6px;';

        const desc = document.createElement('div');
        desc.textContent = 'Elige como proteger la traza antes de que salga:';
        desc.style.cssText = 'font-size:12px;color:#cbd5e1;margin-bottom:10px;';

        const preview = document.createElement('pre');
        preview.textContent = String(originalText || '').slice(0, 220);
        preview.style.cssText =
          'margin:0 0 14px 0;padding:10px;border-radius:8px;background:#020617;border:1px solid #1e293b;color:#e2e8f0;font-size:11px;white-space:pre-wrap;word-break:break-word;max-height:110px;overflow:auto;';

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;';

        const cleanup = (choice) => {
          try { overlay.remove(); } catch {}
          resolve(choice);
        };

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.textContent = 'Cancelar envio';
        btnCancel.style.cssText =
          'padding:8px 12px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#f8fafc;font-size:12px;font-weight:600;cursor:pointer;';
        btnCancel.onclick = () => cleanup({ action: 'CANCEL', text: originalText });

        const btnEncrypt = document.createElement('button');
        btnEncrypt.type = 'button';
        btnEncrypt.textContent = 'Encriptar';
        btnEncrypt.style.cssText =
          'padding:8px 12px;border-radius:8px;border:1px solid #0284c7;background:#0369a1;color:#ffffff;font-size:12px;font-weight:600;cursor:pointer;';
        btnEncrypt.onclick = () =>
          cleanup({ action: 'ENCRYPT', text: maskSensitiveText(originalText, 'ENCRYPT') });

        const btnSanitize = document.createElement('button');
        btnSanitize.type = 'button';
        btnSanitize.textContent = 'Sanitizar';
        btnSanitize.style.cssText =
          'padding:8px 12px;border-radius:8px;border:1px solid #059669;background:#10b981;color:#052e16;font-size:12px;font-weight:700;cursor:pointer;';
        btnSanitize.onclick = () => {
          cleanup({ action: 'ENCRYPT', text: maskSensitiveText(originalText, 'ENCRYPT') });
        };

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
        resolve({ action: 'SANITIZE', text: maskSensitiveText(originalText, 'SANITIZE') });
      }
    });



  const triggerAlarmUi = (verdict = {}, originalPrompt = '') => {
    const localFindings = saareLocalIsoScan(originalPrompt);
    verdict = {
      ...verdict,
      sanitizedPrompt: verdict?.sanitizedPrompt || (localFindings.length ? saareLocalIsoRedact(originalPrompt) : ''),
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
  };  const saareCollectEditablesDeep = (rootNode, out = []) => {
    if (!rootNode) return out;
    const nodes = rootNode.querySelectorAll ? rootNode.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]') : [];
    for (const el of nodes) out.push(el);
    const all = rootNode.querySelectorAll ? rootNode.querySelectorAll('*') : [];
    for (const host of all) {
      if (host && host.shadowRoot) saareCollectEditablesDeep(host.shadowRoot, out);
    }
    return out;
  };


  const findPromptEditor = (target) => {
    const pathNodes = typeof target?.composedPath === 'function' ? target.composedPath() : [];
    const seed = pathNodes.find((n) => n && (n.tagName === 'TEXTAREA' || n.tagName === 'INPUT' || n.isContentEditable || n.getAttribute?.('contenteditable') === 'true')) || target;
    target = seed;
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
    const allEditables = saareCollectEditablesDeep(document);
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

    const activeEl = document.activeElement;
    const rawPrompt = readElementValue(editor) || readElementValue(activeEl) || String(activeEl?.innerText || activeEl?.value || '');
    const deepFallbackPrompt = rawPrompt || saareCollectEditablesDeep(document).map((el) => readElementValue(el)).find((t) => saareLocalIsoScan(t).length > 0) || '';
    const effectivePrompt = deepFallbackPrompt || rawPrompt;
    const localFindings = saareLocalIsoScan(effectivePrompt);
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
          sanitizedPrompt: saareIsoSanitizeText(effectivePrompt)
        }, { originalPrompt: effectivePrompt });
      } catch {}
    }
    if (!rawPrompt.trim() || rawPrompt.trim().length < 2) return;
    if (!localFindings.length && wasRecentlyInspected(rawPrompt)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    markInspected(rawPrompt);

    const verdict = await inspectExAnte(rawPrompt, userAction);
    let decision = String(verdict?.decision || 'ALLOW').toUpperCase();
    let sanitized =
      typeof verdict?.sanitizedPrompt === 'string' && verdict.sanitizedPrompt.trim()
        ? verdict.sanitizedPrompt
        : rawPrompt;

    const hasSensitive =
      detectSensitiveData(rawPrompt) ||
      Boolean(verdict?.alarm?.triggered) ||
      decision === 'DENY' ||
      decision === 'BLOCK' ||
      sanitized !== rawPrompt;

    if (hasSensitive) {
      triggerAlarmUi(verdict, rawPrompt);
      const chosen = await openSensitiveDecisionModal(rawPrompt, verdict);
      if (chosen.action === 'CANCEL') {
        console.warn('[S.A.A.R.E. L7] Envio cancelado por el usuario.');
        return;
      }
      sanitized = chosen.text;
      decision = 'ALLOW';
    }

    if (decision === 'DENY' || decision === 'BLOCK' || decision === 'CANCEL') {
      console.warn('[S.A.A.R.E. L7] Envio bloqueado ex-ante:', verdict?.verdict || decision);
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
  );  const saareFindSendButtonDeep = (event) => {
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
  };


  window.addEventListener(
    'click',
    (event) => {
      const sendBtn = saareFindSendButtonDeep(event);
      if (!sendBtn) return;
      void handleUiSendInterception(event, 'AGNOSTIC_SEND_CLICK');
    },
    true
  );
  window.addEventListener(
    'pointerdown',
    (event) => {
      const sendBtn = saareFindSendButtonDeep(event);
      if (!sendBtn) return;
      void handleUiSendInterception(event, 'AGNOSTIC_SEND_POINTERDOWN');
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
        if (detectSensitiveData(content)) {
          const chosen = await openSensitiveDecisionModal(content, { verdict: 'FILE_SENSITIVE' });
          if (chosen.action === 'CANCEL') {
            input.value = '';
            console.warn('[S.A.A.R.E. L7] Carga de archivo cancelada por dato sensible.');
            return;
          }
          const editor = findActiveEditor();
          if (editor && chosen.text) {
            writeElementValue(editor, chosen.text);
          }
        }
      } catch {}
    },
    true
  );




