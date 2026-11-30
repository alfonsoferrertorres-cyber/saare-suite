import React, { useState, useEffect } from 'react';
import LandingPage from './LandingPage';
import Login from './Login';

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

  const handleNavigateToConsole = (planKey = 'LOGIN', sessionOverrides = null) => {
    const consoleUrl = getConsoleBaseUrl();
    const activeTenant =
      sessionOverrides?.tenantId ||
      sessionOverrides?.tenantName ||
      localStorage.getItem('saare_tenant_domain') ||
      localStorage.getItem('saare_tenant') ||
      '';
    const activeRole =
      sessionOverrides?.role ||
      localStorage.getItem('saare_user_role') ||
      'CISO_ADMIN';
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

    if (planKey === 'LOGIN') {
      const params = new URLSearchParams();
      if (activeTenant) params.set('tenant', activeTenant);
      if (activeRole) params.set('role', activeRole);
      const query = params.toString();
      window.location.href = query ? `${consoleUrl}/?${query}` : `${consoleUrl}/`;
      return;
    }

    if (planKey === 'SANDBOX_FREE' || planKey === 'DISCOVER_FREE') {
      localStorage.setItem('saare_user_plan', 'SANDBOX_FREE');
      const params = new URLSearchParams({
        mode: 'sandbox',
        plan: 'SANDBOX_FREE',
        source: 'saare_suite',
        ...(activeTenant ? { tenant: activeTenant } : {}),
        ...(activeRole ? { role: activeRole } : {})
      });
      window.location.href = `${consoleUrl}/?${params.toString()}`;
      return;
    }

    const planConfigMap = {
      STARTER_199: { role: activeRole || 'CISO_ADMIN', tenant: activeTenant || 'ENTERPRISE_STARTER' },
      COMPLIANCE_249: { role: activeRole || 'CISO_ADMIN', tenant: activeTenant || 'ENTERPRISE_COMPLIANCE' },
      PROFESSIONAL_649: { role: activeRole || 'CISO_ADMIN', tenant: activeTenant || 'ENTERPRISE_PRO' },
      ENTERPRISE_1990: { role: activeRole || 'CISO_ADMIN', tenant: activeTenant || 'ENTERPRISE_CORE' },
      ENTERPRISE_1500: { role: activeRole || 'CISO_ADMIN', tenant: activeTenant || 'ENTERPRISE_CORE' }
    };

    const targetConfig = planConfigMap[planKey] || {
      role: activeRole || 'CISO_ADMIN',
      tenant: activeTenant || 'ENTERPRISE_PRO'
    };

    const queryParams = new URLSearchParams({
      plan: planKey,
      tenant: targetConfig.tenant,
      role: targetConfig.role,
      source: 'saare_suite'
    });

    localStorage.setItem('saare_user_plan', planKey);
    localStorage.setItem('saare_user_role', targetConfig.role);
    localStorage.setItem('saare_tenant_domain', targetConfig.tenant);

    window.location.href = `${consoleUrl}/?${queryParams.toString()}`;
  };

  const handleOpenLogin = (planKey = 'SANDBOX_FREE') => {
    setSelectedPlan(planKey);
    setCurrentView('LOGIN');
  };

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
      handleNavigateToConsole(planParam || 'PROFESSIONAL_649');
    } else if (modeParam === 'sandbox') {
      handleNavigateToConsole('SANDBOX_FREE');
    } else if (planParam) {
      setSelectedPlan(planParam);
      handleOpenLogin(planParam);
    }
  }, []);

  if (currentView === 'LOGIN') {
    return (
      <Login
        initialPlan={selectedPlan}
        onLoginSuccess={(sessionUser) => handleNavigateToConsole('LOGIN', sessionUser)}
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