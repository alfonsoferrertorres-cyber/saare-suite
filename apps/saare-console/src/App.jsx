// saare-console/src/App.jsx — Orquestador de consola multitenant y flujo GRC/Cumplimiento S.A.A.R.E.
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ConsoleProvider, useConsole } from './context/ConsoleContext';
import ConsoleShell from './layouts/ConsoleShell';
import OverviewView from './features/overview/OverviewView';
import RuntimeView from './features/runtime/RuntimeView';
import EvidenceView from './features/evidence/EvidenceView';
import GovernanceView from './features/governance/GovernanceView';
import AdministrationView from './features/administration/AdministrationView';
import OfficialReportModal from './components/OfficialReportModal';
import { SubsidiesHub } from './components/SubsidiesHub';
import { ExecutiveView } from './components/ExecutiveView';
import SeatsManagementModal from './components/SeatsManagementModal';
import ReportExportModal from './components/ReportExportModal';
import FriaWizardModal from './components/FriaReportModal';
import SoaIso42001CompilerButton from './components/SoaIso42001CompilerButton';
import { SAARE_CONFIG } from './config/saareState';
import apiService, { sanitizeTenantCode, isValidTenantCode } from './services/apiService';

const CR_PALETTE = {
  cr4043: '#B5B7B9',
  cr4043Soft: '#4A5258',
  cr4001: '#F6F6F5',
  cr4012: '#E4E2DC',
  cr4206Slate: '#4A5258',
  cr4206Charcoal: '#1A1D20',
  surfaceDark: '#E4E2DC',
  surfaceCard: '#F6F6F5',
  surfaceInput: '#FFFFFF',
  borderNeutral: '#B5B7B9',
  borderSubtle: '#C8CCD1',
  textPrimary: '#1A1D20',
  textSecondary: '#4A5258'
};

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

const SESSION_STORAGE_KEYS = [
  'saare_token',
  'saare_auth_token',
  'saare_api_key',
  'saare_plan_id',
  'saare_tenant_domain',
  'saare_tenant',
  'saare_user_email',
  'saare_user_role',
  'saare_session',
  'saare_session_user',
  'saare_consent_accepted',
  'SAARE_ROUTE_MODE'
];

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

const escapeHtml = (value = '') =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const toSafeDisplayText = (value, fallback = '') => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    if (typeof value.name === 'string' && value.name.trim()) return value.name;
    if (typeof value.label === 'string' && value.label.trim()) return value.label;
    if (typeof value.title === 'string' && value.title.trim()) return value.title;
    if (typeof value.id === 'string' && value.id.trim()) return value.id;
    try {
      return JSON.stringify(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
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
    const cleanVal = String(value || '').trim();
    if (cleanVal) {
      window.localStorage?.setItem(key, cleanVal);
      window.sessionStorage?.setItem(key, cleanVal);
    } else {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    }
  } catch {
    // Ignorar restricciones de almacenamiento
  }
};

const clearAllSessionStorageKeys = () => {
  if (typeof window === 'undefined') return;
  SESSION_STORAGE_KEYS.forEach((key) => {
    try {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    } catch {
      // Ignorar restricciones de almacenamiento
    }
  });
};

const clearUrlQueryParams = () => {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    window.history.replaceState({}, document.title, window.location.pathname || '/');
  } catch {
    // Ignorar si no es posible mutar el historial
  }
};

const getRulesEnabledStorageKey = (tenant = '') => {
  const clean = isValidTenantCode(tenant) ? sanitizeTenantCode(tenant) : '';
  return `saare_rules_enabled_${clean || 'unassigned'}`;
};

const readStoredRulesEnabled = (tenant = '') => {
  if (!isValidTenantCode(tenant)) return true;
  const raw = readStorageItem(getRulesEnabledStorageKey(tenant));
  if (!raw) return true;
  return raw !== 'false';
};

const getProtocolCommandsStorageKey = (tenant = '') => {
  const clean = isValidTenantCode(tenant) ? sanitizeTenantCode(tenant) : '';
  return `saare_protocol_cmds_${clean || 'unassigned'}`;
};

