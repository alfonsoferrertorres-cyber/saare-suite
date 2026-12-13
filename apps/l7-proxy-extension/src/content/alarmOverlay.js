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
    const originalPrompt =
      typeof meta?.originalPrompt === 'string' ? meta.originalPrompt : '';
    const wasSanitized =
      Boolean(sanitizedPrompt && originalPrompt && sanitizedPrompt !== originalPrompt) ||
      Boolean(detox?.sanitizedPayload);

    const isDenied = decision === 'DENY' || decision === 'BLOCK';
    const isRetryPending =
      verdict?.doubleCheckConfirmedDown === false ||
      String(detox?.status || '').toUpperCase() === 'RETRY_PENDING';
    const triggered = Boolean(alarm.triggered) || isDenied || wasSanitized || rules.length > 0;

    if (!triggered) return;

    removeExistingOverlay();

    const severity = String(
      alarm.severity || (isDenied ? 'HIGH' : wasSanitized ? 'MEDIUM' : 'INFO')
    ).toUpperCase();
    const tenant = String(verdict?.tenant_id || alarm?.tenant || meta?.tenantId || '').trim();
    const verdictCode = String(verdict?.verdict || (isDenied ? 'RECHAZADO' : 'SANEADO')).trim();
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
      'width:min(430px,calc(100vw - 36px))',
      'background:#0B1120',
      'color:#F8FAFC',
      `border:1.5px solid ${borderAccent}`,
      'border-radius:12px',
      'box-shadow:0 20px 45px rgba(0,0,0,0.65)',
      'overflow:hidden',
      'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif'
    ].join(';');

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

    if (wasSanitized && sanitizedPrompt) {
      const sanSection = document.createElement('div');
      const sanLabel = document.createElement('div');
      sanLabel.textContent = 'BORRADOR SANEADO EN RAM';
      sanLabel.style.cssText =
        'font-size:10px;font-weight:700;letter-spacing:0.05em;color:#34D399;margin-bottom:4px;';
      const sanBox = document.createElement('pre');
      sanBox.textContent = sanitizedPrompt;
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
      sanSection.appendChild(sanLabel);
      sanSection.appendChild(sanBox);
      body.appendChild(sanSection);
    }

    backdrop.appendChild(card);
    shadow.appendChild(backdrop);
    document.body.appendChild(host);

    if (!isDenied) {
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