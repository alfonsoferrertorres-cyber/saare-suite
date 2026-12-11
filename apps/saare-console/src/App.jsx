import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ConsoleProvider, useConsole } from './config/context/ConsoleContext';
import ConsoleShell from './features/ConsoleShell';
import OverviewView from './features/overview/OverviewView';
import EvidenceView from './features/evidence/EvidenceView';
import GovernanceView from './features/governance/GovernanceView';
import RuntimeView from './features/runtime/RuntimeView';
import AdministrationView from './features/administration/AdministrationView';
import OfficialReportModal from './components/OfficialReportModal';
import FriaWizardModal from './components/FriaWizardModal';
import { ReportExportModal } from './components/ReportExportModal';
import SeatsManagementModal from './components/SeatsManagementModal';
import { SubsidiesHub } from './features/SubsidiesHub';
import { VolatileSessionPanel } from './components/VolatileSessionPanel';
import Login from './Login';
import { SAARE_CONFIG } from './config/saareState';
import {
  apiService,
  saareFetch,
  getAuthContext,
  sanitizeTenantCode,
  isValidTenantCode
} from './services/api/apiService';
import {
  validateMasterFreeCode,
  buildFreeTenantSession,
  normalizeFreeTenantId
} from './services/utils/masterAccess';
import { generatePdfFromElement } from './services/pdfGeneratorService';
import cabeceraImg from './assets/cabecera.png';

const SAARE_INTERACTIVE_PROCESSES = {
  FORENSIC: {
    key: 'FORENSIC',
    processName: 'AuditorÃ­a Forense',
    _code: 'SAARE-MD-FOR',
    _directive:
      'Ejecuta el protocolo S.A.A.R.E. en formato de AuditorÃ­a Forense sobre los logs del sistema. Incluye identificadores CRYPTO-ID y marcas de tiempo de los nodos.'
  },
  CORPORATE: {
    key: 'CORPORATE',
    processName: 'CertificaciÃ³n Corporativa',
    _code: 'SAARE-MD-CORP',
    _directive:
      'Genera un informe oficial de S.A.A.R.E. con formato de CertificaciÃ³n Corporativa. Incluye matriz de KPIs de resiliencia y el resumen ejecutivo orientado a negocio.'
  },
  SECURITY: {
    key: 'SECURITY',
    processName: 'Blindaje Activo',
    _code: 'SAARE-MD-SECU',
    _directive:
      'Activa el protocolo S.A.A.R.E. en Modo Seguridad. Despliega filtros perimetrales y de mitigaciÃ³n en tiempo real para contrarrestar vulnerabilidades lÃ³gicas.'
  },
  VERDICT: {
    key: 'VERDICT',
    processName: 'Veredicto de Integridad',
    _code: 'SAARE-MD-VERD',
    _directive:
      'Ejecuta el Veredicto de Integridad del Protocolo S.A.A.R.E. sobre el siguiente flujo de datos. Clasifica cada componente como VALIDADO o RECHAZADO y proporciona la justificaciÃ³n forense de cada rechazo estructural.'
  },
  LEGAL: {
    key: 'LEGAL',
    processName: 'AuditorÃ­a JurÃ­dica',
    _code: 'SAARE-MD-LEGAL',
    _directive:
      'Ejecuta la AuditorÃ­a JurÃ­dica del Protocolo S.A.A.R.E. sobre el contexto legal/procesal provisto. Contrasta las variables frente a marcos normativos vigentes.'
  },
  IP: {
    key: 'IP',
    processName: 'AuditorÃ­a de Propiedad Intelectual',
    _code: 'SAARE-MD-IPRES',
    _directive:
      'Ejecuta la AuditorÃ­a de Propiedad Intelectual (IP) del Protocolo S.A.A.R.E. sobre el activo/cÃ³digo [Identificador]. Compara las firmas lÃ³gicas contra bases de patentes y registros de marcas para emitir la tasa de similitud y blindaje industrial.'
  }
};

const ROLE_RANKS = {
  OPERATIONAL_AGENT_USER: 0,
  READ_ONLY: 0,
  BOARD_EXECUTIVE_LEVEL_1: 1,
  DPO_GRC_LEVEL_2: 2,
  CISO_SECOPS_LEVEL_3: 3,
  CISO_ADMIN: 4,
  SUPER_ADMIN: 4,
  ADMIN: 4,
  OWNER: 4,
  PLATFORM_ADMIN: 4,
  TENANT_ADMIN: 3,
  SECURITY_OPERATOR: 3,
  FORENSIC_AUDITOR: 2,
  GRC_OFFICER: 2
};

const INITIAL_POLICIES = [
  {
    id: 'POL-42001',
    name: 'ISO/IEC 42001 - Sistema de GestiÃ³n de IA (SGIA)',
    active: true,
    enabled: true,
    standard: 'ISO/IEC 42001:2023 (Annex A.6 / A.8)',
    category: 'GOBERNANZA'
  },
  {
    id: 'POL-DORA',
    name: 'DORA - Resiliencia Operativa Digital',
    active: true,
    enabled: true,
    standard: 'EU Regulation 2022/2554',
    category: 'FINANCIERO'
  },
  {
    id: 'POL-AIACT-PII',
    name: 'EU AI Act - PrevenciÃ³n de Fugas PII',
    active: true,
    enabled: true,
    standard: 'Articles 10 & 15',
    category: 'PRIVACIDAD'
  },
  {
    id: 'POL-27037',
    name: 'ISO/IEC 27037 - Cadena de Custodia Forense',
    active: true,
    enabled: true,
    standard: 'Digital Evidence Handling',
    category: 'TRAZABILIDAD'
  },
  {
    id: 'POL-LOPDGDD',
    name: 'LOPDGDD - Cifrado Ex-Ante de Datos Sensibles',
    active: true,
    enabled: true,
    standard: 'Organic Law 3/2018',
    category: 'PRIVACIDAD'
  },
  {
    id: 'POL-L7-HOOK',
    name: 'L7 Hook - IntercepciÃ³n de Prompts LLM',
    active: true,
    enabled: true,
    standard: 'Runtime Guardrail v1.0',
    category: 'CIBERSEGURIDAD'
  },
  {
    id: 'POL-ED25519',
    name: 'Firma CriptogrÃ¡fica Ed25519 En Vivo',
    active: true,
    enabled: true,
    standard: 'RFC 8032 Standard',
    category: 'TRAZABILIDAD'
  },
  {
    id: 'POL-OWASP-LLM',
    name: 'SanitizaciÃ³n de Archivos y Adjuntos',
    active: true,
    enabled: true,
    standard: 'OWASP LLM01 / LLM06',
    category: 'CIBERSEGURIDAD'
  }
];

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

