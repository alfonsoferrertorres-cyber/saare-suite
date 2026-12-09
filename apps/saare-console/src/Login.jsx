// saare-console/src/Login.jsx — Acceso y aprovisionamiento de sesión multitenant
import React, { useState, useEffect } from 'react';
import apiService, {
  api,
  sanitizeTenantCode,
  isValidTenantCode
} from './services/apiService';
import { SAARE_CONFIG } from './config/saareState';

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';
const DEFAULT_CONTROL_PLANE_URL = 'https://api.saare.es';

const DEPLOY_PROFILES = [
  {
    id: 'EXTENSION_L7',
    label: 'Extensión Navegador L7',
    badge: 'l7-proxy-extension',
    endpointPath: '/api/v1/chat/completions',
    defaultBrowserProfile: 'Chrome_Perfil_Cliente_01',
    defaultClientProfile: 'Perfil_Auditoria_L7',
    artifactPath: '/deploy/saare_l7_proxy_extension.zip',
    artifactNamePrefix: 'saare_l7_proxy_extension',
    failClosedDefault: true
  },
  {
    id: 'SIDECAR_L7',
    label: 'Sidecar Nativo L7',
    badge: 'saare_native_sidecar',
    endpointPath: '/api/v1/chat/completions',
    defaultBrowserProfile: 'Sidecar_Node_01',
    defaultClientProfile: 'Perfil_Runtime_L7',
    artifactPath: '/deploy/saare_native_sidecar.zip',
    artifactNamePrefix: 'saare_native_sidecar',
    failClosedDefault: true
  },
  {
    id: 'GPO_ENTERPRISE',
    label: 'Directiva GPO (.reg)',
    badge: 'HKLM\\SOFTWARE\\Policies',
    endpointPath: '/api/v1/chat/completions',
    defaultBrowserProfile: 'Enterprise_Fleet_GPO',
    defaultClientProfile: 'Perfil_Cumplimiento_GPO',
    artifactPath: '/api/v1/deploy/gpo-policy',
    artifactNamePrefix: 'SAARE_L7_POLICY',
    failClosedDefault: true
  },
  {
    id: 'K8S_MANIFEST',
    label: 'Manifiesto K8s (YAML)',
    badge: 'saare-system / ConfigMap',
    endpointPath: '/api/v1/chat/completions',
    defaultBrowserProfile: 'K8s_Ingress_Gateway',
    defaultClientProfile: 'Perfil_Cluster_L7',
    artifactPath: '',
    artifactNamePrefix: '01-ip-manifest',
    failClosedDefault: true
  }
];

const setDualStorage = (key, value) => {
  if (!key || typeof window === 'undefined') return;
  try {
    if (value) {
      window.localStorage?.setItem(key, value);
      window.sessionStorage?.setItem(key, value);
    } else {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    }
  } catch {
    // Ignorar restricciones de almacenamiento
  }
};

const getDualStorage = (key) => {
  if (!key || typeof window === 'undefined') return '';
  try {
    const loggedOut =
      window.sessionStorage?.getItem(LOGGED_OUT_FLAG_KEY) === '1' ||
      window.localStorage?.getItem(LOGGED_OUT_FLAG_KEY) === '1';
    if (loggedOut) return '';
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
};

const parseJsonSafely = async (response) => {
  const rawText = await response.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText);
  } catch {
    return { message: rawText };
  }
};

const normalizeTenant = (value = '') =>
  typeof sanitizeTenantCode === 'function'
    ? sanitizeTenantCode(value)
    : String(value || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '_')
        .slice(0, 32);

function resolveControlPlaneRoot() {
  const envUrl =
    typeof import.meta !== 'undefined'
      ? import.meta.env?.VITE_CONTROL_PLANE_URL ||
        import.meta.env?.VITE_SAARE_API_BASE_URL ||
        import.meta.env?.VITE_API_BASE_URL ||
        import.meta.env?.VITE_API_URL
      : '';
  return String(
    envUrl ||
      SAARE_CONFIG?.CONTROL_PLANE_URL ||
      SAARE_CONFIG?.API_BASE_URL ||
      DEFAULT_CONTROL_PLANE_URL
  )
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
}

