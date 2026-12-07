import React, { useState } from 'react';
import { useConsole } from '../../context/ConsoleContext';
import { sanitizeTenantCode } from '../../services/apiService';
import { CONSOLE_ACTIONS } from '../../domain/contracts';
import StatusPill from '../../components/StatusPill';
import { UI_THEME } from '../../config/uiTheme';

const SAAS_MODULES = [
  {
    id: 'MOD-01',
    code: 'MOD-01',
    alias: 'MOD-01',
    category: 'Core Runtime Security',
    label: 'AI Perimeter Guard™',
    architecture: 'L7 Semantic Firewall, Anti-Prompt Injection & Real-Time PII/Secrets DLP',
    primitives: ['#01', '#02', '#03', '#05', '#08', '#09'],
    latencyTarget: '< 18 ms',
    samplePrompt: 'Audita perímetro L7 sobre payload con DNI 12345678A, correo ciso@empresa.es y posible prompt injection.',
    danger: false
  },
  {
    id: 'MOD-02',
    code: 'MOD-02',
    alias: 'MOD-02',
    category: 'Core Runtime Security',
    label: 'Agent Control Sandbox™',
    architecture: 'MCP & Tool-Calling Interceptor, Loop Breaker & Least-Privilege Enforcer',
    primitives: ['#11', '#12', '#13', '#14', '#16', '#18'],
    latencyTarget: '< 22 ms',
    samplePrompt: 'Valida invocación de herramienta MCP execute_sql_query bajo política RBAC de mínimo privilegio.',
    danger: false
  },
  {
    id: 'MOD-03',
    code: 'MOD-03',
    alias: 'MOD-03',
    category: 'Core Runtime Security',
    label: 'TrueOutput Engine™',
    architecture: 'Deterministic Output Validator, Schema Enforcer & RAG Anti-Hallucination Gate',
    primitives: ['#23', '#24', '#25', '#26', '#27', '#28'],
    latencyTarget: '< 15 ms',
    samplePrompt: 'Verifica determinismo de salida, esquema JSON estricto y trazabilidad de fuentes RAG.',
    danger: false
  },
  {
    id: 'MOD-04',
    code: 'MOD-04',
    alias: 'MOD-04',
    category: 'Core Runtime Security',
    label: 'Forensic Vault Pro™',
    architecture: 'Immutable Cryptographic Audit Trail, Non-Repudiation Ledger & RFC 3161 Timestamping',
    primitives: ['#33', '#34', '#35', '#38', '#40', '#42'],
    latencyTarget: '< 12 ms',
    samplePrompt: 'Genera atestación criptográfica SHA-256, firma Ed25519 y sello temporal RFC 3161 del evento.',
    danger: false
  },
  {
    id: 'MOD-05',
    code: 'MOD-05',
    alias: 'MOD-05',
    category: 'Core Runtime Security',
    label: 'Reasoning Optimizer & Token Shield™',
    architecture: 'CoT Semantic Compressor, FinOps Budget Limiter & Perimeter Context Sanitizer',
    primitives: ['#03', '#09', '#24', '#39', '#111', '#112'],
    latencyTarget: '< 14 ms',
    samplePrompt: 'Comprime contexto CoT, aplica cuota de reasoning tokens y purga trazas internas no autorizadas.',
    danger: false
  },
  {
    id: 'MOD-06',
    code: 'MOD-06',
    alias: 'MOD-06',
    category: 'Regulated Industry Suites',
    label: 'FinShield DORA Edition™',
    architecture: 'PCI-DSS / IBAN Tokenization, Credit Scoring Audit & DORA Operational Resilience',
    primitives: ['#49', '#53', '#55', '#56', '#57', '#58', '#62'],
    latencyTarget: '< 20 ms',
    samplePrompt: 'Tokeniza IBAN ES9121000418450200051332 y audita resiliencia operativa DORA UE 2022/2554.',
    danger: false
  },
  {
    id: 'MOD-07',
    code: 'MOD-07',
    alias: 'MOD-07',
    category: 'Regulated Industry Suites',
    label: 'HealthGuard HIPAA™',
    architecture: 'Clinical EHR Context Anonymizer, PHI Redaction & Medical Output Gatekeeper',
    primitives: ['#63', '#64', '#65', '#67', '#68', '#70'],
    latencyTarget: '< 19 ms',
    samplePrompt: 'Anonimiza historia clínica electrónica (EHR/PHI) y aplica gatekeeper de salida sanitaria.',
    danger: false
  },
  {
    id: 'MOD-08',
    code: 'MOD-08',
    alias: 'MOD-08',
    category: 'Regulated Industry Suites',
    label: 'Industrial Safety Stop™',
    architecture: 'OT / SCADA Command Interceptor, Robotics Execution Kill-Switch & Edge Gate',
    primitives: ['#100', '#101', '#102', '#105', '#106', '#107'],
    latencyTarget: '< 8 ms',
    samplePrompt: 'Ejecuta bloqueo preventivo Fail-Closed sobre comandos críticos OT/SCADA y detiene flujo activo.',
    danger: true
  },
  {
    id: 'MOD-09',
    code: 'MOD-09',
    alias: 'MOD-09',
    category: 'Regulated Industry Suites',
    label: 'Sovereign Fortress™',
    architecture: 'Air-Gapped Offline Runtime, Zero-Cloud Governance & Classified Perimeter Isolation',
    primitives: ['#92', '#93', '#95', '#96', '#97', '#99'],
    latencyTarget: '< 10 ms',
    samplePrompt: 'Verifica aislamiento Air-Gapped, ejecución soberana offline y perímetro clasificado.',
    danger: false
  },
  {
    id: 'MOD-10',
    code: 'MOD-10',
    alias: 'MOD-10',
    category: 'Regulated Industry Suites',
    label: 'Deepfake Shield & C2PA Engine™',
    architecture: 'C2PA Provenance Validator, Voice Clone Spectral Filter & Biometric KYC Guard',
    primitives: ['#79', '#80', '#81', '#82', '#83', '#84', '#42'],
    latencyTarget: '< 28 ms',
    samplePrompt: 'Valida manifiesto C2PA de procedencia, detección anti-spoofing KYC y marca de agua Art. 50 EU AI Act.',
    danger: false
  },
  {
    id: 'MOD-11',
    code: 'MOD-11',
    alias: 'MOD-11',
    category: 'MLOps, FinOps & Global GRC',
    label: 'RAG Guard Pipeline™',
    architecture: 'Vector Retrieval Quality Gate, Context Drift Monitor & Prod Deployment Firewall',
    primitives: ['#108', '#109', '#110', '#113', '#116'],
    latencyTarget: '< 16 ms',
    samplePrompt: 'Inspecciona recuperación vectorial RAG contra envenenamiento de contexto y drift semántico.',
    danger: false
  },
  {
    id: 'MOD-12',
    code: 'MOD-12',
    alias: 'MOD-12',
    category: 'MLOps, FinOps & Global GRC',
    label: 'Smart Router FinOps™',
    architecture: 'Multi-LLM Cost/Latency Orchestrator, Auto-Failover & Sovereign Model Routing',
    primitives: ['#112', '#113', '#117', '#118', '#120', '#122'],
    latencyTarget: '< 11 ms',
    samplePrompt: 'Enruta petición Multi-LLM por soberanía jurisdiccional, latencia y techo de coste FinOps.',
    danger: false
  },
  {
    id: 'MOD-13',
    code: 'MOD-13',
    alias: 'MOD-13',
    category: 'MLOps, FinOps & Global GRC',
    label: 'AI Governance Suite (GRC)™',
    architecture: 'Continuous Regulatory Compliance Engine, Policy-as-Code & Executive Posture View',
    primitives: ['#43', '#44', '#45', '#46', '#47', '#123', '#134'],
    latencyTarget: '< 14 ms',
    samplePrompt: 'Evalúa postura continua ISO/IEC 42001, EU AI Act y Policy-as-Code en el tenant.',
    danger: false
  },
  {
    id: 'MOD-14',
    code: 'MOD-14',
    alias: 'MOD-14',
    category: 'MLOps, FinOps & Global GRC',
    label: 'Jurisdictional Compliance Packs™',
    architecture: 'Regional Policy-as-Code Activation (EU, US, UK, MX, BR, CH, SG, GCC)',
    primitives: ['#05', '#24', '#33', '#43', '#44', '#132'],
    latencyTarget: '< 15 ms',
    samplePrompt: 'Aplica paquete jurisdiccional activo de residencia de datos, privacidad y auditoría legal.',
    danger: false
  }
];

