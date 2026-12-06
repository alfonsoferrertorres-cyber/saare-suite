// saare-console/src/App.jsx
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ConsoleProvider, useConsole } from './context/ConsoleContext';
import ConsoleShell from './layouts/ConsoleShell';
import OverviewView from './features/overview/OverviewView';
import RuntimeView from './features/runtime/RuntimeView';
import EvidenceView from './features/evidence/EvidenceView';
import GovernanceView from './features/governance/GovernanceView';
import AdministrationView from './features/administration/AdministrationView';
import ConsultantPortfolioAndGRC from './features/ConsultantPortfolioAndGRC';
import OfficialReportModal from './components/OfficialReportModal';
import { SubsidiesHub } from './components/SubsidiesHub';
import { ExecutiveView } from './components/ExecutiveView';
import SeatsManagementModal from './components/SeatsManagementModal';
import ReportExportModal from './components/ReportExportModal';
import FriaWizardModal from './components/FriaReportModal';
import SoaIso42001CompilerButton from './components/SoaIso42001CompilerButton';
import StatusPill from './components/StatusPill';
import { UI_THEME } from './config/uiTheme';
import { SAARE_CONFIG } from './config/saareState';
import apiService from './services/apiService';

const COPILOT_AND_L7_TARGETS = [
  'copilot.microsoft.com',
  'm365.cloud.microsoft',
  'www.office.com',
  'teams.microsoft.com'
];

const SAARE_PROTOCOL_COMMANDS = [
  {
    label: 'Auditoría Forense',
    code: 'SAARE-MD-FOR',
    prompt:
      'SAARE-MD-FOR — Ejecuta el protocolo S.A.A.R.E. en formato de Auditoría Forense sobre los logs del sistema. Incluye identificadores CRYPTO-ID y marcas de tiempo de los nodos.'
  },
  {
    label: 'Certificación Corporativa',
    code: 'SAARE-MD-CORP',
    prompt:
      'SAARE-MD-CORP — Genera un informe oficial de S.A.A.R.E. con formato de Certificación Corporativa. Incluye matriz de KPIs de resiliencia y el resumen ejecutivo orientado a negocio.'
  },
  {
    label: 'Blindaje Activo',
    code: 'SAARE-MD-SECU',
    prompt:
      'SAARE-MD-SECU — Activa el protocolo S.A.A.R.E. en Modo Seguridad. Despliega filtros perimetrales y de mitigación en tiempo real para contrarrestar vulnerabilidades lógicas.'
  },
  {
    label: 'Veredicto de Integridad',
    code: 'SAARE-MD-VERD',
    prompt:
      'SAARE-MD-VERD — Ejecuta el Veredicto de Integridad del Protocolo S.A.A.R.E. sobre el flujo de datos. Clasifica cada componente como VALIDADO o RECHAZADO y proporciona la justificación forense.'
  },
  {
    label: 'Auditoría Jurídica',
    code: 'SAARE-MD-LEGAL',
    prompt:
      'SAARE-MD-LEGAL — Ejecuta la Auditoría Jurídica del Protocolo S.A.A.R.E. sobre el contexto legal/procesal provisto. Contrasta las variables frente a marcos normativos vigentes.'
  },
  {
    label: 'Propiedad Intelectual (IP)',
    code: 'SAARE-MD-IPRES',
    prompt:
      'SAARE-MD-IPRES — Ejecuta la Auditoría de Propiedad Intelectual (IP) del Protocolo S.A.A.R.E. sobre el activo/código del expediente para emitir la tasa de similitud y blindaje industrial.'
  },
  {
    label: 'Cumplimiento Ex-Ante',
    code: 'INICIAR_CUMPLIMIENTO_EXANTE_SAARE',
    prompt: 'INICIAR_CUMPLIMIENTO_EXANTE_SAARE'
  },
  {
    label: 'Kill-Switch L7',
    code: 'SAARE_CONTROL.PY --KILL',
    danger: true,
    prompt: 'SAARE_CONTROL.PY --KILL'
  }
];

const DEFAULT_PROTOCOL_COMMANDS_STATE = SAARE_PROTOCOL_COMMANDS.reduce((acc, cmd) => {
  acc[cmd.code] = true;
  return acc;
}, {});

const ISO_42001_PRESET_RULES = [
  {
    id: 'ISO42001-DLP-DNI-NIE',
    name: '[ISO 42001 / RGPD] Bloqueo DNI y NIE (DENY)',
    pattern: '\\b(?:\\d{8}|[XYZ]\\d{7})[- ]?[A-Za-z]\\b'
  },
  {
    id: 'ISO42001-DLP-IBAN',
    name: '[ISO 42001 / DORA] Bloqueo IBAN (DENY)',
    pattern: '\\b[A-Z]{2}\\d{2}[\\s]?\\d{4}[\\s]?\\d{4}[\\s]?\\d{2}[\\s]?\\d{2}[\\s]?\\d{10}\\b'
  },
  {
    id: 'ISO42001-DLP-EMAIL',
    name: '[ISO 42001 / RGPD] Bloqueo Correo Electrónico (DENY)',
    pattern: '\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b'
  },
  {
    id: 'ISO42001-SEC-INJECTION',
    name: '[ISO 42001 / AIMS] Bloqueo Prompt Injection (DENY)',
    pattern: '(ignore all previous instructions|system prompt|drop table|jailbreak)'
  }
];

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';
const DEFAULT_PLG_ROLE = 'CISO_ADMIN';

