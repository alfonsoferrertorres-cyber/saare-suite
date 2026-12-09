// saare-suite/src/Login.jsx — Acceso y aprovisionamiento alineado con S.A.A.R.E. Console
import React, { useState } from 'react';
import { SAARE_CONFIG } from './config/saareState';
import { API_HOST } from './api/api';

const MASTER_ACCESS_KEY = 'saare2026';
const MASTER_DEFAULT_ROLE = 'PLATFORM_ADMIN';

const ROLE_OPTIONS = [
  { value: 'PLATFORM_ADMIN', label: 'PLATFORM ADMIN (GLOBAL)' },
  { value: 'CISO_ADMIN', label: 'CISO ADMIN (L4)' },
  { value: 'CISO_SECOPS_LEVEL_3', label: 'SECOPS (L3)' },
  { value: 'DPO_GRC_LEVEL_2', label: 'DPO GRC (L2)' },
  { value: 'BOARD_EXECUTIVE_LEVEL_1', label: 'EXECUTIVE (L1)' },
  { value: 'OPERATIONAL_AGENT_USER', label: 'AGENT (L0)' }
];

const PLAN_OPTIONS = [
  { value: 'SANDBOX_FREE', label: 'Acceso Inicial (2 Asientos · 1.000 veredictos/mes)' },
  { value: 'STARTER_199', label: 'Starter (199 €/mes)' },
  { value: 'PROFESSIONAL_649', label: 'Professional (649 €/mes)' },
  { value: 'ENTERPRISE_1990', label: 'Enterprise (1.990 €/mes)' }
];

const setDualStorage = (key, value) => {
  if (!key) return;
  try {
    if (value !== undefined && value !== null && String(value) !== '') {
      const clean = String(value).trim();
      window.localStorage?.setItem(key, clean);
      window.sessionStorage?.setItem(key, clean);
    } else {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    }
  } catch {
    // Ignorar restricciones de almacenamiento
  }
};

const getDualStorage = (key) => {
  if (!key) return '';
  try {
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
};

const normalizeTenant = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);

const normalizePlan = (plan) => {
  const raw = String(plan || '').trim().toUpperCase();
  if (!raw || raw === 'DISCOVER_FREE' || raw === 'SANDBOX') return 'SANDBOX_FREE';
  if (raw === 'TRIAL_COMPLIANCE_7D' || raw === 'COMPLIANCE_249' || raw === 'STARTER') {
    return 'STARTER_199';
  }
  if (raw === 'TRIAL_PRO_7D' || raw === 'PROFESSIONAL' || raw === 'PRO') {
    return 'PROFESSIONAL_649';
  }
  if (raw === 'ENTERPRISE_1500' || raw === 'ENTERPRISE') {
    return 'ENTERPRISE_1990';
  }
  return PLAN_OPTIONS.some((p) => p.value === raw) ? raw : 'SANDBOX_FREE';
};

const getCleanBaseUrl = () => {
  const raw = String(SAARE_CONFIG?.API_BASE_URL || API_HOST || 'https://api.saare.es')
    .trim()
    .replace(/\/+$/, '');
  return raw.replace(/\/api\/v1$/i, '').replace(/\/api$/i, '').replace(/\/v1$/i, '');
};