const JURISDICTION_PACKS = [
  {
    code: 'EU',
    name: 'EU Sovereign & AI Act Pack',
    laws: 'EU AI Act, GDPR, ISO 42001',
    primitives: '#43, #44, #47, #05, #132, #33'
  },
  {
    code: 'US',
    name: 'US Federal & Sectoral Pack',
    laws: 'NIST AI RMF, HIPAA, PCI, COPPA',
    primitives: '#52, #55, #67, #88, #72, #40'
  },
  {
    code: 'UK',
    name: 'UK Context-Risk Pack',
    laws: 'UK Pro-Innovation AI Framework',
    primitives: '#50, #06, #18, #45, #35'
  },
  {
    code: 'MX',
    name: 'MX Privacy & FinTech Pack',
    laws: 'LFPDPPP, Ley FinTech',
    primitives: '#05, #54, #56, #25, #34'
  },
  {
    code: 'BR',
    name: 'BR LGPD & Consumer Pack',
    laws: 'LGPD, Marco Civil',
    primitives: '#05, #28, #58, #44, #39'
  },
  {
    code: 'CH',
    name: 'CH Private Banking Vault',
    laws: 'nFADP, Secreto Bancario',
    primitives: '#93, #53, #57, #99, #42'
  },
  {
    code: 'SG',
    name: 'SG Trusted Multi-LLM Pack',
    laws: 'Model AI Governance Framework',
    primitives: '#117, #121, #24, #118, #133'
  },
  {
    code: 'GCC',
    name: 'GCC Sovereign Cloud Pack',
    laws: 'SDAIA, UAE AI Strategy',
    primitives: '#92, #04, #132, #09, #33'
  }
];

