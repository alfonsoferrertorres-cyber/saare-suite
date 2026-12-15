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
  let isUserEditing = false;
  let pendingRemoteConfig = null;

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
    if (!trimmed) return 'https://api.saare.es/api/v1/chat/completions';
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
    if (!chrome?.storage?.local?.get) return;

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

        if (telemetryCountEl) telemetryCountEl.textContent = String(tenantTraces.length);
        if (telemetryHostEl) telemetryHostEl.textContent = detox?.targetHost || 'ninguno';

        if (!telemetryStateEl) return;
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
    if (isUserEditing) {
      pendingRemoteConfig = cfg;
      return;
    }

    currentSource = cfg.configSource || currentSource;

    const urlVal = String(cfg.gatewayUrl || cfg.gateway || cfg.apiUrl || '').trim();
    if (urlVal && gatewayInput) {
      gatewayInput.value = urlVal;
    }

    const cleanTenant = sanitizeTenant(cfg.tenantId);
    if (cleanTenant) {
      if (tenantInput) tenantInput.value = cleanTenant;
      previousLoadedTenant = cleanTenant;
    }

    const bProf = String(cfg.browserProfile || '').trim();
    if (bProf && browserProfileInput) {
      browserProfileInput.value = bProf;
    }

    const cProf = String(cfg.clientProfile || '').trim();
    if (cProf && clientProfileInput) {
      clientProfileInput.value = cProf;
    }

    if (typeof cfg.apiKey === 'string' && apiKeyInput) {
      const incomingKey = cfg.apiKey.trim();
      if (incomingKey || !apiKeyInput.value.trim()) {
        apiKeyInput.value = incomingKey;
      }
    }

    if (typeof cfg.userEmail === 'string' && userEmailInput) {
      const incomingEmail = cfg.userEmail.trim();
      if (incomingEmail || !userEmailInput.value.trim()) {
        userEmailInput.value = incomingEmail;
      }
    }

    if (typeof cfg.failClosed === 'boolean' && failClosedInput) {
      failClosedInput.checked = cfg.failClosed;
    }

    if (cleanTenant && syncStatusEl) {
      const isSynced = Boolean(cfg.synced || cfg.hasLicenseKey || cfg.hasManagedPolicy);
      const sourceLabel =
        currentSource === 'MANAGED_POLICY'
          ? 'Política GPO/MDM'
          : isSynced
            ? `Sincronizado (${cfg.syncedAt || 'activo'})`
            : 'Pendiente de sincronizar';
      syncStatusEl.textContent = `[${cleanTenant}] · ${sourceLabel}`;
      syncStatusEl.style.color = isSynced ? '#34D399' : '#38BDF8';
      refreshTenantTelemetry(cleanTenant);
    }
  };

  [
    gatewayInput,
    tenantInput,
    browserProfileInput,
    clientProfileInput,
    apiKeyInput,
    userEmailInput
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener('focus', () => {
      isUserEditing = true;
    });
    el.addEventListener('blur', () => {
      isUserEditing = false;
      if (pendingRemoteConfig) {
        const nextCfg = pendingRemoteConfig;
        pendingRemoteConfig = null;
        populateFields(nextCfg);
      }
    });
  });

  const readLocalStorageFallback = () => {
    if (!chrome?.storage?.local?.get) return;
    chrome.storage.local.get(['saareL7NodeConfig', 'saareConfig'], (result) => {
      const activeCfg = { ...(result?.saareConfig || {}), ...(result?.saareL7NodeConfig || {}) };
      populateFields(activeCfg);
      refreshTenantTelemetry(activeCfg?.tenantId || '');
    });
  };

  const loadInitialConfig = (allowRetry = true) => {
    if (!chrome?.runtime?.sendMessage) {
      readLocalStorageFallback();
      return;
    }
    chrome.runtime.sendMessage({ action: 'GET_NODE_CONFIG' }, (resp) => {
      if (!chrome.runtime?.lastError && resp?.success && resp.config) {
        populateFields(resp.config);
        return;
      }
      if (allowRetry) {
        setTimeout(() => loadInitialConfig(false), 180);
        return;
      }
      readLocalStorageFallback();
    });
  };

  tenantInput?.addEventListener('input', () => {
    const nextTenant = sanitizeTenant(tenantInput.value);
    if (!nextTenant) return;
    if (
      browserProfileInput &&
      (!browserProfileInput.value.trim() ||
        (previousLoadedTenant && browserProfileInput.value.includes(previousLoadedTenant)))
    ) {
      browserProfileInput.value = `NODO_${nextTenant}`;
    }
    if (
      clientProfileInput &&
      (!clientProfileInput.value.trim() ||
        (previousLoadedTenant && clientProfileInput.value.includes(previousLoadedTenant)))
    ) {
      clientProfileInput.value = `CLIENTE_${nextTenant}`;
    }
  });

  loadInitialConfig(true);

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'managed') {
        loadInitialConfig(true);
        return;
      }
      if (areaName === 'local' && (changes?.saareL7NodeConfig || changes?.saareConfig)) {
        readLocalStorageFallback();
        return;
      }
      if (areaName !== 'local') return;
      if (changes.saareL7NodeConfig?.newValue) {
        populateFields(changes.saareL7NodeConfig.newValue);
      } else if (changes.saareConfig?.newValue) {
        populateFields(changes.saareConfig.newValue);
      }
      if (changes.saareTenantLastDetoxMap || changes.lastDetoxStatus || changes.saareEvidenceTraces) {
        refreshTenantTelemetry(sanitizeTenant(tenantInput?.value || ''));
      }
    });
  }

  const persistLocalAndConfirm = (finalConfig, cleanTenant, syncedAt) => {
    if (!chrome?.storage?.local?.set) return;
    chrome.storage.local.set(
      {
        saareL7NodeConfig: finalConfig,
        saareConfig: finalConfig
      },
      () => {
        if (syncStatusEl) {
          syncStatusEl.textContent = `Nodo L7 sincronizado con [${cleanTenant}] a las ${syncedAt}.`;
          syncStatusEl.style.color = '#34D399';
        }
        refreshTenantTelemetry(cleanTenant);
      }
    );
  };

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    isUserEditing = false;
    pendingRemoteConfig = null;

    const cleanTenant = sanitizeTenant(tenantInput?.value || '');
    if (!cleanTenant) {
      if (syncStatusEl) {
        syncStatusEl.textContent = 'Indica un Organismo / Tenant ID antes de sincronizar.';
        syncStatusEl.style.color = '#F87171';
      }
      return;
    }

    if (tenantInput) tenantInput.value = cleanTenant;
    const cleanGateway = normalizeUrl(gatewayInput?.value || '');
    if (gatewayInput) gatewayInput.value = cleanGateway;
    const syncedAt = new Date().toLocaleTimeString('es-ES');

    const finalConfig = {
      gatewayUrl: cleanGateway,
      apiUrl: cleanGateway,
      tenantId: cleanTenant,
      browserProfile: (browserProfileInput?.value || '').trim() || `NODO_${cleanTenant}`,
      clientProfile: (clientProfileInput?.value || '').trim() || `CLIENTE_${cleanTenant}`,
      apiKey: (apiKeyInput?.value || '').trim(),
      userEmail: (userEmailInput?.value || '').trim().toLowerCase(),
      failClosed: Boolean(failClosedInput?.checked),
      explicitDisconnect: false,
      synced: true,
      syncedAt
    };

    previousLoadedTenant = cleanTenant;

    const sendLinkAttempt = (retriesLeft) => {
      if (!chrome?.runtime?.sendMessage) {
        persistLocalAndConfirm(finalConfig, cleanTenant, syncedAt);
        return;
      }
      chrome.runtime.sendMessage(
        {
          action: 'LINK_NODE_L7',
          type: 'SAARE_NODE_CONFIG_SYNCED',
          payload: finalConfig
        },
        (resp) => {
          if (!chrome.runtime?.lastError && resp?.success && resp.config) {
            const mergedResp = {
              ...finalConfig,
              ...resp.config,
              apiKey: resp.config.apiKey || finalConfig.apiKey,
              userEmail: resp.config.userEmail || finalConfig.userEmail,
              tenantId: sanitizeTenant(resp.config.tenantId || finalConfig.tenantId),
              failClosed:
                typeof resp.config.failClosed === 'boolean'
                  ? resp.config.failClosed
                  : finalConfig.failClosed
            };
            populateFields(mergedResp);
            if (syncStatusEl) {
              syncStatusEl.textContent = `Nodo L7 sincronizado con [${cleanTenant}] a las ${syncedAt}.`;
              syncStatusEl.style.color = '#34D399';
            }
            refreshTenantTelemetry(cleanTenant);
            return;
          }
          if (retriesLeft > 0) {
            setTimeout(() => sendLinkAttempt(retriesLeft - 1), 180);
            return;
          }
          persistLocalAndConfirm(finalConfig, cleanTenant, syncedAt);
        }
      );
    };

    sendLinkAttempt(1);
  });
});