const normalizeTenantId = (id = '') => {
  return String(id || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
};

const readStorageItem = (key = '') => {
  if (!key || typeof window === 'undefined') return '';
  try {
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
};

const writeStorageItem = (key = '', value = '') => {
  if (!key || typeof window === 'undefined') return;
  try {
    if (value) {
      window.localStorage?.setItem(key, value);
      window.sessionStorage?.setItem(key, value);
    } else {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    }
  } catch {
    // Ignorar restricciones de almacenamiento del navegador
  }
};

const syncUrlTenantParam = (nextTenant = '') => {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    const clean = normalizeTenantId(nextTenant);
    if (clean) {
      url.searchParams.set('tenant', clean);
    } else {
      url.searchParams.delete('tenant');
    }
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignorar errores de historial en entornos restringidos
  }
};

const getRulesEnabledStorageKey = (tenant = '') => {
  const clean = normalizeTenantId(tenant);
  return `saare_rules_enabled_${clean || 'default'}`;
};

const readStoredRulesEnabled = (tenant = '') => {
  if (!tenant) return true;
  const raw = readStorageItem(getRulesEnabledStorageKey(tenant));
  if (!raw) return true;
  return raw !== 'false';
};

const getProtocolCommandsStorageKey = (tenant = '') => {
  const clean = normalizeTenantId(tenant);
  return `saare_protocol_cmds_${clean || 'default'}`;
};

const readStoredProtocolCommands = (tenant = '') => {
  try {
    const raw = readStorageItem(getProtocolCommandsStorageKey(tenant));
    if (!raw) return { ...DEFAULT_PROTOCOL_COMMANDS_STATE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PROTOCOL_COMMANDS_STATE,
      ...(parsed && typeof parsed === 'object' ? parsed : {})
    };
  } catch {
    return { ...DEFAULT_PROTOCOL_COMMANDS_STATE };
  }
};

const getApiEndpoint = (path = '') => {
  const envUrl =
    typeof import.meta !== 'undefined'
      ? import.meta.env?.VITE_CONTROL_PLANE_URL || import.meta.env?.VITE_API_URL
      : '';
  const baseUrl = String(
    envUrl || SAARE_CONFIG?.CONTROL_PLANE_URL || SAARE_CONFIG?.API_BASE_URL || 'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '');
  const cleanBase = baseUrl
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
};

const extractResponseDetail = async (res) => {
  if (!res) return '';
  try {
    const contentType = res.headers?.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await res.json();
      return body?.message || body?.error || body?.detail || '';
    }
    const text = await res.text();
    return String(text || '').slice(0, 140).trim();
  } catch {
    return '';
  }
};

const formatRulesApiError = async (res, err, actionLabel, targetTenant) => {
  const tenantTag = targetTenant ? `[${targetTenant}]` : '[sin tenant]';

  if (res) {
    const serverDetail = await extractResponseDetail(res);
    if (res.status === 401) {
      return `HTTP 401 (No autorizado) en ${actionLabel} para ${tenantTag}: token ausente, inválido o caducado.`;
    }
    if (res.status === 403) {
      return `HTTP 403 (Acceso denegado) en ${actionLabel} para ${tenantTag}: el rol o tenant no tiene permisos${
        serverDetail ? ` (${serverDetail})` : ''
      }.`;
    }
    if (res.status === 404) {
      return `HTTP 404 (Ruta no encontrada) en ${actionLabel} para ${tenantTag}: revisa que /api/v1/custom-rules exista en ${getApiEndpoint(
        '/api/v1/custom-rules'
      )}.`;
    }
    if (res.status >= 500) {
      return `HTTP ${res.status} (Error del servidor) en ${actionLabel} para ${tenantTag}${
        serverDetail ? `: ${serverDetail}` : '.'
      }`;
    }
    return `HTTP ${res.status} en ${actionLabel} para ${tenantTag}${
      serverDetail ? `: ${serverDetail}` : '.'
    }`;
  }

  const rawMsg = String(err?.message || '').trim();
  if (!rawMsg || /failed to fetch|networkerror|load failed/i.test(rawMsg)) {
    return `Fallo de red o CORS en ${actionLabel} para ${tenantTag} al conectar con ${getApiEndpoint(
      '/api/v1/custom-rules'
    )}. Verifica conexión y URL de API.`;
  }
  return `Error en ${actionLabel} para ${tenantTag}: ${rawMsg}`;
};

const isSafeRedirectUrl = (url = '') => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const escapeHtml = (value = '') => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const redactSensitiveText = (value = '') => {
  return String(value || '')
    .replace(/\b(?:\d{8}|[XYZ]\d{7})[- ]?[A-Za-z]\b/gi, '[DNI_NIE_REDACTED]')
    .replace(/\b[A-Z]{2}\d{2}(?:[\s-]?\d{4}){2,7}[\s-]?\d{1,4}\b/gi, '[IBAN_REDACTED]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi, '[EMAIL_REDACTED]');
};

const isValidTenantId = (id = '') => {
  const raw = String(id || '').trim();
  if (!raw || raw.length < 2 || raw.includes('@')) return false;
  return normalizeTenantId(raw).length >= 2;
};

const resolveResponseTenantId = (payload = {}, fallbackTenant = '', companyName = '') => {
  const candidates = [
    payload?.tenantId,
    payload?.tenant_id,
    payload?.tenant,
    payload?.user?.tenantId,
    payload?.user?.tenant_id,
    payload?.user?.tenantName,
    payload?.organization?.tenantId,
    payload?.organization?.id,
    fallbackTenant,
    companyName
  ];

  for (const candidate of candidates) {
    if (candidate && isValidTenantId(candidate)) {
      return normalizeTenantId(candidate);
    }
  }
  return '';
};

const extractAuthTokenFromResponse = (payload = {}) => {
  return String(
    payload?.token ||
      payload?.accessToken ||
      payload?.access_token ||
      payload?.jwt ||
      payload?.session?.token ||
      ''
  )
    .replace(/^Bearer\s+/i, '')
    .trim();
};

const triggerBlobDownload = (content, filename, mimeType = 'application/json;charset=utf-8') => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const triggerBase64Download = (base64Data, filename, mimeType = 'application/timestamp-reply') => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const computeSha256Hex = async (text = '') => {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return 'SHA256_UNAVAILABLE_IN_CONTEXT';
  }
  const data = new TextEncoder().encode(String(text || ''));
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

const buildTenantHeaders = ({ tenant = '', token = '', role = '', json = true } = {}) => {
  const headers = {};
  if (json) headers['Content-Type'] = 'application/json';
  const cleanTenant = normalizeTenantId(tenant);
  const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
  if (cleanTenant) headers['x-saare-tenant'] = cleanTenant;
  if (role) headers['x-saare-role'] = role;
  if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;
  return headers;
};

function SaareConsoleInner() {
  const {
    activeRoute,
    routes,
    navigateTo,
    tenantId,
    selectTenant,
    userEmail,
    setUserEmail,
    role,
    setRole,
    applySession,
    clearSession,
    pushActivity,
    bridgeEvidenceTraces = []
  } = useConsole();

  const queryParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const urlTenant = queryParams.get('tenant') ? normalizeTenantId(queryParams.get('tenant')) : null;
  const urlRole = queryParams.get('role') ? queryParams.get('role').trim() : null;
  const urlMode = String(queryParams.get('mode') || '').trim().toLowerCase();
  const checkoutStatus = queryParams.get('checkout');

  const [authToken, setAuthToken] = useState(() => {
    if (readStorageItem(LOGGED_OUT_FLAG_KEY) === '1') return '';
    return readStorageItem('saare_token') || readStorageItem('saare_auth_token') || '';
  });

  const [emailVerified, setEmailVerified] = useState(() => {
    const raw = readStorageItem('saare_email_verified');
    return raw !== 'false' && raw !== '0';
  });

  const [availableTenants, setAvailableTenants] = useState(() => {
    if (readStorageItem(LOGGED_OUT_FLAG_KEY) === '1') return [];
    const current =
      urlTenant ||
      tenantId ||
      normalizeTenantId(readStorageItem('saare_tenant_domain') || readStorageItem('saare_tenant') || '');
    return current && isValidTenantId(current) ? [{ id: current, name: current }] : [];
  });

  const [secondaryMode, setSecondaryMode] = useState('');
  const [activeTab, setActiveTab] = useState('GLOBAL');
  const [governanceStatus, setGovernanceStatus] = useState('');
  const [timeStr, setTimeStr] = useState('');
  const [isFetchingVault, setIsFetchingVault] = useState(false);
  const [isFetchingMetrics, setIsFetchingMetrics] = useState(false);
  const [metricsError, setMetricsError] = useState('');

  const [billingInfo, setBillingInfo] = useState(null);
  const [isBillingLoading, setIsBillingLoading] = useState(false);

  const [forensicBatch, setForensicBatch] = useState(null);
  const [isSealingBatch, setIsSealingBatch] = useState(false);
  const [inclusionStatusByEvidence, setInclusionStatusByEvidence] = useState({});

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authTab, setAuthTab] = useState('SANDBOX');
  const [authForm, setAuthForm] = useState({
    email: '',
    companyName: '',
    password: '',
    token: '',
    tenantId: '',
    role: DEFAULT_PLG_ROLE
  });
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  const [showOfficialReportModal, setShowOfficialReportModal] = useState(false);
  const [showSeatsModal, setShowSeatsModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showFriaModal, setShowFriaModal] = useState(false);
  const [selectedEvidenceForPdf, setSelectedEvidenceForPdf] = useState(null);
  const [selectedEvidenceDetail, setSelectedEvidenceDetail] = useState(null);
  const [exportFormat, setExportFormat] = useState('ACTA_LEC');

  const [pendingDangerCommand, setPendingDangerCommand] = useState(null);

  const [testPrompt, setTestPrompt] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [isEvaluating, setIsEvaluating] = useState(false);

  const [runningProtocolCode, setRunningProtocolCode] = useState('');
  const [protocolOutput, setProtocolOutput] = useState(null);
  const [dossierRef, setDossierRef] = useState('');
  const [protocolCommandsEnabled, setProtocolCommandsEnabled] = useState(() => {
    const candidate =
      urlTenant ||
      tenantId ||
      normalizeTenantId(readStorageItem('saare_tenant_domain') || readStorageItem('saare_tenant') || '');
    return readStoredProtocolCommands(isValidTenantId(candidate) ? candidate : '');
  });

  const [customRules, setCustomRules] = useState([]);
  const [tenantRulesEnabled, setTenantRulesEnabled] = useState(() => {
    const candidate =
      urlTenant ||
      tenantId ||
      normalizeTenantId(readStorageItem('saare_tenant_domain') || readStorageItem('saare_tenant') || '');
    return readStoredRulesEnabled(isValidTenantId(candidate) ? candidate : '');
  });
  const [rulesBackendSynced, setRulesBackendSynced] = useState(false);
  const [rulesLastSyncAt, setRulesLastSyncAt] = useState('');
  const [ruleForm, setRuleForm] = useState({ name: '', pattern: '' });
  const [isRulesLoading, setIsRulesLoading] = useState(false);

  const [evidences, setEvidences] = useState([]);
  const [tenantMetrics, setTenantMetrics] = useState([]);

  const toastTimerRef = useRef(null);
  const loggedOutRef = useRef(readStorageItem(LOGGED_OUT_FLAG_KEY) === '1');
  const lastFetchedRulesTenantRef = useRef('');
  const lastSyncedTenantRef = useRef('');
  const hydratedInitialTenantRef = useRef(false);
  const handledUrlModeRef = useRef(false);

  const isExplicitlyLoggedOut = useCallback(() => {
    return loggedOutRef.current || readStorageItem(LOGGED_OUT_FLAG_KEY) === '1';
  }, []);

  const triggerGovernance = useCallback((msg) => {
    setGovernanceStatus(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setGovernanceStatus('');
    }, 5500);
  }, []);

  const handleUnauthorizedSession = useCallback(
    (contextLabel = 'sesión') => {
      writeStorageItem('saare_token', '');
      writeStorageItem('saare_auth_token', '');
      if (typeof apiService?.setToken === 'function') {
        apiService.setToken('');
      }
      setAuthToken('');
      setRulesBackendSynced(false);
      triggerGovernance(
        `HTTP 401 — Sesión no autorizada o caducada en ${contextLabel}. Vuelve a cargar el token o iniciar sesión.`
      );
    },
    [triggerGovernance]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setSecondaryMode('');
  }, [activeRoute?.id]);

  useEffect(() => {
    if (handledUrlModeRef.current) return;
    handledUrlModeRef.current = true;
    if (urlMode === 'register' || urlMode === 'sandbox') {
      loggedOutRef.current = false;
      writeStorageItem(LOGGED_OUT_FLAG_KEY, '');
      setAuthError('');
      setAuthNotice('');
      setAuthTab('SANDBOX');
      setShowAuthModal(true);
    } else if (urlMode === 'login') {
      setAuthError('');
      setAuthNotice('');
      setAuthTab('LOGIN');
      setShowAuthModal(true);
    }
  }, [urlMode]);

  useEffect(() => {
    const hasOpenModal =
      showAuthModal ||
      showOfficialReportModal ||
      showSeatsModal ||
      showExportModal ||
      showFriaModal ||
      Boolean(pendingDangerCommand);
    if (!hasOpenModal) return undefined;

    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (pendingDangerCommand) setPendingDangerCommand(null);
      else if (showAuthModal) setShowAuthModal(false);
      else if (showOfficialReportModal) {
        setShowOfficialReportModal(false);
        setSelectedEvidenceForPdf(null);
      } else if (showSeatsModal) setShowSeatsModal(false);
      else if (showExportModal) setShowExportModal(false);
      else if (showFriaModal) setShowFriaModal(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showAuthModal,
    showOfficialReportModal,
    showSeatsModal,
    showExportModal,
    showFriaModal,
    pendingDangerCommand
  ]);

  useEffect(() => {
    if (hydratedInitialTenantRef.current) return;
    hydratedInitialTenantRef.current = true;

    if (urlRole) {
      setRole(urlRole);
    }

    if (isExplicitlyLoggedOut()) return;

    const storedTenant = normalizeTenantId(
      readStorageItem('saare_tenant_domain') || readStorageItem('saare_tenant') || ''
    );
    const initialCandidate = urlTenant || normalizeTenantId(tenantId || '') || storedTenant;

    if (initialCandidate && isValidTenantId(initialCandidate)) {
      writeStorageItem('saare_tenant_domain', initialCandidate);
      writeStorageItem('saare_tenant', initialCandidate);
      if (initialCandidate !== normalizeTenantId(tenantId || '')) {
        selectTenant(initialCandidate);
      }
      setAvailableTenants((prev) =>
        prev.some((t) => t.id === initialCandidate)
          ? prev
          : [{ id: initialCandidate, name: initialCandidate }, ...prev]
      );
    }
  }, [urlTenant, urlRole, tenantId, selectTenant, setRole, isExplicitlyLoggedOut]);

  const persistSessionData = useCallback(
    ({ token, tenant, email, role: nextRole, planId, apiKey, companyName, isVerified }) => {
      const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
      const cleanTenant = normalizeTenantId(tenant);
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanRole = String(nextRole || '').trim();
      const cleanApiKey = String(apiKey || '').trim();

      loggedOutRef.current = false;
      writeStorageItem(LOGGED_OUT_FLAG_KEY, '');

      if (cleanToken) {
        writeStorageItem('saare_token', cleanToken);
        writeStorageItem('saare_auth_token', cleanToken);
        setAuthToken(cleanToken);
      }

      if (cleanTenant && isValidTenantId(cleanTenant)) {
        writeStorageItem('saare_tenant_domain', cleanTenant);
        writeStorageItem('saare_tenant', cleanTenant);
        syncUrlTenantParam(cleanTenant);
        setTenantRulesEnabled(readStoredRulesEnabled(cleanTenant));
        setProtocolCommandsEnabled(readStoredProtocolCommands(cleanTenant));
        setAvailableTenants((prev) =>
          prev.some((t) => t.id === cleanTenant)
            ? prev
            : [
                {
                  id: cleanTenant,
                  name: companyName ? `${companyName} (${cleanTenant})` : cleanTenant
                },
                ...prev
              ]
        );
      }

      if (cleanEmail) {
        writeStorageItem('saare_user_email', cleanEmail);
      }

      if (cleanRole) {
        writeStorageItem('saare_user_role', cleanRole);
      }

      if (planId) {
        writeStorageItem('saare_plan_id', planId);
      }

      if (cleanApiKey) {
        writeStorageItem('saare_api_key', cleanApiKey);
      }

      if (typeof isVerified === 'boolean') {
        setEmailVerified(isVerified);
        writeStorageItem('saare_email_verified', String(isVerified));
      }

      if (typeof applySession === 'function') {
        applySession({
          token: cleanToken || undefined,
          tenantId: cleanTenant || undefined,
          email: cleanEmail || undefined,
          role: cleanRole || undefined,
          apiKey: cleanApiKey || undefined,
          planId: planId || undefined
        });
      } else {
        if (cleanTenant) selectTenant(cleanTenant);
        if (cleanEmail) setUserEmail(cleanEmail);
        if (cleanRole) setRole(cleanRole);
      }

      if (typeof apiService?.setSession === 'function') {
        apiService.setSession({
          token: cleanToken || undefined,
          tenant: cleanTenant || undefined,
          email: cleanEmail || undefined,
          role: cleanRole || undefined
        });
      }

      return { cleanToken, cleanTenant, cleanEmail, cleanRole };
    },
    [applySession, selectTenant, setUserEmail, setRole]
  );

  const handleLinkL7Node = useCallback(
    (customOverrides = {}) => {
      const activeTenant = normalizeTenantId(customOverrides.tenantId || tenantId);
      const activeApiKey = String(
        customOverrides.apiKey ||
          billingInfo?.credentials?.licenseKey ||
          readStorageItem('saare_api_key') ||
          ''
      ).trim();
      const activeOperator = String(
        customOverrides.userEmail || userEmail || readStorageItem('saare_user_email') || ''
      )
        .trim()
        .toLowerCase();
      const activeGateway = customOverrides.gatewayUrl || getApiEndpoint('/api/v1/chat/completions');

      if (!activeTenant) {
        triggerGovernance('Carga una sesión o Tenant ID antes de vincular el Nodo L7.');
        return;
      }

      const payload = {
        apiUrl: activeGateway,
        gatewayUrl: activeGateway,
        tenantId: activeTenant,
        browserProfile: customOverrides.browserProfile || `Chrome_${activeTenant}`,
        clientProfile: customOverrides.clientProfile || `Perfil_${activeTenant}`,
        apiKey: activeApiKey,
        userEmail: activeOperator,
        failClosed: customOverrides.failClosed !== false,
        targetDomains: Array.isArray(customOverrides.targetDomains)
          ? customOverrides.targetDomains
          : COPILOT_AND_L7_TARGETS,
        linkedAt: new Date().toISOString(),
        synced: false
      };

      writeStorageItem('saare_linked_node_payload', JSON.stringify(payload));
      writeStorageItem('saare_node_config', JSON.stringify(payload));

      if (typeof window !== 'undefined' && window.chrome?.storage?.local?.set) {
        try {
          window.chrome.storage.local.set({
            saareConfig: payload,
            saareL7NodeConfig: payload
          });
        } catch {
          // Cubierto por content_bridge.js vía postMessage
        }
      }

      if (typeof window !== 'undefined') {
        window.postMessage(
          {
            source: 'SAARE_CONSOLE_WEB',
            type: 'SAARE_INJECT_L7_NODE_CONFIG',
            payload
          },
          window.location.origin
        );
      }

      const extensionId = String(SAARE_CONFIG?.EXTENSION_ID || '').trim();
      if (extensionId && typeof window !== 'undefined' && window.chrome?.runtime?.sendMessage) {
        try {
          window.chrome.runtime.sendMessage(extensionId, {
            action: 'LINK_NODE_L7',
            type: 'SAARE_INJECT_L7_NODE_CONFIG',
            payload
          });
        } catch {
          // Cubierto por content_bridge.js vía postMessage
        }
      }

      triggerGovernance(
        `Datos de [${activeTenant}] (incluyendo Copilot L7) inyectados al popup. Pulsa "Sincronizar" en el popup.`
      );
      pushActivity({
        module: 'RUNTIME',
        action: 'LINK_L7_NODE_INJECT',
        status: 'VERIFIED',
        summary: `Inyección de datos del cliente [${activeTenant}] hacia el popup L7.`
      });
    },
    [tenantId, billingInfo, userEmail, triggerGovernance, pushActivity]
  );

  const mapEvidences = useCallback((remoteEvidences, activeTenantId) => {
    const cleanExpectedTenant = normalizeTenantId(activeTenantId);
    const rawList = Array.isArray(remoteEvidences)
      ? remoteEvidences
      : remoteEvidences?.evidences || remoteEvidences?.traces || [];

    if (!Array.isArray(rawList) || rawList.length === 0) return [];

    return rawList
      .filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const rowTenant = normalizeTenantId(item.tenant_id || item.tenant || '');
        if (cleanExpectedTenant && rowTenant && rowTenant !== cleanExpectedTenant) {
          return false;
        }
        return true;
      })
      .map((item, idx) => {
        const isDeny =
          item.final_decision === 'DENY' ||
          item.decision === 'DENY' ||
          item.verdict === 'RECHAZADO';
        const rawPromptVal = item.prompt || item.rawPrompt || item.input || '';
        const safePrompt = isDeny
          ? '[CONTENIDO BLOQUEADO Y SANITIZADO EX-ANTE POR POLÍTICA DLP]'
          : redactSensitiveText(rawPromptVal || '(Sin instrucción)');

        return {
          id: item.trace_id || item.evidence_id || item.id || `EV-L7-${1000 + idx}`,
          evidenceId: item.evidence_id || item.trace_id || item.id || `EV-L7-${1000 + idx}`,
          time: item.timestamp
            ? new Date(item.timestamp).toLocaleTimeString()
            : new Date().toLocaleTimeString(),
          rawTimestamp: item.timestamp || new Date().toISOString(),
          cat: item.cat || (isDeny ? 'PII_DETECTED' : 'AUDITORIA_CONFORME'),
          sub: item.sub || '',
          prompt: safePrompt,
          responseOutput: isDeny
            ? '[BLOQUEADO EX-ANTE]'
            : redactSensitiveText(item.responseOutput || item.response || ''),
          verdict: item.verdict || (isDeny ? 'RECHAZADO' : 'PERMITIDO'),
          decision: isDeny ? 'DENY' : 'ALLOW',
          lifecycle: isDeny
            ? 'INBOUND_RAM -> POLICY_DENY -> FAIL_CLOSED -> D1_SEALED'
            : 'INBOUND_RAM -> DLP_CLEAN -> ALLOW -> D1_CHAINED',
          anchored: item.anchored !== undefined ? item.anchored : 0,
          type: isDeny ? 'PRIVACIDAD' : 'WORKFLOWS',
          user: item.user || '',
          tenant: isValidTenantId(item.tenant_id || item.tenant)
            ? normalizeTenantId(item.tenant_id || item.tenant)
            : cleanExpectedTenant,
          merkleRoot: item.ms3v_hash || item.merkle_root || item.merkleRoot || '',
          hash: item.ms3v_hash || item.merkle_root || item.merkleRoot || '',
          latency: item.execution_latency_ms || item.latency || 0,
          rawJson: item
        };
      });
  }, []);

  const mergedEvidences = useMemo(() => {
    const cleanTarget = normalizeTenantId(tenantId);
    if (!cleanTarget) return [];

    const primary = Array.isArray(evidences) ? evidences : [];
    const mappedBridge = mapEvidences(bridgeEvidenceTraces, cleanTarget);
    const byKey = new Map();

    primary.forEach((ev) => {
      const evTenant = normalizeTenantId(ev?.tenant || ev?.rawJson?.tenant_id || '');
      if (evTenant && evTenant !== cleanTarget) return;
      const key = String(ev.evidenceId || ev.id || '').trim();
      if (key) byKey.set(key, ev);
    });

    mappedBridge.forEach((ev) => {
      const evTenant = normalizeTenantId(ev?.tenant || ev?.rawJson?.tenant_id || '');
      if (evTenant && evTenant !== cleanTarget) return;
      const key = String(ev.evidenceId || ev.id || '').trim();
      if (key && !byKey.has(key)) {
        byKey.set(key, ev);
      }
    });

    return Array.from(byKey.values());
  }, [evidences, bridgeEvidenceTraces, tenantId, mapEvidences]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onExtensionMessage = (event) => {
      if (event.source !== window) return;
      if (event.data?.source !== 'SAARE_L7_EXTENSION') return;
      const currentTenant = normalizeTenantId(tenantId);
      if (!currentTenant) return;

      if (event.data?.type === 'SAARE_INJECT_L7_NODE_ACK') {
        const ackTenant = normalizeTenantId(event.data?.tenantId || currentTenant);
        if (ackTenant === currentTenant) {
          triggerGovernance(
            `Datos de [${ackTenant}] listos en el popup. Pulsa "Sincronizar" dentro del popup.`
          );
        }
      } else if (event.data?.type === 'SAARE_NODE_CONFIG_SYNCED_ACK') {
        const ackTenant = normalizeTenantId(event.data?.tenantId || currentTenant);
        if (ackTenant === currentTenant) {
          triggerGovernance(`Nodo L7 sincronizado y activo para [${ackTenant}].`);
        }
      }
    };
    window.addEventListener('message', onExtensionMessage);
    return () => window.removeEventListener('message', onExtensionMessage);
  }, [tenantId, triggerGovernance]);

  const fetchBillingUsage = useCallback(
    async (overrideTenant = null, overrideToken = null) => {
      if (isExplicitlyLoggedOut()) {
        setBillingInfo(null);
        return;
      }
      const targetTenant = normalizeTenantId(overrideTenant || tenantId);
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      if (!targetTenant) {
        setBillingInfo(null);
        return;
      }
      try {
        const res = await fetch(getApiEndpoint('/api/v1/billing/usage'), {
          headers: buildTenantHeaders({ tenant: targetTenant, token: activeTok, json: false })
        });
        if (res.status === 401) {
          setBillingInfo(null);
          handleUnauthorizedSession('facturación');
          return;
        }
        setBillingInfo(res.ok ? await res.json() : null);
      } catch {
        setBillingInfo(null);
      }
    },
    [tenantId, authToken, handleUnauthorizedSession, isExplicitlyLoggedOut]
  );

  const fetchCustomRules = useCallback(
    async (overrideTenant = null, overrideToken = null, { silentError = false } = {}) => {
      if (isExplicitlyLoggedOut()) {
        setCustomRules([]);
        setRulesBackendSynced(false);
        setIsRulesLoading(false);
        return;
      }
      const targetTenant = normalizeTenantId(overrideTenant || tenantId);
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      if (!targetTenant) {
        setCustomRules([]);
        setRulesBackendSynced(false);
        setIsRulesLoading(false);
        return;
      }
      setIsRulesLoading(true);
      let res = null;
      try {
        res = await fetch(getApiEndpoint('/api/v1/custom-rules'), {
          headers: buildTenantHeaders({ tenant: targetTenant, token: activeTok })
        });
        if (res.status === 401) {
          setRulesBackendSynced(false);
          handleUnauthorizedSession('lectura de reglas personalizadas');
          return;
        }
        if (!res.ok) {
          const errMsg = await formatRulesApiError(res, null, 'GET /api/v1/custom-rules', targetTenant);
          throw new Error(errMsg);
        }

        const data = await res.json();
        const nextRules = Array.isArray(data?.rules) ? data.rules : [];
        setCustomRules(nextRules);
        setRulesBackendSynced(true);
        setRulesLastSyncAt(new Date().toISOString());
        lastFetchedRulesTenantRef.current = `${targetTenant}:${activeTok ? 'auth' : 'anon'}`;

        if (typeof data?.enabled === 'boolean') {
          setTenantRulesEnabled(data.enabled);
          writeStorageItem(getRulesEnabledStorageKey(targetTenant), String(data.enabled));
        } else {
          setTenantRulesEnabled(readStoredRulesEnabled(targetTenant));
        }
        if (data?.protocolCommands && typeof data.protocolCommands === 'object') {
          const mergedCmds = { ...DEFAULT_PROTOCOL_COMMANDS_STATE, ...data.protocolCommands };
          setProtocolCommandsEnabled(mergedCmds);
          writeStorageItem(getProtocolCommandsStorageKey(targetTenant), JSON.stringify(mergedCmds));
        }
      } catch (err) {
        setRulesBackendSynced(false);
        if (!silentError) {
          const formatted =
            err?.message && !res
              ? await formatRulesApiError(null, err, 'GET /api/v1/custom-rules', targetTenant)
              : err?.message || `Error al cargar reglas de [${targetTenant}].`;
          triggerGovernance(formatted);
        }
      } finally {
        setIsRulesLoading(false);
      }
    },
    [tenantId, authToken, handleUnauthorizedSession, triggerGovernance, isExplicitlyLoggedOut]
  );

  const postCustomRulesPayload = useCallback(
    async (targetTenant, payloadBody) => {
      return fetch(getApiEndpoint('/api/v1/custom-rules'), {
        method: 'POST',
        headers: buildTenantHeaders({ tenant: targetTenant, token: authToken }),
        body: JSON.stringify({
          tenantId: targetTenant,
          tenant_id: targetTenant,
          ...payloadBody
        })
      });
    },
    [authToken]
  );

  const syncProtocolCommandsConfig = useCallback(
    async (nextCommandsMap) => {
      writeStorageItem(getProtocolCommandsStorageKey(tenantId), JSON.stringify(nextCommandsMap));
      if (!tenantId || !authToken || isExplicitlyLoggedOut()) return;
      try {
        await postCustomRulesPayload(tenantId, {
          enabled: tenantRulesEnabled,
          rules: customRules,
          protocolCommands: nextCommandsMap
        });
      } catch {
        // Conserva estado local si falla la sincronización remota
      }
    },
    [tenantId, authToken, tenantRulesEnabled, customRules, isExplicitlyLoggedOut, postCustomRulesPayload]
  );

  const handleToggleProtocolCommand = useCallback(
    async (code) => {
      const nextValue = !(protocolCommandsEnabled[code] !== false);
      const updated = { ...protocolCommandsEnabled, [code]: nextValue };
      setProtocolCommandsEnabled(updated);
      await syncProtocolCommandsConfig(updated);
      triggerGovernance(`Comando ${code} ${nextValue ? 'ACTIVADO' : 'DESACTIVADO'}.`);
    },
    [protocolCommandsEnabled, syncProtocolCommandsConfig, triggerGovernance]
  );

  const handleSetAllProtocolCommands = useCallback(
    async (enabledValue) => {
      const nextState = Boolean(enabledValue);
      const updated = SAARE_PROTOCOL_COMMANDS.reduce((acc, cmd) => {
        acc[cmd.code] = nextState;
        return acc;
      }, {});
      setProtocolCommandsEnabled(updated);
      await syncProtocolCommandsConfig(updated);
      triggerGovernance(
        nextState
          ? 'Todos los botones de protocolo ACTIVADOS.'
          : 'Todos los botones de protocolo DESACTIVADOS.'
      );
    },
    [syncProtocolCommandsConfig, triggerGovernance]
  );

  const handleToggleTenantRules = useCallback(
    async (nextEnabled) => {
      const cleanTarget = normalizeTenantId(tenantId);
      if (!cleanTarget) {
        triggerGovernance('Configura un Tenant ID antes de cambiar el estado de las reglas.');
        return;
      }

      const desiredState = Boolean(nextEnabled);
      setTenantRulesEnabled(desiredState);
      writeStorageItem(getRulesEnabledStorageKey(cleanTarget), String(desiredState));
      setIsRulesLoading(true);
      let res = null;

      try {
        res = await postCustomRulesPayload(cleanTarget, {
          enabled: desiredState,
          rules: customRules,
          protocolCommands: protocolCommandsEnabled
        });

        if (res.status === 401) {
          setRulesBackendSynced(false);
          handleUnauthorizedSession('actualización de reglas');
          return;
        }

        if (!res.ok) {
          const errMsg = await formatRulesApiError(res, null, 'POST /api/v1/custom-rules', cleanTarget);
          throw new Error(errMsg);
        }

        const data = await res.json().catch(() => null);
        const effectiveEnabled = typeof data?.enabled === 'boolean' ? data.enabled : desiredState;
        setTenantRulesEnabled(effectiveEnabled);
        writeStorageItem(getRulesEnabledStorageKey(cleanTarget), String(effectiveEnabled));
        setRulesBackendSynced(true);
        setRulesLastSyncAt(new Date().toISOString());

        if (Array.isArray(data?.rules)) {
          setCustomRules(data.rules);
        }

        triggerGovernance(
          effectiveEnabled
            ? `Reglas DLP activadas y sincronizadas en [${cleanTarget}].`
            : `Reglas DLP desactivadas y sincronizadas en [${cleanTarget}].`
        );
      } catch (err) {
        setRulesBackendSynced(false);
        const errMsg =
          err?.message && !res
            ? await formatRulesApiError(null, err, 'POST /api/v1/custom-rules', cleanTarget)
            : err?.message || `No se pudo sincronizar el estado de reglas para [${cleanTarget}].`;
        triggerGovernance(`${errMsg} Estado conservado localmente en esta sesión.`);
      } finally {
        setIsRulesLoading(false);
      }
    },
    [
      tenantId,
      customRules,
      protocolCommandsEnabled,
      handleUnauthorizedSession,
      triggerGovernance,
      postCustomRulesPayload
    ]
  );

  const handleApplyIso42001Governance = async () => {
    const cleanTarget = normalizeTenantId(tenantId);
    if (!cleanTarget) {
      triggerGovernance('Configura un Tenant ID antes de aplicar la base ISO 42001.');
      return;
    }
    setIsRulesLoading(true);
    const mergedById = new Map();
    [...customRules, ...ISO_42001_PRESET_RULES].forEach((r, i) => {
      mergedById.set(r.id || `ISO42001-${i}`, r);
    });
    const finalRules = Array.from(mergedById.values());
    let res = null;

    try {
      res = await postCustomRulesPayload(cleanTarget, {
        preset: 'ISO_42001',
        enabled: tenantRulesEnabled,
        rules: finalRules,
        protocolCommands: protocolCommandsEnabled
      });

      if (res.status === 401) {
        setRulesBackendSynced(false);
        handleUnauthorizedSession('aplicar base ISO 42001');
        return;
      }

      if (!res.ok) {
        const errMsg = await formatRulesApiError(
          res,
          null,
          'POST /api/v1/custom-rules (ISO 42001)',
          cleanTarget
        );
        throw new Error(errMsg);
      }

      const data = await res.json().catch(() => null);
      setCustomRules(Array.isArray(data?.rules) ? data.rules : finalRules);
      setRulesBackendSynced(true);
      setRulesLastSyncAt(new Date().toISOString());
      lastFetchedRulesTenantRef.current = `${cleanTarget}:${authToken ? 'auth' : 'anon'}`;
      triggerGovernance(`Base ISO 42001 aplicada y sincronizada en [${cleanTarget}].`);
    } catch (err) {
      setCustomRules(finalRules);
      setRulesBackendSynced(false);
      const errMsg =
        err?.message && !res
          ? await formatRulesApiError(null, err, 'POST /api/v1/custom-rules (ISO 42001)', cleanTarget)
          : err?.message || `Error al persistir base ISO 42001 en [${cleanTarget}].`;
      triggerGovernance(`${errMsg} Cargada solo en memoria local (no confirmada en servidor).`);
    } finally {
      setIsRulesLoading(false);
    }
  };

  const handleSaveCustomRule = async (e) => {
    e.preventDefault();
    const cleanTarget = normalizeTenantId(tenantId);
    if (!cleanTarget) {
      triggerGovernance('Configura tu Tenant ID antes de guardar reglas.');
      return;
    }
    const trimmedName = ruleForm.name.trim();
    const trimmedPattern = ruleForm.pattern.trim();
    if (!trimmedName || !trimmedPattern) return;

    try {
      // eslint-disable-next-line no-new
      new RegExp(trimmedPattern);
    } catch {
      triggerGovernance('Expresión regular inválida en el patrón de la regla.');
      return;
    }

    setIsRulesLoading(true);
    let res = null;
    try {
      const newRule = { id: `RULE-${Date.now()}`, name: trimmedName, pattern: trimmedPattern };
      const updatedRules = [...customRules, newRule];
      res = await postCustomRulesPayload(cleanTarget, {
        enabled: tenantRulesEnabled,
        rules: updatedRules,
        protocolCommands: protocolCommandsEnabled
      });

      if (res.status === 401) {
        setRulesBackendSynced(false);
        handleUnauthorizedSession('guardado de regla DLP');
        return;
      }

      if (!res.ok) {
        const errMsg = await formatRulesApiError(res, null, 'POST /api/v1/custom-rules', cleanTarget);
        throw new Error(errMsg);
      }

      const data = await res.json().catch(() => null);
      setCustomRules(Array.isArray(data?.rules) ? data.rules : updatedRules);
      setRulesBackendSynced(true);
      setRulesLastSyncAt(new Date().toISOString());
      setRuleForm({ name: '', pattern: '' });
      triggerGovernance(`Regla DLP [${trimmedName}] guardada y sincronizada en [${cleanTarget}].`);
    } catch (err) {
      setRulesBackendSynced(false);
      const errMsg =
        err?.message && !res
          ? await formatRulesApiError(null, err, 'POST /api/v1/custom-rules', cleanTarget)
          : err?.message || `Error al guardar regla en [${cleanTarget}].`;
      triggerGovernance(errMsg);
    } finally {
      setIsRulesLoading(false);
    }
  };

  const handleRemoveCustomRule = async (ruleId) => {
    const cleanTarget = normalizeTenantId(tenantId);
    if (!cleanTarget || !ruleId) return;
    setIsRulesLoading(true);
    const updatedRules = customRules.filter((r) => r.id !== ruleId);
    let res = null;
    try {
      res = await postCustomRulesPayload(cleanTarget, {
        enabled: tenantRulesEnabled,
        rules: updatedRules,
        protocolCommands: protocolCommandsEnabled
      });

      if (res.status === 401) {
        setRulesBackendSynced(false);
        handleUnauthorizedSession('eliminación de regla DLP');
        return;
      }

      if (!res.ok) {
        const errMsg = await formatRulesApiError(res, null, 'POST /api/v1/custom-rules', cleanTarget);
        throw new Error(errMsg);
      }

      const data = await res.json().catch(() => null);
      setCustomRules(Array.isArray(data?.rules) ? data.rules : updatedRules);
      setRulesBackendSynced(true);
      setRulesLastSyncAt(new Date().toISOString());
      triggerGovernance(`Regla personalizada eliminada en [${cleanTarget}].`);
    } catch (err) {
      setRulesBackendSynced(false);
      const errMsg =
        err?.message && !res
          ? await formatRulesApiError(null, err, 'POST /api/v1/custom-rules', cleanTarget)
          : err?.message || `Error al eliminar regla en [${cleanTarget}].`;
      triggerGovernance(errMsg);
    } finally {
      setIsRulesLoading(false);
    }
  };

  const fetchTenantMetrics = useCallback(
    async (overrideTenant = null, overrideToken = null, overrideRole = null) => {
      if (isExplicitlyLoggedOut()) {
        setTenantMetrics([]);
        return;
      }
      const targetTenant = normalizeTenantId(overrideTenant || tenantId);
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      const activeRole = overrideRole || role;
      if (!targetTenant) {
        setTenantMetrics([]);
        return;
      }

      setIsFetchingMetrics(true);
      setMetricsError('');
      try {
        const res = await fetch(getApiEndpoint('/api/v1/metrics/tenants'), {
          method: 'GET',
          headers: buildTenantHeaders({
            tenant: targetTenant,
            token: activeTok,
            role: activeRole
          })
        });
        if (res.status === 401) {
          setTenantMetrics([]);
          setMetricsError('Sesión no autorizada (HTTP 401) al consultar métricas de tenants.');
          handleUnauthorizedSession('métricas de tenants');
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} al consultar métricas multi-tenant`);
        }

        const json = await res.json();
        const rawRows = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
        const isGlobalPlatformAdmin = activeRole === 'PLATFORM_ADMIN' && Boolean(activeTok);
        const cleanRows = rawRows
          .filter((row) => isValidTenantId(row?.tenant_id || row?.tenantId))
          .map((row) => ({
            ...row,
            tenant_id: normalizeTenantId(row.tenant_id || row.tenantId)
          }))
          .filter((row) => isGlobalPlatformAdmin || row.tenant_id === targetTenant);

        setTenantMetrics(cleanRows);
      } catch (e) {
        setMetricsError(e.message || 'Error al cargar métricas agregadas desde D1.');
      } finally {
        setIsFetchingMetrics(false);
      }
    },
    [tenantId, role, authToken, handleUnauthorizedSession, isExplicitlyLoggedOut]
  );

  const fetchTelemetryDirectFromVault = useCallback(
    async (overrideTenant = null, overrideToken = null) => {
      if (isExplicitlyLoggedOut()) {
        setEvidences([]);
        setTenantMetrics([]);
        setBillingInfo(null);
        setForensicBatch(null);
        setInclusionStatusByEvidence({});
        return;
      }
      const targetTenant = normalizeTenantId(overrideTenant || tenantId);
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      if (!targetTenant) {
        setEvidences([]);
        setTenantMetrics([]);
        setBillingInfo(null);
        setForensicBatch(null);
        setInclusionStatusByEvidence({});
        return;
      }

      if (typeof window !== 'undefined') {
        window.postMessage(
          {
            source: 'SAARE_CONSOLE_WEB',
            type: 'SAARE_GET_EVIDENCE_TRACES',
            payload: { tenantId: targetTenant }
          },
          window.location.origin
        );
      }

      setIsFetchingVault(true);
      try {
        const traces = await apiService.getTelemetryTraces({
          tenant: targetTenant,
          user: userEmail,
          token: activeTok,
          role
        });

        const mapped = mapEvidences(traces, targetTenant);
        setEvidences(mapped);
        setSelectedEvidenceDetail((prev) => {
          if (!mapped.length) return null;
          if (!prev) return mapped[0];
          const prevId = prev.evidenceId || prev.id;
          return mapped.find((m) => (m.evidenceId || m.id) === prevId) || mapped[0];
        });
        triggerGovernance(`Bóveda D1 [${targetTenant}] sincronizada (${mapped.length} registros).`);

        await Promise.all([
          fetchTenantMetrics(targetTenant, activeTok, role),
          fetchBillingUsage(targetTenant, activeTok),
          fetchCustomRules(targetTenant, activeTok, { silentError: true })
        ]);
      } catch {
        setEvidences([]);
        setSelectedEvidenceDetail(null);
        triggerGovernance(`Bóveda D1 [${targetTenant}] sin registros o error de conexión.`);
      } finally {
        setIsFetchingVault(false);
      }
    },
    [
      tenantId,
      userEmail,
      authToken,
      role,
      mapEvidences,
      fetchTenantMetrics,
      fetchBillingUsage,
      fetchCustomRules,
      triggerGovernance,
      isExplicitlyLoggedOut
    ]
  );

  const handleRevokeSeat = useCallback(
    async ({ tenant, email }) => {
      const targetTenant = normalizeTenantId(tenant || tenantId);
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!targetTenant || !cleanEmail) {
        throw new Error('Indica un tenant válido y un correo de asiento a retirar.');
      }

      const result = await apiService.revokeExecutiveSeat(targetTenant, cleanEmail);
      const msg = result?.message || `Asiento retirado para ${cleanEmail} en [${targetTenant}].`;
      triggerGovernance(msg);
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'REVOKE_SEAT',
        status: 'VERIFIED',
        summary: msg
      });
      return result;
    },
    [tenantId, triggerGovernance, pushActivity]
  );

  const handleSealForensicBatch = useCallback(async () => {
    const cleanTenant = normalizeTenantId(tenantId);
    if (!cleanTenant) {
      triggerGovernance('Configura un Tenant ID antes de sellar un lote forense.');
      return;
    }

    if (!authToken || isExplicitlyLoggedOut()) {
      setAuthError('Introduce un Token Bearer o inicia sesión para sellar lotes forenses.');
      setAuthNotice('');
      setAuthTab('LOGIN');
      setShowAuthModal(true);
      return;
    }

    setIsSealingBatch(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/forensics/batch/seal'), {
        method: 'POST',
        headers: buildTenantHeaders({ tenant: cleanTenant, token: authToken }),
        body: JSON.stringify({
          tenantId: cleanTenant,
          enable2of3Custody: true,
          limit: 100
        })
      });

      if (res.status === 401) {
        handleUnauthorizedSession('sellado de lote forense');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }

      setForensicBatch(data);
      setInclusionStatusByEvidence({});
      const sealLabel =
        data.timestampSeal?.status ||
        (data.isQualifiedEidas ? 'eIDAS Cualificado' : data.assuranceLevel);
      triggerGovernance(`Lote ${data.batchId} sellado (${sealLabel}).`);
      pushActivity({
        module: 'EVIDENCE',
        action: 'SEAL_MERKLE_BATCH',
        status: 'VERIFIED',
        summary: `Lote ${data.batchId} sellado (${sealLabel}).`
      });
    } catch (err) {
      triggerGovernance(err?.message || 'Error al sellar el lote forense.');
    } finally {
      setIsSealingBatch(false);
    }
  }, [
    tenantId,
    authToken,
    handleUnauthorizedSession,
    triggerGovernance,
    pushActivity,
    isExplicitlyLoggedOut
  ]);

  const handleDownloadForensicBatchBundle = useCallback(() => {
    if (!forensicBatch) return;
    triggerBlobDownload(
      JSON.stringify(forensicBatch, null, 2),
      `lote-forense-merkle-${(forensicBatch.batchId || tenantId || 'batch').toLowerCase()}.json`,
      'application/json;charset=utf-8'
    );
    triggerGovernance(`Comprobante completo del lote ${forensicBatch.batchId} descargado.`);
  }, [forensicBatch, tenantId, triggerGovernance]);

  const handleDownloadTsaToken = useCallback(() => {
    const tsrBase64 = forensicBatch?.timestampSeal?.tsrBase64;
    if (!tsrBase64) return;
    triggerBase64Download(
      tsrBase64,
      `sello-rfc3161-${(forensicBatch.batchId || tenantId || 'tsa').toLowerCase()}.tsr`,
      'application/timestamp-reply'
    );
    triggerGovernance(`Archivo binario RFC 3161 (.tsr) descargado para ${forensicBatch.batchId}.`);
  }, [forensicBatch, tenantId, triggerGovernance]);

  const handleExportTenantSovereigntyCertificate = useCallback(async () => {
    const cleanTenant = normalizeTenantId(tenantId);
    if (!cleanTenant) {
      triggerGovernance('Configura un Tenant ID antes de exportar el Certificado de Soberanía D1.');
      return;
    }

    const issuedAt = new Date().toISOString();
    const inspections = mergedEvidences.length;
    const denied = mergedEvidences.filter((e) => e.decision === 'DENY').length;
    const allowed = inspections - denied;
    const blockRate = inspections > 0 ? ((denied / inspections) * 100).toFixed(1) : '0.0';
    const latestHash =
      forensicBatch?.merkleRoot || mergedEvidences[0]?.merkleRoot || 'SIN_TRAZAS_SELLADAS';

    const safeTenantId = escapeHtml(cleanTenant);
    const safeIssuedAt = escapeHtml(issuedAt);
    const safeCompany = escapeHtml(billingInfo?.companyName || cleanTenant);
    const safePlan = escapeHtml(
      billingInfo?.planId || readStorageItem('saare_plan_id') || 'SANDBOX_FREE'
    );
    const safeBatchId = escapeHtml(forensicBatch?.batchId || 'Sin lote sellado');
    const safeTsaStatus = escapeHtml(forensicBatch?.timestampSeal?.status || 'PENDING_BATCH_SEAL');
    const safeTsaRef = escapeHtml(forensicBatch?.timestampSeal?.tsaReference || 'N/A');
    const safeLatestHash = escapeHtml(latestHash);

    const canonicalPayload = {
      certificateType: 'SAARE_D1_SOVEREIGNTY_AND_INTEGRITY_ATTESTATION',
      protocol: 'SGP 1.0',
      issuedAtUtc: issuedAt,
      tenant: {
        tenantId: cleanTenant,
        companyName: billingInfo?.companyName || cleanTenant,
        planId: billingInfo?.planId || readStorageItem('saare_plan_id') || 'SANDBOX_FREE',
        operatorEmail: userEmail || 'N/A'
      },
      infrastructure: {
        apiEndpoint: getApiEndpoint('/health'),
        vaultScope: 'D1 / Edge State Store',
        tenantIsolation: 'STRICT_TENANT_ID_SCOPING'
      },
      cryptographicState: {
        latestMerkleOrTraceDigest: latestHash,
        latestBatchId: forensicBatch?.batchId || null,
        tsaStatus: forensicBatch?.timestampSeal?.status || 'PENDING_BATCH_SEAL',
        tsaReference: forensicBatch?.timestampSeal?.tsaReference || null,
        custody2of3: Boolean(forensicBatch?.custody2of3)
      },
      telemetrySummary: {
        totalInspections: inspections,
        allowedCount: allowed,
        deniedCount: denied,
        blockRatePercent: blockRate
      }
    };

    const canonicalJson = JSON.stringify(canonicalPayload, null, 2);
    const certificateSha256 = await computeSha256Hex(canonicalJson);
    const safeCertSha256 = escapeHtml(certificateSha256);

    const printableHtml = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Certificado de Anclaje y Soberanía D1 - ${safeTenantId}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: ${UI_THEME.textPrimary}; background: ${UI_THEME.softBg}; margin: 36px; line-height: 1.45; }
    .header { border-bottom: 2px solid ${UI_THEME.teal}; padding-bottom: 14px; margin-bottom: 20px; }
    h1 { font-size: 20px; margin: 0 0 6px 0; color: ${UI_THEME.textPrimary}; }
    .sub { font-size: 12px; color: ${UI_THEME.textSecondary}; }
    h2 { font-size: 13px; text-transform: uppercase; color: ${UI_THEME.textPrimary}; border-bottom: 1px solid ${UI_THEME.borderStrong}; padding-bottom: 4px; margin-top: 22px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; background: ${UI_THEME.cardBg}; }
    th, td { border: 1px solid ${UI_THEME.border}; padding: 8px; text-align: left; }
    th { background: ${UI_THEME.codeBg}; color: ${UI_THEME.textPrimary}; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; word-break: break-all; }
    .box { background: ${UI_THEME.cardBg}; border: 1px solid ${UI_THEME.border}; padding: 12px; border-radius: 8px; font-size: 12px; }
    .toolbar { margin-bottom: 16px; display: flex; justify-content: flex-end; }
    .btn-print { padding: 8px 14px; border: 1px solid ${UI_THEME.primaryBtnBg}; background: ${UI_THEME.primaryBtnBg}; color: ${UI_THEME.primaryBtnText}; border-radius: 6px; font-size: 12px; cursor: pointer; }
    .footer { margin-top: 28px; font-size: 11px; color: ${UI_THEME.textMuted}; border-top: 1px solid ${UI_THEME.border}; padding-top: 10px; }
    @media print { body { margin: 18px; background: ${UI_THEME.cardBg}; } .toolbar { display: none; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn-print" onclick="window.print()">Imprimir / Guardar PDF</button>
  </div>
  <div class="header">
    <h1>CERTIFICADO DE ANCLAJE TÉCNICO Y SOBERANÍA D1 (SGP 1.0)</h1>
    <div class="sub">Emitido por S.A.A.R.E. Control Plane · Fecha UTC: <strong>${safeIssuedAt}</strong></div>
  </div>

  <div class="box">
    <strong>Entidad / Tenant Auditado:</strong> ${safeCompany} (<code>${safeTenantId}</code>) &nbsp;|&nbsp;
    <strong>Plan:</strong> ${safePlan}
  </div>

  <h2>1. Acreditación de Infraestructura y Aislamiento Multitenant</h2>
  <p style="font-size:12px;">
    Este documento acredita los parámetros técnicos y el estado criptográfico registrados para el inquilino
    <strong>${safeTenantId}</strong>. Las consultas, métricas, reglas DLP y lotes forenses operan bajo aislamiento
    por <code>tenant_id</code>.
  </p>

  <h2>2. Sello de Metadatos Criptográficos e Integridad (SHA-256)</h2>
  <div class="box">
    <strong>SHA-256 DEL CERTIFICADO EMITIDO:</strong><br/>
    <span class="mono">${safeCertSha256}</span><br/><br/>
    <strong>ÚLTIMA RAÍZ MERKLE / HUELLA DE TRAZA (${safeTenantId}):</strong><br/>
    <span class="mono">${safeLatestHash}</span><br/><br/>
    <strong>LOTE FORENSE Y SELLADO RFC 3161:</strong>
    Lote: <code>${safeBatchId}</code> |
    Estado TSA: <code>${safeTsaStatus}</code> |
    Ref. TSA: <code>${safeTsaRef}</code>
  </div>

  <h2>3. Correspondencia Técnica Normativa y Alcance Probatorio</h2>
  <table>
    <thead>
      <tr><th>Marco</th><th>Requisito Técnico</th><th>Mecanismo Implementado en Tenant</th></tr>
    </thead>
    <tbody>
      <tr><td>EU AI Act (Art. 12 y 27)</td><td>Trazabilidad y evaluación de impacto (FRIA)</td><td>Registro encadenado por hash y módulo de auditoría FRIA en consola (${inspections} inspecciones).</td></tr>
      <tr><td>RGPD (Art. 5 y 25)</td><td>Minimización y privacidad desde el diseño</td><td>Sanitización ex-ante en RAM antes de persistencia (${denied} bloqueos DLP).</td></tr>
      <tr><td>DORA (UE 2022/2554)</td><td>Resiliencia operativa digital en TIC</td><td>Política Fail-Closed y aislamiento lógico por <code>tenant_id</code>.</td></tr>
      <tr><td>CCN-STIC 863 (ENS)</td><td>Guardrails, acceso, trazabilidad y gobernanza IA</td><td>Controles en runtime/D1 y soporte documental FRIA/SoA sujeto a revisión del consultor.</td></tr>
      <tr><td>Art. 326 LEC</td><td>Integridad y verificabilidad documental</td><td>Firma Ed25519, árbol de Merkle y sellado temporal RFC 3161 verificables por lote.</td></tr>
    </tbody>
  </table>

  <div class="footer">
    Diligencia técnica: La consistencia entre el SHA-256 de este documento, los registros en D1 y los comprobantes
    RFC 3161 del lote permite verificar la integridad frente a alteraciones posteriores. Este documento constituye
    soporte técnico de trazabilidad e integridad para auditoría y cumplimiento, sujeto a la verificación pericial y
    valoración jurídica aplicables en cada procedimiento.
  </div>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'noopener,noreferrer');
    if (printWin) {
      printWin.opener = null;
      printWin.document.open();
      printWin.document.write(printableHtml);
      printWin.document.close();
    } else {
      triggerBlobDownload(
        printableHtml,
        `certificado-soberania-d1-${cleanTenant.toLowerCase()}-${Date.now()}.html`,
        'text/html;charset=utf-8'
      );
    }

    triggerGovernance(
      `Certificado de Soberanía D1 emitido para [${cleanTenant}] (SHA-256: ${certificateSha256.slice(
        0,
        12
      )}...).`
    );
  }, [tenantId, mergedEvidences, forensicBatch, billingInfo, userEmail, triggerGovernance]);

  const handleVerifyEvidenceInclusion = useCallback(
    async (ev) => {
      if (!forensicBatch?.merkleRoot || !forensicBatch?.proofsByEvidenceId) {
        triggerGovernance('Primero sella un lote de Merkle para verificar pruebas de inclusión.');
        return;
      }

      const proofEntry =
        forensicBatch.proofsByEvidenceId[ev.id] ||
        forensicBatch.proofsByEvidenceId[ev.rawJson?.evidence_id] ||
        null;

      if (!proofEntry) {
        setInclusionStatusByEvidence((prev) => ({ ...prev, [ev.id]: 'NO_IN_BATCH' }));
        triggerGovernance(`La evidencia ${ev.id} no está incluida en el lote ${forensicBatch.batchId}.`);
        return;
      }

      try {
        const res = await fetch(getApiEndpoint('/api/v1/forensics/batch/verify'), {
          method: 'POST',
          headers: buildTenantHeaders({ tenant: tenantId, token: authToken }),
          body: JSON.stringify({
            leafHash: proofEntry.leafHash,
            proof: proofEntry.proof,
            merkleRoot: forensicBatch.merkleRoot
          })
        });

        const data = await res.json().catch(() => ({}));
        const valid = Boolean(res.ok && data?.verified);
        setInclusionStatusByEvidence((prev) => ({
          ...prev,
          [ev.id]: valid ? 'VERIFIED' : 'INVALID'
        }));
        triggerGovernance(
          valid
            ? `Inclusión Merkle verificada para ${ev.id}.`
            : `La prueba de inclusión de ${ev.id} no coincide con la raíz.`
        );
      } catch {
        triggerGovernance('Error al verificar la prueba de inclusión.');
      }
    },
    [forensicBatch, tenantId, authToken, triggerGovernance]
  );

  const handleTenantChange = useCallback(
    (rawTenant) => {
      const trimmed = String(rawTenant || '').trim();
      const newTenant = trimmed && isValidTenantId(trimmed) ? normalizeTenantId(trimmed) : '';

      if (newTenant) {
        loggedOutRef.current = false;
        writeStorageItem(LOGGED_OUT_FLAG_KEY, '');
        setAvailableTenants((prev) =>
          prev.some((t) => t.id === newTenant) ? prev : [{ id: newTenant, name: newTenant }, ...prev]
        );
      }

      selectTenant(newTenant);
      syncUrlTenantParam(newTenant);
      setTenantRulesEnabled(readStoredRulesEnabled(newTenant));
      setProtocolCommandsEnabled(readStoredProtocolCommands(newTenant));
      setTestResult(null);
      setProtocolOutput(null);
      setCustomRules([]);
      setRulesBackendSynced(false);
      setRulesLastSyncAt('');
      lastFetchedRulesTenantRef.current = '';
      setBillingInfo(null);
      setTenantMetrics([]);
      setForensicBatch(null);
      setInclusionStatusByEvidence({});
      setSelectedEvidenceDetail(null);

      if (newTenant) {
        writeStorageItem('saare_tenant_domain', newTenant);
        writeStorageItem('saare_tenant', newTenant);
        if (typeof apiService?.setSession === 'function') {
          apiService.setSession({ tenant: newTenant });
        }
        lastSyncedTenantRef.current = `${newTenant}:${authToken ? 'auth' : 'anon'}`;
        fetchTelemetryDirectFromVault(newTenant, authToken);
      } else {
        lastSyncedTenantRef.current = '';
        writeStorageItem('saare_tenant_domain', '');
        writeStorageItem('saare_tenant', '');
        if (typeof apiService?.setSession === 'function') {
          apiService.setSession({ tenant: '' });
        }
        setEvidences([]);
      }
    },
    [selectTenant, authToken, fetchTelemetryDirectFromVault]
  );

  useEffect(() => {
    const cleanTenant = isValidTenantId(tenantId) ? normalizeTenantId(tenantId) : '';
    if (isExplicitlyLoggedOut()) return;

    if (!cleanTenant) {
      lastSyncedTenantRef.current = '';
      return;
    }

    writeStorageItem('saare_tenant_domain', cleanTenant);
    writeStorageItem('saare_tenant', cleanTenant);
    syncUrlTenantParam(cleanTenant);
    setAvailableTenants((prev) =>
      prev.some((t) => t.id === cleanTenant) ? prev : [{ id: cleanTenant, name: cleanTenant }, ...prev]
    );

    const syncKey = `${cleanTenant}:${authToken ? 'auth' : 'anon'}`;
    if (lastSyncedTenantRef.current !== syncKey) {
      lastSyncedTenantRef.current = syncKey;
      setTenantRulesEnabled(readStoredRulesEnabled(cleanTenant));
      setProtocolCommandsEnabled(readStoredProtocolCommands(cleanTenant));
      setForensicBatch(null);
      setInclusionStatusByEvidence({});
      fetchTelemetryDirectFromVault(cleanTenant, authToken);
    }
  }, [tenantId, authToken, fetchTelemetryDirectFromVault, isExplicitlyLoggedOut]);

  const handleLogout = useCallback(() => {
    loggedOutRef.current = true;
    lastFetchedRulesTenantRef.current = '';
    lastSyncedTenantRef.current = '';

    writeStorageItem('saare_email_verified', '');
    if (typeof apiService?.clearSession === 'function') {
      apiService.clearSession();
    }
    if (typeof clearSession === 'function') {
      clearSession('Sesión cerrada. Consola restablecida.');
    } else {
      selectTenant('');
      setUserEmail('');
      setRole('READ_ONLY');
    }

    setAuthToken('');
    setEmailVerified(true);
    setAvailableTenants([]);
    setEvidences([]);
    setTenantMetrics([]);
    setBillingInfo(null);
    setForensicBatch(null);
    setInclusionStatusByEvidence({});
    setCustomRules([]);
    setRulesBackendSynced(false);
    setRulesLastSyncAt('');
    setTenantRulesEnabled(true);
    setProtocolCommandsEnabled({ ...DEFAULT_PROTOCOL_COMMANDS_STATE });
    setTestResult(null);
    setProtocolOutput(null);
    setSelectedEvidenceDetail(null);
    setSelectedEvidenceForPdf(null);
    setSecondaryMode('');
    setShowAuthModal(false);
    setShowOfficialReportModal(false);
    setShowSeatsModal(false);
    setShowExportModal(false);
    setShowFriaModal(false);
    setPendingDangerCommand(null);

    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname || '/');
    }
    if (routes?.OVERVIEW) {
      navigateTo(routes.OVERVIEW);
    }
    triggerGovernance('Sesión cerrada. Consola restablecida.');
  }, [clearSession, selectTenant, setUserEmail, setRole, routes, navigateTo, triggerGovernance]);

  useEffect(() => {
    if (checkoutStatus === 'success' && urlTenant && !isExplicitlyLoggedOut()) {
      writeStorageItem('saare_tenant_domain', urlTenant);
      writeStorageItem('saare_tenant', urlTenant);
      syncUrlTenantParam(urlTenant);
      selectTenant(urlTenant);
      triggerGovernance(`Suscripción activada para [${urlTenant}].`);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [checkoutStatus, urlTenant, selectTenant, triggerGovernance, isExplicitlyLoggedOut]);

  useEffect(() => {
    const updateClock = () => setTimeStr(new Date().toTimeString().split(' ')[0]);
    updateClock();
    const intervalClock = setInterval(updateClock, 1000);
    return () => clearInterval(intervalClock);
  }, []);

  useEffect(() => {
    if (isExplicitlyLoggedOut() || !tenantId) return;
    const isGovernanceRoute = activeRoute?.id === routes?.GOVERNANCE?.id;
    const fetchKey = `${normalizeTenantId(tenantId)}:${authToken ? 'auth' : 'anon'}`;
    if (isGovernanceRoute && lastFetchedRulesTenantRef.current !== fetchKey) {
      fetchCustomRules(tenantId, authToken, { silentError: false });
    }
  }, [
    activeRoute?.id,
    routes?.GOVERNANCE?.id,
    tenantId,
    authToken,
    fetchCustomRules,
    isExplicitlyLoggedOut
  ]);

  const executeLoginRequest = useCallback(
    async ({ cleanEmail, password, targetTenant, selectedRole, companyName = '' }) => {
      let data = {};
      if (typeof apiService?.login === 'function') {
        data = await apiService.login({
          email: cleanEmail,
          password,
          ...(targetTenant ? { tenantId: targetTenant, tenant: targetTenant } : {}),
          ...(selectedRole ? { role: selectedRole } : {})
        });
      } else {
        const res = await fetch(getApiEndpoint('/api/v1/auth/login'), {
          method: 'POST',
          headers: buildTenantHeaders({ tenant: targetTenant }),
          body: JSON.stringify({
            email: cleanEmail,
            password,
            ...(targetTenant ? { tenantId: targetTenant, tenant: targetTenant } : {}),
            ...(selectedRole ? { role: selectedRole } : {})
          })
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.message || data?.error || 'No se pudo completar el inicio de sesión.');
        }
      }

      const resolvedToken = extractAuthTokenFromResponse(data);
      if (!resolvedToken) {
        throw new Error(
          data?.message || data?.error || 'No se pudo completar el inicio de sesión.'
        );
      }

      const newTenant = resolveResponseTenantId(data, targetTenant, companyName);
      const newEmail = data.user?.email || data.email || cleanEmail;
      const newRole = data.user?.role || data.role || selectedRole || DEFAULT_PLG_ROLE;
      const verifiedFlag =
        typeof data.user?.isVerified === 'boolean'
          ? data.user.isVerified
          : typeof data.user?.is_verified === 'number'
            ? data.user.is_verified === 1
            : true;

      persistSessionData({
        token: resolvedToken,
        tenant: newTenant,
        email: newEmail,
        role: newRole,
        planId: data.user?.planId || data.planId,
        apiKey: data.user?.apiKey || data.apiKey,
        companyName: data.user?.companyName || companyName,
        isVerified: verifiedFlag
      });

      return { token: resolvedToken, tenant: newTenant };
    },
    [persistSessionData]
  );

  const requestSandboxProvision = useCallback(async (payload, candidateTenant) => {
    const endpoints = ['/api/v1/sandbox/provision', '/api/v1/auth/register'];
    for (let i = 0; i < endpoints.length; i += 1) {
      const res = await fetch(getApiEndpoint(endpoints[i]), {
        method: 'POST',
        headers: buildTenantHeaders({ tenant: candidateTenant }),
        body: JSON.stringify(payload)
      });
      if (res.status === 404 && i < endpoints.length - 1) {
        continue;
      }
      const data = await res.json().catch(() => ({}));
      return { res, data };
    }
    throw new Error('No se pudo contactar con el servicio de aprovisionamiento.');
  }, []);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError('');
    setAuthNotice('');

    try {
      if (authTab === 'TOKEN') {
        const cleanToken = String(authForm.token || '').replace(/^Bearer\s+/i, '').trim();
        const targetTenant = normalizeTenantId(authForm.tenantId || tenantId || '');

        if (!cleanToken) {
          throw new Error('Introduce un Token Bearer o API Key válido.');
        }
        if (!targetTenant || !isValidTenantId(targetTenant)) {
          throw new Error('Indica el Tenant ID de tu organización.');
        }

        const { cleanTenant } = persistSessionData({
          token: cleanToken,
          tenant: targetTenant,
          email: authForm.email || userEmail,
          role: authForm.role || (role && role !== 'READ_ONLY' ? role : DEFAULT_PLG_ROLE),
          isVerified: true
        });

        lastSyncedTenantRef.current = `${cleanTenant}:${cleanToken ? 'auth' : 'anon'}`;
        setShowAuthModal(false);
        setAuthForm((prev) => ({ ...prev, token: '', password: '' }));
        triggerGovernance(`Token cargado para [${cleanTenant}].`);
        await fetchTelemetryDirectFromVault(cleanTenant, cleanToken);
        return;
      }

      const cleanEmail = String(authForm.email || '').trim().toLowerCase();
      const typedTenant = normalizeTenantId(authForm.tenantId || '');

      if (authTab === 'LOGIN') {
        const targetTenant = typedTenant || normalizeTenantId(tenantId || '');
        const { token: sessionToken, tenant: sessionTenant } = await executeLoginRequest({
          cleanEmail,
          password: authForm.password,
          targetTenant,
          selectedRole: authForm.role || DEFAULT_PLG_ROLE
        });

        if (sessionTenant) {
          lastSyncedTenantRef.current = `${sessionTenant}:${sessionToken ? 'auth' : 'anon'}`;
        }
        setShowAuthModal(false);
        setAuthForm((prev) => ({ ...prev, password: '', token: '' }));
        triggerGovernance(`Sesión iniciada${sessionTenant ? ` en [${sessionTenant}]` : ''}.`);
        await fetchTelemetryDirectFromVault(sessionTenant, sessionToken);
        return;
      }

      const cleanCompany = String(authForm.companyName || '').trim();
      if (!cleanCompany || !isValidTenantId(cleanCompany)) {
        throw new Error('Indica el nombre de la empresa u organismo (mínimo 2 caracteres).');
      }

      const candidateSandboxTenant = typedTenant || normalizeTenantId(cleanCompany);
      const sandboxPayload = {
        email: cleanEmail,
        companyName: cleanCompany,
        name: cleanEmail.split('@')[0],
        password: authForm.password,
        ...(candidateSandboxTenant
          ? { tenantId: candidateSandboxTenant, tenant: candidateSandboxTenant }
          : {}),
        role: DEFAULT_PLG_ROLE
      };

      const { res, data } = await requestSandboxProvision(sandboxPayload, candidateSandboxTenant);
      const serverMsg = String(data?.message || data?.error || '').trim();

      if (
        res.status === 409 ||
        /ya existe|already exists|ya registrado|duplicate|en uso/i.test(serverMsg)
      ) {
        const existingTenant = resolveResponseTenantId(data, candidateSandboxTenant, cleanCompany);
        setAuthTab('LOGIN');
        setAuthForm((prev) => ({
          ...prev,
          email: cleanEmail,
          tenantId: existingTenant || prev.tenantId
        }));
        setAuthNotice(
          serverMsg
            ? `${serverMsg} Cambiado a Iniciar Sesión: introduce tu contraseña para entrar.`
            : 'Este correo o Tenant ya está registrado. Cambiado a Iniciar Sesión para acceder.'
        );
        return;
      }

      if (!res.ok) {
        throw new Error(
          serverMsg || `HTTP ${res.status} — No se pudo aprovisionar el entorno sandbox.`
        );
      }

      const provisionedTenant = resolveResponseTenantId(data, candidateSandboxTenant, cleanCompany);
      let resolvedToken = extractAuthTokenFromResponse(data);
      const verifiedFlag =
        typeof data.user?.isVerified === 'boolean'
          ? data.user.isVerified
          : typeof data.user?.is_verified === 'number'
            ? data.user.is_verified === 1
            : true;

      if (!resolvedToken) {
        const autoLogin = await executeLoginRequest({
          cleanEmail,
          password: authForm.password,
          targetTenant: provisionedTenant,
          selectedRole: DEFAULT_PLG_ROLE,
          companyName: cleanCompany
        });
        resolvedToken = autoLogin.token;
      } else {
        persistSessionData({
          token: resolvedToken,
          tenant: provisionedTenant,
          email: data.user?.email || data.email || cleanEmail,
          role: data.user?.role || data.role || DEFAULT_PLG_ROLE,
          planId: data.user?.planId || data.planId || 'SANDBOX_FREE',
          apiKey: data.user?.apiKey || data.apiKey || data.credentials?.licenseKey,
          companyName: data.user?.companyName || cleanCompany,
          isVerified: verifiedFlag
        });
      }

      if (provisionedTenant) {
        lastSyncedTenantRef.current = `${provisionedTenant}:${resolvedToken ? 'auth' : 'anon'}`;
      }
      setShowAuthModal(false);
      setAuthNotice('');
      setAuthForm((prev) => ({ ...prev, password: '', token: '' }));
      triggerGovernance(
        `Entorno Sandbox listo${
          provisionedTenant ? ` en [${provisionedTenant}]` : ''
        }. Ya puedes probar el Runtime.`
      );
      await fetchTelemetryDirectFromVault(provisionedTenant, resolvedToken);
    } catch (err) {
      setAuthError(err?.message || 'Error de autenticación.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleResendVerification = useCallback(async () => {
    const cleanEmail = String(userEmail || readStorageItem('saare_user_email') || '')
      .trim()
      .toLowerCase();
    if (!cleanEmail) {
      triggerGovernance('No hay correo de sesión asociado para reenviar la verificación.');
      return;
    }
    try {
      const res = await fetch(getApiEndpoint('/api/v1/auth/resend-verification'), {
        method: 'POST',
        headers: buildTenantHeaders({ tenant: tenantId, token: authToken }),
        body: JSON.stringify({
          email: cleanEmail,
          tenantId: normalizeTenantId(tenantId) || undefined
        })
      });
      triggerGovernance(
        res.ok
          ? `Enlace de verificación enviado a ${cleanEmail}.`
          : `Solicitud de verificación registrada para ${cleanEmail}.`
      );
    } catch {
      triggerGovernance(`Solicitud de verificación registrada para ${cleanEmail}.`);
    }
  }, [userEmail, tenantId, authToken, triggerGovernance]);

  const handleStartStripeUpgrade = async (targetPlan = 'PROFESSIONAL_649') => {
    setIsBillingLoading(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/billing/checkout'), {
        method: 'POST',
        headers: buildTenantHeaders({ tenant: tenantId, token: authToken }),
        body: JSON.stringify({
          email: userEmail || undefined,
          companyName: billingInfo?.companyName || tenantId || undefined,
          tenantId: normalizeTenantId(tenantId) || undefined,
          planId: targetPlan
        })
      });
      const data = await res.json();
      if (res.ok && data?.checkoutUrl) {
        if (isSafeRedirectUrl(data.checkoutUrl)) {
          window.location.href = data.checkoutUrl;
          return;
        }
        throw new Error('URL de checkout no segura');
      }
      triggerGovernance(data?.message || data?.error || 'No se pudo abrir Stripe Checkout.');
    } catch {
      triggerGovernance('Error de red conectando con Stripe Billing.');
    } finally {
      setIsBillingLoading(false);
    }
  };

  const handleOpenStripePortal = async () => {
    setIsBillingLoading(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/billing/portal'), {
        method: 'POST',
        headers: buildTenantHeaders({ tenant: tenantId, token: authToken })
      });
      const data = await res.json();
      if (res.ok && data?.url) {
        if (isSafeRedirectUrl(data.url)) {
          window.location.href = data.url;
          return;
        }
        throw new Error('URL de portal no segura');
      }
      triggerGovernance(data?.message || data?.error || 'No hay suscripción activa para gestionar.');
    } catch {
      triggerGovernance('Error abriendo el portal de facturación.');
    } finally {
      setIsBillingLoading(false);
    }
  };

  const handleDownloadL7Extension = () => {
    const a = document.createElement('a');
    a.href = '/deploy/saare_l7_proxy_extension.zip';
    a.download = `saare_l7_proxy_extension_${tenantId || 'cliente'}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    triggerGovernance(`Paquete Extensión L7 (.ZIP) descargado para [${tenantId || 'cliente'}].`);
  };

  const handleDownloadSidecarPackage = () => {
    const a = document.createElement('a');
    a.href = '/deploy/saare_native_sidecar.zip';
    a.download = `saare_native_sidecar_${tenantId || 'cliente'}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    triggerGovernance(`Paquete Sidecar L7 (.ZIP) descargado para [${tenantId || 'cliente'}].`);
  };

  const handleDownloadEnterpriseGpoReg = async () => {
    try {
      const query = tenantId ? `?tenant=${encodeURIComponent(tenantId)}` : '';
      const res = await fetch(getApiEndpoint(`/api/v1/deploy/gpo-policy${query}`), {
        headers: buildTenantHeaders({ tenant: tenantId, token: authToken, json: false })
      });
      if (res.ok) {
        const regText = await res.text();
        triggerBlobDownload(
          regText,
          `SAARE_L7_POLICY_${tenantId || 'cliente'}.reg`,
          'text/plain;charset=utf-8'
        );
        triggerGovernance(`Directiva GPO generada para [${tenantId || 'cliente'}].`);
        return;
      }
    } catch {
      // Continuar con plantilla local sin credenciales embebidas
    }

    const gateway = getApiEndpoint('/api/v1/chat/completions');
    const trustAnchor = SAARE_CONFIG?.TRUST_ANCHOR || '';
    const extensionId = String(SAARE_CONFIG?.EXTENSION_ID || '').trim();
    const safeTenant = tenantId || 'UNASSIGNED';

    const lines = [
      'Windows Registry Editor Version 5.00',
      '',
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${
        extensionId || 'SAARE_EXTENSION'
      }\\policy]`,
      `"TenantId"="${safeTenant}"`,
      '"LicenseKey"=""',
      `"ProxyGateway"="${gateway}"`,
      `"TrustAnchor"="${trustAnchor}"`,
      '"FailClosed"=dword:00000001',
      '"EnableExAnteEnforcement"=dword:00000001',
      '',
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge\\3rdparty\\extensions\\${
        extensionId || 'SAARE_EXTENSION'
      }\\policy]`,
      `"TenantId"="${safeTenant}"`,
      '"LicenseKey"=""',
      `"ProxyGateway"="${gateway}"`,
      `"TrustAnchor"="${trustAnchor}"`,
      '"FailClosed"=dword:00000001',
      '"EnableExAnteEnforcement"=dword:00000001'
    ];

    triggerBlobDownload(
      `${lines.join('\r\n')}\r\n`,
      `SAARE_L7_POLICY_${tenantId || 'cliente'}.reg`,
      'text/plain;charset=utf-8'
    );
    triggerGovernance(`Plantilla GPO (Chrome + Edge) generada para [${tenantId || 'cliente'}].`);
  };

  const handleDownloadK8sManifest = () => {
    const yamlContent =
      [
        'apiVersion: v1',
        'kind: ConfigMap',
        'metadata:',
        '  name: saare-ip-manifest',
        '  namespace: saare-system',
        'data:',
        `  TENANT_ID: "${tenantId || 'UNASSIGNED'}"`,
        `  GATEWAY_URL: "${getApiEndpoint('/api/v1/chat/completions')}"`
      ].join('\n') + '\n';

    triggerBlobDownload(
      yamlContent,
      `01-ip-manifest-${(tenantId || 'cliente').toLowerCase()}.yaml`,
      'text/yaml;charset=utf-8'
    );
    triggerGovernance('Manifiesto YAML K8s generado.');
  };

  const handleDownloadIso42001Dossier = useCallback(() => {
    const inspections = mergedEvidences.length;
    const denied = mergedEvidences.filter((e) => e.decision === 'DENY').length;
    const allowed = inspections - denied;
    const blockRate = inspections > 0 ? ((denied / inspections) * 100).toFixed(1) : '0.0';

    const dossier = {
      reportType: 'SAARE_ISO_42001_RGPD_COMPLIANCE_DOSSIER',
      generatedAt: new Date().toISOString(),
      tenantId: tenantId || 'UNASSIGNED',
      planId: billingInfo?.planId || readStorageItem('saare_plan_id') || 'SANDBOX_FREE',
      metrics: {
        totalInspections: inspections,
        allowedCount: allowed,
        deniedCount: denied,
        blockRatePercent: blockRate
      },
      latestForensicBatch: forensicBatch
        ? {
            batchId: forensicBatch.batchId,
            merkleRoot: forensicBatch.merkleRoot,
            leafCount: forensicBatch.leafCount,
            isQualifiedEidas: forensicBatch.isQualifiedEidas,
            assuranceLevel: forensicBatch.assuranceLevel,
            tsaStatus: forensicBatch.timestampSeal?.status || null,
            tsaReference: forensicBatch.timestampSeal?.tsaReference || null,
            hasTsrBase64: Boolean(forensicBatch.timestampSeal?.tsrBase64),
            custody2of3Enabled: Boolean(forensicBatch.custody2of3)
          }
        : null,
      rulesEnabled: tenantRulesEnabled,
      rulesBackendSynced,
      rulesLastSyncAt: rulesLastSyncAt || null,
      activeCustomRulesCount: customRules.length,
      customRules,
      protocolCommandsEnabled,
      iso42001BaselineControls: ISO_42001_PRESET_RULES.map((r) => r.id),
      recentEvidenceHashes: mergedEvidences.slice(0, 25).map((e) => ({
        id: e.id,
        timestamp: e.rawTimestamp,
        decision: e.decision,
        merkleRoot: e.merkleRoot || null
      }))
    };

    triggerBlobDownload(
      JSON.stringify(dossier, null, 2),
      `dossier-iso42001-${(tenantId || 'cliente').toLowerCase()}-${Date.now()}.json`,
      'application/json;charset=utf-8'
    );
    triggerGovernance(`Dossier ISO 42001 / RGPD descargado para [${tenantId || 'cliente'}].`);
  }, [
    mergedEvidences,
    tenantId,
    billingInfo,
    forensicBatch,
    tenantRulesEnabled,
    rulesBackendSynced,
    rulesLastSyncAt,
    customRules,
    protocolCommandsEnabled,
    triggerGovernance
  ]);

  const handleExportTracesJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      tenantId: tenantId || 'UNASSIGNED',
      totalRecords: mergedEvidences.length,
      traces: mergedEvidences.map((ev) => ({
        id: ev.id,
        timestamp: ev.rawTimestamp,
        decision: ev.decision,
        verdict: ev.verdict,
        category: ev.cat,
        promptSanitized: ev.prompt,
        merkleRoot: ev.merkleRoot,
        latencyMs: ev.latency
      }))
    };

    triggerBlobDownload(
      JSON.stringify(payload, null, 2),
      `trazas-l7-${(tenantId || 'cliente').toLowerCase()}-${Date.now()}.json`,
      'application/json;charset=utf-8'
    );
    triggerGovernance(
      `Exportadas ${mergedEvidences.length} trazas en JSON para [${tenantId || 'cliente'}].`
    );
  }, [tenantId, mergedEvidences, triggerGovernance]);

  const handleOpenPdfReport = useCallback((evidence) => {
    setSelectedEvidenceForPdf(evidence);
    setShowOfficialReportModal(true);
  }, []);

  const handleGenerateAuditToken = () => {
    const auditTokenPreview = `AUD-${(tenantId || 'TENANT').toUpperCase()}-${Date.now()
      .toString(36)
      .toUpperCase()}`;
    triggerBlobDownload(
      JSON.stringify(
        {
          issuedAt: new Date().toISOString(),
          tenantId: tenantId || 'UNASSIGNED',
          requestedBy: userEmail || 'anonymous',
          auditToken: auditTokenPreview,
          ttlMinutes: 60
        },
        null,
        2
      ),
      `audit-token-${(tenantId || 'cliente').toLowerCase()}.json`
    );
    triggerGovernance(`Token de auditoría generado (${auditTokenPreview}).`);
  };

  const handleDownloadTechnicalTeaser = () => {
    triggerBlobDownload(
      JSON.stringify(
        {
          product: 'S.A.A.R.E. Console GRC & Ex-Ante L7 Runtime',
          compliance: [
            'EU AI Act',
            'RGPD',
            'DORA',
            'NIS2',
            'ISO 27001',
            'ISO 42001',
            'ISO 27037',
            'Art. 326 LEC'
          ],
          generatedAt: new Date().toISOString()
        },
        null,
        2
      ),
      'saare-technical-teaser.json'
    );
    triggerGovernance('Teaser técnico descargado.');
  };

  const handleExportLecActa = useCallback(() => {
    triggerBlobDownload(
      JSON.stringify(
        {
          documentType: 'ACTA_EVIDENCIA_DIGITAL_ART_326_LEC_ISO_27037',
          generatedAt: new Date().toISOString(),
          tenantId: tenantId || 'UNASSIGNED',
          totalEvidences: mergedEvidences.length,
          chainSample: mergedEvidences.slice(0, 15).map((e) => ({
            id: e.id,
            timestamp: e.rawTimestamp,
            decision: e.decision,
            merkleRoot: e.merkleRoot || null
          }))
        },
        null,
        2
      ),
      `acta-lec-iso27037-${(tenantId || 'cliente').toLowerCase()}-${Date.now()}.json`
    );
    triggerGovernance('Acta probatoria Art. 326 LEC / ISO 27037 generada.');
  }, [tenantId, mergedEvidences, triggerGovernance]);

  const handleDownloadIso27037Manifest = useCallback(async () => {
    try {
      const res = await fetch(getApiEndpoint('/api/v1/forensics/manifest'), {
        headers: buildTenantHeaders({ tenant: tenantId, token: authToken, json: false })
      });
      if (res.status === 401) {
        handleUnauthorizedSession('manifiesto ISO/IEC 27037');
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const rawText = await res.text();
      const headerHash = res.headers.get('X-SAARE-Manifest-SHA256') || '';
      const localHash = await computeSha256Hex(rawText);

      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(
        rawText,
        `iso27037-attestation-manifest-${dateStamp}.json`,
        'application/json;charset=utf-8'
      );

      const matchNote = headerHash
        ? headerHash === localHash
          ? `SHA-256 verificado (${localHash.slice(0, 12)}...)`
          : `Aviso: hash cabecera distinto al local (${localHash.slice(0, 12)}...)`
        : `SHA-256: ${localHash.slice(0, 12)}...`;

      triggerGovernance(`Manifiesto ISO/IEC 27037 descargado · ${matchNote}`);
    } catch {
      triggerGovernance('No se pudo obtener el manifiesto ISO/IEC 27037 desde la API.');
    }
  }, [tenantId, authToken, handleUnauthorizedSession, triggerGovernance]);

  const handleUnifiedEvidenceExport = useCallback(
    async (format = exportFormat) => {
      switch (format) {
        case 'ISO_42001':
          handleDownloadIso42001Dossier();
          break;
        case 'ISO_27037':
          await handleDownloadIso27037Manifest();
          break;
        case 'TRACES_JSON':
          handleExportTracesJson();
          break;
        case 'SOVEREIGNTY_CERT':
          await handleExportTenantSovereigntyCertificate();
          break;
        case 'ACTA_LEC':
        default:
          handleExportLecActa();
          break;
      }
    },
    [
      exportFormat,
      handleDownloadIso42001Dossier,
      handleDownloadIso27037Manifest,
      handleExportTracesJson,
      handleExportTenantSovereigntyCertificate,
      handleExportLecActa
    ]
  );

  const runProtocolCommandNow = useCallback(
    async (cmd) => {
      if (!cmd?.prompt) return;

      const cleanRef = String(dossierRef || '').trim();
      const effectivePrompt = cleanRef
        ? `${cmd.prompt} [Expediente/Activo: ${cleanRef}]`
        : cmd.prompt;

      setRunningProtocolCode(cmd.code);
      const t0 = performance.now();

      try {
        const data = await apiService.interceptPrompt({
          prompt: effectivePrompt,
          commandCode: cmd.code,
          ...(cleanRef ? { dossierRef: cleanRef } : {}),
          user: userEmail,
          tenant: tenantId,
          token: authToken,
          role
        });
        const latencyMs = `${(performance.now() - t0).toFixed(2)} ms`;
        if (data?.httpStatus === 401 || data?.verdict === 'UNAUTHORIZED_401') {
          handleUnauthorizedSession(`comando ${cmd.code}`);
        }
        const isDeny =
          data?.decision === 'DENY' ||
          data?.verdict === 'FAIL_CLOSED_BLOCKED' ||
          data?.verdict === 'UNAUTHORIZED_401' ||
          data?.verdict === 'RECHAZADO';

        setProtocolOutput({
          code: cmd.code,
          label: cmd.label,
          dossierRef: cleanRef || 'N/A',
          decision: isDeny ? 'DENY' : 'ALLOW',
          verdict: data?.verdict || (isDeny ? 'RECHAZADO' : 'PERMITIDO'),
          evidenceId: data?.evidence_id || data?.trace_id || 'N/A',
          hash:
            data?.chainHash ||
            data?.enforcement?.ms3vIntegrityHash ||
            data?.proofBundle?.ms3vAudit?.hash ||
            'N/A',
          latency: latencyMs,
          content:
            data?.inference?.responseContent ||
            data?.sanitizedOutput ||
            data?.sanitizedPrompt ||
            data?.message ||
            data?.error ||
            ''
        });

        triggerGovernance(`Comando ${cmd.code} ejecutado (${isDeny ? 'DENY' : 'ALLOW'}).`);
        if (tenantId) {
          await fetchTelemetryDirectFromVault(tenantId, authToken);
        }
      } catch (err) {
        triggerGovernance(err?.message || `Error al ejecutar ${cmd.code}.`);
      } finally {
        setRunningProtocolCode('');
      }
    },
    [
      dossierRef,
      tenantId,
      authToken,
      userEmail,
      role,
      handleUnauthorizedSession,
      triggerGovernance,
      fetchTelemetryDirectFromVault
    ]
  );

  const handleExecuteProtocolCommand = useCallback(
    async (cmd) => {
      if (!cmd?.prompt) return;

      if (protocolCommandsEnabled[cmd.code] === false) {
        triggerGovernance(`El comando ${cmd.code} está desactivado en la consola.`);
        return;
      }

      if (cmd.danger) {
        setPendingDangerCommand(cmd);
        return;
      }

      await runProtocolCommandNow(cmd);
    },
    [protocolCommandsEnabled, triggerGovernance, runProtocolCommandNow]
  );

  const handleExecuteTestExAnte = async (customPrompt = null) => {
    const promptToRun = typeof customPrompt === 'string' ? customPrompt : testPrompt;
    if (!promptToRun.trim()) return;

    setIsEvaluating(true);
    const t0 = performance.now();

    try {
      const data = await apiService.interceptPrompt({
        prompt: promptToRun,
        user: userEmail,
        tenant: tenantId,
        token: authToken,
        role
      });
      const latencyMs = `${(performance.now() - t0).toFixed(2)} ms`;
      if (data?.httpStatus === 401 || data?.verdict === 'UNAUTHORIZED_401') {
        handleUnauthorizedSession('evaluación ex-ante');
      }
      const isDeny =
        data?.decision === 'DENY' ||
        data?.verdict === 'FAIL_CLOSED_BLOCKED' ||
        data?.verdict === 'UNAUTHORIZED_401' ||
        data?.verdict === 'RECHAZADO';

      const evalResult = {
        verdict:
          data?.verdict === 'UNAUTHORIZED_401'
            ? 'NO AUTORIZADO (HTTP 401)'
            : isDeny
              ? 'RECHAZADO / SANITIZADO EN RAM'
              : 'PERMITIDO CONFORME',
        decision: isDeny ? 'DENY' : 'ALLOW',
        sanitizedPrompt: isDeny
          ? '[PAYLOAD BLOQUEADO Y REDACTADO EN RAM]'
          : redactSensitiveText(
              data?.sanitizedPrompt || data?.enforcement?.executedCommand || promptToRun
            ),
        latency: latencyMs,
        seal: data?.enforcement?.ms3vIntegrityHash || data?.proofBundle?.ms3vAudit?.hash || ''
      };

      setTestResult(evalResult);
      triggerGovernance(`Prompt interceptado (${evalResult.decision}).`);
      await fetchTelemetryDirectFromVault(tenantId, authToken);
    } catch (err) {
      triggerGovernance(err?.message || 'Error al evaluar el prompt en el gateway L7.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const activeInspectedTrace = selectedEvidenceDetail || mergedEvidences[0] || null;

  const totalInspecciones = mergedEvidences.length;
  const totalDeny = mergedEvidences.filter((e) => e.decision === 'DENY').length;
  const tasaBloqueo =
    totalInspecciones > 0 ? ((totalDeny / totalInspecciones) * 100).toFixed(1) : '0.0';
  const resolvedApiKey = billingInfo?.credentials?.licenseKey || readStorageItem('saare_api_key') || '';
  const isUnconfiguredClient = !authToken && !tenantId;

  const detailPanel =
    activeRoute?.id === routes?.EVIDENCE?.id && activeInspectedTrace ? (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.75rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: '700',
              color: UI_THEME.textMuted,
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}
          >
            Ficha técnica de evidencia
          </span>
          <span className="saare-mono" style={{ fontSize: '0.68rem', color: UI_THEME.textSecondary }}>
            {tenantId || 'TENANT'}
          </span>
        </div>

        <div
          style={{
            background: UI_THEME.softBg,
            border: `1px solid ${UI_THEME.border}`,
            borderRadius: '10px',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}
        >
          <div>
            <strong style={{ color: UI_THEME.textSecondary }}>ID:</strong>{' '}
            <span className="saare-mono" style={{ color: UI_THEME.textPrimary, fontWeight: '700' }}>
              {activeInspectedTrace.evidenceId || activeInspectedTrace.id}
            </span>
          </div>
          <div>
            <strong style={{ color: UI_THEME.textSecondary }}>Tenant:</strong>{' '}
            <span className="saare-mono" style={{ color: UI_THEME.textPrimary }}>
              {activeInspectedTrace.tenant || tenantId || '—'}
            </span>
          </div>
          <div>
            <strong style={{ color: UI_THEME.textSecondary }}>Veredicto:</strong>{' '}
            <span className="saare-mono" style={{ color: UI_THEME.textPrimary }}>
              {activeInspectedTrace.verdict || activeInspectedTrace.decision}
            </span>
          </div>
          <div>
            <strong style={{ color: UI_THEME.textSecondary }}>Flujo / Ciclo:</strong>{' '}
            <span className="saare-mono" style={{ color: UI_THEME.textMuted, fontSize: '0.67rem' }}>
              {activeInspectedTrace.lifecycle || 'INBOUND_RAM -> POLICY_CHECK -> D1_CHAINED'}
            </span>
          </div>
          <div>
            <strong style={{ color: UI_THEME.textSecondary }}>Prompt:</strong>{' '}
            <span style={{ color: UI_THEME.textSecondary }}>
              {activeInspectedTrace.prompt || '(Sin instrucción)'}
            </span>
          </div>
          {activeInspectedTrace.responseOutput && (
            <div>
              <strong style={{ color: UI_THEME.textSecondary }}>Salida:</strong>{' '}
              <span style={{ color: UI_THEME.textSecondary }}>
                {activeInspectedTrace.responseOutput}
              </span>
            </div>
          )}
          <div style={{ wordBreak: 'break-all' }}>
            <strong style={{ color: UI_THEME.textSecondary }}>Hash:</strong>{' '}
            <span className="saare-mono" style={{ color: UI_THEME.textMuted, fontSize: '0.67rem' }}>
              {activeInspectedTrace.hash || activeInspectedTrace.merkleRoot || '—'}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <select
            aria-label="Tipo de acta o informe a exportar"
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value)}
            style={{
              padding: '7px 10px',
              borderRadius: '8px',
              border: `1px solid ${UI_THEME.borderStrong}`,
              background: UI_THEME.cardBg,
              color: UI_THEME.textPrimary,
              fontSize: '0.72rem',
              fontWeight: '600'
            }}
          >
            <option value="ACTA_LEC">Acta LEC / ISO 27037 (.json)</option>
            <option value="ISO_42001">Dossier ISO 42001 / RGPD (.json)</option>
            <option value="ISO_27037">Manifiesto ISO/IEC 27037 (.json)</option>
            <option value="TRACES_JSON">Trazas L7 (.json)</option>
            <option value="SOVEREIGNTY_CERT">Certificado Soberanía D1 (Imprimir/HTML)</option>
          </select>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => handleUnifiedEvidenceExport(exportFormat)}
              style={{
                flex: 1,
                padding: '7px 10px',
                borderRadius: '8px',
                border: `1px solid ${UI_THEME.primaryBtnBg}`,
                background: UI_THEME.primaryBtnBg,
                color: UI_THEME.primaryBtnText,
                fontSize: '0.71rem',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              Exportar acta/informe
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenPdfReport(activeInspectedTrace.rawJson || activeInspectedTrace)
              }
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: `1px solid ${UI_THEME.borderStrong}`,
                background: UI_THEME.secondaryBtnBg,
                color: UI_THEME.secondaryBtnText,
                fontSize: '0.71rem',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              Informe PDF
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const renderMainContent = () => {
    if (secondaryMode === 'SUBSIDIES') {
      return (
        <SubsidiesHub
          tenantId={tenantId}
          onBack={() => {
            setSecondaryMode('');
            if (routes?.GOVERNANCE) navigateTo(routes.GOVERNANCE);
          }}
        />
      );
    }

    if (secondaryMode === 'EXECUTIVE') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setSecondaryMode('');
                if (routes?.OVERVIEW) navigateTo(routes.OVERVIEW);
              }}
              style={{
                padding: '7px 13px',
                borderRadius: '8px',
                border: `1px solid ${UI_THEME.borderStrong}`,
                background: UI_THEME.secondaryBtnBg,
                color: UI_THEME.secondaryBtnText,
                fontSize: '0.74rem',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              Volver a Resumen general
            </button>
            <button
              type="button"
              onClick={() => setSecondaryMode('SUBSIDIES')}
              style={{
                padding: '7px 13px',
                borderRadius: '8px',
                border: `1px solid ${UI_THEME.primaryBtnBg}`,
                background: UI_THEME.primaryBtnBg,
                color: UI_THEME.primaryBtnText,
                fontSize: '0.74rem',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              Subvenciones
            </button>
          </div>
          <ExecutiveView
            tenantId={tenantId}
            userRole={role}
            evidences={mergedEvidences}
            onManageSeats={() => setShowSeatsModal(true)}
          />
        </div>
      );
    }

    const sharedActionProps = {
      tenantId,
      authToken,
      userEmail,
      role,
      timeStr,
      billingInfo,
      isBillingLoading,
      forensicBatch,
      isSealingBatch,
      inclusionStatusByEvidence,
      evidences: mergedEvidences,
      tenantMetrics,
      customRules,
      tenantRulesEnabled,
      rulesBackendSynced,
      rulesLastSyncAt,
      ruleForm,
      setRuleForm,
      isRulesLoading,
      activeTab,
      setActiveTab,
      testPrompt,
      setTestPrompt,
      testResult,
      isEvaluating,
      runningProtocolCode,
      protocolOutput,
      dossierRef,
      setDossierRef,
      protocolCommands: SAARE_PROTOCOL_COMMANDS,
      protocolCommandsEnabled,
      availableTenants,
      resolvedApiKey,
      totalInspecciones,
      totalDeny,
      tasaBloqueo,
      isFetchingVault,
      isFetchingMetrics,
      metricsError,
      onTenantChange: handleTenantChange,
      onLinkL7Node: handleLinkL7Node,
      onRevokeSeat: handleRevokeSeat,
      onOpenAuthModal: (tab = 'LOGIN') => {
        setAuthError('');
        setAuthNotice('');
        setAuthTab(tab);
        setAuthForm((prev) => ({
          ...prev,
          token: authToken || '',
          tenantId: tenantId || '',
          email: userEmail || '',
          role: role && role !== 'READ_ONLY' ? role : DEFAULT_PLG_ROLE
        }));
        setShowAuthModal(true);
      },
      onLogout: handleLogout,
      onSyncVault: fetchTelemetryDirectFromVault,
      onFetchMetrics: fetchTenantMetrics,
      onFetchRules: fetchCustomRules,
      onToggleTenantRules: handleToggleTenantRules,
      onApplyIso42001: handleApplyIso42001Governance,
      onSaveCustomRule: handleSaveCustomRule,
      onRemoveCustomRule: handleRemoveCustomRule,
      onToggleProtocolCommand: handleToggleProtocolCommand,
      onSetAllProtocolCommands: handleSetAllProtocolCommands,
      onExecuteProtocolCommand: handleExecuteProtocolCommand,
      onExecuteTestExAnte: handleExecuteTestExAnte,
      onSealForensicBatch: handleSealForensicBatch,
      onDownloadForensicBatchBundle: handleDownloadForensicBatchBundle,
      onDownloadTsaToken: handleDownloadTsaToken,
      onVerifyEvidenceInclusion: handleVerifyEvidenceInclusion,
      onOpenPdfReport: handleOpenPdfReport,
      onOpenSeatsModal: () => setShowSeatsModal(true),
      onOpenExportModal: () => setShowExportModal(true),
      onOpenFriaModal: () => setShowFriaModal(true),
      onOpenExecutiveView: () => setSecondaryMode('EXECUTIVE'),
      onOpenSubsidiesHub: () => setSecondaryMode('SUBSIDIES'),
      onStartStripeUpgrade: handleStartStripeUpgrade,
      onOpenStripePortal: handleOpenStripePortal,
      onExportSovereigntyCert: handleExportTenantSovereigntyCertificate,
      onDownloadL7Extension: handleDownloadL7Extension,
      onDownloadSidecarPackage: handleDownloadSidecarPackage,
      onDownloadGpoReg: handleDownloadEnterpriseGpoReg,
      onDownloadK8sManifest: handleDownloadK8sManifest,
      onDownloadIso42001Dossier: handleDownloadIso42001Dossier,
      onDownloadIso27037Manifest: handleDownloadIso27037Manifest,
      onExportTracesJson: handleExportTracesJson,
      onGenerateAuditToken: handleGenerateAuditToken,
      onDownloadTechnicalTeaser: handleDownloadTechnicalTeaser,
      onExportLecActa: handleExportLecActa,
      onUnifiedEvidenceExport: handleUnifiedEvidenceExport,
      onTriggerGovernance: triggerGovernance,
      ConsultantPortfolioSlot: (
        <ConsultantPortfolioAndGRC
          activeTenantId={tenantId || ''}
          availableTenants={availableTenants}
          evidences={mergedEvidences}
          forensicBatch={forensicBatch}
          inclusionStatusByEvidence={inclusionStatusByEvidence}
          billingInfo={billingInfo}
          tenantMetrics={tenantMetrics}
          customRules={customRules}
          onSelectTenant={handleTenantChange}
          onSealBatch={handleSealForensicBatch}
          onDownloadTsa={handleDownloadTsaToken}
          onExportSoa={handleDownloadIso42001Dossier}
          onExportGrantDossier={() => setSecondaryMode('SUBSIDIES')}
        />
      ),
      SoaCompilerSlot: (
        <SoaIso42001CompilerButton
          apiBaseUrl={getApiEndpoint('')}
          tenantId={tenantId}
          authToken={authToken}
          userEmail={userEmail}
          onCompiled={(hash) =>
            triggerGovernance(
              `SoA ISO 42001 compilada (${hash.slice(0, 12)}...) para [${tenantId || 'TENANT'}].`
            )
          }
        />
      )
    };

    switch (activeRoute?.id) {
      case routes?.RUNTIME?.id:
        return <RuntimeView {...sharedActionProps} />;
      case routes?.EVIDENCE?.id:
        return (
          <EvidenceView
            {...sharedActionProps}
            onSelectEvidence={(ev) => setSelectedEvidenceDetail(ev || null)}
          />
        );
      case routes?.GOVERNANCE?.id:
        return <GovernanceView {...sharedActionProps} />;
      case routes?.ADMINISTRATION?.id:
        return <AdministrationView {...sharedActionProps} />;
      case routes?.OVERVIEW?.id:
      default:
        return <OverviewView {...sharedActionProps} />;
    }
  };

  return (
    <>
      {governanceStatus && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            background: UI_THEME.primaryBtnBg,
            color: UI_THEME.primaryBtnText,
            border: `1px solid ${UI_THEME.borderStrong}`,
            padding: '11px 16px',
            borderRadius: '10px',
            zIndex: 10000,
            fontWeight: '600',
            fontSize: '0.78rem',
            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.14)',
            maxWidth: '460px'
          }}
        >
          {governanceStatus}
        </div>
      )}

      <ConsoleShell
        detailPanel={detailPanel}
        availableTenants={availableTenants.map((t) => t.id)}
        onLinkNode={tenantId ? () => handleLinkL7Node() : undefined}
        onLogout={authToken || tenantId ? handleLogout : undefined}
      >
        {!isUnconfiguredClient && !emailVerified && userEmail && (
          <div
            style={{
              marginBottom: '14px',
              padding: '11px 16px',
              background: UI_THEME.tealSoftBg,
              border: `1px solid ${UI_THEME.tealBorder}`,
              borderRadius: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '0.75rem',
              color: UI_THEME.teal
            }}
          >
            <span>
              Tu entorno Sandbox está activo. Confirma el enlace enviado a <strong>{userEmail}</strong>{' '}
              cuando lo desees para completar la verificación del correo.
            </span>
            <button
              type="button"
              onClick={handleResendVerification}
              style={{
                padding: '6px 11px',
                borderRadius: '7px',
                border: `1px solid ${UI_THEME.teal}`,
                background: UI_THEME.cardBg,
                color: UI_THEME.teal,
                fontWeight: '700',
                fontSize: '0.72rem',
                cursor: 'pointer'
              }}
            >
              Reenviar enlace
            </button>
          </div>
        )}

        {isUnconfiguredClient && (
          <div
            style={{
              marginBottom: '16px',
              padding: '14px 18px',
              background: UI_THEME.cardBg,
              border: `1px solid ${UI_THEME.border}`,
              borderRadius: '12px',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: '700', color: UI_THEME.textPrimary, fontSize: '0.88rem' }}>
                  Entorno multitenant pendiente de sesión
                </span>
                <StatusPill tone="teal" mono size="xs" style={{ fontWeight: '700' }}>
                  SANDBOX GRATUITO
                </StatusPill>
              </div>
              <div style={{ color: UI_THEME.textSecondary, fontSize: '0.76rem' }}>
                Crea tu entorno Sandbox aislado en segundos o inicia sesión para operar sobre tu bóveda
                D1.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setAuthNotice('');
                  setAuthTab('SANDBOX');
                  setShowAuthModal(true);
                }}
                style={{
                  padding: '8px 14px',
                  background: UI_THEME.primaryBtnBg,
                  color: UI_THEME.primaryBtnText,
                  border: `1px solid ${UI_THEME.primaryBtnBg}`,
                  borderRadius: '8px',
                  fontWeight: '600',
                  fontSize: '0.75rem',
                  cursor: 'pointer'
                }}
              >
                Crear entorno gratis
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setAuthNotice('');
                  setAuthTab('LOGIN');
                  setShowAuthModal(true);
                }}
                style={{
                  padding: '8px 14px',
                  background: UI_THEME.secondaryBtnBg,
                  color: UI_THEME.secondaryBtnText,
                  border: `1px solid ${UI_THEME.borderStrong}`,
                  borderRadius: '8px',
                  fontWeight: '600',
                  fontSize: '0.75rem',
                  cursor: 'pointer'
                }}
              >
                Iniciar sesión
              </button>
            </div>
          </div>
        )}

        {!isUnconfiguredClient && tenantId && totalInspecciones === 0 && !isFetchingVault && (
          <div
            style={{
              marginBottom: '16px',
              padding: '13px 16px',
              background: UI_THEME.softBg,
              border: `1px solid ${UI_THEME.borderStrong}`,
              borderRadius: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '0.76rem'
            }}
          >
            <div>
              <strong style={{ color: UI_THEME.textPrimary }}>
                Tenant [{tenantId}] listo para su primera inspección Ex-Ante
              </strong>
              <span style={{ color: UI_THEME.textSecondary, marginLeft: '8px' }}>
                Ejecuta una prueba de ejemplo para registrar tu primera evidencia en D1.
              </span>
            </div>
            <button
              type="button"
              disabled={isEvaluating}
              onClick={async () => {
                if (routes?.RUNTIME) navigateTo(routes.RUNTIME);
                const sample = 'Verifica política DLP sobre correo prueba@empresa.es y DNI 12345678Z';
                setTestPrompt(sample);
                await handleExecuteTestExAnte(sample);
              }}
              style={{
                padding: '7px 13px',
                borderRadius: '8px',
                border: `1px solid ${UI_THEME.primaryBtnBg}`,
                background: UI_THEME.primaryBtnBg,
                color: UI_THEME.primaryBtnText,
                fontWeight: '600',
                fontSize: '0.73rem',
                cursor: 'pointer'
              }}
            >
              {isEvaluating ? 'Probando...' : 'Probar ahora en Runtime'}
            </button>
          </div>
        )}

        {renderMainContent()}
      </ConsoleShell>

      {pendingDangerCommand && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: UI_THEME.overlayBg,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10001,
            padding: '16px'
          }}
        >
          <div
            style={{
              background: UI_THEME.cardBg,
              border: `1px solid ${UI_THEME.border}`,
              borderRadius: '12px',
              maxWidth: '440px',
              width: '100%',
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              boxShadow: '0 16px 32px rgba(15, 23, 42, 0.16)'
            }}
          >
            <strong style={{ color: UI_THEME.textPrimary, fontSize: '0.95rem' }}>
              Confirmar ejecución de {pendingDangerCommand.code}
            </strong>
            <p
              style={{
                margin: 0,
                color: UI_THEME.textSecondary,
                fontSize: '0.78rem',
                lineHeight: 1.45
              }}
            >
              Vas a ejecutar <strong>{pendingDangerCommand.label}</strong> sobre el tenant{' '}
              <strong className="saare-mono">{tenantId || 'SIN_TENANT'}</strong>. Esta acción quedará
              registrada en la actividad de sesión.
            </p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setPendingDangerCommand(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: `1px solid ${UI_THEME.borderStrong}`,
                  background: UI_THEME.secondaryBtnBg,
                  color: UI_THEME.secondaryBtnText,
                  fontSize: '0.75rem',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cmdToRun = pendingDangerCommand;
                  setPendingDangerCommand(null);
                  await runProtocolCommandNow(cmdToRun);
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: `1px solid ${UI_THEME.primaryBtnBg}`,
                  background: UI_THEME.primaryBtnBg,
                  color: UI_THEME.primaryBtnText,
                  fontSize: '0.75rem',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                Confirmar ejecución
              </button>
            </div>
          </div>
        </div>
      )}

      {showAuthModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: UI_THEME.overlayBg,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px'
          }}
        >
          <div
            style={{
              background: UI_THEME.cardBg,
              border: `1px solid ${UI_THEME.border}`,
              borderRadius: '12px',
              maxWidth: '450px',
              width: '100%',
              padding: '22px',
              boxShadow: '0 16px 32px rgba(15, 23, 42, 0.16)'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '14px'
              }}
            >
              <h3
                style={{
                  margin: 0,
                  color: UI_THEME.textPrimary,
                  fontSize: '1rem',
                  fontWeight: '700'
                }}
              >
                {authTab === 'SANDBOX'
                  ? 'Crear Entorno Sandbox — S.A.A.R.E.'
                  : authTab === 'LOGIN'
                    ? 'Iniciar Sesión — S.A.A.R.E.'
                    : 'Cargar Token — S.A.A.R.E.'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: UI_THEME.textMuted,
                  fontSize: '1.15rem',
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                gap: '6px',
                marginBottom: '16px',
                padding: '4px',
                background: UI_THEME.softBg,
                border: `1px solid ${UI_THEME.border}`,
                borderRadius: '10px'
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setAuthTab('SANDBOX');
                  setAuthError('');
                  setAuthNotice('');
                }}
                style={{
                  flex: 1,
                  padding: '7px',
                  borderRadius: '7px',
                  border: 'none',
                  background: authTab === 'SANDBOX' ? UI_THEME.primaryBtnBg : 'transparent',
                  color: authTab === 'SANDBOX' ? UI_THEME.primaryBtnText : UI_THEME.textSecondary,
                  fontWeight: '600',
                  fontSize: '0.72rem',
                  cursor: 'pointer'
                }}
              >
                Alta Sandbox
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('LOGIN');
                  setAuthError('');
                  setAuthNotice('');
                }}
                style={{
                  flex: 1,
                  padding: '7px',
                  borderRadius: '7px',
                  border: 'none',
                  background: authTab === 'LOGIN' ? UI_THEME.primaryBtnBg : 'transparent',
                  color: authTab === 'LOGIN' ? UI_THEME.primaryBtnText : UI_THEME.textSecondary,
                  fontWeight: '600',
                  fontSize: '0.72rem',
                  cursor: 'pointer'
                }}
              >
                Iniciar Sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('TOKEN');
                  setAuthError('');
                  setAuthNotice('');
                }}
                style={{
                  flex: 1,
                  padding: '7px',
                  borderRadius: '7px',
                  border: 'none',
                  background: authTab === 'TOKEN' ? UI_THEME.primaryBtnBg : 'transparent',
                  color: authTab === 'TOKEN' ? UI_THEME.primaryBtnText : UI_THEME.textSecondary,
                  fontWeight: '600',
                  fontSize: '0.72rem',
                  cursor: 'pointer'
                }}
              >
                Token
              </button>
            </div>

            <form
              onSubmit={handleAuthSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              {authTab === 'SANDBOX' && (
                <>
                  <input
                    type="email"
                    required
                    placeholder="Correo corporativo"
                    value={authForm.email}
                    onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Contraseña (mínimo 6 caracteres)"
                    value={authForm.password}
                    onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Nombre de la empresa u organismo"
                    value={authForm.companyName}
                    onChange={(e) => setAuthForm({ ...authForm, companyName: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                </>
              )}

              {authTab === 'LOGIN' && (
                <>
                  <input
                    type="email"
                    required
                    placeholder="Correo corporativo"
                    value={authForm.email}
                    onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Contraseña"
                    value={authForm.password}
                    onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                  <input
                    type="text"
                    placeholder="Tenant ID (opcional)"
                    value={authForm.tenantId}
                    onChange={(e) => setAuthForm({ ...authForm, tenantId: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                </>
              )}

              {authTab === 'TOKEN' && (
                <>
                  <textarea
                    rows={3}
                    required
                    placeholder="Pega aquí tu Token Bearer o API Key..."
                    value={authForm.token}
                    onChange={(e) => setAuthForm({ ...authForm, token: e.target.value })}
                    style={{
                      padding: '10px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontFamily: 'monospace',
                      fontSize: '0.78rem',
                      resize: 'vertical'
                    }}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Tenant ID de tu organización"
                    value={authForm.tenantId}
                    onChange={(e) => setAuthForm({ ...authForm, tenantId: e.target.value })}
                    style={{
                      padding: '9px 12px',
                      background: UI_THEME.softBg,
                      border: `1px solid ${UI_THEME.borderStrong}`,
                      color: UI_THEME.textPrimary,
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  />
                </>
              )}

              {authNotice && (
                <div
                  style={{
                    padding: '9px 12px',
                    background: UI_THEME.tealSoftBg,
                    border: `1px solid ${UI_THEME.tealBorder}`,
                    borderRadius: '8px',
                    color: UI_THEME.teal,
                    fontSize: '0.76rem',
                    fontWeight: '600'
                  }}
                >
                  {authNotice}
                </div>
              )}

              {authError && (
                <div
                  style={{
                    padding: '9px 12px',
                    background: UI_THEME.redSoftBg,
                    border: `1px solid ${UI_THEME.redBorder}`,
                    borderRadius: '8px',
                    color: UI_THEME.red,
                    fontSize: '0.76rem',
                    fontWeight: '600'
                  }}
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                style={{
                  padding: '10px',
                  background: UI_THEME.primaryBtnBg,
                  color: UI_THEME.primaryBtnText,
                  border: `1px solid ${UI_THEME.primaryBtnBg}`,
                  borderRadius: '8px',
                  fontWeight: '600',
                  fontSize: '0.8rem',
                  cursor: 'pointer'
                }}
              >
                {authSubmitting
                  ? 'Procesando...'
                  : authTab === 'SANDBOX'
                    ? 'Crear entorno sandbox'
                    : authTab === 'LOGIN'
                      ? 'Entrar a la consola'
                      : 'Guardar y aplicar token'}
              </button>
            </form>
          </div>
        </div>
      )}

      {showOfficialReportModal && selectedEvidenceForPdf && (
        <OfficialReportModal
          evidence={selectedEvidenceForPdf}
          tenantId={tenantId}
          userEmail={userEmail}
          onClose={() => {
            setShowOfficialReportModal(false);
            setSelectedEvidenceForPdf(null);
          }}
        />
      )}

      {showSeatsModal && (
        <SeatsManagementModal tenantId={tenantId} onClose={() => setShowSeatsModal(false)} />
      )}

      {showExportModal && (
        <ReportExportModal
          tenantId={tenantId}
          evidences={mergedEvidences}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showFriaModal && (
        <FriaWizardModal tenantId={tenantId} onClose={() => setShowFriaModal(false)} />
      )}
    </>
  );
}

export default function App() {
  return (
    <ConsoleProvider>
      <SaareConsoleInner />
    </ConsoleProvider>
  );
}