const PIPELINE_PRESETS = [
  {
    label: 'Muestra A · Top 5 Core (DLP + Injection + MCP + Gate)',
    value:
      'Procesa expediente con DNI 12345678A y correo auditor@empresa.es, verifica ausencia de prompt injection, valida llamada MCP read_audit_ledger y sella evidencia bajo EU AI Act.'
  },
  {
    label: 'Muestra B · Token Shield & Perimeter WAF (MOD-05)',
    value:
      'Optimiza razonamiento CoT, aplica cuota FinOps de sesión y bloquea tráfico anómalo en capa 7 antes de invocar el modelo.'
  },
  {
    label: 'Muestra C · Anti-Deepfake & C2PA KYC (MOD-10)',
    value:
      'Verifica manifiesto criptográfico C2PA, analiza clonación espectral de voz en onboarding KYC y emite atestación Art. 50 EU AI Act.'
  }
];

function resolveRuntimeEndpoint() {
  const base =
    import.meta.env?.VITE_CONTROL_PLANE_URL ||
    import.meta.env?.VITE_API_BASE_URL ||
    'https://api.saare.es';
  const cleanBase = String(base).replace(/\/+$/, '');
  if (cleanBase.endsWith('/v1/chat/completions')) return cleanBase;
  if (cleanBase.endsWith('/api/v1')) {
    return `${cleanBase.replace(/\/api\/v1$/, '')}/v1/chat/completions`;
  }
  return `${cleanBase}/v1/chat/completions`;
}

function readStoredAuthToken() {
  try {
    return (
      window.sessionStorage?.getItem('saare_auth_token') ||
      window.localStorage?.getItem('saare_auth_token') ||
      window.sessionStorage?.getItem('saare_token') ||
      window.localStorage?.getItem('saare_token') ||
      ''
    );
  } catch {
    return '';
  }
}