const readStoredProtocolCommands = (tenant = '') => {
  if (!isValidTenantCode(tenant)) {
    return { ...DEFAULT_PROTOCOL_COMMANDS_STATE };
  }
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

const isSafeRedirectUrl = (url = '') => {
  try {
    const parsed = new URL(String(url || '').trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const redactSensitiveText = (value = '') => {
  return String(value || '')
    .replace(/\b\d{8}[- ]?[A-Za-z]\b/g, '[DNI_REDACTED]')
    .replace(/\b[XYZ]\d{7}[- ]?[A-Za-z]\b/gi, '[NIE_REDACTED]')
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, '[IBAN_REDACTED]')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL_REDACTED]');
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
  const data = new TextEncoder().encode(String(text || ''));
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

class ConsoleErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: toSafeDisplayText(error?.message || error, 'Error de renderizado en consola')
    };
  }

  componentDidCatch(error, info) {
    console.error('S.A.A.R.E. Console ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#1A1D20] text-[#F6F6F5] p-6 flex items-center justify-center">
          <div className="max-w-lg w-full rounded-lg border border-[#4A5258] bg-[#24292E] p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-amber-300">
              Recuperación de vista en Consola S.A.A.R.E.
            </h2>
            <p className="text-xs text-slate-200 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (typeof this.props.onReset === 'function') {
                  this.props.onReset();
                }
              }}
              className="rounded bg-[#F6F6F5] px-3 py-1.5 text-xs font-semibold text-[#1A1D20]"
            >
              Reintentar vista
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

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
    clearSession,
    pushActivity
  } = useConsole();

  const queryParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const urlTenant =
    queryParams.get('tenant') && isValidTenantCode(queryParams.get('tenant'))
      ? sanitizeTenantCode(queryParams.get('tenant'))
      : null;
  const urlRole = queryParams.get('role') ? toSafeDisplayText(queryParams.get('role')).trim() : null;
  const checkoutStatus = queryParams.get('checkout');

  const [authToken, setAuthToken] = useState(() => {
    if (readStorageItem(LOGGED_OUT_FLAG_KEY) === '1') return '';
    return readStorageItem('saare_token') || readStorageItem('saare_auth_token') || '';
  });

  const [availableTenants, setAvailableTenants] = useState([]);

  const [secondaryMode, setSecondaryMode] = useState('');
  const [activeTab, setActiveTab] = useState('GLOBAL');
  const [governanceStatus, setGovernanceStatus] = useState('');
  const [timeStr, setTimeStr] = useState('');
  const [isFetchingVault, setIsFetchingVault] = useState(false);
  const [isFetchingMetrics, setIsFetchingMetrics] = useState(false);
  const [metricsError, setMetricsError] = useState('');
  const [soaCompiledHash, setSoaCompiledHash] = useState('');

  const [billingInfo, setBillingInfo] = useState(null);
  const [isBillingLoading, setIsBillingLoading] = useState(false);

  const [forensicBatch, setForensicBatch] = useState(null);
  const [isSealingBatch, setIsSealingBatch] = useState(false);
  const [inclusionStatusByEvidence, setInclusionStatusByEvidence] = useState({});

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authTab, setAuthTab] = useState('TOKEN');
  const [authForm, setAuthForm] = useState({
    email: '',
    companyName: '',
    name: '',
    password: '',
    token: '',
    tenantId: ''
  });
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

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
    const rawCandidate =
      urlTenant ||
      tenantId ||
      readStorageItem('saare_tenant_domain') ||
      readStorageItem('saare_tenant') ||
      '';
    const candidate = isValidTenantCode(rawCandidate) ? sanitizeTenantCode(rawCandidate) : '';
    return readStoredProtocolCommands(candidate);
  });

  const [customRules, setCustomRules] = useState([]);
  const [tenantRulesEnabled, setTenantRulesEnabled] = useState(() => {
    const rawCandidate =
      urlTenant ||
      tenantId ||
      readStorageItem('saare_tenant_domain') ||
      readStorageItem('saare_tenant') ||
      '';
    const candidate = isValidTenantCode(rawCandidate) ? sanitizeTenantCode(rawCandidate) : '';
    return readStoredRulesEnabled(candidate);
  });
  const [ruleForm, setRuleForm] = useState({ name: '', pattern: '' });
  const [isRulesLoading, setIsRulesLoading] = useState(false);

  const [evidences, setEvidences] = useState([]);
  const [tenantMetrics, setTenantMetrics] = useState([]);

  const toastTimerRef = useRef(null);
  const vaultSyncSeqRef = useRef(0);
  const loggedOutRef = useRef(readStorageItem(LOGGED_OUT_FLAG_KEY) === '1');

  const isExplicitlyLoggedOut = useCallback(() => {
    if (loggedOutRef.current) return true;
    return readStorageItem(LOGGED_OUT_FLAG_KEY) === '1';
  }, []);

  const legalGovernanceContext = useMemo(() => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    return {
      tenantId: cleanTenant || null,
      aiIsResponsibleSubject: false,
      hitlRequired: true,
      hitlStatus: 'PENDING_HUMAN_VERIFICATION',
      responsibilityChain: SAARE_CONFIG?.GOVERNANCE?.RESPONSIBILITY_CHAIN || [
        'ABOGADO_PROFESIONAL',
        'DESPACHO_EMPRESA',
        'PROVEEDOR_DESARROLLADOR',
        'CLIENTE_USUARIO'
      ],
      precedentsReference: SAARE_CONFIG?.GOVERNANCE?.PRECEDENTS_REFERENCE || [
        'MATA_V_AVIANCA_2023',
        'PARK_V_KIM_2024',
        'MOFFATT_V_AIR_CANADA_2024'
      ],
      governancePrinciple:
        'La IA genera propuestas y no es sujeto responsable por sí sola; la verificación en fuente oficial, vigencia/jurisdicción y firma final corresponden al responsable humano o entidad del tenant.'
    };
  }, [tenantId]);

  const triggerGovernance = useCallback((msg) => {
    setGovernanceStatus(toSafeDisplayText(msg));
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setGovernanceStatus('');
    }, 4500);
  }, []);

  const handleUnauthorizedSession = useCallback(
    (contextLabel = 'sesión') => {
      writeStorageItem('saare_token', '');
      writeStorageItem('saare_auth_token', '');
      setAuthToken('');
      triggerGovernance(
        `Sesión no autorizada o caducada (HTTP 401) en ${contextLabel}. Actualiza el token o inicia sesión.`
      );
    },
    [triggerGovernance]
  );

  const buildTenantHeaders = useCallback((targetTenant, activeTok, includeJson = false) => {
    const headers = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (targetTenant) headers['x-saare-tenant'] = targetTenant;
    if (activeTok) headers.Authorization = `Bearer ${activeTok}`;
    return headers;
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setSecondaryMode('');
    if (activeRoute?.id !== routes?.EVIDENCE?.id) {
      setSelectedEvidenceDetail(null);
    }
  }, [activeRoute?.id, routes?.EVIDENCE?.id]);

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
    if (isExplicitlyLoggedOut()) {
      loggedOutRef.current = true;
      return;
    }
    if (urlTenant && urlTenant !== tenantId) {
      selectTenant(urlTenant);
    }
    if (urlRole && urlRole !== role) {
      setRole(urlRole);
    }
  }, [urlTenant, urlRole, tenantId, role, selectTenant, setRole, isExplicitlyLoggedOut]);

  useEffect(() => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    if (!cleanTenant || !authToken || isExplicitlyLoggedOut()) return;
    setAvailableTenants((prev) =>
      prev.some((t) => t.id === cleanTenant)
        ? prev
        : [{ id: cleanTenant, name: cleanTenant }, ...prev]
    );
  }, [tenantId, authToken, isExplicitlyLoggedOut]);

  const persistSessionData = useCallback(
    ({ token, tenant, email, role: nextRole, planId, apiKey, companyName }) => {
      const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
      const cleanTenant = isValidTenantCode(tenant) ? sanitizeTenantCode(tenant) : '';
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanRole = toSafeDisplayText(nextRole).trim();

      loggedOutRef.current = false;
      writeStorageItem(LOGGED_OUT_FLAG_KEY, '');

      if (cleanToken) {
        writeStorageItem('saare_token', cleanToken);
        writeStorageItem('saare_auth_token', cleanToken);
        setAuthToken(cleanToken);
      }

      if (cleanTenant) {
        writeStorageItem('saare_tenant_domain', cleanTenant);
        writeStorageItem('saare_tenant', cleanTenant);
        selectTenant(cleanTenant);
        setTenantRulesEnabled(readStoredRulesEnabled(cleanTenant));
        setProtocolCommandsEnabled(readStoredProtocolCommands(cleanTenant));
        setAvailableTenants((prev) =>
          prev.some((t) => t.id === cleanTenant)
            ? prev
            : [
                {
                  id: cleanTenant,
                  name: companyName ? `${toSafeDisplayText(companyName)} (${cleanTenant})` : cleanTenant
                },
                ...prev
              ]
        );
      }

      if (cleanEmail) {
        writeStorageItem('saare_user_email', cleanEmail);
        setUserEmail(cleanEmail);
      }

      if (cleanRole) {
        writeStorageItem('saare_user_role', cleanRole);
        setRole(cleanRole);
      }

      if (planId) {
        writeStorageItem('saare_plan_id', toSafeDisplayText(planId));
      }

      if (apiKey) {
        writeStorageItem('saare_api_key', toSafeDisplayText(apiKey));
      }

      return { cleanToken, cleanTenant, cleanEmail, cleanRole };
    },
    [selectTenant, setUserEmail, setRole]
  );

  const fetchSoaStatus = useCallback(
    async (overrideTenant = null, overrideToken = null) => {
      if (isExplicitlyLoggedOut()) {
        setSoaCompiledHash('');
        return;
      }
      const rawTarget = overrideTenant !== null ? overrideTenant : tenantId;
      const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      if (!targetTenant || !activeTok) {
        setSoaCompiledHash('');
        return;
      }
      try {
        const res = await fetch(getApiEndpoint('/api/v1/soa/iso42001'), {
          headers: buildTenantHeaders(targetTenant, activeTok, false)
        });
        if (res.status === 401) {
          setSoaCompiledHash('');
          return;
        }
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          setSoaCompiledHash(String(data?.soa?.compiledHash || '').trim());
        } else {
          setSoaCompiledHash('');
        }
      } catch {
        setSoaCompiledHash('');
      }
    },
    [tenantId, authToken, buildTenantHeaders, isExplicitlyLoggedOut]
  );

  const fetchBillingUsage = useCallback(
    async (overrideTenant = null, overrideToken = null) => {
      if (isExplicitlyLoggedOut()) {
        setBillingInfo(null);
        return;
      }
      const rawTarget = overrideTenant !== null ? overrideTenant : tenantId;
      const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      if (!targetTenant || !activeTok) {
        setBillingInfo(null);
        return;
      }
      try {
        const res = await fetch(getApiEndpoint('/api/v1/billing/usage'), {
          headers: buildTenantHeaders(targetTenant, activeTok, false)
        });
        if (res.status === 401) {
          setBillingInfo(null);
          handleUnauthorizedSession('facturación');
          return;
        }
        if (res.ok) {
          const data = await res.json();
          setBillingInfo(data);
        } else {
          setBillingInfo(null);
        }
      } catch {
        setBillingInfo(null);
      }
    },
    [tenantId, authToken, buildTenantHeaders, handleUnauthorizedSession, isExplicitlyLoggedOut]
  );

  const fetchCustomRules = useCallback(
    async (overrideTenant = null, overrideToken = null) => {
      if (isExplicitlyLoggedOut()) {
        setCustomRules([]);
        return;
      }
      const rawTarget = overrideTenant !== null ? overrideTenant : tenantId;
      const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      if (!targetTenant || !activeTok) {
        setCustomRules([]);
        return;
      }
      setIsRulesLoading(true);
      try {
        const res = await fetch(getApiEndpoint('/api/v1/custom-rules'), {
          headers: buildTenantHeaders(targetTenant, activeTok, true)
        });
        if (res.status === 401) {
          handleUnauthorizedSession('reglas de gobernanza');
          return;
        }
        if (res.ok) {
          const data = await res.json();
          setCustomRules(Array.isArray(data?.rules) ? data.rules : []);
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
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch {
        triggerGovernance('Error al cargar reglas personalizadas desde D1.');
      } finally {
        setIsRulesLoading(false);
      }
    },
    [
      tenantId,
      authToken,
      buildTenantHeaders,
      handleUnauthorizedSession,
      triggerGovernance,
      isExplicitlyLoggedOut
    ]
  );

  const syncProtocolCommandsConfig = useCallback(
    async (nextCommandsMap) => {
      const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
      if (!cleanTenant || isExplicitlyLoggedOut()) return;
      const storageKey = getProtocolCommandsStorageKey(cleanTenant);
      writeStorageItem(storageKey, JSON.stringify(nextCommandsMap));

      if (!authToken) return;
      try {
        await fetch(getApiEndpoint('/api/v1/custom-rules'), {
          method: 'POST',
          headers: buildTenantHeaders(cleanTenant, authToken, true),
          body: JSON.stringify({
            enabled: tenantRulesEnabled,
            rules: customRules,
            protocolCommands: nextCommandsMap
          })
        });
      } catch {
        // Mantiene el estado local aunque falle la sincronización remota
      }
    },
    [tenantId, authToken, tenantRulesEnabled, customRules, buildTenantHeaders, isExplicitlyLoggedOut]
  );

  const handleToggleProtocolCommand = useCallback(
    async (code) => {
      const nextValue = !(protocolCommandsEnabled[code] !== false);
      const updated = {
        ...protocolCommandsEnabled,
        [code]: nextValue
      };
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
      const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
      if (!cleanTenant) {
        triggerGovernance('Configura un Tenant ID antes de cambiar el estado de las reglas.');
        return;
      }

      const desiredState = Boolean(nextEnabled);
      setTenantRulesEnabled(desiredState);
      writeStorageItem(getRulesEnabledStorageKey(cleanTenant), String(desiredState));

      if (!authToken || isExplicitlyLoggedOut()) {
        triggerGovernance(
          desiredState
            ? `Reglas marcadas como activas en sesión para [${cleanTenant}].`
            : `Reglas marcadas como desactivadas en sesión para [${cleanTenant}].`
        );
        return;
      }

      setIsRulesLoading(true);

      try {
        const res = await fetch(getApiEndpoint('/api/v1/custom-rules'), {
          method: 'POST',
          headers: buildTenantHeaders(cleanTenant, authToken, true),
          body: JSON.stringify({
            enabled: desiredState,
            rules: customRules,
            protocolCommands: protocolCommandsEnabled
          })
        });

        if (res.status === 401) {
          handleUnauthorizedSession('actualización de reglas');
          return;
        }

        const data = res.ok ? await res.json().catch(() => null) : null;
        const effectiveEnabled = typeof data?.enabled === 'boolean' ? data.enabled : desiredState;
        setTenantRulesEnabled(effectiveEnabled);
        writeStorageItem(getRulesEnabledStorageKey(cleanTenant), String(effectiveEnabled));

        if (Array.isArray(data?.rules)) {
          setCustomRules(data.rules);
        }

        triggerGovernance(
          effectiveEnabled
            ? `Reglas DLP / políticas activadas para [${cleanTenant}].`
            : `Reglas DLP / políticas desactivadas para [${cleanTenant}].`
        );
      } catch {
        triggerGovernance(
          desiredState
            ? `Reglas marcadas como activas en sesión para [${cleanTenant}].`
            : `Reglas marcadas como desactivadas en sesión para [${cleanTenant}].`
        );
      } finally {
        setIsRulesLoading(false);
      }
    },
    [
      tenantId,
      authToken,
      customRules,
      protocolCommandsEnabled,
      buildTenantHeaders,
      handleUnauthorizedSession,
      triggerGovernance,
      isExplicitlyLoggedOut
    ]
  );

  const handleApplyIso42001Governance = async () => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    if (!cleanTenant) {
      triggerGovernance('Carga tu token y Tenant ID antes de aplicar políticas.');
      return;
    }

    const mergedById = new Map();
    [...customRules, ...ISO_42001_PRESET_RULES].forEach((r, i) => {
      const key = r.id || `ISO42001-${i}`;
      mergedById.set(key, r);
    });
    const finalRules = Array.from(mergedById.values());

    if (!authToken || isExplicitlyLoggedOut()) {
      setCustomRules(finalRules);
      triggerGovernance('Base DLP/AIMS ISO 42001 cargada en sesión.');
      return;
    }

    setIsRulesLoading(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/custom-rules'), {
        method: 'POST',
        headers: buildTenantHeaders(cleanTenant, authToken, true),
        body: JSON.stringify({
          preset: 'ISO_42001',
          enabled: tenantRulesEnabled,
          rules: finalRules,
          protocolCommands: protocolCommandsEnabled
        })
      });

      if (res.status === 401) {
        handleUnauthorizedSession('políticas ISO 42001');
        return;
      }

      const data = res.ok ? await res.json().catch(() => null) : null;
      setCustomRules(Array.isArray(data?.rules) ? data.rules : finalRules);
      triggerGovernance(
        res.ok
          ? `Base DLP/AIMS ISO 42001 sincronizada para [${cleanTenant}].`
          : `Base DLP/AIMS ISO 42001 cargada en sesión para [${cleanTenant}].`
      );
    } catch {
      setCustomRules(finalRules);
      triggerGovernance('Base DLP/AIMS ISO 42001 cargada en modo local.');
    } finally {
      setIsRulesLoading(false);
    }
  };

  const handleSaveCustomRule = async (e) => {
    e.preventDefault();
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    if (!cleanTenant) {
      triggerGovernance('Configura tu Tenant ID antes de guardar reglas.');
      return;
    }
    const trimmedName = ruleForm.name.trim();
    const trimmedPattern = ruleForm.pattern.trim();
    if (!trimmedName || !trimmedPattern) return;

    try {
      new RegExp(trimmedPattern);
    } catch {
      triggerGovernance('Expresión regular inválida en el patrón de la regla.');
      return;
    }

    if (!authToken || isExplicitlyLoggedOut()) {
      setAuthError('Introduce un Token Bearer o inicia sesión para guardar reglas en D1.');
      setAuthTab('TOKEN');
      setShowAuthModal(true);
      return;
    }

    setIsRulesLoading(true);
    try {
      const newRule = { id: `RULE-${Date.now()}`, name: trimmedName, pattern: trimmedPattern };
      const updatedRules = [...customRules, newRule];
      const res = await fetch(getApiEndpoint('/api/v1/custom-rules'), {
        method: 'POST',
        headers: buildTenantHeaders(cleanTenant, authToken, true),
        body: JSON.stringify({
          enabled: tenantRulesEnabled,
          rules: updatedRules,
          protocolCommands: protocolCommandsEnabled
        })
      });

      if (res.status === 401) {
        handleUnauthorizedSession('guardado de regla DLP');
        return;
      }

      if (!res.ok) {
        throw new Error('Error al sincronizar regla en Bóveda D1');
      }

      const data = await res.json().catch(() => null);
      setCustomRules(Array.isArray(data?.rules) ? data.rules : updatedRules);
      setRuleForm({ name: '', pattern: '' });
      triggerGovernance('Regla DLP personalizada guardada y sincronizada.');
    } catch {
      triggerGovernance('Error al guardar la regla personalizada.');
    } finally {
      setIsRulesLoading(false);
    }
  };

  const handleRemoveCustomRule = async (ruleId) => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    if (!cleanTenant || !ruleId) return;

    if (!authToken || isExplicitlyLoggedOut()) {
      setAuthError('Introduce un Token Bearer o inicia sesión para modificar reglas en D1.');
      setAuthTab('TOKEN');
      setShowAuthModal(true);
      return;
    }

    setIsRulesLoading(true);
    const updatedRules = customRules.filter((r) => r.id !== ruleId);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/custom-rules'), {
        method: 'POST',
        headers: buildTenantHeaders(cleanTenant, authToken, true),
        body: JSON.stringify({
          enabled: tenantRulesEnabled,
          rules: updatedRules,
          protocolCommands: protocolCommandsEnabled
        })
      });

      if (res.status === 401) {
        handleUnauthorizedSession('eliminación de regla DLP');
        return;
      }

      if (!res.ok) {
        throw new Error('Error al eliminar regla en Bóveda D1');
      }

      const data = await res.json().catch(() => null);
      setCustomRules(Array.isArray(data?.rules) ? data.rules : updatedRules);
      triggerGovernance('Regla personalizada eliminada.');
    } catch {
      triggerGovernance('Error al eliminar la regla personalizada.');
    } finally {
      setIsRulesLoading(false);
    }
  };

  const mapEvidences = useCallback((remoteEvidences, activeTenantId) => {
    if (!activeTenantId) return [];
    const rawList = Array.isArray(remoteEvidences)
      ? remoteEvidences
      : remoteEvidences?.evidences || remoteEvidences?.traces || [];

    if (!Array.isArray(rawList) || rawList.length === 0) return [];

    return rawList
      .filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const raw = item.raw && typeof item.raw === 'object' ? item.raw : item;
        const itemTenant = isValidTenantCode(
          item.tenantId || item.tenant || raw.tenant_id || raw.tenant
        )
          ? sanitizeTenantCode(item.tenantId || item.tenant || raw.tenant_id || raw.tenant)
          : '';
        return itemTenant === activeTenantId;
      })
      .map((item, idx) => {
        const raw = item.raw && typeof item.raw === 'object' ? item.raw : item;
        const isDeny =
          item.decision === 'DENY' ||
          raw.final_decision === 'DENY' ||
          raw.decision === 'DENY' ||
          item.verdict === 'RECHAZADO' ||
          raw.verdict === 'RECHAZADO';

        const resolvedHash =
          item.hash ||
          item.merkleRoot ||
          raw.ms3v_hash ||
          raw.evidence_hash ||
          raw.merkle_root ||
          raw.chain_hash ||
          raw.sha256 ||
          '';

        const resolvedCategory =
          item.category ||
          raw.cat ||
          raw.category ||
          raw.rule_triggered ||
          (isDeny ? 'PII_DETECTED' : 'AUDITORIA_CONFORME');

        const resolvedLatency = Number(
          item.latencyMs ?? raw.execution_latency_ms ?? raw.latency_ms ?? raw.latency ?? 0
        );

        const rawPromptVal =
          item.summary ||
          item.prompt ||
          raw.prompt ||
          raw.sanitized_prompt ||
          raw.rawPrompt ||
          raw.input ||
          '';

        const fallbackSummary = isDeny
          ? '[BLOQUEADO Y SANITIZADO EN RAM POR POLÍTICA DLP]'
          : `Inspección L7 conforme · ${toSafeDisplayText(resolvedCategory)}${
              resolvedLatency > 0 ? ` (${resolvedLatency} ms)` : ''
            }`;

        const safePrompt = isDeny
          ? '[CONTENIDO BLOQUEADO Y SANITIZADO EX-ANTE POR POLÍTICA DLP]'
          : redactSensitiveText(toSafeDisplayText(rawPromptVal) || fallbackSummary);

        const resolvedTs =
          item.timestamp || raw.timestamp || raw.created_at || new Date().toISOString();

        const resolvedTenant = isValidTenantCode(
          item.tenantId || item.tenant || raw.tenant_id || raw.tenant
        )
          ? sanitizeTenantCode(item.tenantId || item.tenant || raw.tenant_id || raw.tenant)
          : activeTenantId;

        return {
          id: toSafeDisplayText(
            item.evidenceId || item.id || raw.trace_id || raw.evidence_id || `EV-L7-${1000 + idx}`
          ),
          evidenceId: toSafeDisplayText(
            item.evidenceId ||
              raw.evidence_id ||
              raw.trace_id ||
              item.id ||
              `EV-L7-${1000 + idx}`
          ),
          time: new Date(resolvedTs).toLocaleTimeString(),
          rawTimestamp: resolvedTs,
          cat: toSafeDisplayText(resolvedCategory),
          sub: toSafeDisplayText(raw.sub || raw.rule_id || ''),
          prompt: safePrompt,
          responseOutput: isDeny
            ? '[BLOQUEADO EX-ANTE]'
            : redactSensitiveText(
                toSafeDisplayText(raw.responseOutput || raw.response || item.responseOutput || '')
              ),
          verdict: toSafeDisplayText(
            item.verdict || raw.verdict || (isDeny ? 'RECHAZADO' : 'PERMITIDO')
          ),
          decision: isDeny ? 'DENY' : 'ALLOW',
          lifecycle: isDeny
            ? 'INBOUND_RAM -> POLICY_DENY -> FAIL_CLOSED -> D1_SEALED'
            : 'INBOUND_RAM -> DLP_CLEAN -> ALLOW -> D1_CHAINED',
          anchored: raw.anchored !== undefined ? raw.anchored : 0,
          hitlRequired: Boolean(raw.hitl_required || raw.hitlRequired || item.hitlRequired),
          hitlStatus: toSafeDisplayText(
            raw.hitl_status || raw.hitlStatus || item.hitlStatus || 'PENDING_HUMAN_VERIFICATION'
          ),
          type: isDeny ? 'PRIVACIDAD' : 'WORKFLOWS',
          user: toSafeDisplayText(item.user || raw.user || raw.user_email || ''),
          tenant: resolvedTenant,
          merkleRoot: toSafeDisplayText(resolvedHash),
          hash: toSafeDisplayText(resolvedHash),
          latency: resolvedLatency,
          rawJson: raw
        };
      });
  }, []);

  const fetchTenantMetrics = useCallback(
    async (overrideTenant = null, overrideToken = null, overrideRole = null) => {
      if (isExplicitlyLoggedOut()) {
        setTenantMetrics([]);
        return;
      }
      const rawTarget = overrideTenant !== null ? overrideTenant : tenantId;
      const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();
      const activeRole = overrideRole || role;
      if (!targetTenant || !activeTok) {
        setTenantMetrics([]);
        return;
      }

      setIsFetchingMetrics(true);
      setMetricsError('');
      try {
        const endpoint = getApiEndpoint('/api/v1/metrics/tenants');
        const headers = {
          ...buildTenantHeaders(targetTenant, activeTok, true),
          ...(activeRole ? { 'x-saare-role': toSafeDisplayText(activeRole) } : {})
        };

        const res = await fetch(endpoint, { method: 'GET', headers });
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

        const isGlobalAdmin = activeRole === 'PLATFORM_ADMIN' && Boolean(activeTok);
        const cleanRows = rawRows
          .filter((row) => isValidTenantCode(row?.tenant_id))
          .map((row) => ({ ...row, tenant_id: sanitizeTenantCode(row.tenant_id) }))
          .filter((row) => isGlobalAdmin || row.tenant_id === targetTenant);

        setTenantMetrics(cleanRows);
      } catch (e) {
        setMetricsError(toSafeDisplayText(e?.message, 'Error al cargar métricas agregadas desde D1.'));
      } finally {
        setIsFetchingMetrics(false);
      }
    },
    [
      tenantId,
      role,
      authToken,
      buildTenantHeaders,
      handleUnauthorizedSession,
      isExplicitlyLoggedOut
    ]
  );

  const fetchTelemetryDirectFromVault = useCallback(
    async (overrideTenant = null, overrideToken = null) => {
      const seq = ++vaultSyncSeqRef.current;
      if (isExplicitlyLoggedOut()) {
        setEvidences([]);
        setTenantMetrics([]);
        setBillingInfo(null);
        setForensicBatch(null);
        setInclusionStatusByEvidence({});
        setSoaCompiledHash('');
        setMetricsError('');
        setSelectedEvidenceDetail(null);
        setIsFetchingVault(false);
        return;
      }

      const rawTarget = overrideTenant !== null ? overrideTenant : tenantId;
      const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
      const activeTok = String(overrideToken !== null ? overrideToken : authToken).trim();

      if (!targetTenant) {
        setEvidences([]);
        setTenantMetrics([]);
        setBillingInfo(null);
        setForensicBatch(null);
        setInclusionStatusByEvidence({});
        setSoaCompiledHash('');
        setMetricsError('');
        return;
      }

      if (!activeTok) {
        setEvidences([]);
        setTenantMetrics([]);
        setBillingInfo(null);
        setForensicBatch(null);
        setInclusionStatusByEvidence({});
        setSoaCompiledHash('');
        setMetricsError('');
        setSelectedEvidenceDetail(null);
        return;
      }

      setIsFetchingVault(true);
      try {
        const traces = await apiService.getTelemetryTraces({
          tenant: targetTenant,
          user: userEmail,
          token: activeTok,
          role
        });

        if (seq !== vaultSyncSeqRef.current || isExplicitlyLoggedOut()) return;

        const mapped = mapEvidences(traces, targetTenant);
        setEvidences(mapped);
        setSelectedEvidenceDetail((prev) => {
          if (!prev || !mapped.length) return null;
          const prevId = prev.evidenceId || prev.id;
          return mapped.find((m) => (m.evidenceId || m.id) === prevId) || null;
        });
        triggerGovernance(`Bóveda D1 [${targetTenant}] sincronizada (${mapped.length} registros).`);

        await Promise.all([
          fetchTenantMetrics(targetTenant, activeTok, role),
          fetchBillingUsage(targetTenant, activeTok),
          fetchSoaStatus(targetTenant, activeTok)
        ]);
      } catch {
        if (seq !== vaultSyncSeqRef.current) return;
        setEvidences([]);
        setSelectedEvidenceDetail(null);
        triggerGovernance(`Bóveda D1 [${targetTenant}] sin registros o error de conexión.`);
      } finally {
        if (seq === vaultSyncSeqRef.current) {
          setIsFetchingVault(false);
        }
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
      fetchSoaStatus,
      triggerGovernance,
      isExplicitlyLoggedOut
    ]
  );

  const handleSealForensicBatch = useCallback(async () => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    if (!cleanTenant) {
      triggerGovernance('Configura un Tenant ID antes de sellar un lote forense.');
      return;
    }

    if (!authToken || isExplicitlyLoggedOut()) {
      setAuthError('Introduce un Token Bearer o inicia sesión para sellar lotes forenses.');
      setAuthTab('TOKEN');
      setShowAuthModal(true);
      return;
    }

    setIsSealingBatch(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/forensics/batch/seal'), {
        method: 'POST',
        headers: buildTenantHeaders(cleanTenant, authToken, true),
        body: JSON.stringify({
          tenantId: cleanTenant,
          enable2of3Custody: true,
          limit: 100,
          legalGovernance: legalGovernanceContext
        })
      });

      if (res.status === 401) {
        handleUnauthorizedSession('sellado de lote forense');
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }

      setForensicBatch(data);
      setInclusionStatusByEvidence({});
      const sealLabel =
        data.timestampSeal?.status ||
        (data.isQualifiedEidas ? 'eIDAS Cualificado' : data.assuranceLevel);
      triggerGovernance(`Lote ${data.batchId} sellado (${sealLabel}).`);
      if (typeof pushActivity === 'function') {
        pushActivity({
          module: 'EVIDENCE',
          action: 'SEAL_MERKLE_BATCH',
          status: 'VERIFIED',
          summary: `Lote ${data.batchId} sellado (${sealLabel}).`
        });
      }
    } catch (err) {
      triggerGovernance(err?.message || 'Error al sellar el lote forense.');
    } finally {
      setIsSealingBatch(false);
    }
  }, [
    tenantId,
    authToken,
    buildTenantHeaders,
    legalGovernanceContext,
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
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    if (!cleanTenant) {
      triggerGovernance('Configura un Tenant ID antes de exportar el Certificado de Soberanía D1.');
      return;
    }

    const issuedAt = new Date().toISOString();
    const inspections = evidences.length;
    const denied = evidences.filter((e) => e.decision === 'DENY').length;
    const allowed = inspections - denied;
    const blockRate = inspections > 0 ? ((denied / inspections) * 100).toFixed(1) : '0.0';
    const latestHash =
      forensicBatch?.merkleRoot || evidences[0]?.merkleRoot || 'SIN_TRAZAS_SELLADAS';
    const companyLabel = toSafeDisplayText(billingInfo?.companyName, cleanTenant);
    const planLabel = toSafeDisplayText(
      billingInfo?.planId || readStorageItem('saare_plan_id'),
      'STANDARD'
    );
    const latestBatchLabel = toSafeDisplayText(forensicBatch?.batchId, 'Sin lote sellado');
    const tsaStatusLabel = toSafeDisplayText(
      forensicBatch?.timestampSeal?.status,
      'PENDING_BATCH_SEAL'
    );
    const tsaRefLabel = toSafeDisplayText(forensicBatch?.timestampSeal?.tsaReference, 'N/A');

    const canonicalPayload = {
      certificateType: 'SAARE_D1_SOVEREIGNTY_AND_INTEGRITY_ATTESTATION',
      protocol: 'SGP 1.0',
      issuedAtUtc: issuedAt,
      tenant: {
        tenantId: cleanTenant,
        companyName: companyLabel,
        planId: planLabel,
        operatorEmail: userEmail || 'N/A'
      },
      legalGovernance: legalGovernanceContext,
      infrastructure: {
        apiEndpoint: getApiEndpoint('/health'),
        vaultScope: 'D1 / Edge State Store',
        tenantIsolation: 'STRICT_TENANT_ID_SCOPING'
      },
      cryptographicState: {
        latestMerkleOrTraceDigest: latestHash,
        latestBatchId: forensicBatch?.batchId || null,
        tsaStatus: tsaStatusLabel,
        tsaReference: forensicBatch?.timestampSeal?.tsaReference || null,
        custody2of3: Boolean(forensicBatch?.custody2of3),
        soaCompiledHash: soaCompiledHash || null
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

    const printableHtml = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Certificado de Anclaje y Soberanía D1 - ${escapeHtml(cleanTenant)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #1A1D20; background: #F6F6F5; margin: 36px; line-height: 1.45; }
    .header { border-bottom: 2px solid #4A5258; padding-bottom: 14px; margin-bottom: 20px; }
    h1 { font-size: 20px; margin: 0 0 6px 0; color: #1A1D20; }
    .sub { font-size: 12px; color: #4A5258; }
    h2 { font-size: 13px; text-transform: uppercase; color: #1A1D20; border-bottom: 1px solid #B5B7B9; padding-bottom: 4px; margin-top: 22px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; background: #FFFFFF; }
    th, td { border: 1px solid #B5B7B9; padding: 8px; text-align: left; }
    th { background: #E4E2DC; color: #1A1D20; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; word-break: break-all; }
    .box { background: #FFFFFF; border: 1px solid #B5B7B9; padding: 12px; border-radius: 6px; font-size: 12px; }
    .footer { margin-top: 28px; font-size: 11px; color: #4A5258; border-top: 1px solid #B5B7B9; padding-top: 10px; }
    @media print { body { margin: 18px; background: #FFFFFF; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>CERTIFICADO DE ANCLAJE TÉCNICO Y SOBERANÍA D1 (SGP 1.0)</h1>
    <div class="sub">Emitido por S.A.A.R.E. Control Plane · Perfil CR-4043-1 · Fecha UTC: <strong>${escapeHtml(
      issuedAt
    )}</strong></div>
  </div>

  <div class="box">
    <strong>Entidad / Tenant Auditado:</strong> ${escapeHtml(companyLabel)} (<code>${escapeHtml(
      cleanTenant
    )}</code>) &nbsp;|&nbsp;
    <strong>Plan:</strong> ${escapeHtml(planLabel)}
  </div>

  <h2>1. Acreditación de Infraestructura, Aislamiento Multitenant y Gobernanza Jurídica</h2>
  <p style="font-size:12px;">
    Este documento acredita los parámetros técnicos, el control humano (HITL) y el estado criptográfico registrados para el inquilino
    <strong>${escapeHtml(
      cleanTenant
    )}</strong>. La IA propone y no es sujeto responsable por sí sola; la verificación en fuente oficial,
    vigencia y firma final corresponden a la cadena de responsabilidad del tenant (${escapeHtml(
      legalGovernanceContext.responsibilityChain.join(' -> ')
    )}).
  </p>

  <h2>2. Sello de Metadatos Criptográficos e Integridad (SHA-256)</h2>
  <div class="box">
    <strong>SHA-256 DEL CERTIFICADO EMITIDO:</strong><br/>
    <span class="mono">${escapeHtml(certificateSha256)}</span><br/><br/>
    <strong>ÚLTIMA RAÍZ MERKLE / HUELLA DE TRAZA (${escapeHtml(cleanTenant)}):</strong><br/>
    <span class="mono">${escapeHtml(latestHash)}</span><br/><br/>
    <strong>LOTE FORENSE Y SELLADO RFC 3161:</strong>
    Lote: <code>${escapeHtml(latestBatchLabel)}</code> |
    Estado TSA: <code>${escapeHtml(tsaStatusLabel)}</code> |
    Ref. TSA: <code>${escapeHtml(tsaRefLabel)}</code>
  </div>

  <h2>3. Correspondencia Técnica Normativa y Alcance Probatorio</h2>
  <table>
    <thead>
      <tr><th>Marco</th><th>Requisito Técnico</th><th>Mecanismo Implementado en Tenant</th></tr>
    </thead>
    <tbody>
      <tr><td>EU AI Act (Art. 12, 14 y 27)</td><td>Trazabilidad, supervisión humana (HITL) y FRIA</td><td>Registro encadenado por hash, control HITL y módulo de auditoría FRIA en consola (${escapeHtml(
        inspections
      )} inspecciones).</td></tr>
      <tr><td>RGPD (Art. 5 y 25)</td><td>Minimización y privacidad desde el diseño</td><td>Sanitización ex-ante en RAM antes de persistencia (${escapeHtml(
        denied
      )} bloqueos DLP).</td></tr>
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
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'noopener,noreferrer');
    if (printWin) {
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
  }, [
    tenantId,
    evidences,
    forensicBatch,
    billingInfo,
    userEmail,
    soaCompiledHash,
    legalGovernanceContext,
    triggerGovernance
  ]);

  const handleVerifyEvidenceInclusion = useCallback(
    async (ev) => {
      const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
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
        triggerGovernance(
          `La evidencia ${ev.id} no está incluida en el lote ${forensicBatch.batchId}.`
        );
        return;
      }

      try {
        const res = await fetch(getApiEndpoint('/api/v1/forensics/batch/verify'), {
          method: 'POST',
          headers: buildTenantHeaders(cleanTenant, authToken, true),
          body: JSON.stringify({
            ...(cleanTenant ? { tenantId: cleanTenant, tenant: cleanTenant } : {}),
            leafHash: proofEntry.leafHash,
            proof: proofEntry.proof,
            merkleRoot: forensicBatch.merkleRoot
          })
        });

        const data = await res.json();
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
    [forensicBatch, tenantId, authToken, buildTenantHeaders, triggerGovernance]
  );

  const handleTenantChange = (rawTenant) => {
    vaultSyncSeqRef.current += 1;
    const newTenant = isValidTenantCode(rawTenant) ? sanitizeTenantCode(rawTenant) : '';
    if (newTenant) {
      loggedOutRef.current = false;
      writeStorageItem(LOGGED_OUT_FLAG_KEY, '');
    }
    selectTenant(newTenant);
    setTenantRulesEnabled(readStoredRulesEnabled(newTenant));
    setProtocolCommandsEnabled(readStoredProtocolCommands(newTenant));
    setTestResult(null);
    setProtocolOutput(null);
    setCustomRules([]);
    setBillingInfo(null);
    setTenantMetrics([]);
    setForensicBatch(null);
    setInclusionStatusByEvidence({});
    setSelectedEvidenceDetail(null);
    setSoaCompiledHash('');
    setMetricsError('');

    if (newTenant) {
      writeStorageItem('saare_tenant_domain', newTenant);
      writeStorageItem('saare_tenant', newTenant);
      if (authToken && !isExplicitlyLoggedOut()) {
        fetchTelemetryDirectFromVault(newTenant, authToken);
        if (activeTab === 'RULES') {
          fetchCustomRules(newTenant, authToken);
        }
      }
    } else {
      writeStorageItem('saare_tenant_domain', '');
      writeStorageItem('saare_tenant', '');
      setEvidences([]);
    }
  };

  const handleLogout = useCallback(() => {
    vaultSyncSeqRef.current += 1;
    loggedOutRef.current = true;
    writeStorageItem(LOGGED_OUT_FLAG_KEY, '1');
    clearAllSessionStorageKeys();

    if (typeof apiService?.clearSession === 'function') {
      apiService.clearSession();
    }

    if (typeof clearSession === 'function') {
      clearSession('Sesión cerrada desde la consola.');
    }

    setAuthToken('');
    setUserEmail('');
    setRole('READ_ONLY');
    selectTenant('');
    setAvailableTenants([]);
    setEvidences([]);
    setTenantMetrics([]);
    setBillingInfo(null);
    setForensicBatch(null);
    setInclusionStatusByEvidence({});
    setCustomRules([]);
    setTenantRulesEnabled(true);
    setProtocolCommandsEnabled({ ...DEFAULT_PROTOCOL_COMMANDS_STATE });
    setTestResult(null);
    setProtocolOutput(null);
    setSelectedEvidenceDetail(null);
    setSelectedEvidenceForPdf(null);
    setSoaCompiledHash('');
    setMetricsError('');
    setSecondaryMode('');
    setShowAuthModal(false);
    setShowOfficialReportModal(false);
    setShowSeatsModal(false);
    setShowExportModal(false);
    setShowFriaModal(false);
    setPendingDangerCommand(null);

    clearUrlQueryParams();
    if (routes?.OVERVIEW) {
      navigateTo(routes.OVERVIEW);
    }
    triggerGovernance('Sesión cerrada. Consola restablecida.');
  }, [
    clearSession,
    selectTenant,
    setRole,
    setUserEmail,
    routes,
    navigateTo,
    triggerGovernance
  ]);

  useEffect(() => {
    if (checkoutStatus === 'success' && urlTenant && !isExplicitlyLoggedOut()) {
      writeStorageItem('saare_tenant_domain', urlTenant);
      writeStorageItem('saare_tenant', urlTenant);
      selectTenant(urlTenant);
      triggerGovernance(`Suscripción activada para [${urlTenant}].`);
      clearUrlQueryParams();
    }
  }, [checkoutStatus, urlTenant, selectTenant, triggerGovernance, isExplicitlyLoggedOut]);

  useEffect(() => {
    const updateClock = () => setTimeStr(new Date().toTimeString().split(' ')[0]);
    updateClock();
    const intervalClock = setInterval(updateClock, 1000);
    return () => clearInterval(intervalClock);
  }, []);

  useEffect(() => {
    if (isExplicitlyLoggedOut()) return;
    if (isValidTenantCode(tenantId) && authToken) {
      fetchTelemetryDirectFromVault(sanitizeTenantCode(tenantId), authToken);
    }
  }, [tenantId, authToken, fetchTelemetryDirectFromVault, isExplicitlyLoggedOut]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError('');

    try {
      if (authTab === 'TOKEN') {
        const cleanToken = String(authForm.token || '').replace(/^Bearer\s+/i, '').trim();
        const targetTenant = sanitizeTenantCode(authForm.tenantId || tenantId || '');

        if (!cleanToken) {
          throw new Error('Introduce un Token Bearer o API Key válido.');
        }

        if (!isValidTenantCode(targetTenant)) {
          throw new Error('Indica un Tenant ID válido de tu organización.');
        }

        const { cleanTenant } = persistSessionData({
          token: cleanToken,
          tenant: targetTenant,
          email: authForm.email || userEmail,
          role: role && role !== 'READ_ONLY' ? role : 'TENANT_ADMIN'
        });

        setShowAuthModal(false);
        setAuthForm({ email: '', companyName: '', name: '', password: '', token: '', tenantId: '' });
        triggerGovernance(`Token cargado para [${cleanTenant}].`);
        await fetchTelemetryDirectFromVault(cleanTenant, cleanToken);
        return;
      }

      const rawTargetTenant = authForm.tenantId || tenantId || '';
      const targetTenant = isValidTenantCode(rawTargetTenant)
        ? sanitizeTenantCode(rawTargetTenant)
        : '';
      const endpoint =
        authTab === 'SANDBOX'
          ? getApiEndpoint('/api/v1/sandbox/provision')
          : getApiEndpoint('/api/v1/auth/login');

      const payload =
        authTab === 'SANDBOX'
          ? {
              email: authForm.email,
              companyName: authForm.companyName,
              name: authForm.name || authForm.email.split('@')[0],
              password: authForm.password,
              ...(targetTenant ? { tenantId: targetTenant } : {})
            }
          : {
              email: authForm.email,
              password: authForm.password,
              ...(targetTenant ? { tenantId: targetTenant, tenant: targetTenant } : {})
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: buildTenantHeaders(targetTenant, '', true),
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok || !data?.token) {
        throw new Error(data?.message || data?.error || 'No se pudo completar la autenticación.');
      }

      const candidateTenant =
        data.user?.tenantId || data.user?.tenantName || authForm.tenantId || '';
      const newTenant = isValidTenantCode(candidateTenant)
        ? sanitizeTenantCode(candidateTenant)
        : '';
      const newEmail = toSafeDisplayText(data.user?.email || authForm.email);
      const newRole = toSafeDisplayText(data.user?.role || 'TENANT_ADMIN');

      persistSessionData({
        token: data.token,
        tenant: newTenant,
        email: newEmail,
        role: newRole,
        planId: data.user?.planId,
        apiKey: data.user?.apiKey,
        companyName: authForm.companyName
      });

      setShowAuthModal(false);
      setAuthForm({ email: '', companyName: '', name: '', password: '', token: '', tenantId: '' });
      triggerGovernance(`Sesión iniciada${newTenant ? ` en [${newTenant}]` : ''}.`);
      await fetchTelemetryDirectFromVault(newTenant, data.token);
    } catch (err) {
      setAuthError(toSafeDisplayText(err?.message || err, 'Error de autenticación'));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleStartStripeUpgrade = async (targetPlan = 'PROFESSIONAL_649') => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    setIsBillingLoading(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/billing/checkout'), {
        method: 'POST',
        headers: buildTenantHeaders(cleanTenant, authToken, true),
        body: JSON.stringify({
          email: userEmail || undefined,
          companyName: billingInfo?.companyName || cleanTenant || undefined,
          tenantId: cleanTenant || undefined,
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
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    setIsBillingLoading(true);
    try {
      const res = await fetch(getApiEndpoint('/api/v1/billing/portal'), {
        method: 'POST',
        headers: buildTenantHeaders(cleanTenant, authToken, true)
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
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : 'cliente';
    const a = document.createElement('a');
    a.href = '/deploy/saare_l7_proxy_extension.zip';
    a.download = `saare_l7_proxy_extension_${cleanTenant.toLowerCase()}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    triggerGovernance(`Paquete Extensión L7 (.ZIP) descargado para [${cleanTenant}].`);
  };

  const handleDownloadSidecarPackage = () => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : 'cliente';
    const a = document.createElement('a');
    a.href = '/deploy/saare_native_sidecar.zip';
    a.download = `saare_native_sidecar_${cleanTenant.toLowerCase()}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    triggerGovernance(`Paquete Sidecar L7 (.ZIP) descargado para [${cleanTenant}].`);
  };

  const handleDownloadEnterpriseGpoReg = async () => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
    try {
      const query = cleanTenant ? `?tenant=${encodeURIComponent(cleanTenant)}` : '';
      const res = await fetch(getApiEndpoint(`/api/v1/deploy/gpo-policy${query}`), {
        headers: buildTenantHeaders(cleanTenant, authToken, false)
      });
      if (res.ok) {
        const regText = await res.text();
        triggerBlobDownload(
          regText,
          `SAARE_L7_POLICY_${(cleanTenant || 'cliente').toLowerCase()}.reg`,
          'text/plain;charset=utf-8'
        );
        triggerGovernance(`Directiva GPO generada para [${cleanTenant || 'cliente'}].`);
        return;
      }
    } catch {
      // Continuar con plantilla local sin credenciales embebidas
    }

    const gateway = getApiEndpoint('/v1/chat/completions');
    const trustAnchor = SAARE_CONFIG?.TRUST_ANCHOR || '';
    const extensionId = String(SAARE_CONFIG?.EXTENSION_ID || '').trim();

    const lines = [
      'Windows Registry Editor Version 5.00',
      '',
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${
        extensionId || 'SAARE_EXTENSION'
      }\\policy]`,
      `"TenantId"="${cleanTenant}"`,
      '"LicenseKey"=""',
      `"ProxyGateway"="${gateway}"`,
      `"TrustAnchor"="${trustAnchor}"`,
      '"FailClosed"=dword:00000001',
      '"EnableExAnteEnforcement"=dword:00000001'
    ];

    triggerBlobDownload(
      `${lines.join('\r\n')}\r\n`,
      `SAARE_L7_POLICY_${(cleanTenant || 'cliente').toLowerCase()}.reg`,
      'text/plain;charset=utf-8'
    );
    triggerGovernance(`Plantilla GPO generada para [${cleanTenant || 'cliente'}].`);
  };

  const handleDownloadK8sManifest = () => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : 'cliente';
    const yamlContent =
      [
        'apiVersion: v1',
        'kind: ConfigMap',
        'metadata:',
        '  name: saare-ip-manifest',
        '  namespace: saare-system',
        'data:',
        `  TENANT_ID: "${cleanTenant}"`,
        `  GATEWAY_URL: "${getApiEndpoint('/v1/chat/completions')}"`
      ].join('\n') + '\n';

    triggerBlobDownload(
      yamlContent,
      `01-ip-manifest-${cleanTenant.toLowerCase()}.yaml`,
      'text/yaml;charset=utf-8'
    );
    triggerGovernance('Manifiesto YAML K8s generado.');
  };

  const handleDownloadIso42001Dossier = useCallback(() => {
    const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : 'UNASSIGNED';
    const inspections = evidences.length;
    const denied = evidences.filter((e) => e.decision === 'DENY').length;
    const allowed = inspections - denied;
    const blockRate = inspections > 0 ? ((denied / inspections) * 100).toFixed(1) : '0.0';

    const dossier = {
      reportType: 'SAARE_ISO_42001_RGPD_COMPLIANCE_DOSSIER',
      generatedAt: new Date().toISOString(),
      tenantId: cleanTenant,
      planId: toSafeDisplayText(billingInfo?.planId || readStorageItem('saare_plan_id'), 'N/A'),
      soaCompiledHash: soaCompiledHash || null,
      legalGovernance: legalGovernanceContext,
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
      activeCustomRulesCount: customRules.length,
      customRules,
      protocolCommandsEnabled
    };

    triggerBlobDownload(
      JSON.stringify(dossier, null, 2),
      `dossier-iso42001-${cleanTenant.toLowerCase()}-${Date.now()}.json`,
      'application/json;charset=utf-8'
    );
    triggerGovernance(`Dossier ISO 42001 / RGPD exportado para [${cleanTenant}].`);
  }, [
    tenantId,
    evidences,
    forensicBatch,
    billingInfo,
    soaCompiledHash,
    legalGovernanceContext,
    tenantRulesEnabled,
    customRules,
    protocolCommandsEnabled,
    triggerGovernance
  ]);

  const handleEvaluatePrompt = useCallback(
    async (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      const promptText = String(testPrompt || '').trim();
      if (!promptText) return;

      setIsEvaluating(true);
      try {
        const res = await apiService.interceptPrompt(promptText, {
          tenant: tenantId,
          user: userEmail,
          role,
          token: authToken,
          legalGovernance: legalGovernanceContext
        });
        setTestResult(res);
        if (isValidTenantCode(tenantId) && authToken && !isExplicitlyLoggedOut()) {
          await fetchTelemetryDirectFromVault(sanitizeTenantCode(tenantId), authToken);
        }
      } finally {
        setIsEvaluating(false);
      }
    },
    [
      testPrompt,
      tenantId,
      userEmail,
      role,
      authToken,
      legalGovernanceContext,
      fetchTelemetryDirectFromVault,
      isExplicitlyLoggedOut
    ]
  );

  const executeProtocolCommand = useCallback(
    async (cmd) => {
      if (!cmd) return;
      setRunningProtocolCode(cmd.code);
      try {
        const res = await apiService.interceptPrompt(cmd.prompt, {
          tenant: tenantId,
          user: userEmail,
          role,
          token: authToken,
          protocolCommand: cmd.code,
          hitlRequired: cmd.code === 'SAARE-MD-LEGAL',
          legalGovernance: {
            ...legalGovernanceContext,
            hitlRequired: cmd.code === 'SAARE-MD-LEGAL' ? true : legalGovernanceContext.hitlRequired
          }
        });
        setProtocolOutput({
          command: cmd.code,
          label: cmd.label,
          timestamp: new Date().toISOString(),
          result: res
        });
        triggerGovernance(`Protocolo ${cmd.code} ejecutado.`);
        if (isValidTenantCode(tenantId) && authToken && !isExplicitlyLoggedOut()) {
          await fetchTelemetryDirectFromVault(sanitizeTenantCode(tenantId), authToken);
        }
      } finally {
        setRunningProtocolCode('');
      }
    },
    [
      tenantId,
      userEmail,
      role,
      authToken,
      legalGovernanceContext,
      triggerGovernance,
      fetchTelemetryDirectFromVault,
      isExplicitlyLoggedOut
    ]
  );

  const handleRunProtocolCommand = useCallback(
    async (cmd) => {
      if (!cmd) return;
      if (cmd.danger) {
        setPendingDangerCommand(cmd);
        return;
      }
      await executeProtocolCommand(cmd);
    },
    [executeProtocolCommand]
  );

  const kpiSummary = useMemo(() => {
    const total = evidences.length;
    const denied = evidences.filter((ev) => ev.decision === 'DENY').length;
    const allowed = total - denied;
    const avgLatency =
      total > 0
        ? Math.round(evidences.reduce((acc, ev) => acc + Number(ev.latency || 0), 0) / total)
        : 0;
    return { total, allowed, denied, avgLatency };
  }, [evidences]);

  const shellProps = {
    palette: CR_PALETTE,
    timeStr,
    tenantId,
    availableTenants,
    onTenantChange: handleTenantChange,
    userEmail,
    role,
    authToken,
    onOpenAuthModal: () => {
      setAuthError('');
      setShowAuthModal(true);
    },
    onLogout: handleLogout,
    governanceStatus,
    secondaryMode,
    setSecondaryMode,
    onOpenOfficialReport: () => setShowOfficialReportModal(true),
    onOpenSeatsModal: () => setShowSeatsModal(true),
    onOpenExportModal: () => setShowExportModal(true),
    onOpenFriaModal: () => setShowFriaModal(true),
    onExportSovereigntyCert: handleExportTenantSovereigntyCertificate,
    onDownloadIso42001Dossier: handleDownloadIso42001Dossier
  };

  let currentView = null;
  if (secondaryMode === 'EXECUTIVE') {
    currentView = (
      <ExecutiveView
        tenantId={tenantId}
        evidences={evidences}
        kpiSummary={kpiSummary}
        forensicBatch={forensicBatch}
        onBack={() => setSecondaryMode('')}
      />
    );
  } else if (secondaryMode === 'SUBSIDIES') {
    currentView = <SubsidiesHub tenantId={tenantId} onBack={() => setSecondaryMode('')} />;
  } else {
    switch (activeRoute?.id) {
      case routes?.RUNTIME?.id:
        currentView = (
          <RuntimeView
            tenantId={tenantId}
            testPrompt={testPrompt}
            setTestPrompt={setTestPrompt}
            testResult={testResult}
            isEvaluating={isEvaluating}
            onEvaluatePrompt={handleEvaluatePrompt}
            protocolCommands={SAARE_PROTOCOL_COMMANDS}
            protocolCommandsEnabled={protocolCommandsEnabled}
            runningProtocolCode={runningProtocolCode}
            protocolOutput={protocolOutput}
            onRunProtocolCommand={handleRunProtocolCommand}
            onToggleProtocolCommand={handleToggleProtocolCommand}
            onSetAllProtocolCommands={handleSetAllProtocolCommands}
            onDownloadL7Extension={handleDownloadL7Extension}
            onDownloadSidecarPackage={handleDownloadSidecarPackage}
            onDownloadGpoReg={handleDownloadEnterpriseGpoReg}
            onDownloadK8sManifest={handleDownloadK8sManifest}
          />
        );
        break;

      case routes?.EVIDENCE?.id:
        currentView = (
          <EvidenceView
            tenantId={tenantId}
            evidences={evidences}
            isFetchingVault={isFetchingVault}
            onSyncVault={() => fetchTelemetryDirectFromVault(tenantId, authToken)}
            forensicBatch={forensicBatch}
            isSealingBatch={isSealingBatch}
            onSealForensicBatch={handleSealForensicBatch}
            onDownloadBatchBundle={handleDownloadForensicBatchBundle}
            onDownloadTsaToken={handleDownloadTsaToken}
            inclusionStatusByEvidence={inclusionStatusByEvidence}
            onVerifyEvidenceInclusion={handleVerifyEvidenceInclusion}
            selectedEvidenceDetail={selectedEvidenceDetail}
            setSelectedEvidenceDetail={setSelectedEvidenceDetail}
            onOpenEvidencePdf={(ev) => {
              setSelectedEvidenceForPdf(ev);
              setShowOfficialReportModal(true);
            }}
            onExportSovereigntyCert={handleExportTenantSovereigntyCertificate}
          />
        );
        break;

      case routes?.GOVERNANCE?.id:
        currentView = (
          <GovernanceView
            tenantId={tenantId}
            customRules={customRules}
            tenantRulesEnabled={tenantRulesEnabled}
            isRulesLoading={isRulesLoading}
            ruleForm={ruleForm}
            setRuleForm={setRuleForm}
            onToggleTenantRules={handleToggleTenantRules}
            onApplyIso42001Governance={handleApplyIso42001Governance}
            onSaveCustomRule={handleSaveCustomRule}
            onRemoveCustomRule={handleRemoveCustomRule}
            onRefreshRules={() => fetchCustomRules(tenantId, authToken)}
            soaCompiledHash={soaCompiledHash}
            dossierRef={dossierRef}
            setDossierRef={setDossierRef}
            onOpenFriaModal={() => setShowFriaModal(true)}
            onDownloadIso42001Dossier={handleDownloadIso42001Dossier}
          />
        );
        break;

      case routes?.ADMINISTRATION?.id:
        currentView = (
          <AdministrationView
            tenantId={tenantId}
            userEmail={userEmail}
            role={role}
            authToken={authToken}
            billingInfo={billingInfo}
            isBillingLoading={isBillingLoading}
            onStartStripeUpgrade={handleStartStripeUpgrade}
            onOpenStripePortal={handleOpenStripePortal}
            onOpenSeatsModal={() => setShowSeatsModal(true)}
            onDownloadL7Extension={handleDownloadL7Extension}
            onDownloadSidecarPackage={handleDownloadSidecarPackage}
            onDownloadGpoReg={handleDownloadEnterpriseGpoReg}
            onDownloadK8sManifest={handleDownloadK8sManifest}
          />
        );
        break;

      case routes?.OVERVIEW?.id:
      default:
        currentView = (
          <OverviewView
            tenantId={tenantId}
            evidences={evidences}
            tenantMetrics={tenantMetrics}
            kpiSummary={kpiSummary}
            isFetchingVault={isFetchingVault}
            isFetchingMetrics={isFetchingMetrics}
            metricsError={metricsError}
            forensicBatch={forensicBatch}
            soaCompiledHash={soaCompiledHash}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            onSyncVault={() => fetchTelemetryDirectFromVault(tenantId, authToken)}
            onNavigate={navigateTo}
            onOpenFriaModal={() => setShowFriaModal(true)}
            onOpenExportModal={() => setShowExportModal(true)}
            onExportSovereigntyCert={handleExportTenantSovereigntyCertificate}
          />
        );
        break;
    }
  }

  return (
    <ConsoleShell {...shellProps}>
      {currentView}

      <SoaIso42001CompilerButton
        tenantId={tenantId}
        authToken={authToken}
        onCompiled={(hash) => {
          const cleanHash = toSafeDisplayText(hash);
          setSoaCompiledHash(cleanHash);
          triggerGovernance(`SoA ISO 42001 compilado (${cleanHash.slice(0, 12)}...).`);
        }}
      />

      {showOfficialReportModal && (
        <OfficialReportModal
          tenantId={tenantId}
          evidence={selectedEvidenceForPdf}
          evidences={evidences}
          forensicBatch={forensicBatch}
          onClose={() => {
            setShowOfficialReportModal(false);
            setSelectedEvidenceForPdf(null);
          }}
        />
      )}

      {showSeatsModal && (
        <SeatsManagementModal
          tenantId={tenantId}
          authToken={authToken}
          onClose={() => setShowSeatsModal(false)}
        />
      )}

      {showExportModal && (
        <ReportExportModal
          tenantId={tenantId}
          format={exportFormat}
          setFormat={setExportFormat}
          evidences={evidences}
          forensicBatch={forensicBatch}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showFriaModal && (
        <FriaWizardModal
          tenantId={tenantId}
          authToken={authToken}
          dossierRef={dossierRef}
          onClose={() => setShowFriaModal(false)}
        />
      )}

      {showAuthModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Autenticación de consola"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div
            className="w-full max-w-md rounded-lg border p-5 shadow-xl"
            style={{
              backgroundColor: CR_PALETTE.surfaceCard,
              borderColor: CR_PALETTE.borderNeutral,
              color: CR_PALETTE.textPrimary
            }}
          >
            <div
              className="mb-4 flex items-center justify-between border-b pb-2"
              style={{ borderColor: CR_PALETTE.borderSubtle }}
            >
              <h2 className="text-sm font-bold uppercase tracking-wider">
                Acceso S.A.A.R.E. Control Plane
              </h2>
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                className="px-2 py-1 text-xs font-semibold"
              >
                ✕
              </button>
            </div>

            <div className="mb-3 flex gap-2 text-xs font-semibold">
              {['TOKEN', 'LOGIN', 'SANDBOX'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setAuthTab(tab);
                    setAuthError('');
                  }}
                  className="rounded border px-2.5 py-1"
                  style={{
                    backgroundColor:
                      authTab === tab ? CR_PALETTE.cr4206Charcoal : CR_PALETTE.surfaceInput,
                    color: authTab === tab ? '#FFFFFF' : CR_PALETTE.textPrimary,
                    borderColor: CR_PALETTE.borderNeutral
                  }}
                >
                  {tab === 'TOKEN' ? 'Token / API Key' : tab === 'LOGIN' ? 'Iniciar Sesión' : 'Sandbox'}
                </button>
              ))}
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">Tenant ID</label>
                <input
                  type="text"
                  value={authForm.tenantId}
                  onChange={(e) => setAuthForm((prev) => ({ ...prev, tenantId: e.target.value }))}
                  placeholder={tenantId || 'TENANT_ORGANIZACION'}
                  className="w-full rounded border px-2.5 py-1.5"
                  style={{
                    backgroundColor: CR_PALETTE.surfaceInput,
                    borderColor: CR_PALETTE.borderNeutral
                  }}
                />
              </div>

              {authTab === 'TOKEN' ? (
                <div>
                  <label className="mb-1 block font-semibold">Bearer Token / API Key</label>
                  <input
                    type="password"
                    value={authForm.token}
                    onChange={(e) => setAuthForm((prev) => ({ ...prev, token: e.target.value }))}
                    placeholder="eyJ..."
                    className="w-full rounded border px-2.5 py-1.5"
                    style={{
                      backgroundColor: CR_PALETTE.surfaceInput,
                      borderColor: CR_PALETTE.borderNeutral
                    }}
                  />
                </div>
              ) : (
                <>
                  {authTab === 'SANDBOX' && (
                    <div>
                      <label className="mb-1 block font-semibold">Empresa</label>
                      <input
                        type="text"
                        required
                        value={authForm.companyName}
                        onChange={(e) =>
                          setAuthForm((prev) => ({ ...prev, companyName: e.target.value }))
                        }
                        className="w-full rounded border px-2.5 py-1.5"
                        style={{
                          backgroundColor: CR_PALETTE.surfaceInput,
                          borderColor: CR_PALETTE.borderNeutral
                        }}
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block font-semibold">Correo electrónico</label>
                    <input
                      type="email"
                      required
                      value={authForm.email}
                      onChange={(e) => setAuthForm((prev) => ({ ...prev, email: e.target.value }))}
                      className="w-full rounded border px-2.5 py-1.5"
                      style={{
                        backgroundColor: CR_PALETTE.surfaceInput,
                        borderColor: CR_PALETTE.borderNeutral
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">Contraseña</label>
                    <input
                      type="password"
                      required
                      value={authForm.password}
                      onChange={(e) =>
                        setAuthForm((prev) => ({ ...prev, password: e.target.value }))
                      }
                      className="w-full rounded border px-2.5 py-1.5"
                      style={{
                        backgroundColor: CR_PALETTE.surfaceInput,
                        borderColor: CR_PALETTE.borderNeutral
                      }}
                    />
                  </div>
                </>
              )}

              {authError && (
                <p className="rounded border border-red-400 bg-red-50 p-2 font-medium text-red-800">
                  {toSafeDisplayText(authError)}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAuthModal(false)}
                  className="rounded border px-3 py-1.5 font-semibold"
                  style={{ borderColor: CR_PALETTE.borderNeutral }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="rounded px-3 py-1.5 font-semibold text-white"
                  style={{ backgroundColor: CR_PALETTE.cr4206Charcoal }}
                >
                  {authSubmitting ? 'Conectando...' : 'Confirmar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pendingDangerCommand && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar acción crítica"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div
            className="w-full max-w-sm rounded-lg border p-5 shadow-xl"
            style={{
              backgroundColor: CR_PALETTE.surfaceCard,
              borderColor: CR_PALETTE.borderNeutral,
              color: CR_PALETTE.textPrimary
            }}
          >
            <h2 className="mb-2 text-sm font-bold uppercase text-red-700">
              Confirmar {toSafeDisplayText(pendingDangerCommand.code)}
            </h2>
            <p className="mb-4 text-xs" style={{ color: CR_PALETTE.textSecondary }}>
              Vas a ejecutar <strong>{toSafeDisplayText(pendingDangerCommand.label)}</strong> en el
              tenant <strong>{toSafeDisplayText(tenantId, 'sin asignar')}</strong>.
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingDangerCommand(null)}
                className="rounded border px-3 py-1.5 font-semibold"
                style={{ borderColor: CR_PALETTE.borderNeutral }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cmdToRun = pendingDangerCommand;
                  setPendingDangerCommand(null);
                  await executeProtocolCommand(cmdToRun);
                }}
                className="rounded bg-red-700 px-3 py-1.5 font-semibold text-white"
              >
                Ejecutar
              </button>
            </div>
          </div>
        </div>
      )}
    </ConsoleShell>
  );
}

export function App() {
  return (
    <ConsoleProvider>
      <ConsoleErrorBoundary
        onReset={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }}
      >
        <SaareConsoleInner />
      </ConsoleErrorBoundary>
    </ConsoleProvider>
  );
}

export default App;