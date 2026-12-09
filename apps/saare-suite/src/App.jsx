import React, { useState, useEffect, useCallback } from 'react';
import LandingPage from './LandingPage';
import Login from './Login';

const MASTER_DEFAULT_ROLE = 'PLATFORM_ADMIN';

const PLAN_CATALOG = {
  SANDBOX_FREE: {
    id: 'SANDBOX_FREE',
    label: 'Acceso Inicial (2 Asientos)',
    defaultRole: 'CISO_ADMIN',
    defaultTenant: 'SANDBOX_TENANT',
    isPaid: false
  },
  STARTER_199: {
    id: 'STARTER_199',
    label: 'Starter (199 €/mes)',
    defaultRole: 'CISO_ADMIN',
    defaultTenant: 'ENTERPRISE_STARTER',
    isPaid: true
  },
  PROFESSIONAL_649: {
    id: 'PROFESSIONAL_649',
    label: 'Professional (649 €/mes)',
    defaultRole: 'CISO_ADMIN',
    defaultTenant: 'ENTERPRISE_PRO',
    isPaid: true
  },
  ENTERPRISE_1990: {
    id: 'ENTERPRISE_1990',
    label: 'Enterprise (1.990 €/mes)',
    defaultRole: 'CISO_ADMIN',
    defaultTenant: 'ENTERPRISE_CORE',
    isPaid: true
  }
};

export const normalizePlanId = (plan) => {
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
  return PLAN_CATALOG[raw] ? raw : 'SANDBOX_FREE';
};

const normalizeTenantId = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);

const readDualItem = (key = '') => {
  if (!key || typeof window === 'undefined') return '';
  try {
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
};

const writeDualItem = (key = '', value = '') => {
  if (!key || typeof window === 'undefined') return;
  try {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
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

function PrivacyPage({ onBack }) {
  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 p-8 font-sans max-w-4xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-cyan-400 hover:bg-slate-800 transition-colors cursor-pointer"
      >
        ← Volver al Inicio
      </button>
      <h1 className="text-3xl font-extrabold text-cyan-400 mb-4">Política de Privacidad</h1>
      <p className="text-slate-400 leading-relaxed text-sm">
        El tratamiento de datos se realiza conforme al RGPD (UE 2016/679) y la normativa aplicable. La evaluación de solicitudes opera en memoria sin retención innecesaria de contenidos sensibles.
      </p>
    </div>
  );
}

function TermsPage({ onBack }) {
  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 p-8 font-sans max-w-4xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-cyan-400 hover:bg-slate-800 transition-colors cursor-pointer"
      >
        ← Volver al Inicio
      </button>
      <h1 className="text-3xl font-extrabold text-cyan-400 mb-4">Términos y Condiciones</h1>
      <p className="text-slate-400 leading-relaxed text-sm">
        El acceso y uso del servicio se rigen por las condiciones de contratación y licencia aplicables a cada organización.
      </p>
    </div>
  );
}

function CookiesPage({ onBack }) {
  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 p-8 font-sans max-w-4xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-cyan-400 hover:bg-slate-800 transition-colors cursor-pointer"
      >
        ← Volver al Inicio
      </button>
      <h1 className="text-3xl font-extrabold text-cyan-400 mb-4">Política de Cookies</h1>
      <p className="text-slate-400 leading-relaxed text-sm">
        Este sitio utiliza exclusivamente cookies técnicas esenciales y almacenamiento local necesario para la sesión y el flujo de acceso.
      </p>
    </div>
  );
}

