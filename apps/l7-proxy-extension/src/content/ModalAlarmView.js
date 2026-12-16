(() => {
  if (window.__SAARE_MODAL_ALARM_VIEW_INSTALLED__) {
    return;
  }
  window.__SAARE_MODAL_ALARM_VIEW_INSTALLED__ = true;

  const HOST_ID = 'saare-l7-modal-alarm-view-host';
  let activeResolve = null;

  function closeModal(result = { action: 'CLOSE' }) {
    const existing = document.getElementById(HOST_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
    if (typeof activeResolve === 'function') {
      const resolve = activeResolve;
      activeResolve = null;
      resolve(result);
    }
  }

  function normalizeStringList(items) {
    if (!Array.isArray(items)) return [];
    const seen = new Set();
    for (const item of items) {
      let label = '';
      if (typeof item === 'string') {
        label = item.trim();
      } else if (item && typeof item === 'object') {
        label = String(
          item.rule || item.code || item.iso42001_control || item.category || ''
        ).trim();
      }
      if (label) seen.add(label);
    }
    return Array.from(seen);
  }

  function applyDraftToActiveComposer(draftText) {
    if (!draftText || typeof document === 'undefined') return false;

    const isEditable = (el) => {
      if (!el || el === document.body) return false;
      if (el.tagName === 'TEXTAREA') return !el.disabled && !el.readOnly;
      if (el.tagName === 'INPUT') {
        const type = String(el.type || 'text').toLowerCase();
        return ['text', 'search', 'email', 'url', ''].includes(type) && !el.disabled && !el.readOnly;
      }
      return Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
    };

    const collectDeep = (root, out = []) => {
      if (!root?.querySelectorAll) return out;
      root
        .querySelectorAll('textarea, input[type="text"], [contenteditable="true"]')
        .forEach((el) => out.push(el));
      root.querySelectorAll('*').forEach((el) => {
        if (el.shadowRoot) collectDeep(el.shadowRoot, out);
      });
      return out;
    };

    const target = isEditable(document.activeElement)
      ? document.activeElement
      : collectDeep(document).find((el) => isEditable(el));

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
      } else {
        target.textContent = '';
        String(draftText)
          .split('\n')
          .forEach((line, idx) => {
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

  async function copyToClipboard(text) {
    if (!text) return false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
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

  function openModalAlarmView(payload = {}) {
    return new Promise((resolve) => {
      const mount = () => {
        if (!document.body && !document.documentElement) {
          resolve({ action: 'CLOSE' });
          return;
        }

        closeModal({ action: 'REPLACED' });
        activeResolve = resolve;

        const decision = String(payload.decision || 'BLOCK').toUpperCase();
        const isHardBlock = decision === 'DENY' || decision === 'BLOCK';
        const severity = String(
          payload.severity || (isHardBlock ? 'CRITICAL' : 'HIGH')
        ).toUpperCase();
        const tenantId = String(payload.tenantId || payload.tenant_id || 'DEFAULT_TENANT').trim();
        const verdictLabel = String(
          payload.verdict || (isHardBlock ? 'BLOQUEO PERIMETRAL L7' : 'MITIGACIÓN EN RAM')
        ).trim();
        const originalPrompt = String(payload.originalPrompt || '').trim();
        const sanitizedPrompt = String(payload.sanitizedPrompt || '').trim();
        const hasSanitizedDraft =
          Boolean(sanitizedPrompt) && sanitizedPrompt !== originalPrompt;

        const rules = normalizeStringList(payload.rulesTriggered || payload.findings);
        const controls = normalizeStringList(
          payload.iso42001_controls ||
            (Array.isArray(payload.findings)
              ? payload.findings.map((f) => f?.iso42001_control)
              : [])
        );

        const summaryMessage = String(
          payload.message ||
            (isHardBlock
              ? 'Se ha detenido el envío hacia el modelo externo al detectarse datos regulados o patrones de riesgo lógico en la frontera Layer 7.'
              : 'Se han detectado entidades sensibles. Puedes aplicar la versión saneada en memoria volátil o cancelar el envío.')
        ).trim();

        const host = document.createElement('div');
        host.id = HOST_ID;
        host.style.cssText =
          'position:fixed;inset:0;z-index:2147483647;display:block;pointer-events:auto;';

        const shadow = host.attachShadow({ mode: 'open' });

        const style = document.createElement('style');
        style.textContent = `
          * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
          .backdrop {
            position: fixed;
            inset: 0;
            background: rgba(2, 6, 23, 0.82);
            backdrop-filter: blur(4px);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
          }
          .modal {
            width: min(520px, 100%);
            background: #0B1120;
            color: #F8FAFC;
            border: 1.5px solid ${isHardBlock ? '#EF4444' : '#F59E0B'};
            border-radius: 14px;
            box-shadow: 0 24px 60px rgba(0, 0, 0, 0.78);
            overflow: hidden;
          }
          .header {
            background: ${isHardBlock ? '#450A0A' : '#451A03'};
            border-bottom: 1px solid ${isHardBlock ? '#EF4444' : '#F59E0B'};
            padding: 14px 16px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
          }
          .badge {
            display: inline-block;
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            padding: 2px 8px;
            border-radius: 999px;
            background: rgba(15, 23, 42, 0.85);
            color: ${isHardBlock ? '#FCA5A5' : '#FCD34D'};
            border: 1px solid ${isHardBlock ? '#EF4444' : '#F59E0B'};
            margin-bottom: 4px;
          }
          .title {
            font-size: 14px;
            font-weight: 800;
            color: #FFFFFF;
            letter-spacing: 0.02em;
          }
          .subtitle {
            font-size: 11px;
            color: #CBD5E1;
            margin-top: 2px;
          }
          .body {
            padding: 16px;
            display: flex;
            flex-direction: column;
            gap: 12px;
          }
          .msg {
            font-size: 13px;
            line-height: 1.5;
            color: #E2E8F0;
          }
          .section-label {
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 0.05em;
            color: #94A3B8;
            text-transform: uppercase;
            margin-bottom: 6px;
          }
          .pills {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
          }
          .pill-rule {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            font-weight: 700;
            padding: 3px 8px;
            border-radius: 999px;
            background: rgba(15, 23, 42, 0.9);
            border: 1px solid ${isHardBlock ? '#F87171' : '#FBBF24'};
            color: ${isHardBlock ? '#FCA5A5' : '#FDE68A'};
          }
          .pill-iso {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            font-weight: 700;
            padding: 3px 8px;
            border-radius: 999px;
            background: rgba(15, 23, 42, 0.9);
            border: 1px solid #38BDF8;
            color: #7DD3FC;
          }
          pre {
            margin: 0;
            padding: 10px;
            border-radius: 8px;
            background: #020617;
            border: 1px solid #1E293B;
            color: #E2E8F0;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            white-space: pre-wrap;
            word-break: break-word;
            max-height: 120px;
            overflow: auto;
          }
          .status-note {
            font-size: 11px;
            color: #34D399;
            min-height: 15px;
          }
          .footer {
            padding: 12px 16px;
            background: #0F172A;
            border-top: 1px solid #1E293B;
            display: flex;
            flex-wrap: wrap;
            justify-content: flex-end;
            gap: 8px;
          }
          button {
            border-radius: 8px;
            padding: 8px 12px;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            border: 1px solid transparent;
          }
          .btn-cancel {
            background: #1E293B;
            border-color: #475569;
            color: #F8FAFC;
          }
          .btn-copy {
            background: #0F172A;
            border-color: #38BDF8;
            color: #7DD3FC;
          }
          .btn-apply {
            background: #10B981;
            border-color: #34D399;
            color: #052E16;
          }
        `;

        const backdrop = document.createElement('div');
        backdrop.className = 'backdrop';

        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.setAttribute('role', 'alertdialog');
        modal.setAttribute('aria-modal', 'true');

        const header = document.createElement('div');
        header.className = 'header';

        const headerLeft = document.createElement('div');
        const badge = document.createElement('div');
        badge.className = 'badge';
        badge.textContent = `PROTOCOLO S.A.A.R.E. · MODO SEGURIDAD L7 · ${severity}`;

        const title = document.createElement('div');
        title.className = 'title';
        title.textContent = isHardBlock
          ? 'INTERCEPCIÓN Y BLOQUEO EX-ANTE'
          : 'DETECCIÓN DE DATOS SENSIBLES EN FRONTERA';

        const subtitle = document.createElement('div');
        subtitle.className = 'subtitle';
        subtitle.textContent = `Veredicto: ${verdictLabel} · Tenant: ${tenantId} · Zero-Disk RAM`;

        headerLeft.appendChild(badge);
        headerLeft.appendChild(title);
        headerLeft.appendChild(subtitle);
        header.appendChild(headerLeft);

        const body = document.createElement('div');
        body.className = 'body';

        const msgEl = document.createElement('div');
        msgEl.className = 'msg';
        msgEl.textContent = summaryMessage;
        body.appendChild(msgEl);

        if (rules.length > 0) {
          const rulesBox = document.createElement('div');
          const lbl = document.createElement('div');
          lbl.className = 'section-label';
          lbl.textContent = 'Filtros perimetrales / Disparadores';
          const pills = document.createElement('div');
          pills.className = 'pills';
          rules.forEach((r) => {
            const p = document.createElement('span');
            p.className = 'pill-rule';
            p.textContent = r;
            pills.appendChild(p);
          });
          rulesBox.appendChild(lbl);
          rulesBox.appendChild(pills);
          body.appendChild(rulesBox);
        }

        if (controls.length > 0) {
          const isoBox = document.createElement('div');
          const lbl = document.createElement('div');
          lbl.className = 'section-label';
          lbl.textContent = 'Controles normativos ISO/IEC 42001';
          const pills = document.createElement('div');
          pills.className = 'pills';
          controls.forEach((c) => {
            const p = document.createElement('span');
            p.className = 'pill-iso';
            p.textContent = `ISO 42001 · ${c}`;
            pills.appendChild(p);
          });
          isoBox.appendChild(lbl);
          isoBox.appendChild(pills);
          body.appendChild(isoBox);
        }

        const statusNote = document.createElement('div');
        statusNote.className = 'status-note';

        if (hasSanitizedDraft) {
          const draftBox = document.createElement('div');
          const lbl = document.createElement('div');
          lbl.className = 'section-label';
          lbl.textContent = 'Propuesta mitigada en memoria volátil (RAM)';
          const pre = document.createElement('pre');
          pre.textContent = sanitizedPrompt;
          draftBox.appendChild(lbl);
          draftBox.appendChild(pre);
          body.appendChild(draftBox);
        }

        body.appendChild(statusNote);

        const footer = document.createElement('div');
        footer.className = 'footer';

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.className = 'btn-cancel';
        btnCancel.textContent = 'Cerrar y mantener bloqueo';
        btnCancel.addEventListener('click', () => {
          closeModal({ action: 'CANCEL', text: originalPrompt });
        });
        footer.appendChild(btnCancel);

        if (hasSanitizedDraft) {
          const btnCopy = document.createElement('button');
          btnCopy.type = 'button';
          btnCopy.className = 'btn-copy';
          btnCopy.textContent = 'Copiar mitigado';
          btnCopy.addEventListener('click', async () => {
            const ok = await copyToClipboard(sanitizedPrompt);
            statusNote.textContent = ok
              ? 'Texto mitigado copiado al portapapeles.'
              : 'No se pudo copiar automáticamente.';
          });
          footer.appendChild(btnCopy);

          const btnApply = document.createElement('button');
          btnApply.type = 'button';
          btnApply.className = 'btn-apply';
          btnApply.textContent = 'Aplicar mitigación y continuar';
          btnApply.addEventListener('click', () => {
            const applied = applyDraftToActiveComposer(sanitizedPrompt);
            closeModal({
              action: 'APPLY_SANITIZED',
              appliedToDom: applied,
              text: sanitizedPrompt
            });
          });
          footer.appendChild(btnApply);
        }

        modal.appendChild(header);
        modal.appendChild(body);
        modal.appendChild(footer);
        backdrop.appendChild(modal);
        shadow.appendChild(style);
        shadow.appendChild(backdrop);

        (document.body || document.documentElement).appendChild(host);
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
      } else {
        mount();
      }
    });
  }

  // Escucha por CustomEvent (mismo mundo) y postMessage (entre mundos ISOLATED / MAIN)
  window.addEventListener('saare:l7-alarm', (event) => {
    if (event?.detail) {
      void openModalAlarmView(event.detail);
    }
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.type === 'SAARE_OPEN_MODAL_ALARM_VIEW' && event.data.payload) {
      void openModalAlarmView(event.data.payload);
    }
  });

  window.SAARE_MODAL_ALARM_VIEW = {
    open: openModalAlarmView,
    close: () => closeModal({ action: 'CLOSE' })
  };
})();