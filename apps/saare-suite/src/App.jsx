import React, { useState, useEffect, useCallback } from 'react';
import LandingPage from './LandingPage';
import Login from './Login';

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
    const normalizedPlan = normalizePlanId(sessionOverrides?.plan || planKey);
    const planMeta = PLAN_CATALOG[normalizedPlan] || PLAN_CATALOG.SANDBOX_FREE;

    const activeTenant =
      sessionOverrides?.tenantId ||
      sessionOverrides?.tenantName ||
      localStorage.getItem('saare_tenant_domain') ||
      localStorage.getItem('saare_tenant') ||
      (isLoginDirect ? '' : planMeta.defaultTenant);

    const activeRole =
      sessionOverrides?.role ||
      localStorage.getItem('saare_user_role') ||
      planMeta.defaultRole;

    const activeEmail =
      sessionOverrides?.email ||
      localStorage.getItem('saare_user_email') ||
      '';

    if (activeTenant) {
      localStorage.setItem('saare_tenant_domain', activeTenant);
      localStorage.setItem('saare_tenant', activeTenant);
      sessionStorage.setItem('saare_tenant_domain', activeTenant);
      sessionStorage.setItem('saare_tenant', activeTenant);
    }
    if (activeRole) {
      localStorage.setItem('saare_user_role', activeRole);
      sessionStorage.setItem('saare_user_role', activeRole);
    }
    if (activeEmail) {
      localStorage.setItem('saare_user_email', activeEmail);
      sessionStorage.setItem('saare_user_email', activeEmail);
    }

    if (isLoginDirect) {
      const params = new URLSearchParams();
      if (activeTenant) params.set('tenant', activeTenant);
      if (activeRole) params.set('role', activeRole);
      const query = params.toString();
      window.location.href = query ? `${consoleUrl}/?${query}` : `${consoleUrl}/`;
      return;
    }

    localStorage.setItem('saare_plan_id', normalizedPlan);
    localStorage.setItem('saare_user_plan', normalizedPlan);
    sessionStorage.setItem('saare_plan_id', normalizedPlan);
    sessionStorage.setItem('saare_user_plan', normalizedPlan);

    const params = new URLSearchParams({
      ...(normalizedPlan === 'SANDBOX_FREE' ? { mode: 'sandbox' } : {}),
      plan: normalizedPlan,
      ...(activeTenant ? { tenant: activeTenant } : {}),
      ...(activeRole ? { role: activeRole } : {}),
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