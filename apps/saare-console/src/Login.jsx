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
    <div className="min-h-screen bg-[#e9eaec] flex items-center justify-center p-4 font-sans text-[#1a1d20]">
      <div className="bg-[#f6f6f5] border border-[#c8ccd1] rounded-2xl max-w-xl w-full p-8 shadow-xl space-y-6">
        <div className="p-4 bg-[#e4e2dc] border border-[#c8ccd1] rounded-xl text-center">
          <h1 className="text-base font-black text-[#1a1d20] tracking-wider uppercase">
            Sistema de Alineamiento, Auditoría y Resiliencia Estructural
          </h1>
          <p className="text-[11px] text-[#4a5258] font-mono mt-1">
            S.A.A.R.E. CONSOLE GRC &amp; COMPLIANCE
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-[#e4e2dc] border border-[#c8ccd1] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setAuthMode('LOGIN');
              setErrorMsg('');
            }}
            className={`py-2.5 px-3 rounded-lg text-xs font-mono font-bold uppercase transition cursor-pointer ${
              authMode === 'LOGIN'
                ? 'bg-[#4a5258] text-[#f6f6f5] border border-[#1a1d20]'
                : 'text-[#4a5258] hover:text-[#1a1d20]'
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
            className={`py-2.5 px-3 rounded-lg text-xs font-mono font-bold uppercase transition cursor-pointer ${
              authMode === 'SANDBOX'
                ? 'bg-[#4a5258] text-[#f6f6f5] border border-[#1a1d20]'
                : 'text-[#4a5258] hover:text-[#1a1d20]'
            }`}
          >
            Alta Sandbox
          </button>
        </div>

        <div className="text-center space-y-1.5">
          <h2 className="text-base font-extrabold uppercase text-[#1a1d20] tracking-wide">
            {authMode === 'SANDBOX'
              ? 'ALTA DE ENTORNO SANDBOX MULTITENANT'
              : 'ACCESO A NODO MULTITENANT Y BÓVEDA D1'}
          </h2>
          <p className="text-xs text-[#4a5258] leading-relaxed max-w-md mx-auto">
            {authMode === 'SANDBOX'
              ? 'Crea un entorno aislado para probar políticas DLP, SoA/FRIA y sellado forense.'
              : 'Inicia sesión con aislamiento estricto por tenant y trazabilidad de auditoría.'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 bg-[#e4e2dc] border border-[#4a5258] text-[#1a1d20] text-xs rounded-lg text-center font-mono">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleActivationSubmit} className="space-y-4">
          {authMode === 'SANDBOX' && (
            <div>
              <label className="block text-[11px] font-mono font-bold text-[#4a5258] uppercase mb-1">
                NOMBRE DEL RESPONSABLE:
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nombre y apellidos"
                className="w-full bg-white border border-[#b5b7b9] rounded-lg px-3 py-2.5 text-xs font-mono text-[#1a1d20] placeholder:text-[#6c737c] focus:outline-none focus:border-[#4a5258]"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-mono font-bold text-[#4a5258] uppercase mb-1">
              CORREO CORPORATIVO:
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operador@organizacion.es"
              className="w-full bg-white border border-[#b5b7b9] rounded-lg px-3 py-2.5 text-xs font-mono text-[#1a1d20] placeholder:text-[#6c737c] focus:outline-none focus:border-[#4a5258]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono font-bold text-[#4a5258] uppercase mb-1">
              CONTRASEÑA:
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full bg-white border border-[#b5b7b9] rounded-lg px-3 py-2.5 text-xs font-mono text-[#1a1d20] placeholder:text-[#6c737c] focus:outline-none focus:border-[#4a5258]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono font-bold text-[#4a5258] uppercase mb-1">
                TENANT / ORGANIZACIÓN:
              </label>
              <input
                type="text"
                required={authMode === 'SANDBOX'}
                value={tenant}
                onChange={(e) => setTenant(e.target.value)}
                placeholder={
                  authMode === 'SANDBOX' ? 'Ej. ORG_CLIENT_01' : 'Opcional si va en el perfil'
                }
                className="w-full bg-white border border-[#b5b7b9] rounded-lg px-3 py-2.5 text-xs font-mono text-[#1a1d20] placeholder:text-[#6c737c] focus:outline-none focus:border-[#4a5258]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono font-bold text-[#4a5258] uppercase mb-1">
                ROL DE OPERADOR:
              </label>
              <select
                value={authMode === 'SANDBOX' ? 'CISO_ADMIN' : role}
                disabled={authMode === 'SANDBOX'}
                onChange={(e) => setRole(e.target.value)}
                className="w-full bg-white border border-[#b5b7b9] rounded-lg px-3 py-2.5 text-xs font-mono text-[#1a1d20] font-bold focus:outline-none focus:border-[#4a5258] cursor-pointer disabled:opacity-80"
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
              className="mt-0.5 accent-[#4a5258] cursor-pointer w-4 h-4"
            />
            <label
              htmlFor="terms"
              className="text-[11px] text-[#4a5258] leading-snug cursor-pointer select-none"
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
              className="w-full py-3 bg-[#e4e2dc] hover:bg-[#d8dadf] text-[#1a1d20] border border-[#b5b7b9] rounded-xl text-xs font-bold transition uppercase tracking-wider cursor-pointer"
            >
              {onBack ? 'VOLVER' : 'LIMPIAR'}
            </button>

            <button
              type="submit"
              disabled={!acceptedTerms || loading}
              className="w-full py-3 bg-[#4a5258] hover:bg-[#1a1d20] disabled:bg-[#c8ccd1] disabled:text-[#4a5258] text-[#f6f6f5] font-black rounded-xl text-xs transition uppercase tracking-wider shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading
                ? 'PROCESANDO...'
                : authMode === 'SANDBOX'
                  ? 'CREAR ENTORNO Y ENTRAR'
                  : 'ACTIVAR SESIÓN Y ENTRAR'}
            </button>
          </div>
        </form>

        {SAARE_CONFIG?.TRUST_ANCHOR && (
          <div className="text-center text-[10px] font-mono text-[#6c737c] border-t border-[#c8ccd1] pt-3">
            Trust Anchor: {SAARE_CONFIG.TRUST_ANCHOR}
          </div>
        )}
      </div>
    </div>
  );
}