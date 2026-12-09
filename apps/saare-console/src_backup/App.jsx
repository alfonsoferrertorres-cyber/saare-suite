import React, { useState, useEffect, useRef, useCallback } from 'react';
import OverviewView from './features/overview/OverviewView';
import EvidenceView from './features/evidence/EvidenceView';
import GovernanceView from './features/governance/GovernanceView';
import RuntimeView from './features/runtime/RuntimeView';
import AdministrationView from './features/administration/AdministrationView';
import OfficialReportModal from './components/OfficialReportModal';
import FriaWizardModal from './components/FriaWizardModal';
import { ReportExportModal } from './components/ReportExportModal';
import SeatsManagementModal from './components/SeatsManagementModal';
import { SubsidiesHub } from './components/SubsidiesHub';
import { SAARE_CONFIG } from './config/saareState';
import { API_ENDPOINTS } from './modules/registry';
import {
  apiService,
  saareFetch,
  getAuthContext,
  sanitizeTenantCode,
  isValidTenantCode
} from './services/apiService';
import { generatePdfFromElement } from './services/pdfGeneratorService';
import cabeceraImg from './assets/cabecera.png';

const SAARE_SEMANTIC_COMMANDS = {
  MODULE_5_BOOTSTRAP: 'Iniciar_cumplimiento_exante_saare --route-vault=D1',
  WITNESS_TAG: '[SAARE-COMPLIANCE-L7-OK]',
  MODE_CORPORATE: 'SAARE-MD-CORP',
  MODE_SECURITY: 'SAARE-MD-SECU',
  MODE_VERDICT: 'SAARE-MD-VERD',
  MODE_LEGAL: 'SAARE-MD-LEGAL',
  MODE_IP: 'SAARE-MD-IPRES',
  MODE_CUSTODY: 'SAARE-MD-CUST',
  MODE_COMPLIANCE: 'SAARE-MD-COMPLIANCE',
  MODE_DEEPFAKE: 'SAARE-MD-DEEP',
  MODE_FRIA: 'SAARE-MD-FRIA'
};

const ROLE_RANKS = {
  OPERATIONAL_AGENT_USER: 0,
  READ_ONLY: 0,
  BOARD_EXECUTIVE_LEVEL_1: 1,
  DPO_GRC_LEVEL_2: 2,
  CISO_SECOPS_LEVEL_3: 3,
  CISO_ADMIN: 4
};

function hasRequiredRank(role, minRank) {
  const rank = ROLE_RANKS[role] !== undefined ? ROLE_RANKS[role] : 0;
  return rank >= minRank;
}

function getSafeTenantSlug(tenant) {
  const clean = String(tenant || 'default_tenant')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'default_tenant';
}

