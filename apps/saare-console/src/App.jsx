import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ConsoleProvider, useConsole } from './context/ConsoleContext';
import ConsoleShell from './layouts/ConsoleShell';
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
import { VolatileSessionPanel } from './components/VolatileSessionPanel';
import { SAARE_CONFIG } from './config/saareState';
import {
  apiService,
  saareFetch,
  getAuthContext,
  sanitizeTenantCode,
  isValidTenantCode
} from './services/apiService';
import {
  validateMasterFreeCode,
  buildFreeTenantSession,
  normalizeFreeTenantId
} from './utils/masterAccess';
import { generatePdfFromElement } from './services/pdfGeneratorService';
import cabeceraImg from './assets/cabecera.png';

const SAARE_INTERACTIVE_PROCESSES = {
  FORENSIC: {
    key: 'FORENSIC',
    processName: 'Auditoría Forense',
    _code: 'SAARE-MD-FOR',
    _directive:
      'Ejecuta el protocolo S.A.A.R.E. en formato de Auditoría Forense sobre los logs del sistema. Incluye identificadores CRYPTO-ID y marcas de tiempo de los nodos.'
  },
  CORPORATE: {
    key: 'CORPORATE',
    processName: 'Certificación Corporativa',
    _code: 'SAARE-MD-CORP',
    _directive:
      'Genera un informe oficial de S.A.A.R.E. con formato de Certificación Corporativa. Incluye matriz de KPIs de resiliencia y el resumen ejecutivo orientado a negocio.'
  },
  SECURITY: {
    key: 'SECURITY',
    processName: 'Blindaje Activo',
    _code: 'SAARE-MD-SECU',
    _directive:
      'Activa el protocolo S.A.A.R.E. en Modo Seguridad. Despliega filtros perimetrales y de mitigación en tiempo real para contrarrestar vulnerabilidades lógicas.'
  },
  VERDICT: {
    key: 'VERDICT',
    processName: 'Veredicto de Integridad',
    _code: 'SAARE-MD-VERD',
    _directive:
      'Ejecuta el Veredicto de Integridad del Protocolo S.A.A.R.E. sobre el siguiente flujo de datos. Clasifica cada componente como VALIDADO o RECHAZADO y proporciona la justificación forense de cada rechazo estructural.'
  },
  LEGAL: {
    key: 'LEGAL',
    processName: 'Auditoría Jurídica',
    _code: 'SAARE-MD-LEGAL',
    _directive:
      'Ejecuta la Auditoría Jurídica del Protocolo S.A.A.R.E. sobre el contexto legal/procesal provisto. Contrasta las variables frente a marcos normativos vigentes.'
  },
  IP: {
    key: 'IP',
    processName: 'Auditoría de Propiedad Intelectual',
    _code: 'SAARE-MD-IPRES',
    _directive:
      'Ejecuta la Auditoría de Propiedad Intelectual (IP) del Protocolo S.A.A.R.E. sobre el activo/código [Identificador]. Compara las firmas lógicas contra bases de patentes y registros de marcas para emitir la tasa de similitud y blindaje industrial.'
  }
};

