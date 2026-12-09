import React, { useState, useEffect, useRef, useCallback } from 'react';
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

function SaareConsoleContent() {
  const {
    tenantId: ctxTenantId,
    userEmail: ctxUserEmail,
    role: ctxRole,
    activeRoute: ctxActiveRoute,
    navigateTo,
    selectTenant,
    applySession,
    clearSession
  } = useConsole();

  const initialSession = apiService.getCurrentUser();
  const initialTenant = isValidTenantCode(ctxTenantId || initialSession?.tenantId)
    ? sanitizeTenantCode(ctxTenantId || initialSession?.tenantId)
    : '';

  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return (
      localStorage.getItem('saare_consent_accepted') === 'true' &&
      Boolean(initialTenant) &&
      Boolean(ctxUserEmail || initialSession?.email)
    );
  });

  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [userEmail, setUserEmail] = useState(ctxUserEmail || initialSession?.email || '');
  const [userRole, setUserRole] = useState(ctxRole || initialSession?.role || 'TENANT_ADMIN');
  const [tenantId, setTenantId] = useState(initialTenant);
  const [masterCodeInput, setMasterCodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [isNodeLinked, setIsNodeLinked] = useState(false);
  const [nodeLinkMessage, setNodeLinkMessage] = useState('Pendiente de vincular nodo L7 en este navegador.');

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

  const [resilienceReport] = useState(null);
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
  const currentRouteId = ctxActiveRoute?.id || 'overview';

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

  const injectCurrentTenantToNode = useCallback(() => {
    const cleanTenant = sanitizeTenantCode(tenantId);
    if (!cleanTenant) return;
    const { baseUrl } = getAuthContext();
    postBridgeMessage('SAARE_INJECT_L7_NODE_CONFIG', {
      tenantId: cleanTenant,
      gatewayUrl: `${baseUrl}/v1/chat/completions`,
      apiUrl: `${baseUrl}/v1/chat/completions`,
      browserProfile: `NODO_${cleanTenant}`,
      clientProfile: `CLIENTE_${cleanTenant}`,
      userEmail: String(userEmail || '').trim().toLowerCase(),
      failClosed: true,
      synced: true,
      syncedAt: new Date().toISOString()
    });
  }, [tenantId, userEmail, postBridgeMessage]);

  const openDeployHubWithTenant = useCallback(() => {
    setShowDeployHubModal(true);
    injectCurrentTenantToNode();
  }, [injectCurrentTenantToNode]);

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
          setNodeLinkMessage(`Nodo detectado en otro tenant (${reportedTenant || 'sin tenant'}). Vincula [${activeClean}].`);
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
    triggerGovernance(`Bloqueado (Fail-Closed): vincula tu Nodo L7 para [${cleanTenant}] antes de operar.`);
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
              ? rawPromptVal.text || rawPromptVal.content || rawPromptVal.prompt || JSON.stringify(rawPromptVal)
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
          const rawTime = item.timestamp || item.created_at || item.created || new Date().toISOString();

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
      const res = await saareFetch(
        `/api/v1/traces?tenant=${encodeURIComponent(cleanTenant)}&limit=50&t=${Date.now()}`,
        {
          method: 'GET',
          overrideTenant: cleanTenant,
          overrideUser: userEmail,
          overrideRole: userRole
        }
      );
      if (res.ok) {
        const data = await res.json();
        setEvidences((prev) => mergeEvidences(prev, data));
      }
    } catch {}
  }, [tenantId, userEmail, userRole, mergeEvidences]);

  useEffect(() => {
    if (!isAuthenticated || !sanitizeTenantCode(tenantId)) return;
    fetchTelemetryOnce();
  }, [isAuthenticated, tenantId, fetchTelemetryOnce]);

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
        const loginRes = await saareFetch('/api/v1/auth/login', {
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
        if (loginRes.ok) {
          const loginData = await loginRes.json().catch(() => ({}));
          if (loginData?.token) {
            remoteToken = loginData.token;
          }
          if (loginData?.role) {
            resolvedRole = loginData.role;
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

      localStorage.setItem('saare_consent_accepted', 'true');
      localStorage.setItem('saare_master_session', JSON.stringify(sessionPayload));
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
    localStorage.removeItem('saare_consent_accepted');
    localStorage.removeItem('saare_master_session');
    setIsAuthenticated(false);
    setHasAcceptedTerms(false);
    setMasterCodeInput('');
    setIsNodeLinked(false);
    triggerGovernance('Sesión cerrada.');
  }, [clearSession, triggerGovernance]);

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
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', marginBottom: '4px' }}>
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
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', marginBottom: '4px' }}>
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
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', marginBottom: '4px' }}>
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '18px', textAlign: 'left' }}>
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

  const totalInspecciones = evidences.length;
  const totalDeny = evidences.filter((e) => e && (e.decision === 'DENY' || e.verdict === 'RECHAZADO')).length;
  const tasaBloqueo = totalInspecciones > 0 ? ((totalDeny / totalInspecciones) * 100).toFixed(1) : '0.0';
  const avgLatencyMs =
    totalInspecciones > 0
      ? (evidences.reduce((acc, curr) => acc + (Number(curr?.latency) || 0.84), 0) / totalInspecciones).toFixed(1)
      : '0.84';

  const handleDownloadEnterpriseGpoReg = () => {
    injectCurrentTenantToNode();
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
    triggerGovernance(`Plantilla GPO (.reg) generada para ${safeTenant}.`);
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
      const res = await saareFetch('/v1/chat/completions', {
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
      const data = await res.json().catch(() => ({}));
      const decisionRaw = String(data.decision || data.verdict || '').toUpperCase();
      const isDeny =
        res.status === 403 ||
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
      fetchTelemetryOnce();
      triggerGovernance(`Evaluación ex-ante completada en ${latencyMs}.`);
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
      const res = await saareFetch('/v1/chat/completions', {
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
      const data = await res.json().catch(() => ({}));
      setSimulationResult(data);
      fetchTelemetryOnce();
      triggerGovernance(`Simulación ${scenario} completada.`);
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

  const encodedTenant = encodeURIComponent(sanitizeTenantCode(tenantId));

  return (
    <ConsoleShell
      onLinkNode={openDeployHubWithTenant}
      onLogout={handleLogout}
    >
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
          <span>{nodeLinkMessage} Las operaciones L7 permanecen bloqueadas hasta vincular el nodo.</span>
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
          totalInspecciones={totalInspecciones}
          totalDeny={totalDeny}
          tasaBloqueo={tasaBloqueo}
          avgLatencyMs={avgLatencyMs}
          onNavigate={goToRoute}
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
          filteredEvidences={filteredEvidences}
          totalInspecciones={totalInspecciones}
          totalDeny={totalDeny}
          tasaBloqueo={tasaBloqueo}
          avgLatencyMs={avgLatencyMs}
          onRefresh={fetchTelemetryOnce}
          onAuditEvidence={(ev) => {
            setTestPrompt(ev.prompt || '');
            setAuditedEvidenceId(ev.id);
            goToRoute('runtime');
          }}
          onInspectJson={(data) => setSelectedJson(data)}
          onDownloadPdf={async (ev) => {
            setSelectedEvidenceForPdf(ev);
            setTimeout(async () => {
              await generatePdfFromElement('single-evidence-pdf-container', `Recibo_Forense_${ev.id}`);
              setSelectedEvidenceForPdf(null);
            }, 300);
          }}
          onOpenFriaModal={() => setShowFriaModal(true)}
          onOpenReportModal={() => setShowExportModal(true)}
        />
      )}

      {currentRouteId === 'governance' && (
        <>
          <GovernanceView
            tenantId={tenantId}
            userRole={userRole}
            directives={directives}
            setDirectives={setDirectives}
            customFilters={customFilters}
            onOpenAddFilterModal={() => setShowAddFilterModal(true)}
            onDeleteCustomFilter={(id) => setCustomFilters((prev) => prev.filter((f) => f.id !== id))}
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
          onOpenSeatsModal={() => setShowSeatsModal(true)}
          onDownloadGpo={handleDownloadEnterpriseGpoReg}
          onGenerateToken={handleOpenAuditTokenModal}
          onOpenDeployHub={openDeployHubWithTenant}
        />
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
              maxWidth: '560px',
              width: '100%',
              background: '#F6F6F5',
              border: '1px solid #C5C1B6',
              borderRadius: '12px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800' }}>
                DESPLIEGUE Y VINCULACIÓN DE NODO L7
              </h3>
              <button
                type="button"
                onClick={() => setShowDeployHubModal(false)}
                style={{ background: 'none', border: 'none', fontWeight: '900', cursor: 'pointer', fontSize: '1rem' }}
              >
                ✕
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#4A5258', margin: '0 0 14px 0' }}>
              Tenant activo: <strong>{tenantId}</strong> · Estado: <strong>{isNodeLinked ? 'VINCULADO' : 'PENDIENTE'}</strong>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
              <a
                href={`/api/v1/deploy/extension-zip?tenant=${encodedTenant}`}
                download="saare_l7_proxy_extension.zip"
                onClick={injectCurrentTenantToNode}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '11px',
                  background: '#111827',
                  color: '#FFFFFF',
                  borderRadius: '8px',
                  fontWeight: '700',
                  fontSize: '0.8rem',
                  textDecoration: 'none'
                }}
              >
                1. DESCARGAR EXTENSIÓN NAVEGADOR L7 (.ZIP) · {tenantId}
              </a>
              <a
                href={`/api/v1/deploy/sidecar-zip?tenant=${encodedTenant}`}
                download="saare_native_sidecar.zip"
                onClick={injectCurrentTenantToNode}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '11px',
                  background: '#1F2937',
                  color: '#FFFFFF',
                  borderRadius: '8px',
                  fontWeight: '700',
                  fontSize: '0.8rem',
                  textDecoration: 'none'
                }}
              >
                2. DESCARGAR SIDECAR LOCAL PYTHON (.ZIP) · {tenantId}
              </a>
              <button
                type="button"
                onClick={handleDownloadEnterpriseGpoReg}
                style={{
                  padding: '10px',
                  background: '#FFFFFF',
                  color: '#111827',
                  border: '1px solid #B5B7B9',
                  borderRadius: '8px',
                  fontWeight: '700',
                  fontSize: '0.8rem',
                  cursor: 'pointer'
                }}
              >
                3. DESCARGAR POLÍTICA GPO WINDOWS (.REG) · {tenantId}
              </button>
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
              <strong>Flujo simple:</strong> Descarga el artefacto para <code>{tenantId}</code> (si usas la extensión, descomprímela y cárguela en <code>chrome://extensions</code> con <em>Cargar descomprimida</em>); la vinculación del tenant activo se sincroniza automáticamente con cada opción.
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0 }}>INSPECTOR JSON</h3>
              <button
                type="button"
                onClick={() => setSelectedJson(null)}
                style={{ background: 'none', border: 'none', fontWeight: '900', cursor: 'pointer' }}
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
                  setCustomFilters((prev) => [
                    ...prev,
                    { id: `RULE-${Date.now()}`, name: newRuleName.trim(), pattern: newRulePattern.trim() }
                  ]);
                  setNewRuleName('');
                  setNewRulePattern('');
                  setShowAddFilterModal(false);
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
        <OfficialReportModal onClose={() => setShowReportModal(false)} tenantId={tenantId} evidences={evidences} />
      )}
      {showSeatsModal && (
        <SeatsManagementModal onClose={() => setShowSeatsModal(false)} tenantId={tenantId} />
      )}
      {showExportModal && (
        <ReportExportModal onClose={() => setShowExportModal(false)} tenantId={tenantId} evidences={evidences} />
      )}
      {showFriaModal && (
        <FriaWizardModal onClose={() => setShowFriaModal(false)} onGenerate={() => setShowFriaModal(false)} />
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
          <p><strong>ID Evidencia:</strong> {selectedEvidenceForPdf.id}</p>
          <p><strong>Tenant:</strong> {selectedEvidenceForPdf.tenant || tenantId}</p>
          <p><strong>Operador:</strong> {selectedEvidenceForPdf.user}</p>
          <p><strong>Dictamen:</strong> {selectedEvidenceForPdf.verdict}</p>
          <p><strong>Payload:</strong> {selectedEvidenceForPdf.prompt}</p>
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