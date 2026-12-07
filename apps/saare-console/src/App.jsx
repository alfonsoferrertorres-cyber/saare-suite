import React, { useState, useMemo, useCallback } from 'react';
import OverviewView from './features/overview/OverviewView';
import GovernanceView from './features/governance/GovernanceView';
import EvidenceView from './features/evidence/EvidenceView';
import RuntimeView from './features/runtime/RuntimeView';
import AdministrationView from './features/administration/AdministrationView';
import ConsultantPortfolioAndGRC from './features/ConsultantPortfolioAndGRC';

function normalizeTenantId(raw) {
  return String(raw || 'DEFAULT')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ComprobaciÃƒÂ³n bÃƒÂ¡sica anti-ReDoS para evitar cuantificadores anidados peligrosos
function isSafeRegexPattern(pattern) {
  if (!pattern || pattern.length > 240) return false;
  if (/(\+|\*|\{[2-9]\d*,?\})\s*(\+|\*|\?|\{)/.test(pattern)) return false;
  return true;
}

export default function App() {
  const [activeTab, setActiveTab] = useState('OVERVIEW');
  const [rawTenantId, setRawTenantId] = useState('MS3V_PROD');
  const [userEmail, setUserEmail] = useState('operador@saare.local');
  const [customRules, setCustomRules] = useState([]);
  const [policies, setPolicies] = useState([
    { id: 'POL-PII', name: 'Bloqueo / Saneamiento PII', description: 'Detecta DNI/NIE, IBAN y emails.', enabled: true },
    { id: 'POL-INJ', name: 'Escudo Prompt Injection', description: 'Bloquea secuencias de fuga de sistema.', enabled: true },
  ]);
  const [seats, setSeats] = useState([
    { email: 'admin@saare.local', role: 'OWNER', status: 'ACTIVE' },
  ]);
  const [traces, setTraces] = useState([]);

  const tenantId = useMemo(() => normalizeTenantId(rawTenantId), [rawTenantId]);

  const saareFetch = useCallback(async (path, options = {}) => {
    const cleanPath = path.startsWith('/api/v1/')
      ? path
      : `/api/v1/${path.replace(/^\/+/, '')}`;

    const response = await fetch(cleanPath, {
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
  }, [tenantId]);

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
        // Mantiene estado local si el backend no estÃƒÂ¡ levantado en modo offline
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
      setSeats((prev) => prev.filter((s) => String(s.email).toLowerCase() !== email.toLowerCase()));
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
      throw new Error('Nombre y patrÃƒÂ³n son obligatorios.');
    }
    if (!isSafeRegexPattern(trimmedPattern)) {
      throw new Error('PatrÃƒÂ³n regex rechazado por riesgo de complejidad/ReDoS o longitud excesiva.');
    }
    // Valida sintaxis real de RegExp
    // eslint-disable-next-line no-new
    new RegExp(trimmedPattern);

    setCustomRules((prev) => [
      ...prev,
      { id: `RULE-${Date.now()}`, name: trimmedName, pattern: trimmedPattern },
    ]);
  }, []);

  const handleSealBatch = useCallback(
    async (batchTraces, targetTenant = tenantId) => {
      const res = await saareFetch('/api/v1/forensics/batch/seal', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizeTenantId(targetTenant),
          count: batchTraces.length,
        }),
      });
      return res;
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
      const blob = new Blob([typeof blobOrText === 'string' ? blobOrText : JSON.stringify(blobOrText, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `saare_gpo_policy_${tenantId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Silencioso o manejado por UI
    }
  };

  const handleExportTenantSovereigntyCertificate = (billingInfo = {}) => {
    const printWindow = window.open('', '_blank', 'noopener,noreferrer');
    if (!printWindow) return;

    const safeTenant = escapeHtml(tenantId);
    const safeEmail = escapeHtml(userEmail);
    const safeOrg = escapeHtml(billingInfo?.organization || tenantId);
    const safeDate = escapeHtml(new Date().toISOString());

    printWindow.document.write(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Certificado de SoberanÃƒÂ­a SAARE Ã¢â‚¬â€ ${safeTenant}</title>
  <style>
    body { font-family: system-ui, sans-serif; padding: 32px; color: #111; background: #fff; }
    h1 { font-size: 20px; margin-bottom: 8px; }
    .meta { font-size: 13px; color: #444; margin-bottom: 24px; }
    .box { border: 1px solid #ccc; padding: 16px; border-radius: 8px; }
  </style>
</head>
<body>
  <h1>Certificado de Gobernanza y SoberanÃƒÂ­a de Datos Ã‚Â· SAARE L7</h1>
  <div class="meta">Emitido: ${safeDate}</div>
  <div class="box">
    <p><strong>OrganizaciÃƒÂ³n:</strong> ${safeOrg}</p>
    <p><strong>Tenant ID:</strong> ${safeTenant}</p>
    <p><strong>Operador responsable:</strong> ${safeEmail}</p>
    <p><strong>Estado:</strong> InterceptaciÃƒÂ³n determinista activa en Capa 7.</p>
  </div>
</body>
</html>`);
    printWindow.document.close();
    printWindow.print();
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-900/70 px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h1 className="text-lg font-extrabold tracking-wide text-white">
              SAARE CONSOLE <span className="text-red-500">L7</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Gobernanza determinista, auditorÃƒÂ­a forense y control normativo
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="global-tenant-input" className="sr-only">
              Tenant activo
            </label>
            <input
              id="global-tenant-input"
              type="text"
              value={rawTenantId}
              onChange={(e) => setRawTenantId(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-white"
              aria-label="Identificador de Tenant"
            />
            <button
              type="button"
              onClick={handleDownloadL7Extension}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              ExtensiÃƒÂ³n L7
            </button>
            <button
              type="button"
              onClick={handleDownloadSidecarPackage}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              Sidecar
            </button>
            <button
              type="button"
              onClick={handleDownloadEnterpriseGpoReg}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              GPO Policy
            </button>
            <button
              type="button"
              onClick={() => handleExportTenantSovereigntyCertificate()}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
            >
              Certificado
            </button>
          </div>
        </div>

        <nav className="mx-auto mt-4 flex max-w-7xl flex-wrap gap-2" aria-label="NavegaciÃƒÂ³n principal">
          {[
            { id: 'OVERVIEW', label: 'Resumen' },
            { id: 'GOVERNANCE', label: 'Gobernanza GRC' },
            { id: 'EVIDENCE', label: 'Evidencias' },
            { id: 'RUNTIME', label: 'Runtime' },
            { id: 'PORTFOLIO', label: 'Cartera ConsultorÃƒÂ­a' },
            { id: 'ADMIN', label: 'AdministraciÃƒÂ³n' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === tab.id
                  ? 'bg-red-600 text-white'
                  : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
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
              const pattern = window.prompt('ExpresiÃƒÂ³n regular:');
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
            tenants={[{ id: tenantId, name: tenantId, status: 'ACTIVE', complianceScore: 92, seatsUsed: seats.length, seatsLimit: 5 }]}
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
              if (nextEmail) setUserEmail(nextEmail.trim());
            }}
            onOpenSeatsModal={(tId) => handleRefreshSeats(tId)}
          />
        )}
      </main>
    </div>
  );
}