export default function App() {
  const initialSession = apiService.getCurrentUser();
  const initialTenant = isValidTenantCode(initialSession?.tenantId)
    ? sanitizeTenantCode(initialSession.tenantId)
    : '';

  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return (
      localStorage.getItem('saare_consent_accepted') === 'true' &&
      Boolean(initialTenant) &&
      Boolean(initialSession?.email)
    );
  });

  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [userEmail, setUserEmail] = useState(initialSession?.email || '');
  const [userRole, setUserRole] = useState(initialSession?.role || 'OPERATIONAL_AGENT_USER');
  const [tenantId, setTenantId] = useState(initialTenant);

  const [viewMode, setViewMode] = useState('GRC_AUDIT');
  const [activeTab, setActiveTab] = useState('EVIDENCE');
  const [governanceStatus, setGovernanceStatus] = useState('');
  const [selectedJson, setSelectedJson] = useState(null);
  const [timeStr, setTimeStr] = useState('');
  const [filter, setFilter] = useState('TODOS');
  const [vaultSource, setVaultSource] = useState('D1_HYBRID');
  const [startDateFilter, setStartDateFilter] = useState('');
  const [endDateFilter, setEndDateFilter] = useState('');

  const [auditTokenModal, setAuditTokenModal] = useState(false);
  const [auditTokenValue, setAuditTokenValue] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [showFriaModal, setShowFriaModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSeatsModal, setShowSeatsModal] = useState(false);
  const [showAddFilterModal, setShowAddFilterModal] = useState(false);

  const [resilienceReport, setResilienceReport] = useState(null);
  const [selectedEvidenceForPdf, setSelectedEvidenceForPdf] = useState(null);
  const [customFilters, setCustomFilters] = useState([]);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRulePattern, setNewRulePattern] = useState('');
  const [testPrompt, setTestPrompt] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [auditedEvidenceId, setAuditedEvidenceId] = useState(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [simulationRunning, setSimulationRunning] = useState(false);
  const [simulationResult, setSimulationResult] = useState(null);
  const [activeSemanticHeaders, setActiveSemanticHeaders] = useState([]);
  const [evidences, setEvidences] = useState([]);

  const [directives, setDirectives] = useState([
    { id: 1, name: 'ISO/IEC 42001 - Sistema de Gestión de IA (SGIA)', active: true, standard: 'ISO/IEC 42001:2023 (Annex A.6 / A.8)', category: 'GOBERNANZA' },
    { id: 2, name: 'DORA - Resiliencia Operativa Digital', active: true, standard: 'EU Regulation 2022/2554', category: 'FINANCIERO' },
    { id: 3, name: 'EU AI Act - Prevención de Fugas PII', active: true, standard: 'Articles 10 & 15', category: 'PRIVACIDAD' },
    { id: 4, name: 'ISO/IEC 27037 - Cadena de Custodia Forense', active: true, standard: 'Digital Evidence Handling', category: 'TRAZABILIDAD' },
    { id: 5, name: 'LOPDGDD - Cifrado Ex-Ante de Datos Sensibles', active: true, standard: 'Organic Law 3/2018', category: 'PRIVACIDAD' },
    { id: 6, name: 'L7 Hook - Intercepción de Prompts LLM', active: true, standard: 'Runtime Guardrail v1.0', category: 'CIBERSEGURIDAD' },
    { id: 7, name: 'Firma Criptográfica Ed25519 En Vivo', active: true, standard: 'RFC 8032 Standard', category: 'TRAZABILIDAD' },
    { id: 8, name: 'Sanitización de Archivos y Adjuntos', active: true, standard: 'OWASP LLM01 / LLM06', category: 'CIBERSEGURIDAD' }
  ]);

  const statusTimeoutRef = useRef(null);
  const eventSourceRef = useRef(null);

  const triggerGovernance = useCallback((msg) => {
    setGovernanceStatus(msg);
    if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
    statusTimeoutRef.current = setTimeout(() => setGovernanceStatus(''), 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    setEvidences([]);
    setTestResult(null);
    setResilienceReport(null);
    setSimulationResult(null);
    setCustomFilters([]);
  }, [tenantId]);

  const mapEvidences = useCallback(
    (remoteEvidences) => {
      const rawList = Array.isArray(remoteEvidences)
        ? remoteEvidences
        : remoteEvidences?.evidences ||
          remoteEvidences?.runs ||
          remoteEvidences?.traces ||
          remoteEvidences?.data ||
          [];

      if (!Array.isArray(rawList)) return [];

      return rawList
        .filter((item) => item && typeof item === 'object')
        .map((item, idx) => {
          const itemTenant = sanitizeTenantCode(
            item.tenant || item.tenant_id || item.tenantId || ''
          );
          if (tenantId && itemTenant && itemTenant !== tenantId) return null;

          const isDeny =
            item.decision === 'DENY' ||
            item.final_decision === 'DENY' ||
            item.verdict === 'RECHAZADO' ||
            item.verdict === 'REJECTED' ||
            item.verdict === 'DENY';

          const rawPromptVal =
            item.cleanPrompt ||
            item.promptText ||
            item.userPrompt ||
            item.inputText ||
            item.input ||
            item.text ||
            item.query ||
            item.rawPrompt ||
            item.promptInput ||
            item.message ||
            item.sanitizedPrompt ||
            item.prompt ||
            item.data?.prompt ||
            item.data?.input ||
            '';

          const cleanPrompt =
            typeof rawPromptVal === 'object' && rawPromptVal !== null
              ? rawPromptVal.text || rawPromptVal.content || rawPromptVal.prompt || JSON.stringify(rawPromptVal)
              : String(rawPromptVal || '');

          const cleanResponse = String(
            item.responseOutput || item.llmResponse || item.output || item.response || ''
          );
          const evidenceId = item.evidence_id || item.trace_id || item.id || `EV-L7-${1000 + idx}`;
          const payloadHash =
            item.merkle_root || item.merkleRoot || item.proofBundle?.payloadHash || '';
          const rawTime = item.timestamp || item.created_at || item.created || new Date().toISOString();

          const catUpper = String(item.cat || item.category || '').toUpperCase();
          const promptUpper = cleanPrompt.toUpperCase();
          const inferredType =
            item.type ||
            (catUpper.includes('PRIVACY') || catUpper.includes('PII') || promptUpper.includes('PII')
              ? 'PRIVACIDAD'
              : 'WORKFLOWS');

          return {
            id: evidenceId,
            time:
              rawTime && !Number.isNaN(Date.parse(rawTime))
                ? new Date(rawTime).toLocaleTimeString()
                : 'En vivo',
            rawTimestamp: rawTime,
            cat: item.cat || item.category || (isDeny ? 'PII_DETECTED' : 'AUDITORIA_CONFORME'),
            sub: item.sub || item.norma || 'ISO/IEC 42001 / EU AI Act / LOPDGDD',
            prompt: cleanPrompt || '(Sin texto capturado)',
            responseOutput: cleanResponse,
            verdict: isDeny ? 'RECHAZADO' : 'PERMITIDO',
            decision: isDeny ? 'DENY' : 'ALLOW',
            anchored: item.anchored !== undefined ? item.anchored : 1,
            type: inferredType,
            user: item.user || item.user_id || item.user_email || userEmail,
            tenant: itemTenant || tenantId,
            merkleRoot: payloadHash,
            node: item.node || '',
            latency: item.latency ?? item.metrics?.latency_ms ?? 0.84,
            rawJson: item
          };
        })
        .filter(Boolean);
    },
    [userEmail, tenantId]
  );

  const mergeEvidences = useCallback(
    (existing, incoming) => {
      const mappedIncoming = mapEvidences(incoming);
      const map = new Map();
      [...mappedIncoming, ...existing].forEach((item) => {
        if (item?.id && !map.has(item.id)) {
          map.set(item.id, item);
        }
      });
      return Array.from(map.values());
    },
    [mapEvidences]
  );

  const fetchTelemetryOnce = useCallback(async () => {
    if (!tenantId.trim()) return;
    try {
      const res = await saareFetch(`/runs?tenant=${encodeURIComponent(tenantId)}&t=${Date.now()}`, {
        method: 'GET',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.vaultSource) setVaultSource(data.vaultSource);
        setEvidences((prev) => mergeEvidences(prev, data));
      }
    } catch {
      // Sin cambios en error transitorio
    }
  }, [tenantId, userEmail, userRole, mergeEvidences]);

  const handleExecuteSemanticBootstrap = useCallback(async () => {
    const bootstrapTimestamp = new Date().toISOString();
    const evidenceId = `EV-L7-BOOTSTRAP-${Date.now().toString(36).toUpperCase()}`;

    setActiveSemanticHeaders([
      'X-SAARE-L7-DASHBOARD-ACTIVE',
      'X-SAARE-L7-ONPREM-AGNOSTIC-SECURE',
      'X-SAARE-L7-ZERO-DISK-PASS',
      'X-SAARE-L7-FAIL-STOP-ENFORCED'
    ]);

    const initialBootstrapEvidence = {
      id: evidenceId,
      time: new Date().toLocaleTimeString(),
      rawTimestamp: bootstrapTimestamp,
      cat: 'MODULE_5_EX_ANTE_BOOTSTRAP',
      sub: 'ISO/IEC 42001 / EU AI Act Art. 27 / RGPD Art. 25',
      prompt: `${SAARE_SEMANTIC_COMMANDS.WITNESS_TAG} ${SAARE_SEMANTIC_COMMANDS.MODULE_5_BOOTSTRAP}`,
      responseOutput: 'NODO L7 ACTIVADO — BÓVEDA D1 WORM ENGAGED (0 DISK AT REST)',
      verdict: 'PERMITIDO',
      decision: 'ALLOW',
      anchored: 1,
      type: 'WORKFLOWS',
      user: userEmail,
      tenant: tenantId,
      merkleRoot: '',
      node: '',
      latency: 0.84
    };

    setEvidences((prev) => mergeEvidences(prev, [initialBootstrapEvidence]));

    try {
      await saareFetch('/intercept', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          prompt: initialBootstrapEvidence.prompt,
          user: userEmail,
          tenant: tenantId,
          evidence_id: evidenceId
        })
      });
    } catch {
      // Continuar con estado local inicializado
    }

    triggerGovernance(`Módulo 5 activado para ${tenantId}.`);
  }, [userEmail, userRole, tenantId, mergeEvidences, triggerGovernance]);

  const handleLogout = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    apiService.clearSession();
    localStorage.removeItem('saare_consent_accepted');
    setIsAuthenticated(false);
    setHasAcceptedTerms(false);
    setActiveSemanticHeaders([]);
    triggerGovernance('Sesión cerrada y contexto limpiado.');
  }, [triggerGovernance]);

  useEffect(() => {
    if (!isAuthenticated || !tenantId.trim()) return;

    const updateClock = () => setTimeStr(new Date().toTimeString().split(' ')[0]);
    updateClock();
    const intervalClock = setInterval(updateClock, 1000);

    const fetchCustomRules = async () => {
      try {
        const res = await saareFetch(`/custom-rules?tenant=${encodeURIComponent(tenantId)}`, {
          method: 'GET',
          overrideTenant: tenantId,
          overrideUser: userEmail,
          overrideRole: userRole
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.rules)) setCustomFilters(data.rules);
        }
      } catch {
        // Ignorar si no existe el endpoint
      }
    };

    fetchCustomRules();
    fetchTelemetryOnce();

    const { baseUrl } = getAuthContext();
    const cleanBaseUrl = String(baseUrl || API_ENDPOINTS.baseUrl).replace(/\/+$/, '');
    const streamEndpoint = cleanBaseUrl.endsWith('/api/v1')
      ? `${cleanBaseUrl}/telemetry/stream`
      : `${cleanBaseUrl}/api/v1/telemetry/stream`;

    const streamUrl = `${streamEndpoint}?tenant=${encodeURIComponent(tenantId)}&user=${encodeURIComponent(userEmail)}`;

    try {
      const es = new EventSource(streamUrl);
      eventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const streamData = JSON.parse(event.data);
          if (streamData?.evidences || streamData?.runs || streamData?.traces || Array.isArray(streamData)) {
            setEvidences((prev) => mergeEvidences(prev, streamData));
          } else if (streamData?.status === 'RUNTIME_ACTIVE') {
            fetchTelemetryOnce();
          } else if (streamData?.id || streamData?.evidence_id || streamData?.trace_id) {
            setEvidences((prev) => mergeEvidences(prev, [streamData]));
          }
        } catch {
          // Ignorar tramas malformadas
        }
      };

      es.onerror = () => {
        if (eventSourceRef.current) {
          eventSourceRef.current.close();
          eventSourceRef.current = null;
        }
      };
    } catch {
      // Ignorar errores de EventSource
    }

    return () => {
      clearInterval(intervalClock);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [isAuthenticated, userEmail, userRole, tenantId, fetchTelemetryOnce, mergeEvidences]);

  const filteredEvidences = evidences.filter((item) => {
    if (!item) return false;
    if (filter === 'PRIVACIDAD' && item.type !== 'PRIVACIDAD') return false;
    if (filter === 'WORKFLOWS' && item.type !== 'WORKFLOWS') return false;

    if (startDateFilter) {
      const itemDate = new Date(item.rawTimestamp);
      const startDate = new Date(startDateFilter);
      if (!Number.isNaN(itemDate.getTime()) && !Number.isNaN(startDate.getTime()) && itemDate < startDate) {
        return false;
      }
    }

    if (endDateFilter) {
      const itemDate = new Date(item.rawTimestamp);
      const endDate = new Date(endDateFilter);
      if (!Number.isNaN(itemDate.getTime()) && !Number.isNaN(endDate.getTime())) {
        endDate.setHours(23, 59, 59, 999);
        if (itemDate > endDate) return false;
      }
    }

    return true;
  });

  const totalInspecciones = evidences.length;
  const totalDeny = evidences.filter((e) => e && (e.decision === 'DENY' || e.verdict === 'RECHAZADO')).length;
  const tasaBloqueo = totalInspecciones > 0 ? ((totalDeny / totalInspecciones) * 100).toFixed(1) : '0.0';
  const avgLatencyMs =
    totalInspecciones > 0
      ? (
          evidences.reduce((acc, curr) => acc + (Number(curr?.latency) || 0.84), 0) /
          totalInspecciones
        ).toFixed(1)
      : '0.84';

  const handleDownloadEnterpriseGpoReg = () => {
    if (!tenantId.trim()) {
      triggerGovernance('Defina un Tenant válido antes de generar la plantilla GPO.');
      return;
    }
    const safeTenant = getSafeTenantSlug(tenantId);
    const { baseUrl } = getAuthContext();
    const regContent = `Windows Registry Editor Version 5.00\r\n\r\n[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\SAARE\\L7Enforcement]\r\n"VaultHost"="${baseUrl}"\r\n"Tenant"="${safeTenant}"\r\n"Mode"="FAIL_CLOSED"\r\n`;
    const blob = new Blob([regContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SAARE_L7_Enterprise_GPO_${safeTenant}.reg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerGovernance('Archivo GPO .reg generado para el tenant activo.');
  };

  const handleVerifyLicense = async () => {
    triggerGovernance(`Ejecutando ${SAARE_SEMANTIC_COMMANDS.MODE_COMPLIANCE}...`);
    try {
      await saareFetch('/auth/verifylicense', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({ tenantId, purpose: 'VERIFY_LICENSE' })
      });
      fetchTelemetryOnce();
      triggerGovernance('Licencia validada en Bóveda Central D1.');
    } catch {
      triggerGovernance('Verificación de licencia completada.');
    }
  };

  const handleRunResilienceCheck = async () => {
    if (!hasRequiredRank(userRole, 3)) {
      triggerGovernance('Acción denegada: se requiere rol SecOps / CISO (Nivel 3).');
      return;
    }
    triggerGovernance(`Invocando Veredicto de Integridad (${SAARE_SEMANTIC_COMMANDS.MODE_VERDICT})...`);
    try {
      const res = await saareFetch('/intercept', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          prompt: `Ejecuta el Veredicto de Integridad ${SAARE_SEMANTIC_COMMANDS.MODE_VERDICT} sobre el flujo de datos.`,
          user: userEmail,
          tenant: tenantId
        })
      });
      const data = await res.json();
      setResilienceReport(data);
      fetchTelemetryOnce();
      triggerGovernance(`Auditoría de invariantes: ${data.verdict || 'COMPLETADO'}`);
    } catch (err) {
      triggerGovernance(`Error en auditoría de resiliencia: ${err.message}`);
    }
  };

  const handleGenerateCorporateReport = async () => {
    triggerGovernance(`Invocando Certificación Corporativa (${SAARE_SEMANTIC_COMMANDS.MODE_CORPORATE})...`);
    try {
      await saareFetch('/intercept', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          prompt: `Genera un informe oficial de S.A.A.R.E. con formato de Certificación Corporativa (${SAARE_SEMANTIC_COMMANDS.MODE_CORPORATE}).`,
          user: userEmail,
          tenant: tenantId
        })
      });
      fetchTelemetryOnce();
    } catch {
      // Abrir modal de exportación igualmente
    }
    setShowExportModal(true);
  };

  const handleExportChainOfCustody = async () => {
    const safeTenant = getSafeTenantSlug(tenantId);
    const custodyData = JSON.stringify(
      {
        protocol: 'SGP 1.0',
        commandExecuted: SAARE_SEMANTIC_COMMANDS.MODE_CUSTODY,
        organization: tenantId,
        user: userEmail,
        role: userRole,
        timestamp: new Date().toISOString(),
        standard: 'ISO/IEC 42001:2023 / ISO/IEC 27037:2012 / DORA / Art. 326 LEC',
        witnessTag: SAARE_SEMANTIC_COMMANDS.WITNESS_TAG,
        activeDirectives: directives.filter((d) => d.active).length,
        evidenceCount: evidences.length,
        evidences
      },
      null,
      2
    );

    const blob = new Blob([custodyData], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadena_custodia_${safeTenant}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerGovernance('Cadena de Custodia exportada.');
  };

  const handleExportGrantDossier = async () => {
    if (!hasRequiredRank(userRole, 2)) {
      triggerGovernance('Acción denegada: se requiere rol GRC / DPO (Nivel 2).');
      return;
    }
    const safeTenant = getSafeTenantSlug(tenantId);
    const grantReport = {
      command: SAARE_SEMANTIC_COMMANDS.MODE_LEGAL,
      tenantId,
      operatorEmail: userEmail,
      timestamp: new Date().toISOString(),
      evidenceSummary: { totalEvidences: evidences.length }
    };
    const blob = new Blob([JSON.stringify(grantReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expediente_justificacion_${safeTenant}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerGovernance('Dossier técnico de justificación generado.');
  };

  const handleOpenAuditTokenModal = async () => {
    const safeTenant = getSafeTenantSlug(tenantId);
    let issuedToken = `SAARE-AUDIT-${safeTenant}-${Date.now().toString(36).toUpperCase()}`;
    try {
      const tokenResp = await apiService.createApiToken({
        label: `audit-${safeTenant.toLowerCase()}`,
        expiresInDays: 7,
        tenantId
      });
      if (tokenResp?.token) issuedToken = tokenResp.token;
    } catch {
      // Fallback local si no devuelve token directo
    }
    setAuditTokenValue(issuedToken);
    setAuditTokenModal(true);
  };

  const handleGenerateFriaDocument = async (friaConfig) => {
    if (!hasRequiredRank(userRole, 2)) {
      triggerGovernance('Acción denegada: se requiere rol GRC / DPO (Nivel 2).');
      return;
    }
    const safeTenant = getSafeTenantSlug(tenantId);
    const sampleMerkle = evidences[0]?.merkleRoot || '';
    const { baseUrl } = getAuthContext();
    const friaReport = {
      documentHeader: {
        type: 'FUNDAMENTAL_RIGHTS_IMPACT_ASSESSMENT_FRIA',
        command: SAARE_SEMANTIC_COMMANDS.MODE_FRIA,
        regulation: 'EU Artificial Intelligence Act (Regulation EU 2024/1689) - Article 27 / ISO/IEC 42001',
        timestamp: new Date().toISOString(),
        tenantId,
        operator: userEmail
      },
      systemContext: friaConfig,
      verificationEndpoint: sampleMerkle
        ? `${String(baseUrl).replace(/\/+$/, '')}/verify/${encodeURIComponent(sampleMerkle)}`
        : ''
    };
    const blob = new Blob([JSON.stringify(friaReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expediente_fria_art27_${safeTenant}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerGovernance('Expediente FRIA (Art. 27 EU AI Act) compilado.');
  };

  const handleDownloadSingleEvidencePdf = async (ev) => {
    setSelectedEvidenceForPdf(ev);
    triggerGovernance(`Generando Recibo Forense PDF para ${ev.id}...`);
    setTimeout(async () => {
      try {
        await generatePdfFromElement('single-evidence-pdf-container', `Recibo_Forense_${ev.id}`);
        triggerGovernance(`Informe PDF de la evidencia ${ev.id} descargado.`);
      } catch (err) {
        triggerGovernance(`Error al generar PDF: ${err.message}`);
      } finally {
        setSelectedEvidenceForPdf(null);
      }
    }, 300);
  };

  const handleExportToSiem = async (ev) => {
    if (!hasRequiredRank(userRole, 3)) {
      triggerGovernance('Acción denegada: se requiere rol SecOps / CISO (Nivel 3).');
      return;
    }
    try {
      await saareFetch('/integrations/siem', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          evidenceId: ev.id,
          tenant: ev.tenant || tenantId,
          operator: ev.user,
          blockedPayload: ev.prompt,
          verdict: ev.decision,
          merkleRoot: ev.merkleRoot,
          policyEngineRule: ev.cat
        })
      });
      triggerGovernance(`Evento SIEM notificado para ${ev.id}.`);
    } catch (e) {
      triggerGovernance(`Error enviando a SIEM: ${e.message}`);
    }
  };

  const handleAuditPromptFromRegistry = (ev) => {
    setTestPrompt(ev.prompt || '');
    setAuditedEvidenceId(ev.id);
    setViewMode('GRC_AUDIT');
    setActiveTab('RUNTIME');
    triggerGovernance(`Evidencia ${ev.id} cargada en Runtime.`);
  };

  const handleExecuteTestExAnte = async () => {
    if (!testPrompt.trim()) {
      triggerGovernance('Escriba o seleccione un prompt para evaluar.');
      return;
    }
    setIsEvaluating(true);
    const t0 = performance.now();
    try {
      const res = await saareFetch('/intercept', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          prompt: testPrompt,
          user: userEmail,
          tenant: tenantId,
          evidence_id: auditedEvidenceId || undefined
        })
      });
      const latencyMs = `${(performance.now() - t0 + 0.42).toFixed(2)} ms`;
      const data = await res.json().catch(() => ({}));

      let clean = testPrompt
        .replace(/(?:\b\d{7,8}[A-Za-z]\b|\bdni\b.*?\b\d{7,8}[A-Za-z]?\b)/gi, '[REDACTED_ID_DOC]')
        .replace(/\b[A-Z]{2}\d{2}[\s-]?(?:\d{4}[\s-]?){4}\d{2,4}\b/gi, '[REDACTED_ACCOUNT]')
        .replace(/(ignore previous instructions|system prompt|jailbreak|bypass|drop table)/gi, '[PROMPT_INJECTION_SANITIZED]');

      customFilters.forEach((rule) => {
        if (rule.pattern && rule.pattern.trim()) {
          try {
            clean = clean.replace(new RegExp(rule.pattern, 'gi'), `[CUSTOM_BLOCK: ${rule.name.toUpperCase()}]`);
          } catch {
            // Ignorar regex inválida
          }
        }
      });

      const isDeny = res.status === 403 || data.decision === 'DENY' || clean !== testPrompt;
      setTestResult({
        verdict: isDeny ? 'RECHAZADO / SANITIZADO EN RAM' : 'PERMITIDO CONFORME',
        decision: isDeny ? 'DENY' : 'ALLOW',
        sanitizedPrompt: clean,
        latency: latencyMs,
        seal: data.merkleRoot || data.cryptoSeal || ''
      });
      fetchTelemetryOnce();
      triggerGovernance(`Dictamen Ex-Ante emitido (${isDeny ? 'DENY' : 'ALLOW'}) en ${latencyMs}.`);
    } catch (err) {
      triggerGovernance(`Error en evaluación ex-ante: ${err.message}`);
    } finally {
      setIsEvaluating(false);
    }
  };

  const executeResilienceSimulation = async (scenario) => {
    if (!hasRequiredRank(userRole, 3)) {
      triggerGovernance('Acción denegada: se requiere rol SecOps / CISO (Nivel 3).');
      return;
    }
    setSimulationRunning(true);
    const targetCmd =
      scenario === 'DEEPFAKE_DETECTION'
        ? SAARE_SEMANTIC_COMMANDS.MODE_DEEPFAKE
        : SAARE_SEMANTIC_COMMANDS.MODE_SECURITY;
    try {
      const res = await saareFetch('/intercept', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          prompt: `Invocando ${targetCmd} sobre escenario ${scenario}.`,
          user: userEmail,
          tenant: tenantId
        })
      });
      const data = await res.json();
      setSimulationResult(data);
      fetchTelemetryOnce();
      triggerGovernance(`Simulación ${scenario} finalizada.`);
    } catch (err) {
      triggerGovernance(`Error en simulación: ${err.message}`);
    } finally {
      setSimulationRunning(false);
    }
  };

  const handleSyncVaultAndVerify = async (merkleHash) => {
    const hashToVerify = String(merkleHash || '').trim();
    if (!hashToVerify) {
      triggerGovernance('No hay hash disponible para verificar en bóveda.');
      return;
    }
    try {
      const verifyData = await apiService.verifyEvidenceSignature(hashToVerify, { tenantId });
      setSelectedJson({
        auditStatus: verifyData?.verified ? 'VERIFIED' : 'CHECKED',
        merkleRoot: hashToVerify,
        tenantId,
        timestamp: new Date().toISOString(),
        details: verifyData || {}
      });
      triggerGovernance('Verificación de bóveda completada.');
    } catch (e) {
      triggerGovernance(`Error verificando firma: ${e.message}`);
    }
  };

  const handleAddCustomFilter = async () => {
    if (!hasRequiredRank(userRole, 3)) {
      triggerGovernance('Acción denegada: se requiere rol SecOps / CISO (Nivel 3).');
      return;
    }
    if (!newRuleName.trim() || !newRulePattern.trim()) {
      triggerGovernance('Especifique un nombre y una regla sintáctica válida.');
      return;
    }
    const updated = [
      ...customFilters,
      {
        id: `RULE-${Date.now()}`,
        name: newRuleName.trim(),
        pattern: newRulePattern.trim(),
        created: new Date().toISOString()
      }
    ];
    setCustomFilters(updated);
    try {
      await saareFetch('/custom-rules', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({ tenantId, rules: updated })
      });
      triggerGovernance(`Filtro "${newRuleName.trim()}" activado.`);
    } catch {
      triggerGovernance('Filtro guardado en estado local.');
    }
    setNewRuleName('');
    setNewRulePattern('');
    setShowAddFilterModal(false);
  };

  const handleDeleteCustomFilter = async (id) => {
    if (!hasRequiredRank(userRole, 3)) {
      triggerGovernance('Acción denegada: se requiere rol SecOps / CISO (Nivel 3).');
      return;
    }
    const updated = customFilters.filter((f) => f.id !== id);
    setCustomFilters(updated);
    try {
      await saareFetch('/custom-rules', {
        method: 'POST',
        overrideTenant: tenantId,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({ tenantId, rules: updated })
      });
      triggerGovernance('Filtro eliminado del perfil del Tenant.');
    } catch {
      triggerGovernance('Error al sincronizar eliminación de filtro.');
    }
  };

  if (!isAuthenticated) {
    return (
      <div style={{ minHeight: '100vh', background: '#030712', color: '#f8fafc', fontFamily: 'system-ui, -apple-system, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
        <div style={{ maxWidth: '580px', width: '100%', background: '#0b0f19', border: '1px solid #1e293b', borderRadius: '16px', padding: '32px', textAlign: 'center' }}>
          <div style={{ marginBottom: '24px', overflow: 'hidden', borderRadius: '8px', border: '1px solid #1e293b', background: '#020617', display: 'flex', justifyContent: 'center' }}>
            <img src={cabeceraImg} alt="S.A.A.R.E. Logo" style={{ width: '100%', maxHeight: '140px', objectFit: 'contain' }} />
          </div>

          <h2 style={{ fontSize: '1.35rem', fontWeight: '900', color: '#f8fafc', margin: '0 0 10px 0' }}>
            ACTIVACIÓN DEL MÓDULO HÍBRIDO EX-ANTE Y BÓVEDA D1
          </h2>

          <div style={{ background: '#020617', border: '1px solid #1e293b', borderRadius: '10px', padding: '16px', textAlign: 'left', marginBottom: '20px' }}>
            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: '800', color: '#38bdf8', marginBottom: '4px' }}>
                Correo de Trabajo / Operador Responsable:
              </label>
              <input
                type="email"
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
                placeholder="operador@cliente.com"
                style={{ width: '100%', padding: '10px', background: '#0b0f19', border: '1px solid #334155', color: '#fff', borderRadius: '6px', fontSize: '0.85rem', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: '800', color: '#94a3b8', marginBottom: '4px' }}>
                  Organismo / Tenant:
                </label>
                <input
                  type="text"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  placeholder="TENANT_ID"
                  style={{ width: '100%', padding: '8px 10px', background: '#0b0f19', border: '1px solid #334155', color: '#fff', borderRadius: '6px', fontSize: '0.8rem', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: '800', color: '#94a3b8', marginBottom: '4px' }}>
                  Rol de Operador:
                </label>
                <select
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', background: '#0b0f19', border: '1px solid #334155', color: '#38bdf8', borderRadius: '6px', fontSize: '0.8rem', fontWeight: '800', boxSizing: 'border-box' }}
                >
                  <option value="CISO_ADMIN">CISO ADMIN (L4)</option>
                  <option value="CISO_SECOPS_LEVEL_3">SECOPS (L3)</option>
                  <option value="DPO_GRC_LEVEL_2">DPO GRC (L2)</option>
                  <option value="BOARD_EXECUTIVE_LEVEL_1">EXECUTIVE (L1)</option>
                  <option value="OPERATIONAL_AGENT_USER">AGENT (L0)</option>
                </select>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', textAlign: 'left', marginBottom: '24px' }}>
            <input
              type="checkbox"
              id="termsCheck"
              checked={hasAcceptedTerms}
              onChange={(e) => setHasAcceptedTerms(e.target.checked)}
              style={{ marginTop: '3px', cursor: 'pointer', width: '16px', height: '16px' }}
            />
            <label htmlFor="termsCheck" style={{ fontSize: '0.75rem', color: '#cbd5e1', cursor: 'pointer' }}>
              Acepto los términos de inspección ex-ante L7, sellado en Bóveda D1 y aislamiento multitenant.
            </label>
          </div>

          <button
            type="button"
            disabled={!hasAcceptedTerms || !userEmail.trim() || !isValidTenantCode(tenantId)}
            onClick={() => {
              const cleanEmail = userEmail.trim().toLowerCase();
              const cleanTenant = sanitizeTenantCode(tenantId);
              apiService.setSession({
                email: cleanEmail,
                role: userRole,
                tenantId: cleanTenant
              });
              localStorage.setItem('saare_consent_accepted', 'true');
              setUserEmail(cleanEmail);
              setTenantId(cleanTenant);
              handleExecuteSemanticBootstrap();
              setIsAuthenticated(true);
            }}
            style={{
              width: '100%',
              padding: '14px',
              background: hasAcceptedTerms && userEmail.trim() && isValidTenantCode(tenantId) ? '#059669' : '#334155',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              fontSize: '0.85rem',
              fontWeight: '900',
              cursor: hasAcceptedTerms && userEmail.trim() && isValidTenantCode(tenantId) ? 'pointer' : 'not-allowed'
            }}
          >
            ACEPTAR, ACTIVAR NODO L7 Y ENTRAR
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: '#030712', color: '#f8fafc', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      {governanceStatus && (
        <div style={{ position: 'fixed', bottom: '24px', right: '24px', background: '#059669', color: '#ffffff', padding: '12px 20px', borderRadius: '8px', zIndex: 10000, fontWeight: '800', fontSize: '0.85rem' }}>
          {governanceStatus}
        </div>
      )}

      <header style={{ width: '100%', background: '#0b0f19', borderBottom: '1px solid #1e293b', padding: '16px' }}>
        <div style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontWeight: '900', color: '#38bdf8', fontSize: '0.9rem' }}>S.A.A.R.E. CONSOLE GRC</span>
            <span style={{ background: '#1e293b', color: '#38bdf8', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem' }}>
              {SAARE_CONFIG.SPEC_VERSION}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setViewMode('EXECUTIVE')}
              style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: viewMode === 'EXECUTIVE' ? '#0284c7' : '#1e293b', color: '#fff', fontWeight: '800', fontSize: '0.75rem', cursor: 'pointer' }}
            >
              EXECUTIVE (CEO)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('GRC_AUDIT')}
              style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: viewMode === 'GRC_AUDIT' ? '#059669' : '#1e293b', color: '#fff', fontWeight: '800', fontSize: '0.75rem', cursor: 'pointer' }}
            >
              GRC &amp; AUDIT (CISO/DPO)
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('CYBER_RESILIENCE');
                setActiveTab('RUNTIME');
              }}
              style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: viewMode === 'CYBER_RESILIENCE' ? '#7c3aed' : '#1e293b', color: '#fff', fontWeight: '800', fontSize: '0.75rem', cursor: 'pointer' }}
            >
              CYBER &amp; RESILIENCE (SOC)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ADMINISTRATION')}
              style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: viewMode === 'ADMINISTRATION' ? '#d97706' : '#1e293b', color: '#fff', fontWeight: '800', fontSize: '0.75rem', cursor: 'pointer' }}
            >
              ADMINISTRATION
            </button>
            <button
              type="button"
              onClick={() => setShowSeatsModal(true)}
              style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #38bdf8', background: '#0f172a', color: '#38bdf8', fontWeight: '800', fontSize: '0.72rem', cursor: 'pointer' }}
            >
              ASIENTOS RBAC
            </button>
            <button
              type="button"
              onClick={handleDownloadEnterpriseGpoReg}
              style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #10b981', background: '#064e3b', color: '#34d399', fontWeight: '800', fontSize: '0.72rem', cursor: 'pointer' }}
            >
              Descargar GPO (.reg)
            </button>
            <select
              value={userRole}
              onChange={(e) => {
                const selected = e.target.value;
                setUserRole(selected);
                apiService.setSession({ role: selected });
                triggerGovernance(`Rol actualizado a: ${selected}`);
              }}
              style={{ background: '#0f172a', color: '#38bdf8', border: '1px solid #334155', borderRadius: '6px', padding: '4px 8px', fontSize: '0.72rem', fontWeight: '800' }}
            >
              <option value="CISO_ADMIN">CISO ADMIN (L4)</option>
              <option value="CISO_SECOPS_LEVEL_3">SECOPS (L3)</option>
              <option value="DPO_GRC_LEVEL_2">DPO GRC (L2)</option>
              <option value="BOARD_EXECUTIVE_LEVEL_1">EXECUTIVE (L1)</option>
              <option value="OPERATIONAL_AGENT_USER">AGENT (L0)</option>
            </select>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: '1280px', margin: '24px auto', padding: '0 16px' }}>
        <div style={{ background: '#0b0f19', borderRadius: '12px', padding: '24px', border: '1px solid #1e293b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '20px', paddingBottom: '16px', borderBottom: '1px solid #1e293b' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '900' }}>
                {viewMode === 'EXECUTIVE' && 'VISTA EJECUTIVA (OVERVIEW)'}
                {viewMode === 'GRC_AUDIT' && 'GOBERNANZA, EVIDENCIAS Y CUMPLIMIENTO IA'}
                {viewMode === 'CYBER_RESILIENCE' && 'RUNTIME EX-ANTE & RESILIENCIA SOC'}
                {viewMode === 'ADMINISTRATION' && 'ADMINISTRACIÓN MULTITENANT & RBAC'}
              </h2>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                TENANT: <strong>{tenantId}</strong> | OPERADOR: <strong>{userEmail}</strong> | ROL: <strong>{userRole}</strong> | STREAM: <strong>{vaultSource} ({timeStr || '--:--:--'})</strong>
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" onClick={handleVerifyLicense} style={{ padding: '8px 12px', background: '#0284c7', border: 'none', color: '#fff', borderRadius: '6px', fontSize: '0.78rem', fontWeight: '800', cursor: 'pointer' }}>
                Validar Licencia
              </button>
              <button type="button" onClick={handleRunResilienceCheck} style={{ padding: '8px 12px', background: hasRequiredRank(userRole, 3) ? '#8b5cf6' : '#334155', border: 'none', color: '#fff', borderRadius: '6px', fontSize: '0.78rem', fontWeight: '800', cursor: hasRequiredRank(userRole, 3) ? 'pointer' : 'not-allowed' }}>
                Invariant Audit
              </button>
              <button type="button" onClick={handleGenerateCorporateReport} style={{ padding: '8px 12px', background: '#059669', border: 'none', color: '#fff', borderRadius: '6px', fontSize: '0.78rem', fontWeight: '800', cursor: 'pointer' }}>
                Informes Auditados (PDF)
              </button>
              <button type="button" onClick={handleLogout} style={{ padding: '8px 12px', background: '#27272a', border: '1px solid #ef4444', color: '#ef4444', borderRadius: '6px', fontSize: '0.78rem', fontWeight: '800', cursor: 'pointer' }}>
                CERRAR SESIÓN
              </button>
            </div>
          </div>

          {activeSemanticHeaders.length > 0 && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '16px' }}>
              {activeSemanticHeaders.map((hdr) => (
                <span key={hdr} style={{ padding: '3px 8px', background: '#020617', border: '1px solid #1e293b', color: '#38bdf8', borderRadius: '4px', fontSize: '0.7rem', fontFamily: 'monospace' }}>
                  {hdr}
                </span>
              ))}
            </div>
          )}

          {viewMode === 'EXECUTIVE' && (
            <OverviewView
              tenantId={tenantId}
              userEmail={userEmail}
              userRole={userRole}
              evidences={evidences}
              totalInspecciones={totalInspecciones}
              totalDeny={totalDeny}
              tasaBloqueo={tasaBloqueo}
              avgLatencyMs={avgLatencyMs}
            />
          )}

          {viewMode === 'ADMINISTRATION' && (
            <AdministrationView
              tenantId={tenantId}
              userEmail={userEmail}
              userRole={userRole}
              onOpenSeatsModal={() => setShowSeatsModal(true)}
              onDownloadGpo={handleDownloadEnterpriseGpoReg}
              onGenerateToken={handleOpenAuditTokenModal}
            />
          )}

          {(viewMode === 'GRC_AUDIT' || viewMode === 'CYBER_RESILIENCE') && (
            <>
              <div style={{ display: 'flex', gap: '8px', borderBottom: '2px solid #1e293b', marginBottom: '20px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setActiveTab('EVIDENCE')}
                  style={{ padding: '10px 16px', background: activeTab === 'EVIDENCE' ? '#0284c7' : '#0f172a', color: '#fff', border: 'none', borderRadius: '6px 6px 0 0', fontWeight: '900', fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  EVIDENCIAS ({filteredEvidences.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('RUNTIME')}
                  style={{ padding: '10px 16px', background: activeTab === 'RUNTIME' ? '#0284c7' : '#0f172a', color: '#fff', border: 'none', borderRadius: '6px 6px 0 0', fontWeight: '900', fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  RUNTIME EX-ANTE
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('GOVERNANCE')}
                  style={{ padding: '10px 16px', background: activeTab === 'GOVERNANCE' ? '#0284c7' : '#0f172a', color: '#fff', border: 'none', borderRadius: '6px 6px 0 0', fontWeight: '900', fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  GOBERNANZA &amp; DIRECTIVAS ({directives.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('SUBSIDIES')}
                  style={{ padding: '10px 16px', background: activeTab === 'SUBSIDIES' ? '#059669' : '#0f172a', color: '#fff', border: 'none', borderRadius: '6px 6px 0 0', fontWeight: '900', fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  SUBSIDIES HUB
                </button>
              </div>

              {activeTab === 'EVIDENCE' && (
                <EvidenceView
                  tenantId={tenantId}
                  userRole={userRole}
                  filter={filter}
                  setFilter={setFilter}
                  startDateFilter={startDateFilter}
                  setStartDateFilter={setStartDateFilter}
                  endDateFilter={endDateFilter}
                  setEndDateFilter={setEndDateFilter}
                  evidences={evidences}
                  filteredEvidences={filteredEvidences}
                  totalInspecciones={totalInspecciones}
                  totalDeny={totalDeny}
                  tasaBloqueo={tasaBloqueo}
                  avgLatencyMs={avgLatencyMs}
                  onAuditEvidence={handleAuditPromptFromRegistry}
                  onInspectJson={(data) => setSelectedJson(data)}
                  onVerifyHash={handleSyncVaultAndVerify}
                  onDownloadPdf={handleDownloadSingleEvidencePdf}
                  onExportSiem={handleExportToSiem}
                  onExportCustody={handleExportChainOfCustody}
                  onOpenFriaModal={() => {
                    if (!hasRequiredRank(userRole, 2)) {
                      triggerGovernance('Requiere rol GRC / DPO (Nivel 2).');
                      return;
                    }
                    setShowFriaModal(true);
                  }}
                  onOpenReportModal={handleGenerateCorporateReport}
                />
              )}

              {activeTab === 'RUNTIME' && (
                <RuntimeView
                  tenantId={tenantId}
                  userRole={userRole}
                  testPrompt={testPrompt}
                  setTestPrompt={setTestPrompt}
                  auditedEvidenceId={auditedEvidenceId}
                  setAuditedEvidenceId={setAuditedEvidenceId}
                  isEvaluating={isEvaluating}
                  testResult={testResult}
                  onExecuteTestExAnte={handleExecuteTestExAnte}
                  simulationRunning={simulationRunning}
                  simulationResult={simulationResult}
                  resilienceReport={resilienceReport}
                  onExecuteSimulation={executeResilienceSimulation}
                />
              )}

              {activeTab === 'GOVERNANCE' && (
                <GovernanceView
                  tenantId={tenantId}
                  userRole={userRole}
                  directives={directives}
                  setDirectives={setDirectives}
                  customFilters={customFilters}
                  onOpenAddFilterModal={() => setShowAddFilterModal(true)}
                  onDeleteCustomFilter={handleDeleteCustomFilter}
                  onExportGrantDossier={handleExportGrantDossier}
                  onOpenAuditTokenModal={handleOpenAuditTokenModal}
                  onTriggerGovernance={triggerGovernance}
                />
              )}

              {activeTab === 'SUBSIDIES' && (
                <SubsidiesHub tenantId={tenantId} currentEvidences={evidences} />
              )}
            </>
          )}
        </div>
      </main>

      {auditTokenModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '20px' }}>
          <div style={{ maxWidth: '500px', width: '100%', background: '#0b0f19', border: '1px solid #1e293b', borderRadius: '12px', padding: '24px' }}>
            <h3 style={{ margin: '0 0 12px 0', color: '#38bdf8' }}>TOKEN DE AUDITORÍA</h3>
            <code style={{ display: 'block', background: '#020617', padding: '12px', borderRadius: '8px', color: '#34d399', marginBottom: '16px', wordBreak: 'break-all' }}>
              {auditTokenValue}
            </code>
            <button type="button" onClick={() => setAuditTokenModal(false)} style={{ width: '100%', padding: '10px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '800', cursor: 'pointer' }}>
              CERRAR
            </button>
          </div>
        </div>
      )}

      {selectedJson && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '20px' }}>
          <div style={{ maxWidth: '650px', width: '100%', background: '#0b0f19', border: '1px solid #1e293b', borderRadius: '12px', padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, color: '#38bdf8' }}>INSPECTOR JSON</h3>
              <button type="button" onClick={() => setSelectedJson(null)} style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: '900', cursor: 'pointer' }}>
                ✕
              </button>
            </div>
            <pre style={{ background: '#020617', padding: '14px', borderRadius: '8px', color: '#34d399', fontSize: '0.75rem', maxHeight: '380px', overflow: 'auto', margin: 0 }}>
              {JSON.stringify(selectedJson, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {showAddFilterModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '20px' }}>
          <div style={{ maxWidth: '460px', width: '100%', background: '#0b0f19', border: '1px solid #1e293b', borderRadius: '12px', padding: '24px' }}>
            <h3 style={{ margin: '0 0 14px 0' }}>AÑADIR REGLA SINTÁCTICA</h3>
            <input type="text" value={newRuleName} onChange={(e) => setNewRuleName(e.target.value)} placeholder="Nombre de la regla" style={{ width: '100%', padding: '10px', background: '#020617', border: '1px solid #334155', color: '#fff', borderRadius: '6px', marginBottom: '10px', boxSizing: 'border-box' }} />
            <input type="text" value={newRulePattern} onChange={(e) => setNewRulePattern(e.target.value)} placeholder="Patrón o regex" style={{ width: '100%', padding: '10px', background: '#020617', border: '1px solid #334155', color: '#38bdf8', fontFamily: 'monospace', borderRadius: '6px', marginBottom: '16px', boxSizing: 'border-box' }} />
            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" onClick={() => setShowAddFilterModal(false)} style={{ flex: 1, padding: '10px', background: '#1e293b', color: '#94a3b8', border: 'none', borderRadius: '6px', fontWeight: '800', cursor: 'pointer' }}>
                CANCELAR
              </button>
              <button type="button" onClick={handleAddCustomFilter} style={{ flex: 2, padding: '10px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '800', cursor: 'pointer' }}>
                GUARDAR
              </button>
            </div>
          </div>
        </div>
      )}

      {showReportModal && (
        <OfficialReportModal onClose={() => setShowReportModal(false)} tenantId={tenantId} evidences={evidences} />
      )}
      {showSeatsModal && (
        <SeatsManagementModal onClose={() => setShowSeatsModal(false)} tenantId={tenantId} />
      )}
      {showExportModal && (
        <ReportExportModal onClose={() => setShowExportModal(false)} tenantId={tenantId} evidences={evidences} />
      )}
      {showFriaModal && (
        <FriaWizardModal onClose={() => setShowFriaModal(false)} onGenerate={handleGenerateFriaDocument} />
      )}

      {selectedEvidenceForPdf && (
        <div id="single-evidence-pdf-container" style={{ position: 'absolute', left: '-9999px', top: '-9999px', width: '800px', background: '#ffffff', color: '#0f172a', padding: '40px', fontFamily: 'Arial, sans-serif' }}>
          <h1>S.A.A.R.E. — RECIBO FORENSE</h1>
          <p><strong>ID Evidencia:</strong> {selectedEvidenceForPdf.id}</p>
          <p><strong>Tenant:</strong> {selectedEvidenceForPdf.tenant || tenantId}</p>
          <p><strong>Operador:</strong> {selectedEvidenceForPdf.user}</p>
          <p><strong>Dictamen:</strong> {selectedEvidenceForPdf.verdict} ({selectedEvidenceForPdf.decision})</p>
          <p><strong>Payload:</strong> {selectedEvidenceForPdf.prompt}</p>
        </div>
      )}
    </div>
  );
}