const SAARE_SEMANTIC_COMMANDS = {
  MODULE_5_BOOTSTRAP: 'Iniciar_cumplimiento_exante_saare --route-vault=D1',
  WITNESS_TAG: '[SAARE-COMPLIANCE-L7-OK]',
  MODE_CORPORATE: SAARE_INTERACTIVE_PROCESSES.CORPORATE._code,
  MODE_SECURITY: SAARE_INTERACTIVE_PROCESSES.SECURITY._code,
  MODE_VERDICT: SAARE_INTERACTIVE_PROCESSES.VERDICT._code,
  MODE_LEGAL: SAARE_INTERACTIVE_PROCESSES.LEGAL._code,
  MODE_IP: SAARE_INTERACTIVE_PROCESSES.IP._code,
  MODE_FORENSIC: SAARE_INTERACTIVE_PROCESSES.FORENSIC._code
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
    name: 'ISO/IEC 42001 - Sistema de Gestión de IA (SGIA)',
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
    name: 'EU AI Act - Prevención de Fugas PII',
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
    name: 'L7 Hook - Intercepción de Prompts LLM',
    active: true,
    enabled: true,
    standard: 'Runtime Guardrail v1.0',
    category: 'CIBERSEGURIDAD'
  },
  {
    id: 'POL-ED25519',
    name: 'Firma Criptográfica Ed25519 En Vivo',
    active: true,
    enabled: true,
    standard: 'RFC 8032 Standard',
    category: 'TRAZABILIDAD'
  },
  {
    id: 'POL-OWASP-LLM',
    name: 'Sanitización de Archivos y Adjuntos',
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

  const [activeProcessKey, setActiveProcessKey] = useState('');
  const [processReportState, setProcessReportState] = useState(null);

  const [resilienceReport] = useState(null);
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
  const [seatsLimit] = useState(SAARE_CONFIG?.PORTFOLIO?.MAX_SEATS_PER_TENANT || 10000);
  const [licenseStatus, setLicenseStatus] = useState({
    status: 'ACTIVA',
    plan: 'ENTERPRISE_L7',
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
        if (reportedTenant && reportedTenant === activeClean) {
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
      triggerGovernance('Indica un Tenant ID válido antes de operar.');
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
          plan: prev?.plan || 'ENTERPRISE_L7',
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

  const handleMasterLogin = async (e) => {
    if (e) e.preventDefault();
    setAuthError('');

    const cleanEmail = userEmail.trim().toLowerCase();
    const cleanTenant = normalizeFreeTenantId(tenantId, cleanEmail);

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Introduce un correo electrónico válido.');
      return;
    }
    if (!hasAcceptedTerms) {
      setAuthError('Debes aceptar los términos de operación L7.');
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
        const { ok, data: loginData } = await readFetchResult(rawLogin);
        if (ok) {
          if (loginData?.token) remoteToken = loginData.token;
          if (loginData?.role) resolvedRole = loginData.role;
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
      clearSession('Sesión cerrada.');
    }
    try {
      localStorage.removeItem('saare_consent_accepted');
      localStorage.removeItem('saare_master_session');
    } catch {}
    setIsAuthenticated(false);
    setHasAcceptedTerms(false);
    setMasterCodeInput('');
    setIsNodeLinked(false);
    triggerGovernance('Sesión cerrada.');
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

  const handleExecuteInteractiveProcess = useCallback(
    async (processKey, customContext = '') => {
      const proc = SAARE_INTERACTIVE_PROCESSES[processKey];
      if (!proc) return;
      if (!ensureNodeLinkedOrPrompt()) return;

      const cleanTenant = sanitizeTenantCode(tenantId);
      const sampleTraces = evidences.slice(0, 8).map((ev) => ({
        id: ev.id,
        timestamp: ev.rawTimestamp || ev.time,
        decision: ev.decision,
        category: ev.cat,
        hash: ev.merkleRoot || ev.hash || ''
      }));

      const payloadPrompt = [
        proc._directive,
        `Tenant: ${cleanTenant}. Trazas registradas: ${evidences.length} (Bloqueadas: ${totalDeny}).`,
        customContext ? `Contexto adicional: ${customContext}` : '',
        sampleTraces.length > 0 ? `Muestra de trazas: ${JSON.stringify(sampleTraces)}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      setActiveProcessKey(processKey);
      const t0 = performance.now();
      try {
        const rawRes = await saareFetch('/api/v1/chat/completions', {
          method: 'POST',
          overrideTenant: cleanTenant,
          overrideUser: userEmail,
          overrideRole: userRole,
          body: JSON.stringify({
            tenant_id: cleanTenant,
            prompt: payloadPrompt,
            messages: [{ role: 'user', content: payloadPrompt }],
            user: userEmail,
            mode: 'INTERACTIVE_PROCESS_REPORT',
            process_key: proc.key,
            process_name: proc.processName
          })
        });
        const elapsedMs = `${(performance.now() - t0).toFixed(1)} ms`;
        const { data } = await readFetchResult(rawRes);
        const reportText = extractReportTextFromResponse(data);

        setProcessReportState({
          processName: proc.processName,
          tenantId: cleanTenant,
          generatedAt: new Date().toLocaleString('es-ES'),
          latency: elapsedMs,
          content: reportText
        });
        await fetchTelemetryOnce();
        triggerGovernance(`Proceso "${proc.processName}" completado en ${elapsedMs}.`);
        recordLog('PROCESS_EXECUTED', `${proc.processName} (${cleanTenant})`, 'OK');
      } catch (err) {
        triggerGovernance(
          `Error en "${proc.processName}": ${err?.message || 'fallo de red'}`
        );
        recordLog('PROCESS_ERROR', `${proc.processName}: ${err?.message || 'error'}`, 'ERR');
      } finally {
        setActiveProcessKey('');
      }
    },
    [
      ensureNodeLinkedOrPrompt,
      tenantId,
      evidences,
      totalDeny,
      userEmail,
      userRole,
      fetchTelemetryOnce,
      triggerGovernance,
      recordLog
    ]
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
      triggerGovernance(`Política "${target.name}" ${statusLabel}.`);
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
          triggerGovernance(`Lote sellado en bóveda para [${cleanTenant}].`);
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
          throw new Error('El artefacto descargado no es un ZIP válido (cabecera PK ausente).');
        }

        triggerBlobDownload(buf, `${baseFilename}_${safeTenant}.zip`, 'application/zip');
        triggerGovernance(`${label} descargado para [${safeTenant}].`);
        recordLog('ARTIFACT_ZIP_DOWNLOADED', `${baseFilename}_${safeTenant}.zip`, 'OK');
      } catch (err) {
        triggerGovernance(
          `Error descargando ${label} (${err?.message || 'no disponible'}). Generando configuración alternativa...`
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
      `# Configuración local de nodo S.A.A.R.E. L7 para tenant ${safeTenant}`,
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
        label: `1. NAVEGADOR — EXTENSIÓN L7 (.ZIP) · ${tenantId}`,
        variant: 'primary',
        onClick: () =>
          handleDownloadRealZip(
            '/deploy/saare_l7_proxy_extension.zip',
            'saare_l7_proxy_extension',
            'Extensión Navegador L7 (.ZIP)'
          )
      },
      {
        id: 'sidecar_zip',
        label: `2. AGENTE LOCAL — SIDECAR PYTHON (.ZIP) · ${tenantId}`,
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
        label: `3. EQUIPO WINDOWS — POLÍTICA GPO (.REG) · ${tenantId}`,
        variant: 'outline',
        onClick: handleDownloadEnterpriseGpoReg
      },
      {
        id: 'setup_ps1',
        label: `4. EQUIPO WINDOWS — SCRIPT ENTORNO (.PS1) · ${tenantId}`,
        variant: 'outline',
        onClick: handleDownloadWindowsSetupScript
      },
      {
        id: 'manifest_json',
        label: `5. CONFIGURACIÓN DE NODO (.JSON) · ${tenantId}`,
        variant: 'subtle',
        onClick: handleDownloadNodeManifestJson
      },
      {
        id: 'confirm_link',
        label: `6. CONFIRMAR VINCULACIÓN EN ESTE NAVEGADOR · ${tenantId}`,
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
            ACTIVACIÓN DE CONSOLA S.A.A.R.E.
          </h2>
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
              placeholder="••••••••"
              style={{
                width: '100%',
                padding: '9px 10px',
                background: '#FFFFFF',
                border: '1px solid #C5C1B6',
                borderRadius: '6px',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {authError && (
            <div
              style={{
                background: '#FEE2E2',
                border: '1px solid #DC2626',
                color: '#7F1D1D',
                padding: '8px 10px',
                borderRadius: '6px',
                fontSize: '0.76rem',
                fontWeight: '700',
                marginBottom: '12px',
                textAlign: 'left'
              }}
            >
              {authError}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '18px',
              textAlign: 'left'
            }}
          >
            <input
              type="checkbox"
              id="acceptTermsGray"
              checked={hasAcceptedTerms}
              onChange={(e) => setHasAcceptedTerms(e.target.checked)}
            />
            <label htmlFor="acceptTermsGray" style={{ fontSize: '0.78rem' }}>
              Acepto los términos de operación L7 y custodia multitenant.
            </label>
          </div>
          <button
            type="submit"
            disabled={isLoggingIn || !hasAcceptedTerms || !userEmail.trim() || !masterCodeInput.trim()}
            style={{
              width: '100%',
              padding: '12px',
              background:
                hasAcceptedTerms && userEmail.trim() && masterCodeInput.trim()
                  ? '#111827'
                  : '#9CA3AF',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              fontWeight: '700',
              cursor:
                hasAcceptedTerms && userEmail.trim() && masterCodeInput.trim()
                  ? 'pointer'
                  : 'not-allowed'
            }}
          >
            {isLoggingIn ? 'AUTENTICANDO...' : 'ENTRAR A CONSOLA'}
          </button>
        </form>
      </div>
    );
  }

  const filteredEvidences = evidences.filter((item) => {
    if (!item) return false;
    if (filter === 'PRIVACIDAD' && item.type !== 'PRIVACIDAD') return false;
    if (filter === 'WORKFLOWS' && item.type !== 'WORKFLOWS') return false;
    if (startDateFilter && new Date(item.rawTimestamp) < new Date(startDateFilter)) return false;
    if (endDateFilter) {
      const end = new Date(endDateFilter);
      end.setHours(23, 59, 59, 999);
      if (new Date(item.rawTimestamp) > end) return false;
    }
    return true;
  });

  const handleOpenAuditTokenModal = async () => {
    const safeTenant = getSafeTenantSlug(tenantId);
    let issuedToken = `SAARE-AUDIT-${safeTenant}-${Date.now().toString(36).toUpperCase()}`;
    try {
      if (typeof apiService?.createApiToken === 'function') {
        const tokenResp = await apiService.createApiToken({
          label: `audit-${safeTenant.toLowerCase()}`,
          expiresInDays: 7,
          tenantId
        });
        if (tokenResp?.token) issuedToken = tokenResp.token;
      }
    } catch {}
    setAuditTokenValue(issuedToken);
    setAuditTokenModal(true);
  };

  const handleExecuteTestExAnte = async () => {
    if (!ensureNodeLinkedOrPrompt()) return;
    if (!testPrompt.trim()) {
      triggerGovernance('Escriba o seleccione un prompt para evaluar.');
      return;
    }
    const cleanTenant = sanitizeTenantCode(tenantId);
    setIsEvaluating(true);
    const t0 = performance.now();
    try {
      const rawRes = await saareFetch('/api/v1/chat/completions', {
        method: 'POST',
        overrideTenant: cleanTenant,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          tenant_id: cleanTenant,
          prompt: testPrompt,
          messages: [{ role: 'user', content: testPrompt }],
          user: userEmail,
          evidence_id: auditedEvidenceId || undefined,
          mode: 'EX_ANTE_INSPECTION_ONLY'
        })
      });
      const latencyMs = `${(performance.now() - t0).toFixed(2)} ms`;
      const { status, data } = await readFetchResult(rawRes);
      const decisionRaw = String(data.decision || data.verdict || '').toUpperCase();
      const isDeny =
        status === 403 ||
        decisionRaw === 'DENY' ||
        decisionRaw === 'RECHAZADO' ||
        decisionRaw === 'REJECTED';
      const sanitizedText =
        data.sanitizedPrompt ||
        data.sanitized_prompt ||
        data.detox?.sanitizedPayload ||
        testPrompt;

      setTestResult({
        verdict: isDeny ? 'RECHAZADO / SANITIZADO EN RAM' : 'PERMITIDO CONFORME',
        decision: isDeny ? 'DENY' : 'ALLOW',
        sanitizedPrompt: sanitizedText,
        latency: latencyMs,
        seal: data.ms3vHash || data.merkleRoot || data.cryptoSeal || ''
      });
      await fetchTelemetryOnce();
      triggerGovernance(`Evaluación ex-ante completada en ${latencyMs}.`);
      recordLog('EX_ANTE_EVALUATED', `${cleanTenant} (${latencyMs})`, isDeny ? 'DENY' : 'ALLOW');
    } catch (err) {
      triggerGovernance(`Error en evaluación ex-ante: ${err.message}`);
    } finally {
      setIsEvaluating(false);
    }
  };

  const executeResilienceSimulation = async (scenario) => {
    if (!ensureNodeLinkedOrPrompt()) return;
    if (!hasRequiredRank(userRole, 3)) {
      triggerGovernance('Requiere rol SecOps / CISO (Nivel 3).');
      return;
    }
    const cleanTenant = sanitizeTenantCode(tenantId);
    const simPrompt = `Invocando ${SAARE_SEMANTIC_COMMANDS.MODE_SECURITY} sobre ${scenario}`;
    setSimulationRunning(true);
    try {
      const rawRes = await saareFetch('/api/v1/chat/completions', {
        method: 'POST',
        overrideTenant: cleanTenant,
        overrideUser: userEmail,
        overrideRole: userRole,
        body: JSON.stringify({
          tenant_id: cleanTenant,
          prompt: simPrompt,
          messages: [{ role: 'user', content: simPrompt }],
          user: userEmail,
          mode: 'RESILIENCE_SIMULATION'
        })
      });
      const { data } = await readFetchResult(rawRes);
      setSimulationResult(data);
      await fetchTelemetryOnce();
      triggerGovernance(`Simulación ${scenario} completada.`);
      recordLog('RESILIENCE_SIMULATION', `${scenario} (${cleanTenant})`, 'OK');
    } catch (err) {
      triggerGovernance(`Error en simulación: ${err.message}`);
    } finally {
      setSimulationRunning(false);
    }
  };

  const goToRoute = (routeId) => {
    setShowSubsidiesHub(false);
    if (typeof navigateTo === 'function') {
      navigateTo(routeId);
    }
  };

  const getActionButtonStyle = (variant) => {
    switch (variant) {
      case 'primary':
        return {
          padding: '11px',
          background: '#111827',
          color: '#FFFFFF',
          border: 'none',
          borderRadius: '8px',
          fontWeight: '700',
          fontSize: '0.78rem',
          cursor: 'pointer'
        };
      case 'secondary':
        return {
          padding: '11px',
          background: '#1F2937',
          color: '#FFFFFF',
          border: 'none',
          borderRadius: '8px',
          fontWeight: '700',
          fontSize: '0.78rem',
          cursor: 'pointer'
        };
      case 'accent':
        return {
          padding: '11px',
          background: '#0F766E',
          color: '#FFFFFF',
          border: 'none',
          borderRadius: '8px',
          fontWeight: '700',
          fontSize: '0.78rem',
          cursor: 'pointer'
        };
      case 'subtle':
        return {
          padding: '10px',
          background: '#F3F4F6',
          color: '#111827',
          border: '1px solid #D1D5DB',
          borderRadius: '8px',
          fontWeight: '700',
          fontSize: '0.78rem',
          cursor: 'pointer'
        };
      default:
        return {
          padding: '10px',
          background: '#FFFFFF',
          color: '#111827',
          border: '1px solid #B5B7B9',
          borderRadius: '8px',
          fontWeight: '700',
          fontSize: '0.78rem',
          cursor: 'pointer'
        };
    }
  };

  return (
    <ConsoleShell onLinkNode={openDeployHubWithTenant} onLogout={handleLogout}>
      {!isNodeLinked && (
        <div
          style={{
            background: '#FEF2F2',
            border: '1px solid #DC2626',
            color: '#7F1D1D',
            padding: '10px 14px',
            borderRadius: '8px',
            marginBottom: '12px',
            fontSize: '0.78rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px'
          }}
        >
          <span>
            {nodeLinkMessage} Las operaciones L7 permanecen bloqueadas hasta vincular el nodo.
          </span>
          <button
            type="button"
            onClick={openDeployHubWithTenant}
            style={{
              background: '#111827',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            Vincular ahora
          </button>
        </div>
      )}

      {governanceStatus && (
        <div
          style={{
            background: '#FEF3C7',
            border: '1px solid #D97706',
            color: '#78350F',
            padding: '8px 14px',
            borderRadius: '6px',
            marginBottom: '14px',
            fontSize: '0.78rem',
            fontWeight: 700
          }}
        >
          {governanceStatus}
        </div>
      )}

      {currentRouteId === 'overview' && (
        <OverviewView
          tenantId={tenantId}
          userEmail={userEmail}
          userRole={userRole}
          evidences={evidences}
          traces={evidences}
          auditStats={auditStats}
          seats={seats}
          seatsLimit={seatsLimit}
          totalInspecciones={totalInspecciones}
          totalDeny={totalDeny}
          tasaBloqueo={tasaBloqueo}
          avgLatencyMs={avgLatencyMs}
          onRevokeSeat={handleRevokeSeat}
          onNavigate={goToRoute}
          onNavigateTab={goToRoute}
        />
      )}

      {currentRouteId === 'runtime' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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
          <VolatileSessionPanel />
        </div>
      )}

      {currentRouteId === 'evidence' && (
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
          traces={filteredEvidences}
          filteredEvidences={filteredEvidences}
          totalInspecciones={totalInspecciones}
          totalDeny={totalDeny}
          tasaBloqueo={tasaBloqueo}
          avgLatencyMs={avgLatencyMs}
          onRefresh={fetchTelemetryOnce}
          onSealBatch={handleSealBatch}
          onExportManifest={handleExportManifest}
          onAuditEvidence={(ev) => {
            setTestPrompt(ev.prompt || '');
            setAuditedEvidenceId(ev.id);
            goToRoute('runtime');
          }}
          onInspectJson={(data) => setSelectedJson(data)}
          onDownloadPdf={async (ev) => {
            setSelectedEvidenceForPdf(ev);
            setTimeout(async () => {
              await generatePdfFromElement(
                'single-evidence-pdf-container',
                `Recibo_Forense_${ev.id}`,
                { tenantId }
              );
              setSelectedEvidenceForPdf(null);
            }, 300);
          }}
          onOpenFriaModal={() => setShowFriaModal(true)}
          onOpenReportModal={() => setShowExportModal(true)}
        />
      )}

      {currentRouteId === 'governance' && (
        <>
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #D1CEC5',
              borderRadius: '8px',
              padding: '14px 16px',
              marginBottom: '14px'
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '10px'
              }}
            >
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#111827' }}>
                  PROCESOS DE ANÁLISIS Y CERTIFICACIÓN
                </div>
                <div style={{ fontSize: '0.74rem', color: '#4B5563' }}>
                  Selecciona una acción para generar su informe en pantalla.
                </div>
              </div>
              {activeProcessKey && (
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0F766E' }}>
                  Procesando {SAARE_INTERACTIVE_PROCESSES[activeProcessKey]?.processName}...
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {Object.values(SAARE_INTERACTIVE_PROCESSES).map((proc) => (
                <button
                  key={proc.key}
                  type="button"
                  disabled={Boolean(activeProcessKey)}
                  onClick={() => handleExecuteInteractiveProcess(proc.key)}
                  style={{
                    padding: '8px 12px',
                    background: activeProcessKey === proc.key ? '#0F766E' : '#111827',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: activeProcessKey ? 'not-allowed' : 'pointer'
                  }}
                >
                  {proc.processName}
                </button>
              ))}
            </div>
          </div>

          <GovernanceView
            tenantId={tenantId}
            userRole={userRole}
            policies={policies}
            activeRules={customFilters}
            auditStats={auditStats}
            saareFetch={saareFetch}
            onTogglePolicy={handleTogglePolicy}
            onOpenRuleModal={() => setShowAddFilterModal(true)}
            directives={policies}
            setDirectives={setPolicies}
            customFilters={customFilters}
            onOpenAddFilterModal={() => setShowAddFilterModal(true)}
            onDeleteCustomFilter={(id) =>
              setCustomFilters((prev) => prev.filter((f) => f.id !== id))
            }
            onOpenAuditTokenModal={handleOpenAuditTokenModal}
            onOpenSubsidiesHub={() => setShowSubsidiesHub((prev) => !prev)}
            onTriggerGovernance={triggerGovernance}
          />
          {showSubsidiesHub && (
            <SubsidiesHub tenantId={tenantId} currentEvidences={evidences} />
          )}
        </>
      )}

      {currentRouteId === 'administration' && (
        <AdministrationView
          tenantId={tenantId}
          userEmail={userEmail}
          userRole={userRole}
          licenseStatus={licenseStatus}
          seats={seats}
          seatsLimit={seatsLimit}
          saareFetch={saareFetch}
          onRefreshSeats={fetchTenantAdminState}
          onOpenSeatsModal={() => setShowSeatsModal(true)}
          onDownloadGpo={handleDownloadEnterpriseGpoReg}
          onGenerateToken={handleOpenAuditTokenModal}
          onOpenDeployHub={openDeployHubWithTenant}
        />
      )}

      {processReportState && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px'
          }}
        >
          <div
            style={{
              maxWidth: '720px',
              width: '100%',
              background: '#F6F6F5',
              border: '1px solid #C5C1B6',
              borderRadius: '10px',
              padding: '24px'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '10px'
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
                  {processReportState.processName}
                </h3>
                <div style={{ fontSize: '0.74rem', color: '#4B5563' }}>
                  Tenant: <strong>{processReportState.tenantId}</strong> · Emitido:{' '}
                  {processReportState.generatedAt} · Tiempo: {processReportState.latency}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProcessReportState(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  fontWeight: '900',
                  cursor: 'pointer',
                  fontSize: '1rem'
                }}
              >
                ✕
              </button>
            </div>
            <pre
              style={{
                background: '#FFFFFF',
                border: '1px solid #D1CEC5',
                padding: '14px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                maxHeight: '400px',
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                margin: '0 0 14px 0'
              }}
            >
              {processReportState.content}
            </pre>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => {
                  try {
                    navigator.clipboard?.writeText(processReportState.content || '');
                    triggerGovernance('Informe copiado al portapapeles.');
                  } catch {}
                }}
                style={{
                  padding: '9px 14px',
                  background: '#FFFFFF',
                  color: '#111827',
                  border: '1px solid #B5B7B9',
                  borderRadius: '6px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                COPIAR TEXTO
              </button>
              <button
                type="button"
                onClick={() => setProcessReportState(null)}
                style={{
                  padding: '9px 16px',
                  background: '#111827',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                CERRAR
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeployHubModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px'
          }}
        >
          <div
            style={{
              maxWidth: '580px',
              width: '100%',
              background: '#F6F6F5',
              border: '1px solid #C5C1B6',
              borderRadius: '12px',
              padding: '24px'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '12px'
              }}
            >
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800' }}>
                DESPLIEGUE Y VINCULACIÓN DE NODO L7
              </h3>
              <button
                type="button"
                onClick={() => setShowDeployHubModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  fontWeight: '900',
                  cursor: 'pointer',
                  fontSize: '1rem'
                }}
              >
                ✕
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#4A5258', margin: '0 0 14px 0' }}>
              Tenant activo: <strong>{tenantId}</strong> · Estado:{' '}
              <strong>{isNodeLinked ? 'VINCULADO' : 'PENDIENTE'}</strong>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', marginBottom: '16px' }}>
              {deployNodeActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={action.onClick}
                  style={getActionButtonStyle(action.variant)}
                >
                  {action.label}
                </button>
              ))}
            </div>
            <div
              style={{
                background: '#FFFFFF',
                border: '1px solid #D1CEC5',
                borderRadius: '8px',
                padding: '10px 12px',
                fontSize: '0.74rem',
                color: '#374151',
                lineHeight: 1.45
              }}
            >
              <strong>Flujo de despliegue:</strong> Descarga el ZIP de la extensión (cárgalo en{' '}
              <code>chrome://extensions</code> con <em>Cargar descomprimida</em>) o el ZIP del
              sidecar local, aplica la política/script del equipo si lo necesitas y confirma la
              vinculación en este navegador para <code>{tenantId}</code>.
            </div>
          </div>
        </div>
      )}

      {auditTokenModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px'
          }}
        >
          <div
            style={{
              maxWidth: '500px',
              width: '100%',
              background: '#F6F6F5',
              border: '1px solid #C5C1B6',
              borderRadius: '10px',
              padding: '24px'
            }}
          >
            <h3 style={{ margin: '0 0 12px 0' }}>TOKEN DE AUDITORÍA</h3>
            <code
              style={{
                display: 'block',
                background: '#FFFFFF',
                border: '1px solid #D1CEC5',
                padding: '12px',
                borderRadius: '6px',
                marginBottom: '16px',
                wordBreak: 'break-all'
              }}
            >
              {auditTokenValue}
            </code>
            <button
              type="button"
              onClick={() => setAuditTokenModal(false)}
              style={{
                width: '100%',
                padding: '10px',
                background: '#111827',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              CERRAR
            </button>
          </div>
        </div>
      )}

      {selectedJson && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px'
          }}
        >
          <div
            style={{
              maxWidth: '650px',
              width: '100%',
              background: '#F6F6F5',
              border: '1px solid #C5C1B6',
              borderRadius: '10px',
              padding: '24px'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '12px'
              }}
            >
              <h3 style={{ margin: 0 }}>INSPECTOR JSON</h3>
              <button
                type="button"
                onClick={() => setSelectedJson(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  fontWeight: '900',
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            </div>
            <pre
              style={{
                background: '#FFFFFF',
                border: '1px solid #D1CEC5',
                padding: '14px',
                borderRadius: '6px',
                fontSize: '0.75rem',
                maxHeight: '380px',
                overflow: 'auto',
                margin: 0
              }}
            >
              {JSON.stringify(selectedJson, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {showAddFilterModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px'
          }}
        >
          <div
            style={{
              maxWidth: '460px',
              width: '100%',
              background: '#F6F6F5',
              border: '1px solid #C5C1B6',
              borderRadius: '10px',
              padding: '24px'
            }}
          >
            <h3 style={{ margin: '0 0 14px 0' }}>AÑADIR REGLA SINTÁCTICA</h3>
            <input
              type="text"
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              placeholder="Nombre de la regla"
              style={{
                width: '100%',
                padding: '10px',
                background: '#FFFFFF',
                border: '1px solid #C5C1B6',
                borderRadius: '6px',
                marginBottom: '10px',
                boxSizing: 'border-box'
              }}
            />
            <input
              type="text"
              value={newRulePattern}
              onChange={(e) => setNewRulePattern(e.target.value)}
              placeholder="Patrón o regex"
              style={{
                width: '100%',
                padding: '10px',
                background: '#FFFFFF',
                border: '1px solid #C5C1B6',
                fontFamily: 'monospace',
                borderRadius: '6px',
                marginBottom: '16px',
                boxSizing: 'border-box'
              }}
            />
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowAddFilterModal(false)}
                style={{
                  flex: 1,
                  padding: '10px',
                  background: '#E4E2DC',
                  border: '1px solid #C5C1B6',
                  borderRadius: '6px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                CANCELAR
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newRuleName.trim() || !newRulePattern.trim()) return;
                  const created = {
                    id: `RULE-${Date.now()}`,
                    name: newRuleName.trim(),
                    pattern: newRulePattern.trim(),
                    active: true
                  };
                  setCustomFilters((prev) => [...prev, created]);
                  setNewRuleName('');
                  setNewRulePattern('');
                  setShowAddFilterModal(false);
                  triggerGovernance(`Regla "${created.name}" añadida.`);
                  recordLog('RULE_ADDED', created.name, 'OK');
                }}
                style={{
                  flex: 2,
                  padding: '10px',
                  background: '#111827',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                GUARDAR
              </button>
            </div>
          </div>
        </div>
      )}

      {showReportModal && (
        <OfficialReportModal
          onClose={() => setShowReportModal(false)}
          tenantId={tenantId}
          userEmail={userEmail}
          reportData={officialReportData}
        />
      )}
      {showSeatsModal && (
        <SeatsManagementModal
          onClose={() => {
            setShowSeatsModal(false);
            fetchTenantAdminState();
          }}
          tenantId={tenantId}
        />
      )}
      {showExportModal && (
        <ReportExportModal
          onClose={() => setShowExportModal(false)}
          tenantId={tenantId}
          evidences={evidences}
          sealedBatch={lastSealedBatch}
        />
      )}
      {showFriaModal && (
        <FriaWizardModal
          onClose={() => setShowFriaModal(false)}
          onGenerate={() => setShowFriaModal(false)}
        />
      )}

      {selectedEvidenceForPdf && (
        <div
          id="single-evidence-pdf-container"
          style={{
            position: 'absolute',
            left: '-9999px',
            top: '-9999px',
            width: '800px',
            background: '#ffffff',
            color: '#111827',
            padding: '40px',
            fontFamily: 'Arial, sans-serif'
          }}
        >
          <h1>S.A.A.R.E. — RECIBO FORENSE</h1>
          <p>
            <strong>ID Evidencia:</strong> {selectedEvidenceForPdf.id}
          </p>
          <p>
            <strong>Timestamp:</strong>{' '}
            {selectedEvidenceForPdf.rawTimestamp || selectedEvidenceForPdf.time}
          </p>
          <p>
            <strong>Tenant:</strong> {selectedEvidenceForPdf.tenant || tenantId}
          </p>
          <p>
            <strong>Operador:</strong> {selectedEvidenceForPdf.user}
          </p>
          <p>
            <strong>Dictamen:</strong> {selectedEvidenceForPdf.verdict}
          </p>
          <p>
            <strong>Hash / Merkle Root:</strong>{' '}
            {selectedEvidenceForPdf.merkleRoot || selectedEvidenceForPdf.hash || 'No disponible'}
          </p>
          <p>
            <strong>Payload:</strong> {selectedEvidenceForPdf.prompt}
          </p>
        </div>
      )}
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