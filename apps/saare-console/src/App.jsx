import React, { useState, useMemo, useCallback, useEffect } from 'react';
import OverviewView from './features/overview/OverviewView';
import GovernanceView from './features/governance/GovernanceView';
import EvidenceView from './features/evidence/EvidenceView';
import RuntimeView from './features/runtime/RuntimeView';
import AdministrationView from './features/administration/AdministrationView';
import ConsultantPortfolioAndGRC from './features/ConsultantPortfolioAndGRC';

function readStoredValue(key) {
  try {
    return (
      window.sessionStorage?.getItem(key) ||
      window.localStorage?.getItem(key) ||
      ''
    );
  } catch {
    return '';
  }
}

function normalizeTenantId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
  return cleaned || 'DEFAULT';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Comprobación básica anti-ReDoS para evitar cuantificadores anidados peligrosos
function isSafeRegexPattern(pattern) {
  if (!pattern || pattern.length > 240) return false;
  if (/(\+|\*|\{[2-9]\d*,?\})\s*(\+|\*|\?|\{)/.test(pattern)) return false;
  return true;
}

export default function App() {
  const initialTenant =
    readStoredValue('saare_tenant_domain') ||
    readStoredValue('saare_tenant') ||
    import.meta.env.VITE_SAARE_DEFAULT_TENANT ||
    '';

  const initialEmail =
    readStoredValue('saare_user_email') ||
    import.meta.env.VITE_SAARE_DEFAULT_USER ||
    '';

  const [activeTab, setActiveTab] = useState('OVERVIEW');
  const [rawTenantId, setRawTenantId] = useState(initialTenant);
  const [userEmail, setUserEmail] = useState(initialEmail);
  const [customRules, setCustomRules] = useState([]);
  const [policies, setPolicies] = useState([
    {
      id: 'POL-PII',
      name: 'Bloqueo / Saneamiento PII',
      description: 'Detecta DNI/NIE, IBAN y correos electrónicos.',
      enabled: true,
    },
    {
      id: 'POL-INJ',
      name: 'Escudo Prompt Injection',
      description: 'Bloquea secuencias de fuga o anulación de sistema.',
      enabled: true,
    },
  ]);
  const [seats, setSeats] = useState([]);
  const [traces, setTraces] = useState([]);

  const tenantId = useMemo(() => normalizeTenantId(rawTenantId), [rawTenantId]);

  useEffect(() => {
    try {
      if (rawTenantId.trim()) {
        window.localStorage?.setItem('saare_tenant_domain', tenantId);
        window.sessionStorage?.setItem('saare_tenant_domain', tenantId);
      }
      if (userEmail.trim()) {
        window.localStorage?.setItem('saare_user_email', userEmail.trim());
        window.sessionStorage?.setItem('saare_user_email', userEmail.trim());
      }
    } catch {
      // Ignorar restricciones de almacenamiento del navegador
    }
  }, [rawTenantId, tenantId, userEmail]);

  const saareFetch = useCallback(
    async (path, options = {}) => {
      const apiBase = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
      const normalizedPath = path.startsWith('/api/v1/')
        ? path
        : `/api/v1/${path.replace(/^\/+/, '')}`;

      const targetUrl = apiBase && normalizedPath.startsWith('/api/v1/')
        ? `${apiBase}${normalizedPath.replace(/^\/api\/v1/, '')}`
        : normalizedPath;

      const response = await fetch(targetUrl, {
        headers: {
          'Content-Type': 'application/json',
          'X-SAARE-Tenant': tenantId,
          ...(options.headers || {}),
        },
        ...options,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(errorText || `HTTP ${response.status}`);
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        return response.json();
      }
      return response.text();
    },
    [tenantId]
  );

  const handleRefreshSeats = useCallback(
    async (targetTenant = tenantId) => {
      try {
        const data = await saareFetch(
          `/api/v1/executive/seats?tenant=${encodeURIComponent(normalizeTenantId(targetTenant))}`
        );
        if (Array.isArray(data?.seats)) {
          setSeats(data.seats);
        }
      } catch {
        // Mantiene el estado actual si el backend no responde
      }
    },
    [saareFetch, tenantId]
  );

  const handleRevokeSeat = useCallback(
    async (email, targetTenant = tenantId) => {
      await saareFetch('/api/v1/executive/seats/revoke', {
        method: 'POST',
        body: JSON.stringify({ tenantId: normalizeTenantId(targetTenant), email }),
      });
      setSeats((prev) =>
        prev.filter((s) => String(s.email).toLowerCase() !== String(email).toLowerCase())
      );
    },
    [saareFetch, tenantId]
  );

  const handleTogglePolicy = useCallback((policyId) => {
    setPolicies((prev) =>
      prev.map((p) => (p.id === policyId ? { ...p, enabled: !p.enabled } : p))
    );
  }, []);

  const handleSaveCustomRule = useCallback((name, pattern) => {
    const trimmedName = String(name || '').trim();
    const trimmedPattern = String(pattern || '').trim();
    if (!trimmedName || !trimmedPattern) {
      throw new Error('Nombre y patrón son obligatorios.');
    }
    if (!isSafeRegexPattern(trimmedPattern)) {
      throw new Error('Patrón regex rechazado por riesgo de complejidad/ReDoS o longitud excesiva.');
    }
    // eslint-disable-next-line no-new
    new RegExp(trimmedPattern);

    setCustomRules((prev) => [
      ...prev,
      { id: `RULE-${Date.now()}`, name: trimmedName, pattern: trimmedPattern },
    ]);
  }, []);

  const handleSealBatch = useCallback(
    async (batchTraces, targetTenant = tenantId) => {
      return saareFetch('/api/v1/forensics/batch/seal', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizeTenantId(targetTenant),
          count: Array.isArray(batchTraces) ? batchTraces.length : 0,
        }),
      });
    },
    [saareFetch, tenantId]
  );

  const handleDownloadL7Extension = () => {
    window.open('/deploy/saare_l7_proxy_extension.zip', '_blank', 'noopener,noreferrer');
  };

  const handleDownloadSidecarPackage = () => {
    window.open('/deploy/saare_native_sidecar.zip', '_blank', 'noopener,noreferrer');
  };

  const handleDownloadEnterpriseGpoReg = async () => {
    try {
      const blobOrText = await saareFetch(
        `/api/v1/deploy/gpo-policy?tenant=${encodeURIComponent(tenantId)}`
      );
      const blob = new Blob(
        [typeof blobOrText === 'string' ? blobOrText : JSON.stringify(blobOrText, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `saare_gpo_policy_${tenantId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Manejado silenciosamente si no hay endpoint activo
    }
  };

  const handleExportTenantSovereigntyCertificate = (billingInfo = {}) => {
    const printWindow = window.open('', '_blank', 'noopener,noreferrer');
    if (!printWindow) return;

    const safeTenant = escapeHtml(tenantId);
    const safeEmail = escapeHtml(userEmail || 'No especificado');
    const safeOrg = escapeHtml(billingInfo?.organization || tenantId);
    const safeDate = escapeHtml(new Date().toISOString());

    printWindow.document.write(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Certificado de Soberanía SAARE — ${safeTenant}</title>
  <style>
    body { font-family: system-ui, sans-serif; padding: 32px; color: #0f172a; background: #fff; }
    h1 { font-size: 20px; margin-bottom: 8px; }
    .meta { font-size: 13px; color: #475569; margin-bottom: 24px; }
    .box { border: 1px solid #cbd5e1; padding: 16px; border-radius: 8px; }
  </style>
</head>
<body>
  <h1>Certificado de Gobernanza y Soberanía de Datos · SAARE L7</h1>
  <div class="meta">Emitido: ${safeDate}</div>
  <div class="box">
    <p><strong>Organización:</strong> ${safeOrg}</p>
    <p><strong>Tenant ID:</strong> ${safeTenant}</p>
    <p><strong>Operador responsable:</strong> ${safeEmail}</p>
    <p><strong>Estado:</strong> Interceptación determinista activa en Capa 7.</p>
  </div>
</body>
</html>`);
    printWindow.document.close();
    printWindow.print();
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-6 py-4 shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h1 className="text-lg font-extrabold tracking-wide text-slate-900">
              SAARE CONSOLE <span className="text-slate-500">L7</span>
            </h1>
            <p className="text-xs text-slate-500">
              Gobernanza determinista, auditoría forense y control normativo
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="global-tenant-input" className="sr-only">
              Tenant activo
            </label>
            <input
              id="global-tenant-input"
              type="text"
              placeholder="ID de Tenant"
              value={rawTenantId}
              onChange={(e) => setRawTenantId(e.target.value)}
              className="saare-mono rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
              aria-label="Identificador de Tenant"
            />
            <button
              type="button"
              onClick={handleDownloadL7Extension}
              className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              Extensión L7
            </button>
            <button
              type="button"
              onClick={handleDownloadSidecarPackage}
              className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              Sidecar
            </button>
            <button
              type="button"
              onClick={handleDownloadEnterpriseGpoReg}
              className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              GPO Policy
            </button>
            <button
              type="button"
              onClick={() => handleExportTenantSovereigntyCertificate()}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              Certificado
            </button>
          </div>
        </div>

        <nav className="mx-auto mt-4 flex max-w-7xl flex-wrap gap-2" aria-label="Navegación principal">
          {[
            { id: 'OVERVIEW', label: 'Resumen' },
            { id: 'GOVERNANCE', label: 'Gobernanza GRC' },
            { id: 'EVIDENCE', label: 'Evidencias' },
            { id: 'RUNTIME', label: 'Runtime' },
            { id: 'PORTFOLIO', label: 'Cartera Consultoría' },
            { id: 'ADMIN', label: 'Administración' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === tab.id
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {activeTab === 'OVERVIEW' && (
          <OverviewView
            tenantId={tenantId}
            seats={seats}
            seatsLimit={5}
            onRevokeSeat={handleRevokeSeat}
            onNavigateTab={setActiveTab}
          />
        )}

        {activeTab === 'GOVERNANCE' && (
          <GovernanceView
            tenantId={tenantId}
            policies={policies}
            activeRules={customRules}
            onTogglePolicy={handleTogglePolicy}
            onOpenRuleModal={() => {
              const name = window.prompt('Nombre de la regla regex:');
              const pattern = window.prompt('Expresión regular:');
              if (name && pattern) {
                try {
                  handleSaveCustomRule(name, pattern);
                } catch (err) {
                  window.alert(err.message);
                }
              }
            }}
          />
        )}

        {activeTab === 'EVIDENCE' && (
          <EvidenceView
            tenantId={tenantId}
            traces={traces}
            onSealBatch={handleSealBatch}
            onExportManifest={(list, tId) => {
              const blob = new Blob([JSON.stringify({ tenantId: tId, traces: list }, null, 2)], {
                type: 'application/json',
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `saare_manifest_${tId}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          />
        )}

        {activeTab === 'RUNTIME' && (
          <RuntimeView tenantId={tenantId} customRules={customRules} />
        )}

        {activeTab === 'PORTFOLIO' && (
          <ConsultantPortfolioAndGRC
            tenants={
              rawTenantId.trim()
                ? [
                    {
                      id: tenantId,
                      name: tenantId,
                      status: 'ACTIVE',
                      seatsUsed: seats.length,
                      seatsLimit: 5,
                    },
                  ]
                : []
            }
            activeTenantId={tenantId}
            onSelectTenant={(nextId) => setRawTenantId(nextId)}
          />
        )}

        {activeTab === 'ADMIN' && (
          <AdministrationView
            tenantId={tenantId}
            userEmail={userEmail}
            seats={seats}
            seatsLimit={5}
            saareFetch={saareFetch}
            onRefreshSeats={handleRefreshSeats}
            onOpenAuthModal={() => {
              const nextEmail = window.prompt('Correo del operador:', userEmail);
              if (nextEmail !== null) setUserEmail(nextEmail.trim());
            }}
            onOpenSeatsModal={(tId) => handleRefreshSeats(tId)}
          />
        )}
      </main>
    </div>
  );
}