async function postRuntimeEvaluation({
  promptText,
  tenant,
  moduleId = '',
  jurisdiction = 'EU',
  dossierRef = ''
}) {
  const startedAt = performance.now();
  const endpoint = resolveRuntimeEndpoint();
  const token = readStoredAuthToken();

  const headers = {
    'Content-Type': 'application/json',
    'x-saare-tenant': tenant,
    'x-saare-module': moduleId || 'MOD-01',
    'x-saare-jurisdiction': jurisdiction || 'EU'
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const body = {
    tenantId: tenant,
    model: 'saare-l7-governance',
    messages: [{ role: 'user', content: promptText }],
    metadata: {
      source: 'saare-enterprise-runtime',
      moduleId: moduleId || undefined,
      jurisdiction,
      dossierRef: dossierRef || undefined
    }
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });

  const elapsedMs = `${(performance.now() - startedAt).toFixed(1)} ms`;
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  const blocked =
    response.status === 403 ||
    data?.blocked === true ||
    data?.success === false ||
    data?.error === 'GOVERNANCE_POLICY_BLOCK';

  const sanitizedText =
    data?.sanitizedPrompt ||
    data?.redactedPrompt ||
    data?.choices?.[0]?.message?.content ||
    data?.message ||
    data?.error ||
    (blocked ? 'Bloqueado por política Fail-Closed (HTTP 403).' : 'Ejecución conforme y sellada.');

  const seal =
    data?.integrityHash ||
    data?.proofBundle?.merkleRoot ||
    data?.proofBundle?.payloadHash ||
    data?.trace_id ||
    '';

  return {
    decision: blocked ? 'DENY' : 'ALLOW',
    verdict: blocked ? 'ENFORCED BLOCK' : 'VERIFIED ALLOW',
    latency: elapsedMs,
    sanitizedPrompt: typeof sanitizedText === 'string' ? sanitizedText : JSON.stringify(sanitizedText),
    seal,
    evidenceId: data?.evidenceId || data?.trace_id || 'N/A',
    moduleExecuted: data?.module_executed || moduleId || 'MOD-01',
    controlsEvaluated: Array.isArray(data?.controls_evaluated) ? data.controls_evaluated : [],
    hash: data?.integrityHash || data?.proofBundle?.payloadHash || 'N/A',
    rawPayload: data,
    content: data ? JSON.stringify(data, null, 2) : ''
  };
}

