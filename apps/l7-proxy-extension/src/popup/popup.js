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

  const normalizeUrl = (raw = '') => {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return 'https://api.saare.es/v1/chat/completions';
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  };

  const populateFields = (cfg) => {
    if (!cfg || typeof cfg !== 'object') return;
    const urlVal = cfg.gatewayUrl || cfg.apiUrl;
    if (urlVal) gatewayInput.value = urlVal;
    if (cfg.tenantId) tenantInput.value = cfg.tenantId;
    if (cfg.browserProfile) browserProfileInput.value = cfg.browserProfile;
    if (cfg.clientProfile) clientProfileInput.value = cfg.clientProfile;
    if (typeof cfg.apiKey === 'string') apiKeyInput.value = cfg.apiKey;
    if (typeof cfg.userEmail === 'string') userEmailInput.value = cfg.userEmail;
    if (typeof cfg.failClosed === 'boolean') failClosedInput.checked = cfg.failClosed;

    if (cfg.tenantId) {
      syncStatusEl.textContent = cfg.synced
        ? `Sincronizado con [${cfg.tenantId}] (${cfg.syncedAt || 'activo'}).`
        : `Datos recibidos de consola para [${cfg.tenantId}]. Pulsa "Sincronizar".`;
      syncStatusEl.style.color = cfg.synced ? '#34D399' : '#38BDF8';
      if (cfg.synced) {
        telemetryStateEl.textContent = `SYNCED (${cfg.tenantId})`;
      }
    }
  };

  // 1) Cargar automáticamente lo inyectado por la consola o el estado previo del nodo
  chrome.storage.local.get(['saareL7NodeConfig', 'saareConfig'], (result) => {
    const activeCfg = result?.saareL7NodeConfig || result?.saareConfig;
    populateFields(activeCfg);
  });

  // 2) Actualizar en vivo si la consola inyecta datos mientras el popup está abierto
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.saareL7NodeConfig?.newValue) {
      populateFields(changes.saareL7NodeConfig.newValue);
    } else if (changes.saareConfig?.newValue) {
      populateFields(changes.saareConfig.newValue);
    }
  });

  // 3) Botón "Sincronizar" dentro del popup
  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const cleanTenant = tenantInput.value.trim().toUpperCase();
    if (!cleanTenant) {
      syncStatusEl.textContent = 'Indica un Organismo / Tenant ID antes de sincronizar.';
      syncStatusEl.style.color = '#F87171';
      return;
    }

    const cleanGateway = normalizeUrl(gatewayInput.value);
    gatewayInput.value = cleanGateway;

    const finalConfig = {
      gatewayUrl: cleanGateway,
      apiUrl: cleanGateway,
      tenantId: cleanTenant,
      browserProfile: browserProfileInput.value.trim() || `Chrome_${cleanTenant}`,
      clientProfile: clientProfileInput.value.trim() || `Perfil_${cleanTenant}`,
      apiKey: apiKeyInput.value.trim(),
      userEmail: userEmailInput.value.trim().toLowerCase(),
      failClosed: Boolean(failClosedInput.checked),
      synced: true,
      syncedAt: new Date().toLocaleTimeString()
    };

    chrome.storage.local.set(
      {
        saareL7NodeConfig: finalConfig,
        saareConfig: finalConfig
      },
      () => {
        syncStatusEl.textContent = `Nodo L7 sincronizado con [${finalConfig.tenantId}] a las ${finalConfig.syncedAt}.`;
        syncStatusEl.style.color = '#34D399';
        telemetryStateEl.textContent = `SYNCED (${finalConfig.tenantId})`;

        try {
          chrome.runtime.sendMessage({
            action: 'LINK_NODE_L7',
            type: 'SAARE_NODE_CONFIG_SYNCED',
            payload: finalConfig
          });
        } catch {
          // Ignorar si no hay listener activo en el mismo instante
        }
      }
    );
  });
});