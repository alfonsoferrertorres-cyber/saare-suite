// saare-console/src/Login.jsx — Acceso y aprovisionamiento de sesión multitenant
import React, { useState } from 'react';
import { api, sanitizeTenantCode, isValidTenantCode } from './services/apiService';
import { SAARE_CONFIG } from './config/saareState';

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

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
      ? import.meta.env?.VITE_CONTROL_PLANE_URL || import.meta.env?.VITE_API_URL
      : '';
  return String(
    envUrl || SAARE_CONFIG?.CONTROL_PLANE_URL || SAARE_CONFIG?.API_BASE_URL || 'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
}

export default function Login({ onLoginSuccess, onBack, selectedPlan = '' }) {
  const [authMode, setAuthMode] = useState('LOGIN');
  const [email, setEmail] = useState(() => getDualStorage('saare_user_email') || '');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [tenant, setTenant] = useState(
    () => getDualStorage('saare_tenant_domain') || getDualStorage('saare_tenant') || ''
  );
  const [role, setRole] = useState(() => getDualStorage('saare_user_role') || 'CISO_ADMIN');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const persistSession = ({ token, userEmail, userRole, tenantDomain, planId, apiKey }) => {
    const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
    const cleanTenant = isValidTenantCode(tenantDomain) ? normalizeTenant(tenantDomain) : '';

    setDualStorage(LOGGED_OUT_FLAG_KEY, '');

    if (cleanToken) {
      setDualStorage('saare_token', cleanToken);
      setDualStorage('saare_auth_token', cleanToken);
      if (typeof api.setToken === 'function') {
        api.setToken(cleanToken, { tenantId: cleanTenant });
      }
    }
    if (userEmail) setDualStorage('saare_user_email', String(userEmail).trim().toLowerCase());
    if (userRole) setDualStorage('saare_user_role', String(userRole).trim());
    if (cleanTenant) {
      setDualStorage('saare_tenant_domain', cleanTenant);
      setDualStorage('saare_tenant', cleanTenant);
      if (typeof api.setTenant === 'function') {
        api.setTenant(cleanTenant);
      }
    }
    if (planId) setDualStorage('saare_plan_id', String(planId).trim());
    if (apiKey) setDualStorage('saare_api_key', String(apiKey).trim());
    setDualStorage('saare_consent_accepted', 'true');
  };

  const handleActivationSubmit = async (e) => {
    e.preventDefault();
    if (!acceptedTerms) {
      setErrorMsg('Debe aceptar los términos operativos del tenant para continuar.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanTenant = isValidTenantCode(tenant) ? normalizeTenant(tenant) : '';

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
            password: password.trim()
          })
        });

        const data = await parseJsonSafely(res);
        if (!res.ok || !data.success || !data.token) {
          throw new Error(
            data.message || data.error || `Error ${res.status} al aprovisionar el entorno.`
          );
        }

        const provisionedTenant = isValidTenantCode(data.user?.tenantId)
          ? normalizeTenant(data.user.tenantId)
          : cleanTenant;
        const provisionedRole = data.user?.role || 'CISO_ADMIN';

        persistSession({
          token: data.token,
          userEmail: cleanEmail,
          userRole: provisionedRole,
          tenantDomain: provisionedTenant,
          planId: data.user?.planId || selectedPlan,
          apiKey: data.user?.apiKey
        });

        setLoading(false);
        if (typeof onLoginSuccess === 'function') {
          onLoginSuccess({
            token: data.token,
            email: cleanEmail,
            role: provisionedRole,
            tenantName: provisionedTenant,
            tenantId: provisionedTenant,
            apiKey: data.user?.apiKey,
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

      persistSession({
        token,
        userEmail: verifiedEmail,
        userRole: verifiedRole,
        tenantDomain: verifiedTenant,
        planId: verifiedPlan,
        apiKey: authResponse?.user?.apiKey
      });

      setLoading(false);
      if (typeof onLoginSuccess === 'function') {
        onLoginSuccess({
          token,
          email: verifiedEmail,
          role: verifiedRole,
          tenantName: verifiedTenant,
          tenantId: verifiedTenant,
          apiKey: authResponse?.user?.apiKey,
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
      <div className="bg-white border border-[#e2e8f0] rounded-xl max-w-xl w-full p-7 shadow-sm space-y-5">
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
          <p className="text-xs text-[#475569] leading-relaxed max-w-md mx-auto">
            {authMode === 'SANDBOX'
              ? 'Crea un entorno aislado para probar políticas DLP, SoA/FRIA y sellado forense.'
              : 'Inicia sesión con aislamiento estricto por tenant y trazabilidad de auditoría.'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 bg-[#fef2f2] border border-[#fecaca] text-[#b91c1c] text-xs rounded-lg text-center font-mono">
            {errorMsg}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono font-bold text-[#475569] uppercase mb-1">
                Tenant / Organización:
              </label>
              <input
                type="text"
                required={authMode === 'SANDBOX'}
                value={tenant}
                onChange={(e) => setTenant(e.target.value)}
                placeholder={
                  authMode === 'SANDBOX' ? 'Ej. ORG_CLIENT_01' : 'Opcional si va en el perfil'
                }
                className="w-full bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:outline-none focus:border-[#0f766e]"
              />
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
                  setErrorMsg('');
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