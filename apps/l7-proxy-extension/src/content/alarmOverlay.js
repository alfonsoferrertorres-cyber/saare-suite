(() => {
  if (window.__SAARE_L7_ALARM_OVERLAY_INSTALLED__) {
    return;
  }
  window.__SAARE_L7_ALARM_OVERLAY_INSTALLED__ = true;

  const HOST_ID = 'saare-l7-alarm-overlay-host';
  let dismissTimer = null;

  function removeExistingOverlay() {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    const existing = document.getElementById(HOST_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function normalizeList(val) {
    if (!Array.isArray(val)) return [];
    return val
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          return String(
            item.rule || item.code || item.iso42001_control || item.category || ''
          ).trim();
        }
        return '';
      })
      .filter(Boolean);
  }

  function createPill(label, accentColor) {
    const span = document.createElement('span');
    span.textContent = label;
    span.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'padding:3px 8px',
      'border-radius:999px',
      'font-size:11px',
      'font-weight:700',
      'font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
      `border:1px solid ${accentColor}`,
      `color:${accentColor}`,
      'background:rgba(15,23,42,0.75)'
    ].join(';');
    return span;
  }

  function applySanitizedDraftToComposer(draftText) {
    if (typeof document === 'undefined' || !draftText) return false;
    const active = document.activeElement;
    const isEditable = (el) => {
      if (!el || el === document.body) return false;
      if (el.tagName === 'TEXTAREA') return !el.disabled && !el.readOnly;
      if (el.tagName === 'INPUT') {
        const t = String(el.type || 'text').toLowerCase();
        return ['text', 'search', 'email', 'url', ''].includes(t) && !el.disabled && !el.readOnly;
      }
      return Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
    };

    const target =
      isEditable(active)
        ? active
        : document.querySelector(
            'textarea:not([disabled]):not([readonly]), [contenteditable="true"], input[type="text"]:not([disabled]):not([readonly])'
          );

    if (!target) return false;

    try {
      target.focus();
      if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
        const proto =
          target.tagName === 'TEXTAREA'
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) {
          setter.call(target, draftText);
        } else {
          target.value = draftText;
        }
      } else if (target.isContentEditable || target.getAttribute?.('contenteditable') === 'true') {
        target.textContent = '';
        const lines = String(draftText).split('\n');
        lines.forEach((line, idx) => {
          if (idx > 0) target.appendChild(document.createElement('br'));
          target.appendChild(document.createTextNode(line));
        });
      }
      target.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  }

  async function copyDraftToClipboard(draftText) {
    if (!draftText) return false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(draftText);
        return true;
      }
    } catch {
      // Fallback a textarea temporal
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = draftText;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  function showSaareAlarm(verdict = {}, meta = {}) {
    if (typeof document === 'undefined' || !document.body) return;

    const decision = String(verdict?.decision || meta?.decision || 'ALLOW').toUpperCase();
    const alarm = verdict?.alarm || meta?.alarm || {};
    const detox = verdict?.detox || meta?.detox || {};
    const rules = normalizeList(alarm.rulesTriggered || detox.rulesTriggered);
    const controls = normalizeList(alarm.iso42001_controls);
    const findings = Array.isArray(alarm.findings) ? alarm.findings : [];

    for (const f of findings) {
      if (f?.iso42001_control && !controls.includes(String(f.iso42001_control).trim())) {
        controls.push(String(f.iso42001_control).trim());
      }
      if (f?.rule && !rules.includes(String(f.rule).trim())) {
        rules.push(String(f.rule).trim());
      }
    }

    const sanitizedPrompt =
      typeof verdict?.sanitizedPrompt === 'string' ? verdict.sanitizedPrompt : '';
    const rawDraft = sanitizedPrompt.trim()
      ? sanitizedPrompt
      : typeof detox?.sanitizedPayload === 'string' && detox.sanitizedPayload.trim()
        ? detox.sanitizedPayload
        : '';
    const originalPrompt =
      typeof meta?.originalPrompt === 'string' ? meta.originalPrompt : '';
    const hasDraft =
      Boolean(rawDraft) && (!originalPrompt || rawDraft !== originalPrompt);

    const isDenied = decision === 'DENY' || decision === 'BLOCK';
    const isRetryPending =
      verdict?.doubleCheckConfirmedDown === false ||
      String(detox?.status || '').toUpperCase() === 'RETRY_PENDING';
    const triggered = Boolean(alarm.triggered) || isDenied || hasDraft || rules.length > 0;

    if (!triggered) return;

    removeExistingOverlay();

    const severity = String(
      alarm.severity || (isDenied ? 'HIGH' : hasDraft ? 'MEDIUM' : 'INFO')
    ).toUpperCase();
    const tenant = String(verdict?.tenant_id || alarm?.tenant || meta?.tenantId || '').trim();
    const verdictCode = String(
      verdict?.verdict || (isDenied ? 'RECHAZADO' : hasDraft ? 'SANEADO' : 'AVISO')
    ).trim();
    const checkTag = isRetryPending
      ? ' · Doble check: RETRY_PENDING'
      : verdict?.doubleCheckConfirmedDown === true
        ? ' · Doble check: CONFIRMADO (2/2)'
        : '';

    const messageText = String(
      verdict?.message ||
        verdict?.error ||
        (isDenied
          ? 'Envío interceptado y bloqueado por política ex-ante S.A.A.R.E.'
          : 'Contenido saneado en memoria volátil antes del envío.')
    ).trim();

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';

    const shadow = host.attachShadow({ mode: 'open' });

    const backdrop = document.createElement('div');
    backdrop.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:flex',
      'align-items:flex-start',
      'justify-content:flex-end',
      'padding:18px',
      'pointer-events:none'
    ].join(';');

    const borderAccent = isDenied ? '#EF4444' : '#F59E0B';
    const headerBg = isDenied ? '#450A0A' : '#451A03';

    const card = document.createElement('div');
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-live', 'assertive');
    card.style.cssText = [
      'pointer-events:auto',
      'width:min(440px,calc(100vw - 36px))',
      'background:#0B1120',
      'color:#F8FAFC',
      `border:1.5px solid ${borderAccent}`,
      'border-radius:12px',
      'box-shadow:0 20px 45px rgba(0,0,0,0.65)',
      'overflow:hidden',
      'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif'
    ].join(';');

    card.addEventListener('pointerdown', () => {
      if (dismissTimer) {
        clearTimeout(dismissTimer);
        dismissTimer = null;
      }
    });

    const header = document.createElement('div');
    header.style.cssText = [
      `background:${headerBg}`,
      'padding:12px 14px',
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'gap:8px',
      `border-bottom:1px solid ${borderAccent}`
    ].join(';');

    const titleWrap = document.createElement('div');
    const titleEl = document.createElement('div');
    titleEl.textContent = isDenied
      ? 'ALARMA S.A.A.R.E. L7 · ENVÍO BLOQUEADO'
      : 'ALARMA S.A.A.R.E. L7 · INTERCEPCIÓN EX-ANTE';
    titleEl.style.cssText =
      'font-size:12px;font-weight:800;letter-spacing:0.04em;color:#FFFFFF;';

    const subEl = document.createElement('div');
    subEl.textContent = `Veredicto: ${verdictCode} · Severidad: ${severity}${tenant ? ` · Tenant: ${tenant}` : ''}${checkTag}`;
    subEl.style.cssText = 'font-size:11px;color:#E2E8F0;margin-top:2px;';

    titleWrap.appendChild(titleEl);
    titleWrap.appendChild(subEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Cerrar';
    closeBtn.style.cssText = [
      'background:#0F172A',
      'color:#F8FAFC',
      'border:1px solid #475569',
      'border-radius:6px',
      'padding:4px 9px',
      'font-size:11px',
      'font-weight:700',
      'cursor:pointer'
    ].join(';');
    closeBtn.addEventListener('click', removeExistingOverlay);

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.style.cssText =
      'padding:14px;display:flex;flex-direction:column;gap:10px;font-size:12px;';

    const msgEl = document.createElement('div');
    msgEl.textContent = messageText;
    msgEl.style.cssText = 'line-height:1.45;color:#F1F5F9;';
    body.appendChild(msgEl);

    if (controls.length > 0) {
      const normSection = document.createElement('div');
      const normLabel = document.createElement('div');
      normLabel.textContent = 'NORMATIVA / CONTROLES ISO 42001';
      normLabel.style.cssText =
        'font-size:10px;font-weight:700;letter-spacing:0.05em;color:#94A3B8;margin-bottom:5px;';
      const normRow = document.createElement('div');
      normRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
      controls.forEach((ctrl) => normRow.appendChild(createPill(`ISO 42001 · ${ctrl}`, '#38BDF8')));
      normSection.appendChild(normLabel);
      normSection.appendChild(normRow);
      body.appendChild(normSection);
    }

    if (rules.length > 0) {
      const rulesSection = document.createElement('div');
      const rulesLabel = document.createElement('div');
      rulesLabel.textContent = 'REGLAS / DISPARADORES DETECTADOS';
      rulesLabel.style.cssText =
        'font-size:10px;font-weight:700;letter-spacing:0.05em;color:#94A3B8;margin-bottom:5px;';
      const rulesRow = document.createElement('div');
      rulesRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
      rules.forEach((r) => rulesRow.appendChild(createPill(r, borderAccent)));
      rulesSection.appendChild(rulesLabel);
      rulesSection.appendChild(rulesRow);
      body.appendChild(rulesSection);
    }

    if (hasDraft) {
      const sanSection = document.createElement('div');
      const sanHeaderRow = document.createElement('div');
      sanHeaderRow.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;';

      const sanLabel = document.createElement('div');
      sanLabel.textContent = 'BORRADOR SANEADO EN RAM';
      sanLabel.style.cssText =
        'font-size:10px;font-weight:700;letter-spacing:0.05em;color:#34D399;';

      const actionsRow = document.createElement('div');
      actionsRow.style.cssText = 'display:flex;align-items:center;gap:6px;';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.textContent = 'Aplicar borrador';
      applyBtn.style.cssText = [
        'background:#065F46',
        'color:#ECFDF5',
        'border:1px solid #34D399',
        'border-radius:6px',
        'padding:3px 8px',
        'font-size:11px',
        'font-weight:700',
        'cursor:pointer'
      ].join(';');

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copiar';
      copyBtn.style.cssText = [
        'background:#0F172A',
        'color:#E2E8F0',
        'border:1px solid #475569',
        'border-radius:6px',
        'padding:3px 8px',
        'font-size:11px',
        'font-weight:700',
        'cursor:pointer'
      ].join(';');

      const statusNote = document.createElement('div');
      statusNote.style.cssText = 'font-size:11px;color:#34D399;margin-top:4px;min-height:14px;';

      applyBtn.addEventListener('click', () => {
        const applied = applySanitizedDraftToComposer(rawDraft);
        if (applied) {
          statusNote.textContent = 'Borrador saneado aplicado al cuadro de entrada.';
          setTimeout(() => removeExistingOverlay(), 900);
        } else {
          statusNote.textContent = 'No se encontró cuadro de entrada editable; usa "Copiar".';
        }
      });

      copyBtn.addEventListener('click', async () => {
        const copied = await copyDraftToClipboard(rawDraft);
        statusNote.textContent = copied
          ? 'Borrador saneado copiado al portapapeles.'
          : 'No se pudo copiar automáticamente.';
      });

      actionsRow.appendChild(applyBtn);
      actionsRow.appendChild(copyBtn);
      sanHeaderRow.appendChild(sanLabel);
      sanHeaderRow.appendChild(actionsRow);

      const sanBox = document.createElement('pre');
      sanBox.textContent = rawDraft;
      sanBox.style.cssText = [
        'margin:0',
        'padding:8px',
        'border-radius:6px',
        'background:#0F172A',
        'border:1px solid #1E293B',
        'color:#E2E8F0',
        'font-size:11px',
        'white-space:pre-wrap',
        'word-break:break-word',
        'max-height:110px',
        'overflow:auto'
      ].join(';');

      sanSection.appendChild(sanHeaderRow);
      sanSection.appendChild(sanBox);
      sanSection.appendChild(statusNote);
      body.appendChild(sanSection);
    }

    backdrop.appendChild(card);
    shadow.appendChild(backdrop);
    document.body.appendChild(host);

    if (!isDenied && !hasDraft) {
      dismissTimer = setTimeout(() => {
        removeExistingOverlay();
      }, 8000);
    }
  }

  window.SAARE_L7_ALARM = {
    show: showSaareAlarm,
    hide: removeExistingOverlay
  };
})();