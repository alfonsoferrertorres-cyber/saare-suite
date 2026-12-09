import React, { useState } from 'react';

const B2B_PLANS = [
  {
    id: 'STARTER_249',
    name: 'Equipo Ágil / PyME',
    price: '249',
    period: '/mes',
    description: 'Protección perimetral esencial para equipos que adoptan IA generativa bajo RGPD.',
    badge: null,
    features: [
      'Hasta 10 asientos operativos (RBAC)',
      'Extensión L7 Proxy (Chrome, Edge, Brave)',
      'Sanitización automática de PII y API Keys en RAM',
      '10.000 inspecciones ex-ante / mes',
      'Bóveda de evidencias D1 aislada por Tenant'
    ],
    ctaText: 'Contratar Plan Equipo',
    stripePaymentLink: import.meta.env.VITE_STRIPE_LINK_STARTER || ''
  },
  {
    id: 'PROFESSIONAL_649',
    name: 'Corporate GRC',
    price: '649',
    period: '/mes',
    description: 'Gobernanza integral auditada para cumplimiento EU AI Act, DORA y secretos empresariales.',
    badge: 'MÁS DEMANDADO',
    highlighted: true,
    features: [
      'Hasta 50 asientos ejecutivos (CISO, DPO, Auditor)',
      'Despliegue silencioso masivo vía GPO (.reg)',
      '100.000 inspecciones ex-ante / mes',
      'Anclaje periódico de Raíces Merkle + Safe Creative',
      'Generación de informes FRIA y exportación PDF oficial',
      'Reglas DLP personalizadas por organización'
    ],
    ctaText: 'Activar Corporate GRC',
    stripePaymentLink: import.meta.env.VITE_STRIPE_LINK_PRO || ''
  },
  {
    id: 'ENTERPRISE_CUSTOM',
    name: 'Enterprise & Sector Público',
    price: 'A medida',
    period: '',
    description: 'Infraestructura dedicada, integración SIEM y soporte para licitaciones / Kit Consulting.',
    badge: 'SOBERANÍA TOTAL',
    features: [
      'Asientos y volumen de trazas ilimitados',
      'Enrutamiento hacia modelos On-Premise / Ollama',
      'Exportación en tiempo real hacia SIEM corporativo',
      'Alertas críticas multicanal CPaaS con failover',
      'Paquetes documentales para subvenciones públicas',
      'SLA garantizado 99.95% y soporte CISO 24/7'
    ],
    ctaText: 'Solicitar Despliegue Dedicado',
    stripePaymentLink: ''
  }
];

function resolveControlPlaneRoot() {
  const raw =
    import.meta.env.VITE_CONTROL_PLANE_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    'https://api.saare.es';
  return String(raw)
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
}

function resolveConsoleUrl() {
  const raw = import.meta.env.VITE_CONSOLE_URL || 'https://console.saare.es';
  return String(raw).trim().replace(/\/+$/, '');
}