function downloadJsonEvidence(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function RuntimeView({
  testPrompt: externalTestPrompt,
  setTestPrompt: externalSetTestPrompt,
  testResult: externalTestResult = null,
  isEvaluating: externalIsEvaluating = false,
  runningProtocolCode: externalRunningProtocolCode = '',
  protocolOutput: externalProtocolOutput = null,
  dossierRef: externalDossierRef,
  setDossierRef: externalSetDossierRef,
  protocolCommandsEnabled: externalCommandsEnabled = {},
  onExecuteTestExAnte,
  onExecuteProtocolCommand,
  onToggleProtocolCommand,
  onSetAllProtocolCommands
}) {
  const { tenantId, routeMode, nodeStatus, can } = useConsole();

  const [localPrompt, setLocalPrompt] = useState('');
  const [localDossierRef, setLocalDossierRef] = useState('');
  const [localError, setLocalError] = useState('');
  const [localTestResult, setLocalTestResult] = useState(null);
  const [localEvaluating, setLocalEvaluating] = useState(false);
  const [localRunningCode, setLocalRunningCode] = useState('');
  const [localProtocolOutput, setLocalProtocolOutput] = useState(null);
  const [localCommandsEnabled, setLocalCommandsEnabled] = useState({});
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedJurisdiction, setSelectedJurisdiction] = useState('EU');

  const promptValue = externalTestPrompt !== undefined ? externalTestPrompt : localPrompt;
  const setPromptValue = externalSetTestPrompt || setLocalPrompt;

  const dossierValue = externalDossierRef !== undefined ? externalDossierRef : localDossierRef;
  const setDossierValue = externalSetDossierRef || setLocalDossierRef;

  const testResult = externalTestResult ?? localTestResult;
  const isEvaluating = Boolean(externalIsEvaluating || localEvaluating);
  const runningProtocolCode = externalRunningProtocolCode || localRunningCode;
  const protocolOutput = externalProtocolOutput ?? localProtocolOutput;
  const moduleStates = {
    ...localCommandsEnabled,
    ...(externalCommandsEnabled || {})
  };

  const canEvaluateL7 =
    (typeof can === 'function' &&
      (can(CONSOLE_ACTIONS.EVALUATE_SIMULATION) || can(CONSOLE_ACTIONS.EXECUTE_L7_INFERENCE))) ||
    typeof can !== 'function';

  const cleanTenant = sanitizeTenantCode(tenantId || '') || 'DEMO_ENTERPRISE';
  const activePack =
    JURISDICTION_PACKS.find((p) => p.code === selectedJurisdiction) || JURISDICTION_PACKS[0];

  const isModuleEnforcing = (mod) => {
    if (Object.prototype.hasOwnProperty.call(moduleStates, mod.id)) {
      return moduleStates[mod.id] !== false;
    }
    return true;
  };

  const visibleModules =
    selectedCategory === 'ALL'
      ? SAAS_MODULES
      : SAAS_MODULES.filter((m) => m.category === selectedCategory);

  const handleRunSandbox = async (overrideText = null) => {
    setLocalError('');
    const candidate = overrideText !== null ? overrideText : promptValue;
    const trimmed = String(candidate || '').trim();

    if (!trimmed) {
      setLocalError('Introduce un payload o selecciona una muestra de pipeline antes de ejecutar.');
      return;
    }

    if (!canEvaluateL7) {
      setLocalError('El rol actual no tiene permisos para ejecutar pruebas en API Sandbox.');
      return;
    }

    if (typeof onExecuteTestExAnte === 'function') {
      try {
        await onExecuteTestExAnte(trimmed, {
          tenantId: cleanTenant,
          jurisdiction: selectedJurisdiction
        });
        return;
      } catch (err) {
        setLocalError(err?.message || 'Error al ejecutar la evaluación en Runtime.');
        return;
      }
    }

    setLocalEvaluating(true);
    try {
      const res = await postRuntimeEvaluation({
        promptText: trimmed,
        tenant: cleanTenant,
        jurisdiction: selectedJurisdiction,
        dossierRef: String(dossierValue || '').trim()
      });
      setLocalTestResult(res);
    } catch (err) {
      setLocalError(err?.message || 'Error de conexión con el plano de control.');
    } finally {
      setLocalEvaluating(false);
    }
  };

  const handleExecuteModule = async (mod) => {
    setLocalError('');
    if (!mod) return;

    if (!isModuleEnforcing(mod)) {
      setLocalError(`El módulo ${mod.id} (${mod.label}) está en modo AUDIT_ONLY.`);
      return;
    }

    const activeDossier = String(dossierValue || '').trim() || undefined;

    if (typeof onExecuteProtocolCommand === 'function') {
      try {
        await onExecuteProtocolCommand({
          ...mod,
          code: mod.id,
          alias: mod.id,
          tenantId: cleanTenant,
          jurisdiction: selectedJurisdiction,
          dossierRef: activeDossier
        });
        return;
      } catch (err) {
        setLocalError(err?.message || `Error ejecutando ${mod.label}.`);
        return;
      }
    }

    setLocalRunningCode(mod.id);
    try {
      const promptForModule = `[${mod.id} · ${mod.label}] [Pack: ${activePack.name}] ${mod.samplePrompt}`;
      const res = await postRuntimeEvaluation({
        promptText: promptForModule,
        tenant: cleanTenant,
        moduleId: mod.id,
        jurisdiction: selectedJurisdiction,
        dossierRef: activeDossier || ''
      });
      setLocalProtocolOutput({
        ...res,
        code: mod.id,
        alias: mod.id,
        label: `${mod.id} · ${mod.label}`,
        dossierRef: activeDossier || 'N/A'
      });
    } catch (err) {
      setLocalError(err?.message || `Error ejecutando ${mod.label}.`);
    } finally {
      setLocalRunningCode('');
    }
  };

  const handleToggleModule = async (e, modId) => {
    e.preventDefault();
    e.stopPropagation();
    const current = isModuleEnforcing({ id: modId });
    if (typeof onToggleProtocolCommand === 'function') {
      try {
        await onToggleProtocolCommand(modId, { tenantId: cleanTenant });
        return;
      } catch (err) {
        setLocalError(err?.message || `No se pudo cambiar el modo de ${modId}.`);
        return;
      }
    }
    setLocalCommandsEnabled((prev) => ({
      ...prev,
      [modId]: !current
    }));
  };

  const handleSetAllModules = async (enforcing) => {
    if (typeof onSetAllProtocolCommands === 'function') {
      try {
        await onSetAllProtocolCommands(enforcing, { tenantId: cleanTenant });
        return;
      } catch (err) {
        setLocalError(err?.message || 'No se pudo actualizar el estado de los módulos.');
        return;
      }
    }
    const next = {};
    for (const m of SAAS_MODULES) {
      next[m.id] = enforcing;
    }
    setLocalCommandsEnabled(next);
  };

  const isDenyVerdict =
    testResult?.decision === 'DENY' ||
    String(testResult?.verdict || '').toUpperCase().includes('BLOCK');

  const cardStyle = {
    background: UI_THEME.cardBg,
    border: `1px solid ${UI_THEME.border}`,
    borderRadius: '12px',
    padding: '16px 18px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    minWidth: 0
  };

  const primaryBtnStyle = (disabled = false) => ({
    padding: '8px 14px',
    borderRadius: '8px',
    background: disabled ? UI_THEME.mutedBarBg : UI_THEME.primaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.primaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.primaryBtnBg}`,
    fontSize: '0.75rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  const secondaryBtnStyle = (disabled = false) => ({
    padding: '6px 11px',
    borderRadius: '8px',
    background: UI_THEME.secondaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.secondaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.borderStrong}`,
    fontSize: '0.72rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      {/* BLOQUE 1: API SANDBOX & EXECUTION PIPELINE */}
      <section style={cardStyle} aria-label="Runtime API Sandbox">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              Runtime Control Plane · Execution Pipeline Sandbox
            </h3>
            <StatusPill tone="blue" mono size="xs" style={{ fontWeight: '700' }}>
              {`PEP: ${nodeStatus?.mode || 'FAIL-CLOSED'}`}
            </StatusPill>
            <StatusPill tone="green" mono size="xs" style={{ fontWeight: '700' }}>
              {`${activePack.code} · ${activePack.name}`}
            </StatusPill>
          </div>

          <span style={{ fontSize: '0.74rem', color: UI_THEME.textSecondary }}>
            Tenant: <strong style={{ color: UI_THEME.textPrimary }}>{cleanTenant}</strong> · Ruta:{' '}
            <strong style={{ color: UI_THEME.textPrimary }}>{routeMode || 'CLOUD_EDGE'}</strong>
          </span>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textMuted, fontWeight: '600' }}>
            Muestras de Pipeline:
          </span>
          {PIPELINE_PRESETS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              disabled={isEvaluating}
              onClick={() => {
                setLocalError('');
                setPromptValue(sample.value);
              }}
              style={secondaryBtnStyle(isEvaluating)}
            >
              {sample.label}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={promptValue}
          onChange={(e) => {
            setLocalError('');
            setPromptValue(e.target.value);
          }}
          placeholder="Introduce un payload JSON o prompt para inspeccionar en el pipeline de Control Primitives..."
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '10px 12px',
            borderRadius: '8px',
            background: UI_THEME.softBg,
            color: UI_THEME.textPrimary,
            border: `1px solid ${UI_THEME.borderStrong}`,
            fontFamily: 'inherit',
            fontSize: '0.8rem',
            resize: 'vertical'
          }}
        />

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            disabled={isEvaluating || !canEvaluateL7}
            onClick={() => handleRunSandbox()}
            style={primaryBtnStyle(isEvaluating || !canEvaluateL7)}
          >
            {isEvaluating ? 'Ejecutando Pipeline...' : 'Test in API Sandbox'}
          </button>

          {testResult && (
            <button
              type="button"
              onClick={() =>
                downloadJsonEvidence(`saare-evidence-${cleanTenant}-${Date.now()}.json`, testResult)
              }
              style={secondaryBtnStyle(false)}
            >
              Export Audit Evidence
            </button>
          )}

          {promptValue && !isEvaluating && (
            <button
              type="button"
              onClick={() => {
                setLocalError('');
                setPromptValue('');
              }}
              style={secondaryBtnStyle(false)}
            >
              Limpiar
            </button>
          )}
        </div>

        {localError && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              background: UI_THEME.redBg,
              border: `1px solid ${UI_THEME.redBorder}`,
              color: UI_THEME.red,
              fontSize: '0.75rem',
              fontWeight: '600'
            }}
          >
            {localError}
          </div>
        )}

        {testResult && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: UI_THEME.softBg,
              border: `1px solid ${isDenyVerdict ? UI_THEME.redBorder : UI_THEME.greenBorder}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              fontSize: '0.75rem'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap'
              }}
            >
              <StatusPill
                tone={isDenyVerdict ? 'red' : 'green'}
                mono
                size="xs"
                style={{ fontWeight: '700' }}
              >
                {`${testResult.verdict} (${testResult.decision})`}
              </StatusPill>
              <span className="saare-mono" style={{ color: UI_THEME.textMuted, fontSize: '0.7rem' }}>
                Latency Overhead: {testResult.latency || '—'} · Evidence ID: {testResult.evidenceId || 'N/A'}
              </span>
            </div>

            <div style={{ color: UI_THEME.textPrimary, wordBreak: 'break-word' }}>
              <strong style={{ color: UI_THEME.textSecondary }}>Sanitized Output:</strong>{' '}
              <span className="saare-mono">{testResult.sanitizedPrompt || '—'}</span>
            </div>

            {testResult.seal && (
              <div style={{ color: UI_THEME.textSecondary, fontSize: '0.7rem', wordBreak: 'break-all' }}>
                <strong style={{ color: UI_THEME.textPrimary }}>Cryptographic Seal:</strong>{' '}
                <span className="saare-mono">{testResult.seal}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* BLOQUE 2: JURISDICTIONAL COMPLIANCE PACKS (MOD-14) */}
      <section style={cardStyle} aria-label="Jurisdictional Compliance Packs">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              MOD-14 · Jurisdictional Compliance Packs™
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.73rem', color: UI_THEME.textSecondary }}>
              Marco legal activo: <strong>{activePack.laws}</strong> · Primitives activos:{' '}
              <span className="saare-mono">{activePack.primitives}</span>
            </p>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {JURISDICTION_PACKS.map((pack) => {
              const active = pack.code === selectedJurisdiction;
              return (
                <button
                  key={pack.code}
                  type="button"
                  onClick={() => setSelectedJurisdiction(pack.code)}
                  className="saare-mono"
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    background: active ? UI_THEME.primaryBtnBg : UI_THEME.secondaryBtnBg,
                    color: active ? UI_THEME.primaryBtnText : UI_THEME.textPrimary,
                    border: `1px solid ${active ? UI_THEME.primaryBtnBg : UI_THEME.borderStrong}`,
                    fontSize: '0.71rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  {pack.code}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* BLOQUE 3: ENTERPRISE MARKETPLACE (MOD-01 A MOD-14) */}
      <section style={cardStyle} aria-label="Enterprise SaaS Modules">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
            Enterprise Marketplace · 14 Módulos SaaS Auditables ({cleanTenant})
          </h3>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => handleSetAllModules(true)}
              style={{
                padding: '5px 10px',
                borderRadius: '8px',
                background: UI_THEME.greenBg,
                color: UI_THEME.green,
                border: `1px solid ${UI_THEME.greenBorder}`,
                fontSize: '0.7rem',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              Enforce All
            </button>
            <button
              type="button"
              onClick={() => handleSetAllModules(false)}
              style={{
                padding: '5px 10px',
                borderRadius: '8px',
                background: UI_THEME.redBg,
                color: UI_THEME.red,
                border: `1px solid ${UI_THEME.redBorder}`,
                fontSize: '0.7rem',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              Audit-Only All
            </button>
            <input
              type="text"
              value={dossierValue}
              onChange={(e) => setDossierValue(e.target.value)}
              placeholder="Expediente / Audit Ref (opcional)"
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                background: UI_THEME.softBg,
                color: UI_THEME.textPrimary,
                border: `1px solid ${UI_THEME.borderStrong}`,
                fontSize: '0.73rem',
                minWidth: '210px'
              }}
            />
          </div>
        </div>

        {/* Filtro por bloque */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: 'Todos (14)' },
            { id: 'Core Runtime Security', label: 'Core Runtime Security (MOD-01..05)' },
            { id: 'Regulated Industry Suites', label: 'Regulated Industry Suites (MOD-06..10)' },
            { id: 'MLOps, FinOps & Global GRC', label: 'MLOps, FinOps & Global GRC (MOD-11..14)' }
          ].map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '8px',
                  background: active ? UI_THEME.primaryBtnBg : UI_THEME.softBg,
                  color: active ? UI_THEME.primaryBtnText : UI_THEME.textSecondary,
                  border: `1px solid ${active ? UI_THEME.primaryBtnBg : UI_THEME.border}`,
                  fontSize: '0.71rem',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Grid de tarjetas Enterprise */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: '12px'
          }}
        >
          {visibleModules.map((mod) => {
            const enforcing = isModuleEnforcing(mod);
            const isRunning = runningProtocolCode === mod.id;

            return (
              <div
                key={mod.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  background: UI_THEME.softBg,
                  border: `1px solid ${enforcing ? UI_THEME.borderStrong : UI_THEME.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <span
                      className="saare-mono"
                      style={{ fontSize: '0.7rem', fontWeight: '800', color: UI_THEME.textSecondary }}
                    >
                      {mod.id} · {mod.latencyTarget}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => handleToggleModule(e, mod.id)}
                      className="saare-mono"
                      style={{
                        padding: '3px 8px',
                        borderRadius: '6px',
                        background: enforcing ? UI_THEME.greenBg : UI_THEME.amberBg || UI_THEME.mutedBarBg,
                        color: enforcing ? UI_THEME.green : UI_THEME.textSecondary,
                        border: `1px solid ${enforcing ? UI_THEME.greenBorder : UI_THEME.borderStrong}`,
                        fontSize: '0.67rem',
                        fontWeight: '800',
                        cursor: 'pointer'
                      }}
                    >
                      {enforcing ? 'ENFORCING' : 'AUDIT-ONLY'}
                    </button>
                  </div>

                  <div style={{ fontSize: '0.84rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
                    {mod.label}
                  </div>

                  <div style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary, lineHeight: 1.4 }}>
                    {mod.architecture}
                  </div>

                  <div
                    className="saare-mono"
                    style={{ fontSize: '0.68rem', color: UI_THEME.textMuted }}
                  >
                    Primitives ({mod.primitives.length}/{mod.primitives.length}): {mod.primitives.join(', ')}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={!enforcing || Boolean(runningProtocolCode)}
                    onClick={() => handleExecuteModule(mod)}
                    style={{
                      ...primaryBtnStyle(!enforcing || Boolean(runningProtocolCode)),
                      padding: '6px 10px',
                      fontSize: '0.71rem'
                    }}
                  >
                    {isRunning ? 'Executing...' : 'Test in API Sandbox'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPromptValue(mod.samplePrompt);
                      setLocalError('');
                    }}
                    style={{
                      ...secondaryBtnStyle(false),
                      padding: '6px 9px',
                      fontSize: '0.7rem'
                    }}
                  >
                    Load Policy
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {protocolOutput && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: UI_THEME.softBg,
              border: `1px solid ${UI_THEME.border}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              fontSize: '0.74rem'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap'
              }}
            >
              <StatusPill
                tone={protocolOutput.decision === 'DENY' ? 'red' : 'green'}
                mono
                size="xs"
                style={{ fontWeight: '700' }}
              >
                {`${protocolOutput.label || protocolOutput.code} · ${protocolOutput.verdict} (${protocolOutput.decision})`}
              </StatusPill>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span className="saare-mono" style={{ color: UI_THEME.textMuted, fontSize: '0.7rem' }}>
                  {protocolOutput.latency || '—'} · id: {protocolOutput.evidenceId || 'N/A'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    downloadJsonEvidence(
                      `saare-${protocolOutput.code || 'module'}-${Date.now()}.json`,
                      protocolOutput
                    )
                  }
                  style={{ ...secondaryBtnStyle(false), padding: '4px 8px', fontSize: '0.68rem' }}
                >
                  Export Audit Evidence
                </button>
              </div>
            </div>

            {protocolOutput.content && (
              <pre
                className="saare-mono"
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: UI_THEME.codeBg,
                  color: UI_THEME.textPrimary,
                  border: `1px solid ${UI_THEME.border}`,
                  fontSize: '0.7rem',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word'
                }}
              >
                {protocolOutput.content}
              </pre>
            )}
          </div>
        )}
      </section>
    </div>
  );
}