function triggerBlobDownload(content, filename, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readFetchResult(fetchResult) {
  if (!fetchResult) {
    return { ok: false, status: 0, data: {} };
  }
  if (typeof fetchResult.json === 'function') {
    const ok = Boolean(fetchResult.ok);
    const status = Number(fetchResult.status || 0);
    const data = await fetchResult.json().catch(() => ({}));
    return { ok, status, data };
  }
  return {
    ok: Boolean(fetchResult.ok),
    status: Number(fetchResult.status || 0),
    data: fetchResult.data && typeof fetchResult.data === 'object' ? fetchResult.data : {}
  };
}

function extractReportTextFromResponse(data) {
  if (!data || typeof data !== 'object') return '';
  const directText =
    data.report ||
    data.analysis ||
    data.response ||
    data.output ||
    data.content ||
    data.message ||
    data.choices?.[0]?.message?.content ||
    data.choices?.[0]?.text ||
    '';

  if (typeof directText === 'string' && directText.trim()) {
    return directText.trim();
  }
  if (Array.isArray(directText)) {
    const joined = directText
      .map((part) => (typeof part === 'string' ? part : part?.text || part?.content || ''))
      .filter(Boolean)
      .join('\n');
    if (joined.trim()) return joined.trim();
  }
  return JSON.stringify(data, null, 2);
}

function SaareConsoleContent() {
  const {
    tenantId: ctxTenantId,
    userEmail: ctxUserEmail,
    role: ctxRole,
    activeRoute: ctxActiveRoute,
    navigateTo,
    selectTenant,
    applySession,
    clearSession,
    pushActivity
  } = useConsole();

  const initialSession =
    typeof apiService?.getCurrentUser === 'function' ? apiService.getCurrentUser() : null;
  const initialTenant = isValidTenantCode(ctxTenantId || initialSession?.tenantId)
    ? sanitizeTenantCode(ctxTenantId || initialSession?.tenantId)
    : '';

  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    try {
      return (
        localStorage.getItem('saare_consent_accepted') === 'true' &&
        Boolean(initialTenant) &&
        Boolean(ctxUserEmail || initialSession?.email)
      );
    } catch {
      return false;
    }
  });

  const [useStandardLoginView, setUseStandardLoginView] = useState(false);
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [userEmail, setUserEmail] = useState(ctxUserEmail || initialSession?.email || '');
  const [userRole, setUserRole] = useState(ctxRole || initialSession?.role || 'TENANT_ADMIN');
  const [tenantId, setTenantId] = useState(initialTenant);
  const [masterCodeInput, setMasterCodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [isNodeLinked, setIsNodeLinked] = useState(false);
  const [nodeLinkMessage, setNodeLinkMessage] = useState(
    'Pendiente de vincular nodo L7 en este navegador.'
  );

  const [governanceStatus, setGovernanceStatus] = useState('');
  const [selectedJson, setSelectedJson] = useState(null);
  const [filter, setFilter] = useState('TODOS');
  const [startDateFilter, setStartDateFilter] = useState('');
  const [endDateFilter, setEndDateFilter] = useState('');

  const [showDeployHubModal, setShowDeployHubModal] = useState(false);
  const [auditTokenModal, setAuditTokenModal] = useState(false);
  const [auditTokenValue, setAuditTokenValue] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [showFriaModal, setShowFriaModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSeatsModal, setShowSeatsModal] = useState(false);
  const [showAddFilterModal, setShowAddFilterModal] = useState(false);
  const [showSubsidiesHub, setShowSubsidiesHub] = useState(false);

  const [resilienceReport, setResilienceReport] = useState(null);
  const [selectedEvidenceForPdf, setSelectedEvidenceForPdf] = useState(null);
  const [lastSealedBatch, setLastSealedBatch] = useState(null);
  const [customFilters, setCustomFilters] = useState([]);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRulePattern, setNewRulePattern] = useState('');
  const [testPrompt, setTestPrompt] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [auditedEvidenceId, setAuditedEvidenceId] = useState(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [simulationRunning, setSimulationRunning] = useState(false);
  const [simulationResult, setSimulationResult] = useState(null);
  const [evidences, setEvidences] = useState([]);
  const [policies, setPolicies] = useState(INITIAL_POLICIES);
  const [seats, setSeats] = useState([]);
  const [seatsLimit] = useState(2);
  const [licenseStatus, setLicenseStatus] = useState({
    status: 'ACTIVA',
    plan: 'TRIAL_2_SEATS',
    valid: true
  });

  const statusTimeoutRef = useRef(null);
  const currentRouteId = ctxActiveRoute?.id || 'overview';

  const recordLog = useCallback(
    (action, detail = '', status = 'OK') => {
      if (typeof pushActivity === 'function') {
        pushActivity({
          action,
          detail,
          status,
          tenantId: sanitizeTenantCode(tenantId) || 'GLOBAL',
          userEmail: userEmail || 'operador'
        });
      }
    },
    [pushActivity, tenantId, userEmail]
  );

  useEffect(() => {
    if (ctxTenantId && isValidTenantCode(ctxTenantId)) {
      const clean = sanitizeTenantCode(ctxTenantId);
      setTenantId((prev) => {
        if (prev !== clean) {
          setIsNodeLinked(false);
          setNodeLinkMessage(`Pendiente de vincular nodo L7 para ${clean}.`);
        }
        return clean;
      });
    }
  }, [ctxTenantId]);

  useEffect(() => {
    if (ctxUserEmail) {
      setUserEmail((prev) => (prev === ctxUserEmail ? prev : ctxUserEmail));
    }
  }, [ctxUserEmail]);

  useEffect(() => {
    if (ctxRole) {
      setUserRole((prev) => (prev === ctxRole ? prev : ctxRole));
    }
  }, [ctxRole]);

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

  const postBridgeMessage = useCallback((type, payload = {}) => {
    const msg = {
      source: 'SAARE_CONSOLE_WEB',
      type,
      payload,
      ...payload
    };
    try {
      window.postMessage(msg, window.location.origin);
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent('saare:console:bridge', { detail: msg }));
    } catch {}
  }, []);

  const getCleanControlPlaneRoot = useCallback(() => {
    const { baseUrl } = getAuthContext();
    return String(baseUrl || SAARE_CONFIG?.CONTROL_PLANE_URL || 'https://api.saare.es')
      .replace(/\/+$/, '')
      .replace(/\/api\/v1$/i, '');
  }, []);

  const injectCurrentTenantToNode = useCallback(() => {
    const cleanTenant = sanitizeTenantCode(tenantId);
    if (!cleanTenant) return;
    const cleanRoot = getCleanControlPlaneRoot();
    postBridgeMessage('SAARE_INJECT_L7_NODE_CONFIG', {
      tenantId: cleanTenant,
      gatewayUrl: `${cleanRoot}/api/v1/chat/completions`,
      apiUrl: `${cleanRoot}/api/v1/chat/completions`,
      browserProfile: `NODO_${cleanTenant}`,
      clientProfile: `CLIENTE_${cleanTenant}`,
      userEmail: String(userEmail || '').trim().toLowerCase(),
      failClosed: true,
      synced: true,
      syncedAt: new Date().toISOString()
    });
  }, [tenantId, userEmail, postBridgeMessage, getCleanControlPlaneRoot]);

  const openDeployHubWithTenant = useCallback(() => {
    setShowDeployHubModal(true);
    injectCurrentTenantToNode();
  }, [injectCurrentTenantToNode]);

  const confirmManualNodeLink = useCallback(() => {
    const cleanTenant = sanitizeTenantCode(tenantId);
    if (!cleanTenant) return;
    injectCurrentTenantToNode();
    setIsNodeLinked(true);
    setNodeLinkMessage(`Nodo L7 marcado como operativo para [${cleanTenant}].`);
    setShowDeployHubModal(false);
    triggerGovernance(`Nodo L7 vinculado para [${cleanTenant}].`);
    recordLog('NODE_LINK_CONFIRMED', `Tenant ${cleanTenant}`, 'OK');
  }, [tenantId, injectCurrentTenantToNode, triggerGovernance, recordLog]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const handleExtensionBridge = (event) => {
      const data = event?.detail || event?.data;
      if (!data || data.source !== 'SAARE_L7_EXTENSION') return;

      if (data.type === 'SAARE_BRIDGE_READY') {
        postBridgeMessage('SAARE_GET_NODE_CONFIG', { tenantId });
        return;
      }

      if (
        data.type === 'SAARE_INJECT_L7_NODE_ACK' ||
        data.type === 'SAARE_NODE_CONFIG_SYNCED_ACK' ||
        data.type === 'SAARE_NODE_CONFIG_STATE'
      ) {
        const reportedTenant = sanitizeTenantCode(data.tenantId || data.config?.tenantId || '');
        const activeClean = sanitizeTenantCode(tenantId);
        const isSynced = data.config?.synced !== false && data.synced !== false;

        if (reportedTenant && reportedTenant === activeClean && isSynced) {
          setIsNodeLinked(true);
          setNodeLinkMessage(`Nodo L7 vinculado a [${activeClean}].`);
          setShowDeployHubModal(false);
        } else {
          setIsNodeLinked(false);
          setNodeLinkMessage(
            `Nodo detectado en otro tenant (${reportedTenant || 'sin tenant'}). Vincula [${activeClean}].`
          );
        }
      }
    };

    window.addEventListener('message', handleExtensionBridge);
    window.addEventListener('saare:extension:bridge', handleExtensionBridge);
    postBridgeMessage('SAARE_GET_NODE_CONFIG', { tenantId });

    return () => {
      window.removeEventListener('message', handleExtensionBridge);
      window.removeEventListener('saare:extension:bridge', handleExtensionBridge);
    };
  }, [isAuthenticated, tenantId, postBridgeMessage]);

  const ensureNodeLinkedOrPrompt = useCallback(() => {
    const cleanTenant = sanitizeTenantCode(tenantId);
    if (!cleanTenant) {
      triggerGovernance('Indica un Tenant ID vÃ¡lido antes de operar.');
      return false;
    }
    if (isNodeLinked) return true;
    openDeployHubWithTenant();
    triggerGovernance(
      `Bloqueado (Fail-Closed): vincula tu Nodo L7 para [${cleanTenant}] antes de operar.`
    );
    return false;
  }, [isNodeLinked, tenantId, triggerGovernance, openDeployHubWithTenant]);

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

          const decisionRaw = String(
            item.decision || item.final_decision || item.verdict || ''
          ).toUpperCase();
          const isDeny =
            decisionRaw === 'DENY' ||
            decisionRaw === 'RECHAZADO' ||
            decisionRaw === 'REJECTED';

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
              ? rawPromptVal.text ||
                rawPromptVal.content ||
                rawPromptVal.prompt ||
                JSON.stringify(rawPromptVal)
              : String(rawPromptVal || '');

          const evidenceId = item.evidence_id || item.trace_id || item.id || `EV-L7-${1000 + idx}`;
          const pbNode = item.proofBundle?.proofBundle || item.proofBundle || {};
          const payloadHash =
            item.merkle_root ||
            item.merkleRoot ||
            pbNode.merkleRoot ||
            pbNode.payloadHash ||
            item.payload_hash ||
            item.ms3vHash ||
            '';
          const isEncryptedOrSigned = Boolean(
            payloadHash ||
              pbNode.ed25519Signature ||
              item.ed25519_signature ||
              item.encrypted ||
              item.cipher ||
              item.anchored
          );
          const rawTime =
            item.timestamp || item.created_at || item.created || new Date().toISOString();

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
            responseOutput: String(
              item.responseOutput || item.llmResponse || item.output || item.response || ''
            ),
            verdict: isDeny ? 'RECHAZADO' : 'PERMITIDO',
            decision: isDeny ? 'DENY' : 'ALLOW',
            anchored: isEncryptedOrSigned ? 1 : 0,
            encrypted: isEncryptedOrSigned,
            type:
              item.type ||
              (String(item.cat || item.category || '').toUpperCase().includes('PRIVACY') ||
              String(item.cat || item.category || '').toUpperCase().includes('PII')
                ? 'PRIVACIDAD'
                : 'WORKFLOWS'),
            user: item.user || item.user_id || item.user_email || userEmail,
            tenant: itemTenant || tenantId,
            merkleRoot: payloadHash,
            hash: payloadHash,
            sha256: payloadHash,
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
    const cleanTenant = sanitizeTenantCode(tenantId);
    if (!cleanTenant) return;
    try {
      const rawRes = await saareFetch(
        `/api/v1/traces?tenant=${encodeURIComponent(cleanTenant)}&limit=50&t=${Date.now()}`,
        {
          method: 'GET',
          overrideTenant: cleanTenant,
          overrideUser: userEmail,
          overrideRole: userRole
        }
      );
      const { ok, data } = await readFetchResult(rawRes);
      if (ok) {
        setEvidences((prev) => mergeEvidences(prev, data));
      }
    } catch {}
  }, [tenantId, userEmail, userRole, mergeEvidences]);

  const fetchTenantAdminState = useCallback(async () => {
    const cleanTenant = sanitizeTenantCode(tenantId);
    if (!cleanTenant) return;
    try {
      if (typeof apiService?.listSeats === 'function') {
        const seatResp = await apiService.listSeats(cleanTenant);
        const list = Array.isArray(seatResp)
          ? seatResp
          : seatResp?.seats || seatResp?.members || seatResp?.data || [];
        if (Array.isArray(list)) {
          setSeats(list);
        }
      }
    } catch {}
    try {
      const rawLic = await saareFetch(
        `/api/v1/license/status?tenant=${encodeURIComponent(cleanTenant)}`,
        {
          method: 'GET',
          overrideTenant: cleanTenant,
          overrideUser: userEmail,
          overrideRole: userRole
        }
      );
      const { ok, status, data } = await readFetchResult(rawLic);
      if (ok && data && typeof data === 'object') {
        setLicenseStatus((prev) => ({ ...prev, ...data }));
      } else if (status === 404) {
        setLicenseStatus((prev) => ({
          ...prev,
          status: prev?.status || 'ACTIVA',
          plan: prev?.plan || 'TRIAL_2_SEATS',
          valid: true
        }));
      }
    } catch {}
  }, [tenantId, userEmail, userRole]);

  useEffect(() => {
    if (!isAuthenticated || !sanitizeTenantCode(tenantId)) return;
    fetchTelemetryOnce();
    fetchTenantAdminState();
  }, [isAuthenticated, tenantId, fetchTelemetryOnce, fetchTenantAdminState]);

  const handleExternalLoginSuccess = useCallback(
    async (payload = {}) => {
      const cleanEmail = String(payload?.email || payload?.user?.email || userEmail || '')
        .trim()
        .toLowerCase();
      const cleanTenant = sanitizeTenantCode(
        payload?.tenantId || payload?.tenantName || payload?.user?.tenantId || tenantId || ''
      );
      const cleanRole = String(payload?.role || payload?.user?.role || userRole || 'CISO_ADMIN').trim();
      const cleanToken = String(payload?.token || '').replace(/^Bearer\s+/i, '').trim();

      if (!cleanEmail || !cleanTenant) return;

      const sessionPayload = {
        email: cleanEmail,
        tenantId: cleanTenant,
        tenantName: cleanTenant,
        role: cleanRole,
        ...(cleanToken ? { token: cleanToken } : {})
      };

      if (typeof apiService?.setSession === 'function') {
        apiService.setSession(sessionPayload);
      }
      if (typeof applySession === 'function') {
        await applySession(sessionPayload);
      } else if (typeof selectTenant === 'function') {
        await selectTenant(cleanTenant);
      }

      try {
        localStorage.setItem('saare_consent_accepted', 'true');
        localStorage.setItem('saare_master_session', JSON.stringify(sessionPayload));
      } catch {}

      setUserEmail(cleanEmail);
      setUserRole(cleanRole);
      setTenantId(cleanTenant);
      setUseStandardLoginView(false);
      setAuthError('');
      setIsAuthenticated(true);
      setIsNodeLinked(false);
      setNodeLinkMessage(`Pendiente de vincular nodo L7 para ${cleanTenant}.`);
      if (typeof navigateTo === 'function') navigateTo('overview');
    },
    [userEmail, tenantId, userRole, applySession, selectTenant, navigateTo]
  );

  const handleMasterLogin = async (e) => {
    if (e) e.preventDefault();
    setAuthError('');

    const cleanEmail = userEmail.trim().toLowerCase();
    const cleanTenant = normalizeFreeTenantId(tenantId, cleanEmail);

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Introduce un correo electrÃ³nico vÃ¡lido.');
      return;
    }
    if (!hasAcceptedTerms) {
      setAuthError('Debes aceptar los tÃ©rminos de operaciÃ³n L7.');
      return;
    }
    if (!validateMasterFreeCode(masterCodeInput)) {
      setAuthError('Clave maestra incorrecta.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const freeSession = buildFreeTenantSession({
        email: cleanEmail,
        tenantId: cleanTenant,
        role: 'CISO_ADMIN'
      });

      let remoteToken = '';
      let resolvedRole = 'CISO_ADMIN';
      try {
        const rawLogin = await saareFetch('/api/v1/auth/login', {
          method: 'POST',
          overrideTenant: cleanTenant,
          overrideUser: cleanEmail,
          overrideRole: 'CISO_ADMIN',
          body: JSON.stringify({
            email: cleanEmail,
            password: masterCodeInput.trim(),
            tenantId: cleanTenant,
            role: 'CISO_ADMIN'
          })
        });
        const { ok, status, data: loginData } = await readFetchResult(rawLogin);
        if (ok && loginData?.token) {
          remoteToken = loginData.token;
          if (loginData?.role) resolvedRole = loginData.role;
        } else if (status === 401 || status === 404) {
          const rawProv = await saareFetch('/api/v1/sandbox/provision', {
            method: 'POST',
            overrideTenant: cleanTenant,
            overrideUser: cleanEmail,
            overrideRole: 'CISO_ADMIN',
            body: JSON.stringify({
              email: cleanEmail,
              companyName: cleanTenant,
              tenantId: cleanTenant,
              name: cleanEmail.split('@')[0],
              password: masterCodeInput.trim(),
              role: 'CISO_ADMIN'
            })
          });
          const { ok: provOk, data: provData } = await readFetchResult(rawProv);
          if (provOk && provData?.token) {
            remoteToken = provData.token;
            if (provData?.user?.role) resolvedRole = provData.user.role;
          }
        }
      } catch {}

      const sessionPayload = {
        ...freeSession,
        role: resolvedRole,
        token: remoteToken || undefined
      };

      if (typeof apiService?.setSession === 'function') {
        apiService.setSession(sessionPayload);
      }
      if (typeof applySession === 'function') {
        await applySession(sessionPayload);
      } else if (typeof selectTenant === 'function') {
        await selectTenant(cleanTenant);
      }

      try {
        localStorage.setItem('saare_consent_accepted', 'true');
        localStorage.setItem('saare_master_session', JSON.stringify(sessionPayload));
      } catch {}

      setUserEmail(cleanEmail);
      setUserRole(resolvedRole);
      setTenantId(cleanTenant);
      setIsAuthenticated(true);
      setIsNodeLinked(false);
      setNodeLinkMessage(`Pendiente de vincular nodo L7 para ${cleanTenant}.`);
      if (typeof navigateTo === 'function') navigateTo('overview');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = useCallback(() => {
    if (typeof apiService?.clearSession === 'function') {
      apiService.clearSession();
    }
    if (typeof clearSession === 'function') {
      clearSession('SesiÃ³n cerrada.');
    }
    try {
      localStorage.removeItem('saare_consent_accepted');
      localStorage.removeItem('saare_master_session');
    } catch {}
    setIsAuthenticated(false);
    setHasAcceptedTerms(false);
    setMasterCodeInput('');
    setIsNodeLinked(false);
    triggerGovernance('SesiÃ³n cerrada.');
  }, [clearSession, triggerGovernance]);

  const totalInspecciones = evidences.length;
  const totalDeny = evidences.filter(
    (e) => e && (e.decision === 'DENY' || e.verdict === 'RECHAZADO')
  ).length;
  const tasaBloqueo =
    totalInspecciones > 0 ? ((totalDeny / totalInspecciones) * 100).toFixed(1) : '0.0';
  const avgLatencyMs =
    totalInspecciones > 0
      ? (
          evidences.reduce((acc, curr) => acc + (Number(curr?.latency) || 0.84), 0) /
          totalInspecciones
        ).toFixed(1)
      : '0.84';

  const auditStats = useMemo(
    () => ({
      totalTraces: totalInspecciones,
      blockedTraces: totalDeny,
      blockRate: tasaBloqueo,
      avgLatencyMs,
      activePolicies: policies.filter((p) => p.active !== false && p.enabled !== false).length,
      totalPolicies: policies.length,
      activeRules: customFilters.length
    }),
    [totalInspecciones, totalDeny, tasaBloqueo, avgLatencyMs, policies, customFilters.length]
  );

  const handleTogglePolicy = useCallback(
    async (policyId) => {
      const target = policies.find((p) => p.id === policyId);
      if (!target) return;
      const nextActive = !(target.active !== false && target.enabled !== false);

      setPolicies((prev) =>
        prev.map((p) =>
          p.id === policyId ? { ...p, active: nextActive, enabled: nextActive } : p
        )
      );

      const cleanTenant = sanitizeTenantCode(tenantId);
      try {
        await saareFetch(`/api/v1/policies/${encodeURIComponent(policyId)}/toggle`, {
          method: 'POST',
          overrideTenant: cleanTenant,
          overrideUser: userEmail,
          overrideRole: userRole,
          body: JSON.stringify({
            policyId,
            active: nextActive,
            tenantId: cleanTenant
          })
        });
      } catch {}

      const statusLabel = nextActive ? 'activada' : 'desactivada';
      triggerGovernance(`PolÃ­tica "${target.name}" ${statusLabel}.`);
      recordLog('POLICY_TOGGLED', `${policyId} -> ${statusLabel}`, 'OK');
    },
    [policies, tenantId, userEmail, userRole, triggerGovernance, recordLog]
  );

  const handleRevokeSeat = useCallback(
    async (seatOrEmail) => {
      const targetEmail =
        typeof seatOrEmail === 'string'
          ? seatOrEmail
          : seatOrEmail?.email || seatOrEmail?.userEmail || '';
      const targetTenant = sanitizeTenantCode(
        (typeof seatOrEmail === 'object' && seatOrEmail?.tenantId) || tenantId
      );
      if (!targetEmail) return;

      if (typeof apiService?.revokeExecutiveSeat === 'function') {
        try {
          await apiService.revokeExecutiveSeat(targetTenant, targetEmail);
        } catch {}
      }

      setSeats((prev) =>
        prev.filter(
          (s) =>
            String(s?.email || s?.userEmail || '').toLowerCase() !== targetEmail.toLowerCase()
        )
      );
      triggerGovernance(`Asiento revocado para ${targetEmail}.`);
      recordLog('SEAT_REVOKED', `${targetEmail} (${targetTenant})`, 'OK');
    },
    [tenantId, triggerGovernance, recordLog]
  );

  const handleSealBatch = useCallback(
    async (selectedTraces = [], batchTenant = tenantId) => {
      const cleanTenant = sanitizeTenantCode(batchTenant || tenantId);
      const list =
        Array.isArray(selectedTraces) && selectedTraces.length > 0 ? selectedTraces : evidences;
      if (!cleanTenant || list.length === 0) {
        triggerGovernance('No hay trazas disponibles para sellar.');
        return null;
      }

      try {
        if (typeof apiService?.sealMerkleBatch === 'function') {
          const sealed = await apiService.sealMerkleBatch({
            tenantId: cleanTenant,
            traces: list
          });
          if (sealed && typeof sealed === 'object') {
            setLastSealedBatch(sealed);
          }
          await fetchTelemetryOnce();
          triggerGovernance(`Lote sellado en bÃ³veda para [${cleanTenant}].`);
          recordLog('MERKLE_BATCH_SEALED', `${list.length} trazas en ${cleanTenant}`, 'OK');
          return sealed;
        }
      } catch (err) {
        triggerGovernance(`Error al sellar lote: ${err?.message || 'fallo de red'}`);
      }
      return null;
    },
    [tenantId, evidences, fetchTelemetryOnce, triggerGovernance, recordLog]
  );

  const handleExportManifest = useCallback(
    (selectedTraces = [], manifestTenant = tenantId) => {
      const cleanTenant = sanitizeTenantCode(manifestTenant || tenantId);
      const list =
        Array.isArray(selectedTraces) && selectedTraces.length > 0 ? selectedTraces : evidences;
      const safeTenant = getSafeTenantSlug(cleanTenant);
      const activeBatchId = lastSealedBatch?.batchId ?? lastSealedBatch?.batch_id ?? '';
      const activeMerkleRoot =
        lastSealedBatch?.merkleRoot ??
        lastSealedBatch?.merkle_root ??
        list.find((item) => item?.merkleRoot || item?.hash)?.merkleRoot ??
        list.find((item) => item?.merkleRoot || item?.hash)?.hash ??
        '';
      const manifest = {
        specVersion: SAARE_CONFIG?.SPEC_VERSION || 'v12.1',
        expedienteMaster: SAARE_CONFIG?.EXPEDIENTE_MASTER || '',
        tenantId: cleanTenant,
        batchId: activeBatchId || undefined,
        merkleRoot: activeMerkleRoot || undefined,
        exportedAt: new Date().toISOString(),
        exportedBy: userEmail,
        traceCount: list.length,
        traces: list
      };
      try {
        triggerBlobDownload(
          JSON.stringify(manifest, null, 2),
          `SAARE_Manifest_${safeTenant}_${Date.now()}.json`,
          'application/json;charset=utf-8'
        );
      } catch {}
      triggerGovernance(`Manifiesto exportado para [${cleanTenant}].`);
      recordLog('MANIFEST_EXPORTED', `${list.length} trazas (${cleanTenant})`, 'OK');
    },
    [tenantId, evidences, userEmail, lastSealedBatch, triggerGovernance, recordLog]
  );

  const handleDownloadRealZip = useCallback(
    async (assetPath, baseFilename, label) => {
      const safeTenant = getSafeTenantSlug(tenantId);
      const cleanRoot = getCleanControlPlaneRoot();
      injectCurrentTenantToNode();

      try {
        const res = await fetch(`${assetPath}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
        if (!isZip) {
          throw new Error('El artefacto descargado no es un ZIP vÃ¡lido (cabecera PK ausente).');
        }

        triggerBlobDownload(buf, `${baseFilename}_${safeTenant}.zip`, 'application/zip');
        triggerGovernance(`${label} descargado para [${safeTenant}].`);
        recordLog('ARTIFACT_ZIP_DOWNLOADED', `${baseFilename}_${safeTenant}.zip`, 'OK');
      } catch (err) {
        triggerGovernance(
          `Error descargando ${label} (${err?.message || 'no disponible'}). Generando configuraciÃ³n alternativa...`
        );
        const fallbackBundle = {
          tenantId: safeTenant,
          controlPlaneUrl: cleanRoot,
          gatewayEndpoint: `${cleanRoot}/api/v1/chat/completions`,
          requestedArtifact: assetPath,
          error: err?.message || 'Archivo ZIP no encontrado',
          generatedAt: new Date().toISOString()
        };
        triggerBlobDownload(
          JSON.stringify(fallbackBundle, null, 2),
          `${baseFilename}_${safeTenant}_config.json`,
          'application/json;charset=utf-8'
        );
        recordLog('ARTIFACT_ZIP_FALLBACK', `${baseFilename}_${safeTenant}`, 'WARN');
      }
    },
    [tenantId, getCleanControlPlaneRoot, injectCurrentTenantToNode, triggerGovernance, recordLog]
  );

  const handleDownloadEnterpriseGpoReg = useCallback(() => {
    injectCurrentTenantToNode();
    const safeTenant = getSafeTenantSlug(tenantId);
    const cleanRoot = getCleanControlPlaneRoot();
    const regContent = [
      'Windows Registry Editor Version 5.00',
      '',
      '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\SAARE\\L7Enforcement]',
      `"VaultHost"="${cleanRoot}"`,
      `"GatewayUrl"="${cleanRoot}/api/v1/chat/completions"`,
      `"Tenant"="${safeTenant}"`,
      `"Mode"="FAIL_CLOSED"`,
      ''
    ].join('\r\n');
    triggerBlobDownload(
      regContent,
      `SAARE_L7_Enterprise_GPO_${safeTenant}.reg`,
      'application/x-msdownload'
    );
    triggerGovernance(`Plantilla GPO (.reg) generada para [${safeTenant}].`);
    recordLog('GPO_REG_DOWNLOADED', `SAARE_L7_Enterprise_GPO_${safeTenant}.reg`, 'OK');
  }, [tenantId, getCleanControlPlaneRoot, injectCurrentTenantToNode, triggerGovernance, recordLog]);

  const handleDownloadWindowsSetupScript = useCallback(() => {
    injectCurrentTenantToNode();
    const safeTenant = getSafeTenantSlug(tenantId);
    const cleanRoot = getCleanControlPlaneRoot();
    const ps1Content = [
      `# ConfiguraciÃ³n local de nodo S.A.A.R.E. L7 para tenant ${safeTenant}`,
      `$env:SAARE_TENANT_ID = "${safeTenant}"`,
      `$env:SAARE_VAULT_HOST = "${cleanRoot}"`,
      `$env:SAARE_GATEWAY_URL = "${cleanRoot}/api/v1/chat/completions"`,
      `$env:SAARE_FAIL_CLOSED = "true"`,
      `Write-Host "Entorno S.A.A.R.E. configurado para tenant ${safeTenant} -> ${cleanRoot}"`
    ].join('\r\n');
    triggerBlobDownload(
      ps1Content,
      `SAARE_Node_Setup_${safeTenant}.ps1`,
      'text/plain;charset=utf-8'
    );
    triggerGovernance(`Script PowerShell (.ps1) generado para [${safeTenant}].`);
    recordLog('PS1_SETUP_DOWNLOADED', `SAARE_Node_Setup_${safeTenant}.ps1`, 'OK');
  }, [tenantId, getCleanControlPlaneRoot, injectCurrentTenantToNode, triggerGovernance, recordLog]);

  const handleDownloadNodeManifestJson = useCallback(() => {
    injectCurrentTenantToNode();
    const safeTenant = getSafeTenantSlug(tenantId);
    const cleanRoot = getCleanControlPlaneRoot();
    const manifest = {
      tenantId: safeTenant,
      userEmail: String(userEmail || '').trim().toLowerCase(),
      controlPlaneUrl: cleanRoot,
      gatewayUrl: `${cleanRoot}/api/v1/chat/completions`,
      failClosed: true,
      artifacts: {
        browserExtensionZip: '/deploy/saare_l7_proxy_extension.zip',
        localSidecarZip: '/deploy/saare_native_sidecar.zip'
      },
      generatedAt: new Date().toISOString()
    };
    triggerBlobDownload(
      JSON.stringify(manifest, null, 2),
      `SAARE_Node_Manifest_${safeTenant}.json`,
      'application/json;charset=utf-8'
    );
    triggerGovernance(`Manifiesto de nodo (.json) generado para [${safeTenant}].`);
    recordLog('NODE_MANIFEST_DOWNLOADED', `SAARE_Node_Manifest_${safeTenant}.json`, 'OK');
  }, [tenantId, userEmail, getCleanControlPlaneRoot, injectCurrentTenantToNode, triggerGovernance, recordLog]);

  const deployNodeActions = useMemo(
    () => [
      {
        id: 'extension_zip',
        label: `1. NAVEGADOR â€” EXTENSIÃ“N L7 (.ZIP) Â· ${tenantId}`,
        variant: 'primary',
        onClick: () =>
          handleDownloadRealZip(
            '/deploy/saare_l7_proxy_extension.zip',
            'saare_l7_proxy_extension',
            'ExtensiÃ³n Navegador L7 (.ZIP)'
          )
      },
      {
        id: 'sidecar_zip',
        label: `2. AGENTE LOCAL â€” SIDECAR PYTHON (.ZIP) Â· ${tenantId}`,
        variant: 'secondary',
        onClick: () =>
          handleDownloadRealZip(
            '/deploy/saare_native_sidecar.zip',
            'saare_native_sidecar',
            'Sidecar Local Python (.ZIP)'
          )
      },
      {
        id: 'gpo_reg',
        label: `3. EQUIPO WINDOWS â€” POLÃTICA GPO (.REG) Â· ${tenantId}`,
        variant: 'outline',
        onClick: handleDownloadEnterpriseGpoReg
      },
      {
        id: 'setup_ps1',
        label: `4. EQUIPO WINDOWS â€” SCRIPT ENTORNO (.PS1) Â· ${tenantId}`,
        variant: 'outline',
        onClick: handleDownloadWindowsSetupScript
      },
      {
        id: 'manifest_json',
        label: `5. CONFIGURACIÃ“N DE NODO (.JSON) Â· ${tenantId}`,
        variant: 'subtle',
        onClick: handleDownloadNodeManifestJson
      },
      {
        id: 'confirm_link',
        label: `6. CONFIRMAR VINCULACIÃ“N EN ESTE NAVEGADOR Â· ${tenantId}`,
        variant: 'accent',
        onClick: confirmManualNodeLink
      }
    ],
    [
      tenantId,
      handleDownloadRealZip,
      handleDownloadEnterpriseGpoReg,
      handleDownloadWindowsSetupScript,
      handleDownloadNodeManifestJson,
      confirmManualNodeLink
    ]
  );

  const officialReportData = useMemo(() => {
    const fallbackRoot =
      evidences.find((e) => e?.merkleRoot || e?.hash)?.merkleRoot ||
      evidences.find((e) => e?.merkleRoot || e?.hash)?.hash ||
      '';
    const batchRoot =
      lastSealedBatch?.merkleRoot ?? lastSealedBatch?.merkle_root ?? fallbackRoot;
    const batchId = lastSealedBatch?.batchId ?? lastSealedBatch?.batch_id ?? '';
    const tsaRecord =
      lastSealedBatch?.timestampSeal?.tsaReference ??
      lastSealedBatch?.timestampSeal?.sealHash ??
      lastSealedBatch?.timestampSeal?.timestampUtc ??
      '';

    return {
      batchId,
      merkleRoot: batchRoot,
      tsaRecord,
      operatorEmail: userEmail,
      evidences
    };
  }, [lastSealedBatch, evidences, userEmail]);

  if (!isAuthenticated) {
    if (useStandardLoginView) {
      return (
        <Login
          onLoginSuccess={handleExternalLoginSuccess}
          onBack={() => {
            setUseStandardLoginView(false);
            setAuthError('');
          }}
          availableTenants={tenantId ? [tenantId] : []}
          onSelectTenant={(nextT) => setTenantId(nextT)}
        />
      );
    }

    return (
      <div
        style={{
          minHeight: '100vh',
          background: '#E4E2DC',
          color: '#111827',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}
      >
        <form
          onSubmit={handleMasterLogin}
          style={{
            maxWidth: '540px',
            width: '100%',
            background: '#F6F6F5',
            border: '1px solid #D1CEC5',
            borderRadius: '12px',
            padding: '28px',
            textAlign: 'center'
          }}
        >
          <div
            style={{
              marginBottom: '20px',
              overflow: 'hidden',
              borderRadius: '8px',
              border: '1px solid #D1CEC5',
              background: '#FFFFFF',
              padding: '8px'
            }}
          >
            <img
              src={cabeceraImg}
              alt="S.A.A.R.E. Logo"
              style={{ width: '100%', maxHeight: '120px', objectFit: 'contain' }}
            />
          </div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: '800', margin: '0 0 12px 0' }}>
            ACTIVACIÃ“N DE CONSOLA S.A.A.R.E.
          </h2>
          {authError && (
            <div
              style={{
                background: '#FEE2E2',
                border: '1px solid #FCA5A5',
                color: '#991B1B',
                borderRadius: '6px',
                padding: '8px 10px',
                fontSize: '0.8rem',
                marginBottom: '12px',
                fontWeight: '600'
              }}
            >
              {authError}
            </div>
          )}
          <div style={{ textAlign: 'left', marginBottom: '16px' }}>
            <label
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', marginBottom: '4px' }}
            >
              Correo de operador
            </label>
            <input
              type="email"
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              placeholder="operador@organizacion.es"
              style={{
                width: '100%',
                padding: '9px 10px',
                background: '#FFFFFF',
                border: '1px solid #C5C1B6',
                borderRadius: '6px',
                marginBottom: '10px',
                boxSizing: 'border-box'
              }}
            />
            <label
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', marginBottom: '4px' }}
            >
              Tenant ID
            </label>
            <input
              type="text"
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              placeholder="TENANT_01"
              style={{
                width: '100%',
                padding: '9px 10px',
                background: '#FFFFFF',
                border: '1px solid #C5C1B6',
                borderRadius: '6px',
                marginBottom: '10px',
                boxSizing: 'border-box'
              }}
            />
            <label
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', marginBottom: '4px' }}
            >
              Clave de acceso maestro (Master Key)
            </label>
            <input
              type="password"
              value={masterCodeInput}
              onChange={(e) => setMasterCodeInput(e.target.value)}
              placeholder="â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢"
              style={{
                width: '100%',
                padding: '9px 10px',
                background: '#FFFFFF',
                border: '1px solid #C5C1B6',
                borderRadius: '6px',
                marginBottom: '12px',
                boxSizing: 'border-box'
              }}
            />
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.78rem',
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                checked={hasAcceptedTerms}
                onChange={(e) => setHasAcceptedTerms(e.target.checked)}
              />
              <span>Acepto los tÃ©rminos de operaciÃ³n L7 y aislamiento multitenant.</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={isLoggingIn}
            style={{
              width: '100%',
              padding: '10px 14px',
              background: '#111827',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: isLoggingIn ? 'not-allowed' : 'pointer',
              marginBottom: '10px'
            }}
          >
            {isLoggingIn ? 'ACTIVANDO...' : 'ENTRAR A LA CONSOLA'}
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthError('');
              setUseStandardLoginView(true);
            }}
            style={{
              width: '100%',
              padding: '8px 12px',
              background: '#FFFFFF',
              color: '#111827',
              border: '1px solid #C5C1B6',
              borderRadius: '6px',
              fontWeight: '600',
              fontSize: '0.78rem',
              cursor: 'pointer'
            }}
          >
            ACCESO OPERADOR / ALTA SANDBOX
          </button>
        </form>
      </div>
    );
  }

  const normalizedTenant = sanitizeTenantCode(tenantId);

  return (
    <ConsoleShell
      tenantId={normalizedTenant}
      userEmail={userEmail}
      userRole={userRole}
      activeRoute={ctxActiveRoute}
      onNavigate={navigateTo}
      onSelectTenant={(nextTenant) => {
        const clean = sanitizeTenantCode(nextTenant);
        if (!clean) return;
        setTenantId(clean);
        if (typeof apiService?.setTenant === 'function') {
          apiService.setTenant(clean);
        }
        if (typeof selectTenant === 'function') {
          selectTenant(clean);
        }
      }}
      onLogout={handleLogout}
      onOpenDeployHub={openDeployHubWithTenant}
      onOpenSeatsModal={() => setShowSeatsModal(true)}
      onOpenSubsidiesHub={() => setShowSubsidiesHub(true)}
      governanceStatus={governanceStatus}
      isNodeLinked={isNodeLinked}
      nodeLinkMessage={nodeLinkMessage}
      deployNodeActions={deployNodeActions}
      showDeployHubModal={showDeployHubModal}
      onCloseDeployHub={() => setShowDeployHubModal(false)}
    >
      {currentRouteId === 'overview' && (
        <OverviewView
          tenantId={normalizedTenant}
          userEmail={userEmail}
          userRole={userRole}
          evidences={evidences}
          auditStats={auditStats}
          licenseStatus={licenseStatus}
          isNodeLinked={isNodeLinked}
          onOpenDeployHub={openDeployHubWithTenant}
          onOpenReportModal={() => setShowReportModal(true)}
          onOpenFriaModal={() => setShowFriaModal(true)}
          onOpenExportModal={() => setShowExportModal(true)}
          onSelectJson={setSelectedJson}
          onSelectEvidenceForPdf={setSelectedEvidenceForPdf}
        />
      )}

      {currentRouteId === 'evidence' && (
        <EvidenceView
          tenantId={normalizedTenant}
          userEmail={userEmail}
          userRole={userRole}
          evidences={evidences}
          filter={filter}
          setFilter={setFilter}
          startDateFilter={startDateFilter}
          setStartDateFilter={setStartDateFilter}
          endDateFilter={endDateFilter}
          setEndDateFilter={setEndDateFilter}
          lastSealedBatch={lastSealedBatch}
          onSealBatch={handleSealBatch}
          onExportManifest={handleExportManifest}
          onSelectJson={setSelectedJson}
          onSelectEvidenceForPdf={setSelectedEvidenceForPdf}
          onRefreshTraces={fetchTelemetryOnce}
          onVerifySignature={async (item) => {
            if (!ensureNodeLinkedOrPrompt()) return null;
            const hash = item?.merkleRoot || item?.hash || item?.id || '';
            return apiService.verifyEvidenceSignature(hash, {
              tenantId: normalizedTenant,
              evidenceId: item?.id
            });
          }}
          onGeneratePdf={async (el, filename) => {
            if (typeof generatePdfFromElement === 'function') {
              return generatePdfFromElement(el, filename);
            }
            return null;
          }}
        />
      )}

      {currentRouteId === 'governance' && (
        <GovernanceView
          tenantId={normalizedTenant}
          userEmail={userEmail}
          userRole={userRole}
          policies={policies}
          customFilters={customFilters}
          newRuleName={newRuleName}
          setNewRuleName={setNewRuleName}
          newRulePattern={newRulePattern}
          setNewRulePattern={setNewRulePattern}
          showAddFilterModal={showAddFilterModal}
          setShowAddFilterModal={setShowAddFilterModal}
          onTogglePolicy={handleTogglePolicy}
          onOpenFriaModal={() => setShowFriaModal(true)}
          onOpenReportModal={() => setShowReportModal(true)}
          processes={SAARE_INTERACTIVE_PROCESSES}
          canWrite={hasRequiredRank(userRole, 2)}
          onRunInteractiveProcess={async (procKey, inputContext = '') => {
            if (!ensureNodeLinkedOrPrompt()) return null;
            const proc = SAARE_INTERACTIVE_PROCESSES[procKey];
            if (!proc) return null;
            setIsEvaluating(true);
            try {
              const res = await apiService.interceptPrompt(
                {
                  prompt: `${proc._directive}\n${inputContext || ''}`.trim(),
                  scenario: proc._code,
                  tenant: normalizedTenant,
                  user: userEmail,
                  role: userRole
                },
                { tenant: normalizedTenant, user: userEmail, role: userRole }
              );
              const extracted = extractReportTextFromResponse(res);
              setResilienceReport(extracted);
              await fetchTelemetryOnce();
              return res;
            } finally {
              setIsEvaluating(false);
            }
          }}
          resilienceReport={resilienceReport}
          isEvaluating={isEvaluating}
        />
      )}

      {currentRouteId === 'runtime' && (
        <RuntimeView
          tenantId={normalizedTenant}
          userEmail={userEmail}
          userRole={userRole}
          isNodeLinked={isNodeLinked}
          onOpenDeployHub={openDeployHubWithTenant}
          testPrompt={testPrompt}
          setTestPrompt={setTestPrompt}
          testResult={testResult}
          simulationRunning={simulationRunning}
          simulationResult={simulationResult}
          onRunTestPrompt={async (promptOverride) => {
            if (!ensureNodeLinkedOrPrompt()) return null;
            const targetPrompt = String(promptOverride ?? testPrompt ?? '').trim();
            if (!targetPrompt) return null;
            setIsEvaluating(true);
            try {
              const res = await apiService.interceptPrompt(
                {
                  prompt: targetPrompt,
                  tenant: normalizedTenant,
                  user: userEmail,
                  role: userRole
                },
                { tenant: normalizedTenant, user: userEmail, role: userRole }
              );
              setTestResult(res);
              await fetchTelemetryOnce();
              return res;
            } finally {
              setIsEvaluating(false);
            }
          }}
          onRunSimulation={async (scenarioPayload = {}) => {
            if (!ensureNodeLinkedOrPrompt()) return null;
            setSimulationRunning(true);
            try {
              const res = await apiService.interceptPrompt(
                {
                  prompt:
                    scenarioPayload.prompt ||
                    'SimulaciÃ³n de guardia L7: verificar aislamiento multitenant y prevenciÃ³n PII.',
                  scenario: scenarioPayload.scenario || 'SIMULATION_GUARD',
                  simulation: true,
                  tenant: normalizedTenant,
                  user: userEmail,
                  role: userRole
                },
                { tenant: normalizedTenant, user: userEmail, role: userRole }
              );
              setSimulationResult(res);
              await fetchTelemetryOnce();
              return res;
            } finally {
              setSimulationRunning(false);
            }
          }}
        />
      )}

      {currentRouteId === 'administration' && (
        <AdministrationView
          tenantId={normalizedTenant}
          userEmail={userEmail}
          userRole={userRole}
          seats={seats}
          seatsLimit={seatsLimit}
          licenseStatus={licenseStatus}
          onRevokeSeat={handleRevokeSeat}
          onRefreshSeats={fetchTenantAdminState}
          onOpenSeatsModal={() => setShowSeatsModal(true)}
          onOpenDeployHub={openDeployHubWithTenant}
          onOpenSubsidiesHub={() => setShowSubsidiesHub(true)}
          auditTokenModal={auditTokenModal}
          setAuditTokenModal={setAuditTokenModal}
          auditTokenValue={auditTokenValue}
          setAuditTokenValue={setAuditTokenValue}
          auditedEvidenceId={auditedEvidenceId}
          setAuditedEvidenceId={setAuditedEvidenceId}
          canAdmin={hasRequiredRank(userRole, 3)}
        />
      )}

      <OfficialReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        tenantId={normalizedTenant}
        reportData={officialReportData}
      />

      <FriaWizardModal
        isOpen={showFriaModal}
        onClose={() => setShowFriaModal(false)}
        tenantId={normalizedTenant}
        userEmail={userEmail}
      />

      <ReportExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        tenantId={normalizedTenant}
        evidences={evidences}
        onExportManifest={(selected) => handleExportManifest(selected, normalizedTenant)}
      />

      <SeatsManagementModal
        isOpen={showSeatsModal}
        onClose={() => setShowSeatsModal(false)}
        tenantId={normalizedTenant}
        seats={seats}
        seatsLimit={seatsLimit}
        onRevokeSeat={handleRevokeSeat}
        onSeatsUpdated={fetchTenantAdminState}
      />

      <SubsidiesHub
        isOpen={showSubsidiesHub}
        onClose={() => setShowSubsidiesHub(false)}
        tenantId={normalizedTenant}
      />

      <VolatileSessionPanel
        tenantId={normalizedTenant}
        selectedJson={selectedJson}
        onCloseJson={() => setSelectedJson(null)}
        selectedEvidenceForPdf={selectedEvidenceForPdf}
        onCloseEvidencePdf={() => setSelectedEvidenceForPdf(null)}
      />
    </ConsoleShell>
  );
}

export default function App() {
  return (
    <ConsoleProvider>
      <SaareConsoleContent />
    </ConsoleProvider>
  );
}