function isSafeHttpsUrl(rawUrl = '') {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const PricingPlans = () => {
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [companyName, setCompanyName] = useState('');
  const [corporateEmail, setCorporateEmail] = useState('');
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const handleSelectPlan = (plan) => {
    setSelectedPlan(plan);
    setStatusMessage('');
  };

  const handleCheckoutSubmit = async (e) => {
    e.preventDefault();
    const cleanCompany = companyName.trim();
    const cleanEmail = corporateEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanCompany || !selectedPlan) return;

    setIsRedirecting(true);
    setStatusMessage('');

    const prefix =
      cleanCompany
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .substring(0, 18) || 'ORG';
    const generatedTenantId = `TNT_${prefix}_${Date.now().toString(36).toUpperCase()}`;

    try {
      const cpRoot = resolveControlPlaneRoot();
      const consoleBase = resolveConsoleUrl();

      if (selectedPlan.id === 'ENTERPRISE_CUSTOM') {
        const evalRes = await fetch(`${cpRoot}/api/v1/evaluation`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-saare-tenant': generatedTenantId
          },
          body: JSON.stringify({
            workEmail: cleanEmail,
            company: cleanCompany,
            tenantId: generatedTenantId,
            interest: selectedPlan.id,
            requirement: `Solicitud de despliegue dedicado (${selectedPlan.name})`
          })
        });
        const evalData = await evalRes.json().catch(() => ({}));
        setStatusMessage(
          evalRes.ok
            ? `Solicitud de despliegue dedicada registrada (Ref: ${evalData.requestId || generatedTenantId}). Nuestro equipo contactará con ${cleanEmail}.`
            : 'No se pudo registrar la solicitud dedicada. Inténtalo de nuevo.'
        );
        return;
      }

      if (selectedPlan.stripePaymentLink && isSafeHttpsUrl(selectedPlan.stripePaymentLink)) {
        const url = new URL(selectedPlan.stripePaymentLink);
        url.searchParams.set('prefilled_email', cleanEmail);
        url.searchParams.set('client_reference_id', `${generatedTenantId}__${selectedPlan.id}`);
        window.location.href = url.toString();
        return;
      }

      const res = await fetch(`${cpRoot}/api/v1/billing/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-saare-tenant': generatedTenantId
        },
        body: JSON.stringify({
          planId: selectedPlan.id,
          tenantId: generatedTenantId,
          companyName: cleanCompany,
          email: cleanEmail,
          successUrl: `${consoleBase}/?checkout=success&tenant=${encodeURIComponent(generatedTenantId)}`,
          cancelUrl: `${consoleBase}/?checkout=cancelled&tenant=${encodeURIComponent(generatedTenantId)}`
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMessage(data?.message || 'No se pudo iniciar la sesión de contratación.');
        return;
      }

      const resolvedTenant = data.tenantId || generatedTenantId;
      if (data.checkoutUrl && isSafeHttpsUrl(data.checkoutUrl)) {
        window.location.href = data.checkoutUrl;
        return;
      }

      setStatusMessage(
        `Tenant ${resolvedTenant} preparado para ${cleanCompany}. Redirigiendo a la consola...`
      );
      setTimeout(() => {
        window.location.href = `${consoleBase}/?tenant=${encodeURIComponent(resolvedTenant)}&checkout=${data.simulated ? 'simulated' : 'pending'}`;
      }, 1500);
    } catch {
      setStatusMessage('Error al conectar con la pasarela de aprovisionamiento. Inténtalo de nuevo.');
    } finally {
      setIsRedirecting(false);
    }
  };

  return (
    <section id="pricing" className="py-24 bg-slate-950 text-white px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Licenciamiento Corporativo y Aprovisionamiento Inmediato
          </h2>
          <p className="mt-4 text-slate-400 text-lg">
            Cada suscripción aprovisiona tu espacio aislado en Cloudflare D1 y habilita el emparejamiento con la extensión L7.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch">
          {B2B_PLANS.map((plan) => (
            <div
              key={plan.id}
              className={`flex flex-col justify-between rounded-2xl p-8 border transition ${
                plan.highlighted
                  ? 'bg-slate-900 border-cyan-500 shadow-2xl shadow-cyan-500/10 relative'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              {plan.badge && (
                <span className="inline-block self-start px-3 py-1 rounded-full text-xs font-extrabold tracking-wider uppercase bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 mb-4">
                  {plan.badge}
                </span>
              )}

              <div>
                <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                <p className="mt-2 text-sm text-slate-400 min-h-[40px]">{plan.description}</p>

                <div className="mt-6 flex items-baseline gap-1">
                  <span className="text-4xl font-extrabold text-white">
                    {plan.price !== 'A medida' ? `${plan.price} €` : plan.price}
                  </span>
                  {plan.period && <span className="text-sm text-slate-400">{plan.period} + IVA</span>}
                </div>

                <ul className="mt-8 space-y-3.5 text-sm text-slate-300 border-t border-slate-800 pt-6">
                  {plan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="text-emerald-400 font-bold mt-0.5">✓</span>
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleSelectPlan(plan)}
                className={`mt-8 w-full py-3.5 px-5 rounded-lg font-extrabold text-sm uppercase tracking-wider transition cursor-pointer ${
                  plan.highlighted
                    ? 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                }`}
              >
                {plan.ctaText}
              </button>
            </div>
          ))}
        </div>

        {selectedPlan && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-extrabold text-cyan-400">
                  Aprovisionar Tenant · {selectedPlan.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedPlan(null)}
                  className="text-slate-400 hover:text-white text-sm font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <p className="text-xs text-slate-400 mb-5">
                Introduce los datos de tu organización para reservar tu identificador aislado antes de continuar.
              </p>

              <form onSubmit={handleCheckoutSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-300 mb-1">
                    Organización / Razón Social
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Finanzas Ibérica S.A."
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-300 mb-1">
                    Email del Custodio Principal (CISO / Admin)
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="ciso@tuempresa.es"
                    value={corporateEmail}
                    onChange={(e) => setCorporateEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-cyan-500"
                  />
                </div>

                {statusMessage && (
                  <div className="p-3 rounded-lg bg-cyan-950/60 border border-cyan-500/40 text-cyan-300 text-xs">
                    {statusMessage}
                  </div>
                )}

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedPlan(null)}
                    className="w-1/3 py-2.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold uppercase cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isRedirecting}
                    className="w-2/3 py-2.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 text-xs font-extrabold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {isRedirecting ? 'Conectando...' : 'Continuar →'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export default PricingPlans;