const triggerTextDownload = (content, filename, mimeType = 'text/plain;charset=utf-8') => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const triggerFileUrlDownload = (href, filename) => {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !href) return;
  const link = document.createElement('a');
  link.href = href;
  if (filename) link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export default function Login({
  onLoginSuccess,
  onBack,
  selectedPlan = '',
  availableTenants = [],
  onSelectTenant
}) {
  const [authMode, setAuthMode] = useState('LOGIN');
  const [email, setEmail] = useState(() => getDualStorage('saare_user_email') || '');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [tenant, setTenant] = useState(
    () => getDualStorage('saare_tenant_domain') || getDualStorage('saare_tenant') || ''
  );
  const [role, setRole] = useState(() => getDualStorage('saare_user_role') || 'CISO_ADMIN');
  const [apiKey, setApiKey] = useState(() => getDualStorage('saare_api_key') || '');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [deployType, setDeployType] = useState('EXTENSION_L7');
  const [gatewayEndpoint, setGatewayEndpoint] = useState(
    () => `${resolveControlPlaneRoot()}/api/v1/chat/completions`
  );
  const [browserProfile, setBrowserProfile] = useState('Chrome_Perfil_Cliente_01');
  const [clientProfile, setClientProfile] = useState('Perfil_Auditoria_L7');
  const [failClosed, setFailClosed] = useState(true);
  const [linkingNode, setLinkingNode] = useState(false);

  const activeDeploySpec =
    DEPLOY_PROFILES.find((item) => item.id === deployType) || DEPLOY_PROFILES[0];

  const clientSuggestions = Array.from(
    new Set(
      [
        ...(Array.isArray(availableTenants)
          ? availableTenants.map((t) => (typeof t === 'string' ? t : t?.id || ''))
          : []),
        getDualStorage('saare_tenant_domain'),
        getDualStorage('saare_tenant')
      ]
        .map((val) => normalizeTenant(val))
        .filter((val) => isValidTenantCode(val))
    )
  );

  useEffect(() => {
    setBrowserProfile(activeDeploySpec.defaultBrowserProfile);
    setClientProfile(activeDeploySpec.defaultClientProfile);
    setFailClosed(activeDeploySpec.failClosedDefault);
  }, [activeDeploySpec]);

  const handleTenantInputChange = (nextValue) => {
    setTenant(nextValue);
    const cleaned = normalizeTenant(nextValue);
    if (isValidTenantCode(cleaned) && typeof onSelectTenant === 'function') {
      onSelectTenant(cleaned);
    }
  };

  const persistSession = ({
    token,
    userEmail,
    userRole,
    tenantDomain,
    planId,
    licenseKey,
    nodeConfig
  }) => {
    const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
    const cleanTenant = isValidTenantCode(tenantDomain) ? normalizeTenant(tenantDomain) : '';
    const cleanEmail = String(userEmail || '').trim().toLowerCase();
    const cleanRole = String(userRole || '').trim();
    const cleanKey = String(licenseKey || '').trim();

    setDualStorage(LOGGED_OUT_FLAG_KEY, '');

    if (cleanToken) {
      setDualStorage('saare_token', cleanToken);
      setDualStorage('saare_auth_token', cleanToken);
      if (typeof api?.setToken === 'function') {
        api.setToken(cleanToken, { tenantId: cleanTenant });
      }
      if (typeof apiService?.setToken === 'function') {
        apiService.setToken(cleanToken, { tenantId: cleanTenant });
      }
    }

    if (cleanEmail) setDualStorage('saare_user_email', cleanEmail);
    if (cleanRole) setDualStorage('saare_user_role', cleanRole);

    if (cleanTenant) {
      setDualStorage('saare_tenant_domain', cleanTenant);
      setDualStorage('saare_tenant', cleanTenant);
      if (typeof api?.setTenant === 'function') {
        api.setTenant(cleanTenant);
      }
      if (typeof apiService?.setTenant === 'function') {
        apiService.setTenant(cleanTenant);
      }
    }

    if (planId) setDualStorage('saare_plan_id', String(planId).trim());
    if (cleanKey) setDualStorage('saare_api_key', cleanKey);
    if (nodeConfig) {
      setDualStorage('saare_node_config', JSON.stringify(nodeConfig));
      setDualStorage('saare_linked_node_payload', JSON.stringify(nodeConfig));
    }
    setDualStorage('saare_consent_accepted', 'true');

    if (typeof apiService?.setSession === 'function') {
      apiService.setSession({
        token: cleanToken || undefined,
        tenant: cleanTenant || undefined,
        email: cleanEmail || undefined,
        role: cleanRole || undefined
      });
    }
  };

  const buildNodePayload = (cleanTenant, cleanEmail, cleanKey) => {
    const rawEndpoint =
      String(gatewayEndpoint || '').trim() ||
      `${resolveControlPlaneRoot()}${activeDeploySpec.endpointPath}`;
    const normalizedEndpoint =
      rawEndpoint.startsWith('http://') || rawEndpoint.startsWith('https://')
        ? rawEndpoint
        : `https://${rawEndpoint}`;

    return {
      deployType,
      deployLabel: activeDeploySpec.label,
      apiUrl: normalizedEndpoint,
      gatewayUrl: normalizedEndpoint,
      tenantId: cleanTenant,
      browserProfile:
        String(browserProfile || '').trim() || activeDeploySpec.defaultBrowserProfile,
      clientProfile:
        String(clientProfile || '').trim() || activeDeploySpec.defaultClientProfile,
      apiKey: cleanKey,
      userEmail: cleanEmail || '',
      failClosed: Boolean(failClosed),
      linkedAt: new Date().toISOString(),
      synced: false
    };
  };

  const handleLinkNode = async () => {
    const cleanTenant = isValidTenantCode(tenant) ? normalizeTenant(tenant) : '';
    const cleanEmail = String(email || getDualStorage('saare_user_email') || '')
      .trim()
      .toLowerCase();
    const cleanKey = String(apiKey || getDualStorage('saare_api_key') || '').trim();
    const existingToken = String(
      getDualStorage('saare_token') || getDualStorage('saare_auth_token') || ''
    )
      .replace(/^Bearer\s+/i, '')
      .trim();

    if (!cleanTenant) {
      setErrorMsg('Indique el Cliente / Tenant ID antes de vincular el nodo.');
      return;
    }

    setLinkingNode(true);
    setErrorMsg('');
    setStatusMsg('');

    const nodeConfig = buildNodePayload(cleanTenant, cleanEmail, cleanKey);
    const baseUrl = resolveControlPlaneRoot();

    try {
      persistSession({
        token: existingToken,
        userEmail: cleanEmail,
        userRole: role || 'CISO_ADMIN',
        tenantDomain: cleanTenant,
        planId: selectedPlan,
        licenseKey: cleanKey,
        nodeConfig
      });

      if (typeof window !== 'undefined' && window.chrome?.storage?.local?.set) {
        await new Promise((resolve) => {
          try {
            window.chrome.storage.local.set(
              { saareConfig: nodeConfig, saareL7NodeConfig: nodeConfig },
              () => resolve()
            );
          } catch {
            resolve();
          }
        });
      }

      if (typeof window !== 'undefined') {
        window.postMessage(
          {
            source: 'SAARE_CONSOLE_WEB',
            type: 'SAARE_INJECT_L7_NODE_CONFIG',
            payload: nodeConfig
          },
          window.location.origin
        );
      }

      if (deployType === 'EXTENSION_L7' || deployType === 'SIDECAR_L7') {
        triggerFileUrlDownload(
          activeDeploySpec.artifactPath,
          `${activeDeploySpec.artifactNamePrefix}_${cleanTenant}.zip`
        );
      } else if (deployType === 'GPO_ENTERPRISE') {
        let regContent = '';
        try {
          const res = await fetch(
            `${baseUrl}/api/v1/deploy/gpo-policy?tenant=${encodeURIComponent(cleanTenant)}`,
            {
              headers: existingToken ? { Authorization: `Bearer ${existingToken}` } : {}
            }
          );
          if (res.ok) {
            regContent = await res.text();
          }
        } catch {
          // Generar plantilla local segura sin credenciales embebidas
        }

        if (!regContent) {
          const extId = String(SAARE_CONFIG?.EXTENSION_ID || 'SAARE_EXTENSION').trim();
          const trustAnchor = String(SAARE_CONFIG?.TRUST_ANCHOR || '').trim();
          regContent =
            [
              'Windows Registry Editor Version 5.00',
              '',
              `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${extId}\\policy]`,
              `"TenantId"="${cleanTenant}"`,
              '"LicenseKey"=""',
              `"ProxyGateway"="${nodeConfig.apiUrl}"`,
              `"BrowserProfile"="${nodeConfig.browserProfile}"`,
              `"ClientProfile"="${nodeConfig.clientProfile}"`,
              `"TrustAnchor"="${trustAnchor}"`,
              `"FailClosed"=dword:${failClosed ? '00000001' : '00000000'}`,
              '"EnableExAnteEnforcement"=dword:00000001'
            ].join('\r\n') + '\r\n';
        }

        triggerTextDownload(
          regContent,
          `${activeDeploySpec.artifactNamePrefix}_${cleanTenant}.reg`,
          'text/plain;charset=utf-8'
        );
      } else if (deployType === 'K8S_MANIFEST') {
        const yamlContent =
          [
            'apiVersion: v1',
            'kind: ConfigMap',
            'metadata:',
            '  name: saare-ip-manifest',
            '  namespace: saare-system',
            'data:',
            `  TENANT_ID: "${cleanTenant}"`,
            `  GATEWAY_URL: "${nodeConfig.apiUrl}"`,
            `  CLIENT_PROFILE: "${nodeConfig.clientProfile}"`,
            `  FAIL_CLOSED: "${failClosed ? 'true' : 'false'}"`
          ].join('\n') + '\n';

        triggerTextDownload(
          yamlContent,
          `${activeDeploySpec.artifactNamePrefix}-${cleanTenant.toLowerCase()}.yaml`,
          'text/yaml;charset=utf-8'
        );
      }

      setStatusMsg(
        `Datos de [${cleanTenant}] inyectados al popup. Abre el popup y pulsa "Sincronizar".`
      );
    } catch (err) {
      setErrorMsg(err?.message || 'No se pudo completar la vinculación del nodo.');
    } finally {
      setLinkingNode(false);
    }
  };

  const handleActivationSubmit = async (e) => {
    e.preventDefault();
    if (!acceptedTerms) {
      setErrorMsg('Debe aceptar los términos operativos del tenant para continuar.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanTenant = isValidTenantCode(tenant) ? normalizeTenant(tenant) : '';
    const cleanKey = String(apiKey || '').trim();

    if (!cleanEmail || !password) {
      setErrorMsg('Introduzca su correo corporativo y contraseña.');
      return;
    }

    if (authMode === 'SANDBOX') {
      if (!cleanTenant) {
        setErrorMsg('Indique un identificador de tenant válido (mínimo 2 caracteres, sin @).');
        return;
      }
      if (password.trim().length < 6) {
        setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
        return;
      }
    }

    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');

    const baseUrl = resolveControlPlaneRoot();

    try {
      if (authMode === 'SANDBOX') {
        const res = await fetch(`${baseUrl}/api/v1/sandbox/provision`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-saare-tenant': cleanTenant
          },
          body: JSON.stringify({
            email: cleanEmail,
            companyName: cleanTenant,
            tenantId: cleanTenant,
            name: fullName.trim() || cleanEmail.split('@')[0],
            password: password.trim(),
            role: 'CISO_ADMIN'
          })
        });

        const data = await parseJsonSafely(res);
        if (!res.ok || data.success === false || !data.token) {
          throw new Error(
            data.message || data.error || `Error ${res.status} al aprovisionar el entorno.`
          );
        }

        const provisionedTenant = isValidTenantCode(data.user?.tenantId)
          ? normalizeTenant(data.user.tenantId)
          : cleanTenant;
        const provisionedRole = data.user?.role || 'CISO_ADMIN';
        const resolvedKey = data.user?.apiKey || cleanKey;

        persistSession({
          token: data.token,
          userEmail: cleanEmail,
          userRole: provisionedRole,
          tenantDomain: provisionedTenant,
          planId: data.user?.planId || selectedPlan,
          licenseKey: resolvedKey,
          nodeConfig: buildNodePayload(provisionedTenant, cleanEmail, resolvedKey)
        });

        setLoading(false);
        if (typeof onLoginSuccess === 'function') {
          onLoginSuccess({
            token: data.token,
            email: cleanEmail,
            role: provisionedRole,
            tenantName: provisionedTenant,
            tenantId: provisionedTenant,
            apiKey: resolvedKey,
            plan: data.user?.planId || selectedPlan,
            maxSeats: data.maxSeats
          });
        }
        return;
      }

      const authResponse = await api.login(cleanEmail, password, cleanTenant);
      const token = authResponse?.token || getDualStorage('saare_token') || '';
      if (!token) {
        throw new Error('La respuesta de autenticación no incluyó un token válido.');
      }

      const verifiedEmail = authResponse?.user?.email || cleanEmail;
      const verifiedTenant = isValidTenantCode(authResponse?.user?.tenantId)
        ? normalizeTenant(authResponse.user.tenantId)
        : cleanTenant;
      const verifiedRole = authResponse?.user?.role || role;
      const verifiedPlan = authResponse?.user?.planId || selectedPlan;
      const resolvedKey = authResponse?.user?.apiKey || cleanKey;

      persistSession({
        token,
        userEmail: verifiedEmail,
        userRole: verifiedRole,
        tenantDomain: verifiedTenant,
        planId: verifiedPlan,
        licenseKey: resolvedKey,
        nodeConfig: buildNodePayload(verifiedTenant, verifiedEmail, resolvedKey)
      });

      setLoading(false);
      if (typeof onLoginSuccess === 'function') {
        onLoginSuccess({
          token,
          email: verifiedEmail,
          role: verifiedRole,
          tenantName: verifiedTenant,
          tenantId: verifiedTenant,
          apiKey: resolvedKey,
          plan: verifiedPlan
        });
      }
    } catch (err) {
      const rawMessage = String(err?.message || '');
      const friendlyMessage =
        err?.status === 401 ||
        rawMessage.includes('401') ||
        rawMessage.toLowerCase().includes('unauthorized')
          ? 'Credenciales inválidas o sesión no autorizada para el tenant indicado (HTTP 401).'
          : rawMessage || 'Error en el proceso de autenticación.';
      setErrorMsg(friendlyMessage);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f1f5f9] flex items-center justify-center p-4 font-sans text-[#0f172a]">
      <div className="bg-white border border-[#e2e8f0] rounded-xl max-w-2xl w-full p-7 shadow-sm space-y-5">
        <div className="p-4 bg-[#f8fafc] border border-[#e2e8f0] rounded-xl text-center">
          <span className="inline-block px-2.5 py-0.5 mb-1.5 rounded-full text-[11px] font-mono font-bold bg-[#ccfbf1] text-[#0f766e] border border-[#99f6e4]">
            S.A.A.R.E. CONSOLE GRC &amp; COMPLIANCE
          </span>
          <h1 className="text-sm font-bold text-[#0f172a] tracking-wide uppercase">
            Sistema de Alineamiento, Auditoría y Resiliencia Estructural
          </h1>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#f1f5f9] border border-[#e2e8f0] rounded-lg">
          <button
            type="button"
            onClick={() => {
              setAuthMode('LOGIN');
              setErrorMsg('');
              setStatusMsg('');
            }}
            className={`py-2 px-3 rounded-md text-xs font-mono font-bold uppercase transition cursor-pointer ${
              authMode === 'LOGIN'
                ? 'bg-[#334155] text-white shadow-xs'
                : 'text-[#475569] hover:text-[#0f172a]'
            }`}
          >
            Acceso Operador
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('SANDBOX');
              setErrorMsg('');
              setStatusMsg('');
            }}
            className={`py-2 px-3 rounded-md text-xs font-mono font-bold uppercase transition cursor-pointer ${
              authMode === 'SANDBOX'
                ? 'bg-[#334155] text-white shadow-xs'
                : 'text-[#475569] hover:text-[#0f172a]'
            }`}
          >
            Alta Sandbox
          </button>
        </div>

        <div className="text-center space-y-1">
          <h2 className="text-sm font-bold uppercase text-[#0f172a] tracking-wide">
            {authMode === 'SANDBOX'
              ? 'Alta de Entorno Sandbox Multitenant'
              : 'Acceso a Nodo Multitenant y Bóveda D1'}
          </h2>
          <p className="text-xs text-[#475569] leading-relaxed max-w-lg mx-auto">
            {authMode === 'SANDBOX'
              ? 'Crea un entorno aislado para probar políticas DLP, SoA/FRIA y sellado forense.'
              : 'Inicia sesión con aislamiento estricto por cliente/tenant y vincula tu despliegue L7.'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 bg-[#fef2f2] border border-[#fecaca] text-[#b91c1c] text-xs rounded-lg text-center font-mono">
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div className="p-3 bg-[#f0fdfa] border border-[#99f6e4] text-[#0f766e] text-xs rounded-lg text-center font-mono font-semibold">
            {statusMsg}
          </div>
        )}

        <form onSubmit={handleActivationSubmit} className="space-y-4">
          {authMode === 'SANDBOX' && (
            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                Nombre del responsable:
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nombre y apellidos"
                className="w-full bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                Correo corporativo:
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operador@organizacion.es"
                className="w-full bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                Contraseña:
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                Cliente / Tenant ID:
              </label>
              <input
                type="text"
                list="saare-login-tenants"
                required={authMode === 'SANDBOX'}
                value={tenant}
                onChange={(e) => handleTenantInputChange(e.target.value)}
                placeholder="Identificador de cliente / tenant"
                className="w-full bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
              />
              {clientSuggestions.length > 0 && (
                <datalist id="saare-login-tenants">
                  {clientSuggestions.map((tId) => (
                    <option key={tId} value={tId} />
                  ))}
                </datalist>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                Rol de operador:
              </label>
              <select
                value={authMode === 'SANDBOX' ? 'CISO_ADMIN' : role}
                disabled={authMode === 'SANDBOX'}
                onChange={(e) => setRole(e.target.value)}
                className="w-full bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] font-semibold focus:outline-none focus:border-[#0f766e] cursor-pointer disabled:opacity-75"
              >
                <option value="CISO_ADMIN">CISO ADMIN (L4)</option>
                <option value="CISO_SECOPS_LEVEL_3">SECOPS (L3)</option>
                <option value="DPO_GRC_LEVEL_2">DPO GRC (L2)</option>
                <option value="BOARD_EXECUTIVE_LEVEL_1">EXECUTIVE (L1)</option>
                <option value="OPERATIONAL_AGENT_USER">AGENT (L0)</option>
              </select>
            </div>
          </div>

          <div className="p-4 bg-[#f8fafc] border border-[#cbd5e1] rounded-xl space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold text-[#0f172a] uppercase">
                Vinculación de Nodo y Despliegue
              </span>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-white border border-[#cbd5e1] text-[#475569]">
                {activeDeploySpec.badge}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                  Tipo de despliegue:
                </label>
                <select
                  value={deployType}
                  onChange={(e) => setDeployType(e.target.value)}
                  className="w-full bg-white border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] focus:outline-none focus:border-[#0f766e] cursor-pointer"
                >
                  {DEPLOY_PROFILES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                  API Key / LicenseKey (opcional):
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="API Key o LicenseKey del cliente"
                  className="w-full bg-white border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                API Gateway Endpoint:
              </label>
              <input
                type="text"
                value={gatewayEndpoint}
                onChange={(e) => setGatewayEndpoint(e.target.value)}
                placeholder="https://api.saare.es/api/v1/chat/completions"
                className="w-full bg-white border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                  Perfil de navegador / nodo:
                </label>
                <input
                  type="text"
                  value={browserProfile}
                  onChange={(e) => setBrowserProfile(e.target.value)}
                  placeholder={activeDeploySpec.defaultBrowserProfile}
                  className="w-full bg-white border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                  Perfil de cliente:
                </label>
                <input
                  type="text"
                  value={clientProfile}
                  onChange={(e) => setClientProfile(e.target.value)}
                  placeholder={activeDeploySpec.defaultClientProfile}
                  className="w-full bg-white border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
              <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={failClosed}
                  onChange={(e) => setFailClosed(e.target.checked)}
                  className="accent-[#0f766e] cursor-pointer w-4 h-4"
                />
                <span className="font-mono text-[11px]">
                  Modo Fail-Closed (bloquear si no hay red)
                </span>
              </label>

              <button
                type="button"
                disabled={linkingNode}
                onClick={handleLinkNode}
                className="px-4 py-2 bg-[#0f766e] hover:bg-[#115e59] disabled:bg-[#cbd5e1] text-white font-mono font-bold text-xs rounded-lg transition cursor-pointer"
              >
                {linkingNode ? 'Vinculando...' : `Vincular Nodo (${activeDeploySpec.label})`}
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2 pt-1">
            <input
              type="checkbox"
              id="terms"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 accent-[#334155] cursor-pointer w-4 h-4"
            />
            <label
              htmlFor="terms"
              className="text-[11px] text-[#475569] leading-snug cursor-pointer select-none"
            >
              Acepto los términos operativos del tenant y la trazabilidad de auditoría asociada a mi
              sesión.
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              onClick={
                onBack ||
                (() => {
                  setEmail('');
                  setPassword('');
                  setTenant('');
                  setApiKey('');
                  setErrorMsg('');
                  setStatusMsg('');
                })
              }
              className="w-full py-2.5 bg-white hover:bg-[#f8fafc] text-[#1e293b] border border-[#cbd5e1] rounded-lg text-xs font-semibold transition uppercase tracking-wider cursor-pointer"
            >
              {onBack ? 'Volver' : 'Limpiar'}
            </button>

            <button
              type="submit"
              disabled={!acceptedTerms || loading}
              className="w-full py-2.5 bg-[#334155] hover:bg-[#1e293b] disabled:bg-[#e2e8f0] disabled:text-[#64748b] text-white font-semibold rounded-lg text-xs transition uppercase tracking-wider shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading
                ? 'Procesando...'
                : authMode === 'SANDBOX'
                  ? 'Crear entorno y entrar'
                  : 'Activar sesión y entrar'}
            </button>
          </div>
        </form>

        {SAARE_CONFIG?.TRUST_ANCHOR && (
          <div className="text-center text-[10px] font-mono text-[#64748b] border-t border-[#e2e8f0] pt-3">
            Trust Anchor: {SAARE_CONFIG.TRUST_ANCHOR}
          </div>
        )}
      </div>
    </div>
  );
}