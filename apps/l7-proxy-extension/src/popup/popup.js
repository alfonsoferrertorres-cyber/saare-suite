// saare-l7-extension/popup.js
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('nodeConfigForm');
  const gatewayInput = document.getElementById('gatewayUrl');
  const tenantInput = document.getElementById('tenantId');
  const browserProfileInput = document.getElementById('browserProfile');
  const clientProfileInput = document.getElementById('clientProfile');
  const apiKeyInput = document.getElementById('apiKey');
  const userEmailInput = document.getElementById('userEmail');
  const failClosedInput = document.getElementById('failClosed');
  const syncStatusEl = document.getElementById('syncStatus');
  const telemetryStateEl = document.getElementById('telemetryState');
  const telemetryHostEl = document.getElementById('telemetryHost');
  const telemetryCountEl = document.getElementById('telemetryCount');

  let previousLoadedTenant = '';
  let currentSource = 'DEFAULT';

  const sanitizeTenant = (id = '') =>
    String(id || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 32);

  const normalizeUrl = (raw = '') => {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return 'https://api.saare.es/v1/chat/completions';
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  };

  const formatAlarmSummary = (detox) => {
    const alarm = detox?.alarm;
    if (!alarm || !alarm.triggered) return '';
    const controls =
      Array.isArray(alarm.iso42001_controls) && alarm.iso42001_controls.length
        ? alarm.iso42001_controls.join(', ')
        : '';
    const rules =
      Array.isArray(alarm.rulesTriggered) && alarm.rulesTriggered.length
        ? alarm.rulesTriggered.join(', ')
        : '';
    const detail = [controls, rules].filter(Boolean).join(' · ');
    return detail
      ? ` [ALARMA ${alarm.severity || 'HIGH'}: ${detail}]`
      : ` [ALARMA ${alarm.severity || 'HIGH'}]`;
  };

  const refreshTenantTelemetry = (activeTenant) => {
    const cleanTenant = sanitizeTenant(activeTenant);
    chrome.storage.local.get(
      ['saareTenantLastDetoxMap', 'lastDetoxStatus', 'saareEvidenceTraces'],
      (res) => {
        const map =
          res?.saareTenantLastDetoxMap && typeof res.saareTenantLastDetoxMap === 'object'
            ? res.saareTenantLastDetoxMap
            : null;
        const detox = (cleanTenant && map && map[cleanTenant]) || res?.lastDetoxStatus || null;
        const traces = Array.isArray(res?.saareEvidenceTraces) ? res.saareEvidenceTraces : [];

        const tenantTraces = cleanTenant
          ? traces.filter((t) => {
              const itemTenant = sanitizeTenant(t?.tenant_id || t?.tenant || '');
              return !itemTenant || itemTenant === cleanTenant;
            })
          : traces;

        telemetryCountEl.textContent = String(tenantTraces.length);
        telemetryHostEl.textContent = detox?.targetHost || 'ninguno';

        if (detox?.verdict) {
          const alarmText = formatAlarmSummary(detox);
          telemetryStateEl.textContent = `${detox.verdict}${cleanTenant ? ` (${cleanTenant})` : ''}${alarmText}`;
          telemetryStateEl.style.color =
            detox.decision === 'DENY' || detox?.alarm?.triggered ? '#F87171' : '#34D399';
        } else if (cleanTenant) {
          telemetryStateEl.textContent = `READY (${cleanTenant})`;
          telemetryStateEl.style.color = '#34D399';
        } else {
          telemetryStateEl.textContent = 'CLEAN';
          telemetryStateEl.style.color = '#10B981';
        }
      }
    );
  };

  const populateFields = (cfg) => {
    if (!cfg || typeof cfg !== 'object') return;
    currentSource = cfg.configSource || currentSource;

    const urlVal = cfg.gatewayUrl || cfg.gateway || cfg.apiUrl;
    if (urlVal) gatewayInput.value = urlVal;

    const cleanTenant = sanitizeTenant(cfg.tenantId);
    if (cleanTenant) {
      tenantInput.value = cleanTenant;
      previousLoadedTenant = cleanTenant;
    }

    if (cfg.browserProfile) browserProfileInput.value = cfg.browserProfile;
    if (cfg.clientProfile) clientProfileInput.value = cfg.clientProfile;
    if (typeof cfg.apiKey === 'string') apiKeyInput.value = cfg.apiKey;
    if (typeof cfg.userEmail === 'string') userEmailInput.value = cfg.userEmail;
    if (typeof cfg.failClosed === 'boolean') failClosedInput.checked = cfg.failClosed;

    if (cleanTenant) {
      const sourceLabel =
        currentSource === 'MANAGED_POLICY'
          ? 'Política GPO/MDM'
          : cfg.synced
            ? `Sincronizado (${cfg.syncedAt || 'activo'})`
            : 'Pendiente de sincronizar';
      syncStatusEl.textContent = `[${cleanTenant}] · ${sourceLabel}`;
      syncStatusEl.style.color =
        currentSource === 'MANAGED_POLICY' || cfg.synced ? '#34D399' : '#38BDF8';
      refreshTenantTelemetry(cleanTenant);
    }
  };

  const loadInitialConfig = () => {
    chrome.runtime.sendMessage({ action: 'GET_NODE_CONFIG' }, (resp) => {
      if (!chrome.runtime.lastError && resp?.success && resp.config) {
        populateFields(resp.config);
        return;
      }
      chrome.storage.local.get(['saareL7NodeConfig', 'saareConfig'], (result) => {
        const activeCfg = result?.saareL7NodeConfig || result?.saareConfig;
        populateFields(activeCfg);
        refreshTenantTelemetry(activeCfg?.tenantId || '');
      });
    });
  };

  tenantInput.addEventListener('input', () => {
    const nextTenant = sanitizeTenant(tenantInput.value);
    if (!nextTenant) return;
    if (
      !browserProfileInput.value.trim() ||
      (previousLoadedTenant && browserProfileInput.value.includes(previousLoadedTenant))
    ) {
      browserProfileInput.value = `NODO_${nextTenant}`;
    }
    if (
      !clientProfileInput.value.trim() ||
      (previousLoadedTenant && clientProfileInput.value.includes(previousLoadedTenant))
    ) {
      clientProfileInput.value = `CLIENTE_${nextTenant}`;
    }
  });

  loadInitialConfig();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'managed') {
      loadInitialConfig();
      return;
    }
    if (areaName !== 'local') return;
    if (changes.saareL7NodeConfig?.newValue) {
      populateFields(changes.saareL7NodeConfig.newValue);
    } else if (changes.saareConfig?.newValue) {
      populateFields(changes.saareConfig.newValue);
    }
    if (changes.saareTenantLastDetoxMap || changes.lastDetoxStatus || changes.saareEvidenceTraces) {
      refreshTenantTelemetry(sanitizeTenant(tenantInput.value));
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const cleanTenant = sanitizeTenant(tenantInput.value);
    if (!cleanTenant) {
      syncStatusEl.textContent = 'Indica un Organismo / Tenant ID antes de sincronizar.';
      syncStatusEl.style.color = '#F87171';
      return;
    }

    tenantInput.value = cleanTenant;
    const cleanGateway = normalizeUrl(gatewayInput.value);
    gatewayInput.value = cleanGateway;
    const syncedAt = new Date().toLocaleTimeString('es-ES');

    const finalConfig = {
      gatewayUrl: cleanGateway,
      apiUrl: cleanGateway,
      tenantId: cleanTenant,
      browserProfile: browserProfileInput.value.trim() || `NODO_${cleanTenant}`,
      clientProfile: clientProfileInput.value.trim() || `CLIENTE_${cleanTenant}`,
      apiKey: apiKeyInput.value.trim(),
      userEmail: userEmailInput.value.trim().toLowerCase(),
      failClosed: Boolean(failClosedInput.checked),
      synced: true,
      syncedAt
    };

    previousLoadedTenant = cleanTenant;

    chrome.runtime.sendMessage(
      {
        action: 'LINK_NODE_L7',
        type: 'SAARE_NODE_CONFIG_SYNCED',
        payload: finalConfig
      },
      (resp) => {
        if (!chrome.runtime.lastError && resp?.success && resp.config) {
          populateFields(resp.config);
          syncStatusEl.textContent = `Nodo L7 sincronizado con [${cleanTenant}] a las ${syncedAt}.`;
          syncStatusEl.style.color = '#34D399';
          refreshTenantTelemetry(cleanTenant);
          return;
        }

        chrome.storage.local.set(
          {
            saareL7NodeConfig: finalConfig,
            saareConfig: finalConfig
          },
          () => {
            syncStatusEl.textContent = `Nodo L7 sincronizado con [${finalConfig.tenantId}] a las ${syncedAt}.`;
            syncStatusEl.style.color = '#34D399';
            refreshTenantTelemetry(cleanTenant);
          }
        );
      }
    );
  });
});