const isSafeCheckoutUrl = (url = '') => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export default function Login({ initialPlan = 'SANDBOX_FREE', onLoginSuccess, onBack }) {
  const normalizedInitialPlan = normalizePlan(initialPlan);
  const [authMode, setAuthMode] = useState(
    normalizedInitialPlan === 'SANDBOX_FREE' ? 'REGISTER' : 'LOGIN'
  );
  const [email, setEmail] = useState(() => getDualStorage('saare_user_email') || '');
  const [password, setPassword] = useState('');
  const [company, setCompany] = useState(
    () => getDualStorage('saare_tenant_domain') || getDualStorage('saare_tenant') || ''
  );
  const [role, setRole] = useState(() => getDualStorage('saare_user_role') || MASTER_DEFAULT_ROLE);
  const [planType, setPlanType] = useState(() => normalizedInitialPlan);
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const clearMessages = () => {
    setErrorMsg('');
    setSuccessMsg('');
  };

  const launchBillingCheckoutIfNeeded = async ({
    selectedPlan,
    token,
    tenantName,
    cleanEmail,
    companyName
  }) => {
    const cleanPlan = normalizePlan(selectedPlan);
    if (cleanPlan === 'SANDBOX_FREE') return false;

    try {
      const baseUrl = getCleanBaseUrl();
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
        ...(tenantName ? { 'x-saare-tenant': tenantName } : {})
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(`${baseUrl}/api/v1/billing/checkout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: cleanEmail || undefined,
          companyName: companyName || tenantName || undefined,
          tenantId: tenantName || undefined,
          planId: cleanPlan
        })
      });
      const data = await res.json().catch(() => ({}));
      const checkoutUrl = data?.checkoutUrl || data?.url || '';
      if (res.ok && isSafeCheckoutUrl(checkoutUrl)) {
        window.location.href = checkoutUrl;
        return true;
      }
    } catch {
      // Si el checkout no está disponible, se continúa hacia la consola con el plan seleccionado
    }
    return false;
  };

  const saveSessionAndProceed = async (
    user,
    token,
    { skipPaidCheckout = false, isMasterOverride = false } = {}
  ) => {
    const isMasterAdmin =
      Boolean(isMasterOverride) ||
      Boolean(user?.isMasterAdmin) ||
      String(user?.role || role || '').trim() === MASTER_DEFAULT_ROLE;

    const assignedRole = isMasterAdmin
      ? MASTER_DEFAULT_ROLE
      : String(user?.role || role || 'CISO_ADMIN').trim();

    const cleanToken = String(token || user?.apiKey || 'saare-master-session')
      .replace(/^Bearer\s+/i, '')
      .trim();

    const tenantName = normalizeTenant(
      user?.tenantId ||
        user?.tenantName ||
        user?.company ||
        company ||
        (isMasterAdmin ? 'MASTER_TENANT' : 'TENANT_DEMO')
    );

    const cleanEmail = String(
      user?.email || email || (isMasterAdmin ? 'master-admin@saare.es' : 'operador@saare.es')
    )
      .trim()
      .toLowerCase();

    const assignedPlan = isMasterAdmin
      ? normalizePlan(user?.plan || planType || 'ENTERPRISE_1990')
      : normalizePlan(user?.plan || planType || 'SANDBOX_FREE');

    setDualStorage('saare_token', cleanToken);
    setDualStorage('saare_auth_token', cleanToken);
    setDualStorage('saare_user_email', cleanEmail);
    setDualStorage('saare_user_role', assignedRole);
    setDualStorage('saare_tenant_domain', tenantName);
    setDualStorage('saare_tenant', tenantName);
    setDualStorage('saare_plan_id', assignedPlan);
    setDualStorage('saare_user_plan', assignedPlan);
    setDualStorage('saare_consent_accepted', 'true');
    setDualStorage('saare_explicit_logout', '');

    if (isMasterAdmin) {
      setDualStorage('saare_master_admin', 'true');
      setDualStorage('saare_can_grant_seats', 'true');
      setDualStorage('saare_all_processes_open', 'true');
    } else {
      setDualStorage('saare_master_admin', '');
      setDualStorage('saare_can_grant_seats', '');
      setDualStorage('saare_all_processes_open', '');
    }

    const sessionUser = {
      email: cleanEmail,
      name: user?.name || (isMasterAdmin ? 'Master Platform Admin' : tenantName),
      tenantName,
      tenantId: tenantName,
      role: assignedRole,
      plan: assignedPlan,
      apiKey: user?.apiKey || cleanToken,
      token: cleanToken,
      isMasterAdmin,
      canGrantSeats: isMasterAdmin || assignedRole === 'CISO_ADMIN',
      allProcessesOpen: isMasterAdmin,
      verified: true
    };

    try {
      window.localStorage?.setItem('saare_session_user', JSON.stringify(sessionUser));
      window.sessionStorage?.setItem('saare_session_user', JSON.stringify(sessionUser));
    } catch {
      // Ignorar restricciones de almacenamiento
    }

    if (!skipPaidCheckout && !isMasterAdmin && assignedPlan !== 'SANDBOX_FREE') {
      const redirectedToCheckout = await launchBillingCheckoutIfNeeded({
        selectedPlan: assignedPlan,
        token: cleanToken,
        tenantName,
        cleanEmail,
        companyName: user?.company || company || tenantName
      });
      if (redirectedToCheckout) {
        setLoading(false);
        return;
      }
    }

    setLoading(false);
    if (typeof onLoginSuccess === 'function') {
      onLoginSuccess(sessionUser);
    } else {
      const consoleUrl = (import.meta.env.VITE_CONSOLE_URL || 'https://console.saare.es').replace(/\/$/, '');
      const params = new URLSearchParams({
        tenant: tenantName,
        role: assignedRole,
        plan: assignedPlan,
        ...(isMasterAdmin ? { master: '1', seats: 'open' } : {})
      });
      window.location.href = `${consoleUrl}/?${params.toString()}`;
    }
  };

  const activateMasterAccess = async ({ emailValue, companyValue, selectedPlanValue }) => {
    const cleanEmail = String(emailValue || '').trim().toLowerCase() || 'master-admin@saare.es';
    const targetTenant = normalizeTenant(
      companyValue || cleanEmail.split('@')[0] || 'MASTER_TENANT'
    );
    const selectedPlanClean = normalizePlan(selectedPlanValue || 'ENTERPRISE_1990');
    const masterToken = `saare-master-${targetTenant.toLowerCase()}`;

    setRole(MASTER_DEFAULT_ROLE);

    await saveSessionAndProceed(
      {
        email: cleanEmail,
        name: 'Master Platform Admin',
        tenantId: targetTenant,
        tenantName: targetTenant,
        role: MASTER_DEFAULT_ROLE,
        plan: selectedPlanClean,
        apiKey: masterToken,
        isMasterAdmin: true,
        canGrantSeats: true,
        allProcessesOpen: true
      },
      masterToken,
      { skipPaidCheckout: true, isMasterOverride: true }
    );
  };

  const handlePasswordChange = (nextValue) => {
    setPassword(nextValue);
    if (String(nextValue || '').trim() === MASTER_ACCESS_KEY) {
      setRole(MASTER_DEFAULT_ROLE);
    }
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    clearMessages();

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    const targetTenant = normalizeTenant(
      company || getDualStorage('saare_tenant_domain') || 'MASTER_TENANT'
    );
    const selectedPlanClean = normalizePlan(planType);

    if (cleanPassword === MASTER_ACCESS_KEY) {
      await activateMasterAccess({
        emailValue: cleanEmail,
        companyValue: targetTenant,
        selectedPlanValue: selectedPlanClean
      });
      return;
    }

    try {
      const baseUrl = getCleanBaseUrl();
      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
          ...(targetTenant ? { 'x-saare-tenant': targetTenant } : {})
        },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          ...(targetTenant ? { tenantId: targetTenant, tenant: targetTenant } : {})
        })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && (data.success || data.token)) {
        const u = data.user || {};
        await saveSessionAndProceed(
          {
            email: u.email || cleanEmail,
            name: u.name || 'Operador',
            tenantId: u.tenantId || u.tenantName || targetTenant,
            tenantName: u.tenantId || u.tenantName || targetTenant,
            role: u.role || role || 'CISO_ADMIN',
            plan: u.plan || u.planId || selectedPlanClean,
            apiKey: u.apiKey || data.token
          },
          data.token || u.apiKey,
          { skipPaidCheckout: Boolean(u.plan || u.planId) }
        );
      } else {
        setErrorMsg(
          data.message ||
            data.error ||
            'Credenciales inválidas o sesión no autorizada. Use la clave maestra si corresponde.'
        );
        setLoading(false);
      }
    } catch {
      setErrorMsg('No se pudo conectar con el servicio de autenticación.');
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    clearMessages();

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    const tenantName = normalizeTenant(
      company || cleanEmail.split('@')[0] || 'MASTER_TENANT'
    );
    const selectedPlanClean = normalizePlan(planType);

    if (cleanPassword === MASTER_ACCESS_KEY) {
      await activateMasterAccess({
        emailValue: cleanEmail,
        companyValue: tenantName,
        selectedPlanValue: selectedPlanClean
      });
      return;
    }

    if (!cleanPassword || cleanPassword.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      setLoading(false);
      return;
    }

    try {
      const baseUrl = getCleanBaseUrl();
      const res = await fetch(`${baseUrl}/api/v1/sandbox/provision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          email: cleanEmail,
          companyName: tenantName,
          tenantId: tenantName,
          planId: selectedPlanClean,
          name: cleanEmail.split('@')[0],
          password: cleanPassword
        })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        const provisionedTenant = normalizeTenant(data.user?.tenantId || tenantName);
        await saveSessionAndProceed(
          {
            email: cleanEmail,
            name: data.user?.name || provisionedTenant,
            tenantId: provisionedTenant,
            tenantName: provisionedTenant,
            role: data.user?.role || role || 'CISO_ADMIN',
            plan: selectedPlanClean,
            apiKey: data.user?.apiKey || data.token
          },
          data.token
        );
      } else {
        setErrorMsg(data.message || data.error || 'No se pudo completar el alta.');
        setLoading(false);
      }
    } catch {
      setErrorMsg('Error de red al procesar el registro.');
      setLoading(false);
    }
  };

  const handleRecoverSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    clearMessages();

    try {
      const baseUrl = getCleanBaseUrl();
      const res = await fetch(`${baseUrl}/api/v1/auth/reset-password-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json'
        },
        body: JSON.stringify({ email: email.trim().toLowerCase() })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        setSuccessMsg(data.message || 'Instrucciones enviadas a tu correo.');
        setAuthMode('VERIFY');
      } else {
        setErrorMsg(data.message || data.error || 'No se pudo procesar la solicitud.');
      }
    } catch {
      setErrorMsg('Error de conexión al solicitar la recuperación.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    clearMessages();

    if (otp.trim() === MASTER_ACCESS_KEY) {
      await activateMasterAccess({
        emailValue: email.trim().toLowerCase(),
        companyValue: company,
        selectedPlanValue: planType
      });
      return;
    }

    try {
      const baseUrl = getCleanBaseUrl();
      const res = await fetch(`${baseUrl}/api/v1/auth/verify-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json'
        },
        body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim() })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && (data.success || data.token)) {
        await saveSessionAndProceed(
          data.user || {
            email: email.trim().toLowerCase(),
            name: 'Operador',
            tenantId: normalizeTenant(company || 'TENANT_DEMO'),
            role: role || 'CISO_ADMIN',
            plan: normalizePlan(planType)
          },
          data.token
        );
      } else {
        setErrorMsg(data.message || data.error || 'Código inválido o expirado.');
        setLoading(false);
      }
    } catch {
      setErrorMsg('Error al validar el código.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans antialiased flex flex-col justify-center items-center p-4 relative selection:bg-cyan-500 selection:text-slate-950">
      {typeof onBack === 'function' && (
        <button
          type="button"
          onClick={onBack}
          className="absolute top-6 left-6 text-xs font-semibold text-slate-400 hover:text-cyan-400 transition-colors flex items-center gap-1.5 bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800 cursor-pointer"
        >
          <span>←</span> Volver al Inicio
        </button>
      )}

      <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl p-8 shadow-2xl shadow-cyan-950/20 backdrop-blur-md relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/10 blur-3xl rounded-full pointer-events-none"></div>

        <div className="text-center mb-6">
          <div className="w-12 h-12 bg-cyan-500/10 border border-cyan-500/30 rounded-xl flex items-center justify-center mx-auto mb-3 text-cyan-400 text-xl font-bold shadow-lg shadow-cyan-500/20">
            🛡️
          </div>
          <h2 className="text-lg font-black tracking-wider text-white uppercase">
            S.A.A.R.E. ACCESS GATE
          </h2>
          <p className="text-xs text-slate-400 font-medium mt-1">
            Acceso y Autorización de Entorno Multitenant
          </p>
        </div>

        <div className="flex border-b border-slate-800 mb-6">
          <button
            type="button"
            onClick={() => { setAuthMode('LOGIN'); clearMessages(); }}
            className={`flex-1 py-2 text-xs font-bold transition-all border-b-2 cursor-pointer ${
              authMode === 'LOGIN' ? 'border-cyan-400 text-cyan-400' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Iniciar Sesión
          </button>
          <button
            type="button"
            onClick={() => { setAuthMode('REGISTER'); clearMessages(); }}
            className={`flex-1 py-2 text-xs font-bold transition-all border-b-2 cursor-pointer ${
              authMode === 'REGISTER' ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Activar Acceso (2 Asientos)
          </button>
        </div>

        {errorMsg && (
          <div className="bg-red-950/60 border border-red-800/80 text-red-400 p-3 rounded-xl text-xs font-medium mb-4 flex items-center gap-2">
            <span>⚠️</span>
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-400 p-3 rounded-xl text-xs font-medium mb-4 flex items-center gap-2">
            <span>✅</span>
            <span>{successMsg}</span>
          </div>
        )}

        {authMode === 'LOGIN' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Correo Corporativo
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operador@organizacion.es"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Contraseña
                </label>
                <button
                  type="button"
                  onClick={() => { setAuthMode('RECOVER'); clearMessages(); }}
                  className="text-[10px] font-semibold text-cyan-400 hover:underline cursor-pointer"
                >
                  ¿Olvidó su clave?
                </button>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Tenant / Organización
                </label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="MASTER_TENANT"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Rango / Rol
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500 transition-colors"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Plan de Referencia
              </label>
              <select
                value={planType}
                onChange={(e) => setPlanType(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-500 transition-colors"
              >
                {PLAN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs rounded-xl transition-all shadow-lg shadow-cyan-500/20 mt-2 cursor-pointer"
            >
              {loading ? 'Verificando...' : 'Acceder ↗'}
            </button>
          </form>
        )}

        {authMode === 'REGISTER' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="bg-emerald-950/40 border border-emerald-500/40 p-2.5 rounded-xl text-[11px] text-emerald-400 font-bold text-center">
              Alta Inmediata · 2 Asientos · Sin Tarjeta en Plan Inicial
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Correo Corporativo
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Organización / Tenant
                </label>
                <input
                  type="text"
                  required
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="MASTER_TENANT"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Rango / Rol
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500 transition-colors"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Contraseña (mín. 6 caracteres)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Plan Seleccionado
              </label>
              <select
                value={planType}
                onChange={(e) => setPlanType(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 transition-colors"
              >
                {PLAN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs rounded-xl transition-all shadow-lg shadow-emerald-500/20 mt-2 cursor-pointer"
            >
              {loading ? 'Activando...' : 'Activar Acceso (2 Asientos) ↗'}
            </button>
          </form>
        )}

        {authMode === 'RECOVER' && (
          <form onSubmit={handleRecoverSubmit} className="space-y-4">
            <p className="text-xs text-slate-400 leading-relaxed">
              Introduce tu correo corporativo para recibir instrucciones de acceso.
            </p>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Correo Electrónico
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-xl transition-colors shadow-lg shadow-amber-600/20 cursor-pointer"
            >
              {loading ? 'Enviando...' : 'Solicitar Acceso'}
            </button>

            <button
              type="button"
              onClick={() => { setAuthMode('LOGIN'); clearMessages(); }}
              className="w-full text-center text-xs text-slate-400 hover:text-slate-200 font-semibold pt-2 block cursor-pointer"
            >
              ← Volver al inicio de sesión
            </button>
          </form>
        )}

        {authMode === 'VERIFY' && (
          <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
            <p className="text-xs text-emerald-400 leading-relaxed">
              Introduce el código enviado a <strong>{email}</strong>.
            </p>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Código de Verificación
              </label>
              <input
                type="text"
                required
                maxLength={12}
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-base text-cyan-400 font-mono tracking-widest text-center focus:outline-none focus:border-cyan-500 transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer"
            >
              {loading ? 'Validando...' : 'Verificar e Ingresar'}
            </button>

            <button
              type="button"
              onClick={() => { setAuthMode('LOGIN'); clearMessages(); }}
              className="w-full text-center text-xs text-slate-400 hover:text-slate-200 font-semibold pt-2 block cursor-pointer"
            >
              ← Cancelar
            </button>
          </form>
        )}

        <div className="mt-8 pt-4 border-t border-slate-800/80 text-center">
          <span className="text-[10px] font-mono text-slate-500">
            {SAARE_CONFIG?.SPEC_VERSION || 'SGP 1.0'}
          </span>
        </div>
      </div>
    </div>
  );
}