export default function App() {
  const [currentView, setCurrentView] = useState('LANDING');
  const [selectedPlan, setSelectedPlan] = useState('SANDBOX_FREE');

  const getConsoleBaseUrl = () => {
    const isLocal =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    const defaultConsoleUrl = isLocal
      ? 'http://127.0.0.1:5173'
      : window.location.hostname.includes('pages.dev')
        ? 'https://saare-console.pages.dev'
        : 'https://console.saare.es';

    return (import.meta.env.VITE_CONSOLE_URL || defaultConsoleUrl).replace(/\/$/, '');
  };

  const handleNavigateToConsole = useCallback((planKey = 'LOGIN', sessionOverrides = null) => {
    const consoleUrl = getConsoleBaseUrl();
    const isLoginDirect = planKey === 'LOGIN';
    const normalizedPlan = normalizePlanId(
      sessionOverrides?.plan ||
        readDualItem('saare_plan_id') ||
        readDualItem('saare_user_plan') ||
        planKey
    );
    const planMeta = PLAN_CATALOG[normalizedPlan] || PLAN_CATALOG.SANDBOX_FREE;

    const rawTenant =
      sessionOverrides?.tenantId ||
      sessionOverrides?.tenantName ||
      readDualItem('saare_tenant_domain') ||
      readDualItem('saare_tenant') ||
      (isLoginDirect ? '' : planMeta.defaultTenant);

    const activeTenant = normalizeTenantId(rawTenant);

    const candidateRole = String(
      sessionOverrides?.role || readDualItem('saare_user_role') || planMeta.defaultRole || ''
    ).trim();

    const isMasterAdmin =
      Boolean(sessionOverrides?.isMasterAdmin) ||
      Boolean(sessionOverrides?.allProcessesOpen) ||
      candidateRole === MASTER_DEFAULT_ROLE ||
      readDualItem('saare_master_admin') === 'true';

    const activeRole = isMasterAdmin ? MASTER_DEFAULT_ROLE : candidateRole;

    const activeEmail = String(
      sessionOverrides?.email || readDualItem('saare_user_email') || ''
    )
      .trim()
      .toLowerCase();

    if (activeTenant) {
      writeDualItem('saare_tenant_domain', activeTenant);
      writeDualItem('saare_tenant', activeTenant);
    }
    if (activeRole) {
      writeDualItem('saare_user_role', activeRole);
    }
    if (activeEmail) {
      writeDualItem('saare_user_email', activeEmail);
    }

    if (isMasterAdmin) {
      writeDualItem('saare_master_admin', 'true');
      writeDualItem('saare_can_grant_seats', 'true');
      writeDualItem('saare_all_processes_open', 'true');
    }

    if (isLoginDirect) {
      const params = new URLSearchParams();
      if (activeTenant) params.set('tenant', activeTenant);
      if (activeRole) params.set('role', activeRole);
      if (isMasterAdmin) {
        params.set('master', '1');
        params.set('seats', 'open');
      }
      const query = params.toString();
      window.location.href = query ? `${consoleUrl}/?${query}` : `${consoleUrl}/`;
      return;
    }

    writeDualItem('saare_plan_id', normalizedPlan);
    writeDualItem('saare_user_plan', normalizedPlan);

    const params = new URLSearchParams({
      ...(normalizedPlan === 'SANDBOX_FREE' && !isMasterAdmin ? { mode: 'sandbox' } : {}),
      plan: normalizedPlan,
      ...(activeTenant ? { tenant: activeTenant } : {}),
      ...(activeRole ? { role: activeRole } : {}),
      ...(isMasterAdmin ? { master: '1', seats: 'open' } : {}),
      source: 'saare_suite'
    });

    window.location.href = `${consoleUrl}/?${params.toString()}`;
  }, []);

  const handleOpenLogin = useCallback((planKey = 'SANDBOX_FREE') => {
    setSelectedPlan(normalizePlanId(planKey));
    setCurrentView('LOGIN');
  }, []);

  const handleOpenLegal = (viewName) => {
    if (['privacy', 'terms', 'cookies'].includes(viewName.toLowerCase())) {
      setCurrentView(viewName.toUpperCase());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBackToLanding = () => {
    setCurrentView('LANDING');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const planParam = params.get('plan');
    const modeParam = params.get('mode');
    const successParam = params.get('success') || params.get('checkout');
    const sessionId = params.get('session_id');

    if (successParam === 'true' || successParam === 'success' || sessionId) {
      handleNavigateToConsole(normalizePlanId(planParam || 'PROFESSIONAL_649'));
    } else if (modeParam === 'sandbox') {
      handleNavigateToConsole('SANDBOX_FREE');
    } else if (planParam) {
      const normalized = normalizePlanId(planParam);
      setSelectedPlan(normalized);
      handleOpenLogin(normalized);
    }
  }, [handleNavigateToConsole, handleOpenLogin]);

  if (currentView === 'LOGIN') {
    return (
      <Login
        initialPlan={selectedPlan}
        onLoginSuccess={(sessionUser) =>
          handleNavigateToConsole(sessionUser?.plan || selectedPlan || 'LOGIN', sessionUser)
        }
        onBack={handleBackToLanding}
      />
    );
  }

  if (currentView === 'PRIVACY') {
    return <PrivacyPage onBack={handleBackToLanding} />;
  }

  if (currentView === 'TERMS') {
    return <TermsPage onBack={handleBackToLanding} />;
  }

  if (currentView === 'COOKIES') {
    return <CookiesPage onBack={handleBackToLanding} />;
  }

  return (
    <LandingPage
      selectedPlan={selectedPlan}
      onNavigateToLogin={handleOpenLogin}
      onSelectPlan={handleNavigateToConsole}
      onNavigateToConsole={handleNavigateToConsole}
      onNavigateToLegal={handleOpenLegal}
    />
  );
}