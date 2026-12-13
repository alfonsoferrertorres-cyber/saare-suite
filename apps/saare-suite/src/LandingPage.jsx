import React, { useState, useEffect } from 'react';
import PricingSection from './components/PricingSection';
import { API_HOST } from './api/api';
import { normalizePlanId } from './App';

const NAV_ITEMS = [
  { label: 'Arquitectura', href: '#motor' },
  { label: 'Diferenciación', href: '#diferenciacion' },
  { label: 'Integración', href: '#integracion' },
  { label: 'Validación', href: '#templates' },
  { label: 'Licenciamiento', href: '#pricing' },
];

const getCleanApiBase = () => {
  const raw = String(API_HOST || 'https://api.saare.es').trim().replace(/\/+$/, '');
  return raw.replace(/\/api\/v1$/i, '').replace(/\/v1$/i, '');
};

export default function LandingPage({ onNavigateToLogin, onSelectPlan, onNavigateToLegal }) {
  const [cookiesAccepted, setCookiesAccepted] = useState(false);

  const [evaluationForm, setEvaluationForm] = useState({
    workEmail: '',
    company: '',
    role: 'CISO',
    aiSystems: '1-5',
    requirement: '',
    privacyAccepted: false,
  });

  const [formStatus, setFormStatus] = useState('IDLE');
  const [formMessage, setFormMessage] = useState('');

  useEffect(() => {
    if (localStorage.getItem('saare_cookies_consent')) {
      setCookiesAccepted(true);
    }
  }, []);

  const handleAcceptCookies = () => {
    localStorage.setItem('saare_cookies_consent', 'true');
    setCookiesAccepted(true);
  };

  const handleDownloadPdf = (pdfFileName) => {
    const baseUrl = getCleanApiBase();
    const pdfUrl = `${baseUrl}/api/v1/report/pdf?file=${encodeURIComponent(pdfFileName)}`;
    window.open(pdfUrl, '_blank', 'noopener,noreferrer');
  };

  const updateEvaluationField = (field, value) => {
    setEvaluationForm((current) => ({ ...current, [field]: value }));
  };

  const handleEvaluationSubmit = async (event) => {
    event.preventDefault();
    if (!evaluationForm.workEmail.trim() || !evaluationForm.company.trim() || !evaluationForm.privacyAccepted) return;

    setFormStatus('SUBMITTING');
    setFormMessage('');

    const baseUrl = getCleanApiBase();
    const requestId = `eval-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    try {
      const response = await fetch(`${baseUrl}/api/v1/evaluation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
          'X-Request-ID': requestId,
        },
        body: JSON.stringify({
          workEmail: evaluationForm.workEmail.trim().toLowerCase(),
          company: evaluationForm.company.trim(),
          role: evaluationForm.role,
          aiSystems: evaluationForm.aiSystems,
          requirement: evaluationForm.requirement.trim(),
        }),
      });

      if (!response.ok) throw new Error('No se pudo enviar la solicitud de evaluación.');

      setFormStatus('SUCCESS');
      setFormMessage('Solicitud recibida correctamente. Nuestro equipo se pondrá en contacto para programar la evaluación.');
    } catch (error) {
      setFormStatus('ERROR');
      setFormMessage(error?.message || 'No se pudo conectar con el servicio.');
    }
  };

  const handleAction = (plan = 'SANDBOX_FREE') => {
    if (plan === 'LOGIN') {
      if (typeof onSelectPlan === 'function') {
        onSelectPlan('LOGIN');
      } else if (typeof onNavigateToLogin === 'function') {
        onNavigateToLogin('LOGIN');
      } else {
        window.location.href = 'https://console.saare.es/';
      }
      return;
    }

    const normalizedPlan = normalizePlanId(plan);
    if (typeof onSelectPlan === 'function') {
      onSelectPlan(normalizedPlan);
    } else if (typeof onNavigateToLogin === 'function') {
      onNavigateToLogin(normalizedPlan);
    } else if (normalizedPlan === 'SANDBOX_FREE') {
      window.location.href = 'https://console.saare.es/?mode=sandbox&plan=SANDBOX_FREE&source=saare_suite';
    } else {
      window.location.href = `https://console.saare.es/?plan=${encodeURIComponent(normalizedPlan)}&source=saare_suite`;
    }
  };

  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 font-sans antialiased selection:bg-[#38BDDB] selection:text-slate-950">
      <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-[#030712]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <a href="#top" className="flex items-center gap-3 group">
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 border border-slate-800 p-1.5 shadow-md transition-transform group-hover:scale-105">
              <img
                src="/favicon.ico"
                alt="S.A.A.R.E. Logo"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="leading-none">
              <div className="text-sm font-extrabold tracking-[0.16em] text-white">S.A.A.R.E.</div>
              <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.24em] text-cyan-400">Infraestructura de Gobernanza Ex Ante</div>
            </div>
          </a>

          <nav className="hidden lg:flex items-center gap-8 text-xs font-semibold uppercase tracking-wider text-slate-300">
            {NAV_ITEMS.map((item) => (
              <a key={item.href} href={item.href} className="transition-colors hover:text-cyan-400">
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleAction('LOGIN')}
              className="rounded-lg px-3.5 py-2 text-xs font-bold text-slate-300 transition-colors hover:text-white cursor-pointer"
            >
              Acceso Consola
            </button>
            <button
              type="button"
              onClick={() => handleAction('SANDBOX_FREE')}
              className="inline-flex items-center rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition-all hover:bg-emerald-400 cursor-pointer"
            >
              Activar Acceso (2 Asientos)
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="relative overflow-hidden border-b border-slate-800/80 bg-gradient-to-b from-[#0B132B] via-[#050B18] to-[#030712] py-20 lg:py-28">
          <div className="mx-auto max-w-7xl px-6 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-cyan-500/10 border border-cyan-500/30 px-3.5 py-1 text-[10px] font-bold uppercase tracking-widest text-cyan-400">
                GOBERNANZA EX ANTE · SOBERANÍA TECNOLÓGICA · EVIDENCIA VERIFICABLE
              </div>
              <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.1]">
                Controla la IA antes de que tus <span className="text-[#38BDDB]">datos salgan</span>
              </h1>
              <p className="mt-6 text-base sm:text-lg text-slate-300 leading-relaxed">
                S.A.A.R.E. es una infraestructura de gobernanza y control preventivo para sistemas de inteligencia artificial. Evalúa las solicitudes antes de su envío a los modelos, aplica políticas de seguridad y genera evidencias verificables de las operaciones.
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Un único plano de control para tus sistemas de IA. Independiente del modelo. Bajo tus políticas.
              </p>

              <div className="mt-8 flex flex-wrap gap-4">
                <button
                  type="button"
                  onClick={() => handleAction('SANDBOX_FREE')}
                  className="rounded-xl bg-emerald-500 px-7 py-3.5 text-sm font-extrabold text-slate-950 shadow-xl shadow-emerald-500/20 transition-all hover:bg-emerald-400 inline-block text-center cursor-pointer"
                >
                  Activar Acceso (2 Asientos)
                </button>
                <a
                  href="#evaluation"
                  className="rounded-xl bg-[#38BDDB] px-7 py-3.5 text-sm font-bold text-slate-950 shadow-xl shadow-cyan-500/20 transition-all hover:bg-cyan-400 inline-block text-center"
                >
                  Solicitar evaluación
                </a>
                <a
                  href="#integracion"
                  className="rounded-xl border border-cyan-500/40 bg-slate-900/80 px-7 py-3.5 text-sm font-semibold text-cyan-300 transition-all hover:bg-slate-800 inline-block text-center"
                >
                  Integración Directa
                </a>
              </div>
              <p className="mt-4 text-[11px] text-slate-500 font-mono">
                Compatible con proveedores externos y despliegues propios según la configuración de red.
              </p>
            </div>

            <div className="relative flex justify-center">
              <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0A101E] p-6 shadow-2xl font-mono">
                <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4">
                  <span className="text-xs uppercase tracking-widest text-slate-400">Flujo Preventivo Perimetral</span>
                  <span className="rounded bg-cyan-500/10 border border-cyan-500/30 px-2.5 py-1 text-[10px] font-bold text-cyan-400">ACTIVO</span>
                </div>
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl bg-slate-900/90 p-3.5 border border-slate-800/80 flex items-center justify-between">
                    <span className="text-slate-300">01. Solicitud Entrante</span>
                    <span className="font-bold text-slate-200">Captura en Origen</span>
                  </div>
                  <div className="rounded-xl bg-slate-900/90 p-3.5 border border-slate-800/80 flex items-center justify-between">
                    <span className="text-slate-300">02. Evaluación Ex Ante</span>
                    <span className="font-bold text-cyan-400">Filtrado en Memoria</span>
                  </div>
                  <div className="rounded-xl bg-slate-900/90 p-3.5 border border-slate-800/80 flex items-center justify-between">
                    <span className="text-slate-300">03. Destino de Inferencia</span>
                    <span className="font-bold text-purple-400">Enrutamiento Controlado</span>
                  </div>
                  <div className="rounded-xl bg-slate-900/90 p-3.5 border border-slate-800/80 flex items-center justify-between">
                    <span className="text-slate-300">04. Registro de Evidencia</span>
                    <span className="font-bold text-emerald-400">Integridad Criptográfica</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-b border-slate-800/80 py-20 bg-slate-950">
          <div className="mx-auto max-w-7xl px-6">
            <div className="max-w-3xl mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">01. EL PROBLEMA</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">La gobernanza no debería empezar después del incidente</h2>
              <p className="text-slate-400 mt-3 text-sm leading-relaxed">
                Cuando una organización utiliza modelos de IA, necesita controlar qué información se comparte, qué políticas se aplican y cómo se demuestra lo ocurrido. S.A.A.R.E. sitúa el control antes de que la información salga hacia el modelo.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  title: 'Exposición de información',
                  desc: 'Detección y tratamiento de datos sensibles antes del envío al modelo.',
                },
                {
                  title: 'Pérdida de control',
                  desc: 'Aplicación centralizada de políticas sobre los flujos de interacción con la IA.',
                },
                {
                  title: 'Trazabilidad insuficiente',
                  desc: 'Generación de registros y evidencias estructuradas para revisión técnica.',
                },
                {
                  title: 'Dependencia tecnológica',
                  desc: 'Separación entre las políticas de gobernanza y el modelo utilizado.',
                },
              ].map((item, idx) => (
                <div key={idx} className="rounded-2xl border border-slate-800 bg-[#0A101E] p-6 flex flex-col justify-between">
                  <h3 className="text-base font-bold text-white mb-2">{item.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="motor" className="border-b border-slate-800/80 py-20 bg-[#060A17]">
          <div className="mx-auto max-w-7xl px-6">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">02. LA ARQUITECTURA</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Tres capas. Un mismo principio: control antes de ejecución.</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8 relative">
                <div className="absolute top-6 right-6 font-mono text-xl font-black text-cyan-500/40">01</div>
                <h3 className="text-lg font-bold text-white mb-3">Control preventivo</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Evalúa las solicitudes antes de su envío al modelo de IA para prevenir fugas de datos, detectar información sensible y aplicar políticas de seguridad.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8 relative">
                <div className="absolute top-6 right-6 font-mono text-xl font-black text-cyan-500/40">02</div>
                <h3 className="text-lg font-bold text-white mb-3">Soberanía de políticas</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Las reglas y políticas de validación se gestionan de forma independiente respecto al proveedor de IA, evitando dependencia de un único modelo.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8 relative">
                <div className="absolute top-6 right-6 font-mono text-xl font-black text-cyan-500/40">03</div>
                <h3 className="text-lg font-bold text-white mb-3">Evidencia verificable</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Genera trazas consolidadas y mecanismos criptográficos de verificación de integridad para auditoría y revisión técnica.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="diferenciacion" className="border-b border-slate-800/80 py-20 bg-slate-950">
          <div className="mx-auto max-w-7xl px-6">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">03. DIFERENCIACIÓN</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Control técnico de los flujos de IA.</h2>
              <p className="text-slate-400 mt-3 text-sm">La diferencia está en dónde se aplica el control y cómo se demuestra.</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-300 font-mono">
                    <th className="py-4 px-6 uppercase tracking-wider">Capacidad</th>
                    <th className="py-4 px-6 uppercase tracking-wider">Qué aporta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-400">
                  <tr className="hover:bg-slate-900/40">
                    <td className="py-4 px-6 font-bold text-white">Filtrado ex ante</td>
                    <td className="py-4 px-6">Evalúa la información antes de su envío al modelo.</td>
                  </tr>
                  <tr className="hover:bg-slate-900/40">
                    <td className="py-4 px-6 font-bold text-white">Protección de datos</td>
                    <td className="py-4 px-6">Aplica controles para detectar y tratar información sensible.</td>
                  </tr>
                  <tr className="hover:bg-slate-900/40">
                    <td className="py-4 px-6 font-bold text-white">Políticas independientes del modelo</td>
                    <td className="py-4 px-6">Separa la gobernanza de la elección del proveedor de IA.</td>
                  </tr>
                  <tr className="hover:bg-slate-900/40">
                    <td className="py-4 px-6 font-bold text-white">Evidencias criptográficas</td>
                    <td className="py-4 px-6">Permite verificar la integridad de los registros generados.</td>
                  </tr>
                  <tr className="hover:bg-slate-900/40">
                    <td className="py-4 px-6 font-bold text-white">Arquitectura de auditoría</td>
                    <td className="py-4 px-6">Facilita la revisión de eventos y la investigación técnica.</td>
                  </tr>
                  <tr className="hover:bg-slate-900/40">
                    <td className="py-4 px-6 font-bold text-white">Licenciamiento escalable</td>
                    <td className="py-4 px-6">Adapta la capacidad a pymes, integradores y organizaciones corporativas.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="integracion" className="border-b border-slate-800/80 py-20 bg-[#060A17]">
          <div className="mx-auto max-w-7xl px-6">
            <div className="max-w-3xl mb-12">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">04. INTEGRACIÓN DIRECTA</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Conecte su aplicación al punto de control</h2>
              <p className="text-slate-400 mt-3 text-sm leading-relaxed">
                Dirija sus solicitudes de IA al endpoint de control de S.A.A.R.E. para aplicar sus políticas de validación y registro sin alterar su flujo operativo.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-bold text-white">Configuración de Destino API</h3>
                    <span className="rounded bg-cyan-500/10 border border-cyan-500/30 px-2.5 py-1 text-[10px] font-bold text-cyan-400 font-mono">DIRECTO</span>
                  </div>
                  <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                    Configure la URL base de su cliente HTTP o SDK hacia el servicio de S.A.A.R.E.:
                  </p>
                  <div className="rounded-xl bg-slate-950 p-4 border border-slate-800 font-mono text-xs text-cyan-300 mb-4">
                    https://api.saare.es/v1/proxy/llm
                  </div>
                  <p className="text-xs text-slate-400 mb-2 font-semibold">Cabeceras de solicitud:</p>
                  <ul className="space-y-1.5 text-xs text-slate-300 font-mono list-disc list-inside">
                    <li><span className="text-slate-400">Authorization:</span> Bearer &lt;TOKEN&gt;</li>
                    <li><span className="text-slate-400">x-saare-tenant:</span> &lt;TENANT_ID&gt;</li>
                    <li><span className="text-slate-400">x-saare-provider:</span> &lt;PROVEEDOR&gt;</li>
                  </ul>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-800/80 text-[11px] text-slate-500">
                  Evaluación previa al envío con registro verificable de la operación.
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-bold text-white">Petición HTTP</h3>
                    <span className="rounded bg-purple-500/10 border border-purple-500/30 px-2.5 py-1 text-[10px] font-bold text-purple-400 font-mono">HTTPS</span>
                  </div>
                  <p className="text-xs text-slate-400 mb-3 leading-relaxed">
                    Envíe solicitudes POST en formato JSON al endpoint de control de S.A.A.R.E.:
                  </p>
                  <pre className="rounded-xl bg-slate-950 p-4 border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto leading-relaxed">
{`POST https://api.saare.es/v1/proxy/llm
Content-Type: application/json
Authorization: Bearer <TOKEN>
x-saare-tenant: <TENANT_ID>
x-saare-provider: <PROVEEDOR>`}
                  </pre>
                </div>
                <div className="mt-4 pt-4 border-t border-slate-800/80 text-[11px] text-slate-500">
                  Respuesta inmediata con el resultado de la evaluación y trazabilidad asociada.
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="legal-guarantee" className="border-b border-slate-800/80 py-20 bg-[#030712]">
          <div className="mx-auto max-w-7xl px-6">
            <div className="max-w-3xl mb-12">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">05. GOBERNANZA Y CUMPLIMIENTO</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Prepara tus procesos de IA para una supervisión demostrable</h2>
              <p className="text-slate-400 mt-3 text-sm leading-relaxed">
                S.A.A.R.E. apoya la implantación de controles técnicos y procesos de gobernanza relacionados con:
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-10">
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-6">
                <h3 className="text-sm font-bold text-white mb-2">Reglamento Europeo de IA (AI Act)</h3>
                <p className="text-xs text-slate-400">Apoyo técnico para sistemas de IA de alto riesgo y transparencia.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-6">
                <h3 className="text-sm font-bold text-white mb-2">RGPD y Privacidad</h3>
                <p className="text-xs text-slate-400">Mitigación de riesgos en el tratamiento de datos personales en flujos de IA.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-6">
                <h3 className="text-sm font-bold text-white mb-2">ISO/IEC 42001</h3>
                <p className="text-xs text-slate-400">Sistemas de gestión de inteligencia artificial y control operativo.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-6">
                <h3 className="text-sm font-bold text-white mb-2">DORA y PCI DSS</h3>
                <p className="text-xs text-slate-400">Controles de seguridad para entornos financieros y críticos.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-6 md:col-span-2">
                <h3 className="text-sm font-bold text-white mb-2">Gestión de Evidencias Digitales</h3>
                <p className="text-xs text-slate-400">Identificación, preservación y verificación de registros orientados a auditoría.</p>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-6 text-xs text-amber-200/80 leading-relaxed font-mono">
              <p className="font-bold mb-1">Nota legal y regulatoria:</p>
              La aplicabilidad de cada requisito depende del uso de la IA, la actividad de la organización, el marco normativo y la configuración implantada. S.A.A.R.E. aporta capacidades técnicas de apoyo a la gobernanza y no sustituye una certificación ni garantiza por sí sola el cumplimiento normativo.
            </div>

            <div className="mt-8 text-center">
              <a
                href="#evaluation"
                className="inline-flex items-center rounded-xl bg-slate-900 border border-cyan-500/40 px-6 py-3 text-xs font-bold text-cyan-300 hover:bg-slate-800 transition-all"
              >
                Solicitar evaluación técnica
              </a>
            </div>
          </div>
        </section>

        <section id="pricing" className="border-b border-slate-800/80 py-20 bg-[#060A17]">
          <div className="mx-auto max-w-7xl px-6">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">06. LICENCIAMIENTO</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Empieza con el alcance que necesitas. Escala cuando tu operación lo requiera.</h2>
              <p className="text-slate-400 mt-3 text-sm">Precios en euros, IVA no incluido. Alta con validación por correo (TTL 15 min), emisión de tenant_id y clave sk-saare-..., 2 asientos iniciales (hasta 1.000 veredictos/mes) sin tarjeta.</p>
            </div>

            <PricingSection onSelectPlan={handleAction} />
          </div>
        </section>

        <section className="border-b border-slate-800/80 py-20 bg-slate-950">
          <div className="mx-auto max-w-7xl px-6">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">07. PARA QUIÉN ES S.A.A.R.E.</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Una infraestructura para organizaciones que necesitan gobernar la IA de forma operativa.</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8">
                <h3 className="text-base font-bold text-white mb-3">Empresas B2B y SaaS</h3>
                <p className="text-sm text-slate-400 leading-relaxed">Controla los flujos de información y establece políticas para las interacciones con modelos de IA.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8">
                <h3 className="text-base font-bold text-white mb-3">Integradores y Consultoras</h3>
                <p className="text-sm text-slate-400 leading-relaxed">Incorpora una capa de gobernanza a las soluciones de IA que implantas para tus clientes.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8">
                <h3 className="text-base font-bold text-white mb-3">Equipos de Seguridad y GRC</h3>
                <p className="text-sm text-slate-400 leading-relaxed">Añade controles preventivos y mecanismos de trazabilidad a tu arquitectura de seguridad.</p>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0A101E] p-8">
                <h3 className="text-base font-bold text-white mb-3">Organizaciones Corporativas</h3>
                <p className="text-sm text-slate-400 leading-relaxed">Evalúa despliegues dedicados, integración con sistemas existentes y requisitos de auditoría.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="templates" className="border-b border-slate-800/80 py-20 bg-[#060A17]">
          <div className="mx-auto max-w-7xl px-6">
            <div className="max-w-3xl mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">08. VALIDACIÓN TÉCNICA</span>
              <h2 className="text-3xl font-black text-white sm:text-4xl mt-3">Las capacidades deben poder demostrarse</h2>
              <p className="text-slate-400 mt-3 text-sm leading-relaxed">
                La evaluación técnica de S.A.A.R.E. se apoya en controles y verificaciones objetivas sobre el flujo de solicitudes y registros.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
              {[
                'Filtrado de solicitudes antes del envío al proveedor',
                'Verificación de políticas aplicadas',
                'Tratamiento de información sensible',
                'Verificación criptográfica de registros y firmas',
                'Sellado temporal de eventos',
                'Control de retención y eliminación de datos',
                'Medición de latencia en operación',
              ].map((testItem, idx) => (
                <div key={idx} className="rounded-xl border border-slate-800 bg-[#0A101E] p-5 flex items-start gap-3">
                  <span className="text-cyan-400 font-mono text-sm">✓</span>
                  <span className="text-xs text-slate-300 leading-relaxed">{testItem}</span>
                </div>
              ))}
            </div>

            <div className="text-center">
              <button
                type="button"
                onClick={() => handleDownloadPdf('04_ET_MS3V_Prueba_Reina_2026.pdf')}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 border border-cyan-500/40 px-7 py-3.5 text-sm font-semibold text-cyan-300 hover:bg-slate-800 transition-all cursor-pointer"
              >
                <span>📥</span> Descargar Dossier Técnico
              </button>
            </div>
          </div>
        </section>

        <section id="evaluation" className="py-20 bg-slate-950">
          <div className="mx-auto max-w-4xl px-6">
            <div className="rounded-3xl border border-slate-800 bg-[#0A101E] p-8 sm:p-12 shadow-2xl relative overflow-hidden">
              <div className="text-center max-w-2xl mx-auto mb-10">
                <span className="text-xs font-bold uppercase tracking-widest text-[#38BDDB]">09. SOLICITUD DE EVALUACIÓN</span>
                <h2 className="text-3xl font-black text-white mt-2">Establece cómo se gobierna tu IA</h2>
                <p className="text-sm text-slate-400 mt-3">
                  Solicita una evaluación para revisar el encaje de S.A.A.R.E. en tu arquitectura y tus requisitos de control.
                </p>
              </div>

              {formStatus === 'SUCCESS' ? (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center text-emerald-300">
                  <h3 className="font-bold text-lg">Solicitud registrada correctamente</h3>
                  <p className="text-xs mt-2">{formMessage}</p>
                </div>
              ) : (
                <form onSubmit={handleEvaluationSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Correo Corporativo *</label>
                      <input
                        type="email"
                        required
                        value={evaluationForm.workEmail}
                        onChange={(e) => updateEvaluationField('workEmail', e.target.value)}
                        className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Organización *</label>
                      <input
                        type="text"
                        required
                        value={evaluationForm.company}
                        onChange={(e) => updateEvaluationField('company', e.target.value)}
                        className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Responsabilidad</label>
                      <select
                        value={evaluationForm.role}
                        onChange={(e) => updateEvaluationField('role', e.target.value)}
                        className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-500"
                      >
                        <option value="CISO">Seguridad de la Información</option>
                        <option value="CTO">Tecnología e Ingeniería</option>
                        <option value="Compliance">Cumplimiento y Gobernanza</option>
                        <option value="DPO">Privacidad y Protección de Datos</option>
                        <option value="Consultant">Auditoría y Consultoría</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Sistemas de IA</label>
                      <select
                        value={evaluationForm.aiSystems}
                        onChange={(e) => updateEvaluationField('aiSystems', e.target.value)}
                        className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-500"
                      >
                        <option value="1-5">1 – 5 sistemas</option>
                        <option value="6-20">6 – 20 sistemas</option>
                        <option value="20+">Más de 20 sistemas</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Requisitos</label>
                    <textarea
                      rows={3}
                      value={evaluationForm.requirement}
                      onChange={(e) => updateEvaluationField('requirement', e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-500 resize-none"
                    />
                  </div>

                  <div className="flex items-start gap-3 pt-2">
                    <input
                      type="checkbox"
                      required
                      id="privacyAccepted"
                      checked={evaluationForm.privacyAccepted}
                      onChange={(e) => updateEvaluationField('privacyAccepted', e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-800 bg-slate-950 text-cyan-500 focus:ring-cyan-500"
                    />
                    <label htmlFor="privacyAccepted" className="text-xs text-slate-400 leading-relaxed">
                      Acepto la{' '}
                      <button
                        type="button"
                        onClick={() => onNavigateToLegal && onNavigateToLegal('privacy')}
                        className="text-cyan-400 underline cursor-pointer hover:text-cyan-300"
                      >
                        Política de Privacidad
                      </button>
                      {' '}para la gestión de esta solicitud.
                    </label>
                  </div>

                  {formStatus === 'ERROR' && (
                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-300">{formMessage}</div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-4 pt-2">
                    <button
                      type="submit"
                      disabled={formStatus === 'SUBMITTING' || !evaluationForm.privacyAccepted}
                      className="flex-1 rounded-xl bg-[#38BDDB] px-6 py-4 text-xs font-bold text-slate-950 shadow-lg transition-all hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
                    >
                      {formStatus === 'SUBMITTING' ? 'Enviando...' : 'Solicitar evaluación'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction('SANDBOX_FREE')}
                      className="flex-1 rounded-xl bg-emerald-500/10 border border-emerald-500/40 px-6 py-4 text-xs font-extrabold text-emerald-400 hover:bg-emerald-500/20 transition-all text-center cursor-pointer"
                    >
                      Activar Acceso (2 Asientos) →
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer id="support" className="border-t border-slate-800/80 bg-slate-950 px-6 py-14">
        <div className="mx-auto max-w-7xl flex flex-col md:flex-row items-center justify-between text-xs text-slate-400 font-mono gap-6">
          <div className="space-y-1 text-center md:text-left">
            <p className="font-bold text-slate-200">S.A.A.R.E.</p>
            <p className="text-[11px] text-slate-500">Gobernanza ex ante. Soberanía tecnológica. Evidencia verificable.</p>
          </div>

          <div className="flex flex-wrap justify-center gap-6 text-slate-400 text-xs">
            <button type="button" onClick={() => onNavigateToLegal && onNavigateToLegal('terms')} className="hover:text-cyan-400 transition-colors cursor-pointer">Aviso Legal</button>
            <button type="button" onClick={() => onNavigateToLegal && onNavigateToLegal('privacy')} className="hover:text-cyan-400 transition-colors cursor-pointer">Privacidad</button>
            <button type="button" onClick={() => onNavigateToLegal && onNavigateToLegal('cookies')} className="hover:text-cyan-400 transition-colors cursor-pointer">Cookies</button>
          </div>
        </div>
      </footer>

      {!cookiesAccepted && (
        <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-slate-800 bg-[#0A101E]/95 backdrop-blur-md p-4 sm:p-6 shadow-2xl">
          <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-xs text-slate-300 leading-relaxed text-center sm:text-left">
              <span className="font-bold text-white">Cookies Técnicas:</span> Se utilizan exclusivamente cookies técnicas esenciales para el funcionamiento del sitio.{' '}
              <button type="button" onClick={() => onNavigateToLegal && onNavigateToLegal('cookies')} className="text-cyan-400 underline ml-1 cursor-pointer">Más información</button>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleAcceptCookies}
                className="rounded-lg bg-[#38BDDB] px-6 py-2.5 text-xs font-bold text-slate-950 shadow-lg transition-all hover:bg-cyan-400 cursor-pointer"
              >
                Aceptar y Continuar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}