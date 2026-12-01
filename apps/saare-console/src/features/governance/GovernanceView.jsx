// saare-console/src/features/governance/GovernanceView.jsx
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useConsole } from '../../context/ConsoleContext';
import { apiService, saareFetch, sanitizeTenantCode } from '../../services/apiService';
import {
  CONSOLE_ACTIONS,
  DOCUMENT_LIFECYCLE,
  EXECUTION_STATUS
} from '../../domain/contracts';

const UI_THEME = {
  pageBg: '#F3F4F6',
  cardBg: '#FFFFFF',
  softBg: '#F8FAFC',
  mutedBarBg: '#E5E7EB',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primaryBtnBg: '#334155',
  primaryBtnText: '#FFFFFF',
  secondaryBtnBg: '#FFFFFF',
  secondaryBtnText: '#1E293B',
  teal: '#0F766E',
  tealBg: '#CCFBF1',
  green: '#15803D',
  greenBg: '#DCFCE7',
  blue: '#1D4ED8',
  blueBg: '#DBEAFE',
  amber: '#B45309',
  amberBg: '#FEF3C7',
  red: '#B91C1C',
  redBg: '#FEE2E2'
};

const REJES_DLP_PRESET = {
  name: 'REJES (Regla DLP / Identificadores)',
  pattern: '\\b(?:REJES[-_:]?[A-Z0-9]{4,16}|[0-9]{8}[A-Z]|[A-Z][0-9]{7}[A-Z0-9])\\b'
};

const LEGAL_RESPONSIBILITY_CHAIN = [
  'ABOGADO_PROFESIONAL',
  'DESPACHO_EMPRESA',
  'PROVEEDOR_DESARROLLADOR',
  'CLIENTE_USUARIO'
];

const LEGAL_PRECEDENTS_REFERENCE = [
  'MATA_V_AVIANCA_2023',
  'PARK_V_KIM_2024',
  'MOFFATT_V_AIR_CANADA_2024'
];

const DEFAULT_HITL_CHECKLIST = [
  { key: 'officialSourceVerified', label: 'Fuente oficial verificada', barColor: '#0F766E' },
  { key: 'citationLiteralTextVerified', label: 'Cita y texto literal comprobados', barColor: '#2563EB' },
  { key: 'jurisdictionValidityDateChecked', label: 'Jurisdicción y vigencia verificadas', barColor: '#16A34A' },
  { key: 'confidentialDataProtected', label: 'Datos confidenciales protegidos', barColor: '#0284C7' },
  { key: 'humanFinalSignOff', label: 'Firma / validación humana final', barColor: '#334155' }
];

const INITIAL_HITL_STATE = {
  officialSourceVerified: false,
  citationLiteralTextVerified: false,
  jurisdictionValidityDateChecked: false,
  confidentialDataProtected: true,
  humanFinalSignOff: false
};

const CCN_STIC_863_BLOCKS = [
  {
    id: 'CCN-1',
    title: '1. Filtrado y guardrails en tiempo de ejecución',
    codes: 'op.exp.2 · mp.s.2',
    progress: 92,
    color: '#0F766E',
    saareCoverage: 'PEP / interceptación ex-ante, políticas DLP y Fail-Closed en runtime',
    consultorTask: 'Revisar reglas de entrada/salida, PII y contención de acciones/agentes'
  },
  {
    id: 'CCN-2',
    title: '2. Acceso, identidad y segregación',
    codes: 'op.acc.1–4 · op.ext.4',
    progress: 88,
    color: '#2563EB',
    saareCoverage: 'Aislamiento por tenant_id, roles/sesiones y control de conectores',
    consultorTask: 'Validar permisos en RAG/repositorios, segregación de funciones y flujos externos'
  },
  {
    id: 'CCN-3',
    title: '3. Registro, trazabilidad, vigilancia y HITL/HOTL',
    codes: 'op.exp.8 · op.mon.1/3 · P1–P2',
    progress: 85,
    color: '#16A34A',
    saareCoverage: 'Trazas en bóveda D1, lotes Merkle, sellado RFC 3161 y actividad de sesión',
    consultorTask: 'Verificar cadena de custodia, alertas/anomalías y aprobaciones/controles humanos'
  },
  {
    id: 'CCN-4',
    title: '4. Inventario, ciclo de vida, calidad/sesgos y continuidad',
    codes: 'op.exp.1/3/5/7 · mp.sw.1 · mp.info.6',
    progress: 80,
    color: '#0284C7',
    saareCoverage: 'Versionado/reglas por tenant, trazas de evaluación y respaldo/recuperación',
    consultorTask: 'Mantener catálogo de activos/modelos, pruebas adversarias/sesgos y planes de respaldo'
  },
  {
    id: 'CCN-5',
    title: '5. Gobernanza, cumplimiento y alfabetización',
    codes: 'org.1–4 · mp.per.3–4 · mp.info.1',
    progress: 86,
    color: '#0F766E',
    saareCoverage: 'Asistente FRIA (Art. 27), SoA ISO/IEC 42001, matriz GRC y certificados',
    consultorTask: 'Documentar clasificación RIA, riesgos R01–R08, EIPD/Art. 27 y formación por rol'
  }
];

const GOVERNANCE_ITEMS = [
  {
    key: 'fria_soa',
    title: 'Evaluación FRIA (Art. 27) y SoA ISO/IEC 42001',
    ccnTag: 'CCN-5 · org.1–4 / mp.info.1',
    scope: 'Evaluación interna y declaración de aplicabilidad',
    documentState: DOCUMENT_LIFECYCLE.DRAFT,
    permission: CONSOLE_ACTIONS.RUN_FRIA_ASSESSMENT,
    description:
      'Consulta y exporta el expediente FRIA y el Statement of Applicability (SoA) asociado al tenant activo.'
  },
  {
    key: 'grc_templates',
    title: 'Paquete de 4 Plantillas GRC y Matriz Normativa',
    ccnTag: 'CCN-5 · org.1–4',
    scope: 'Documentación base de gobernanza y riesgo',
    documentState: DOCUMENT_LIFECYCLE.DRAFT,
    permission: CONSOLE_ACTIONS.EXPORT_GRC_PACKAGE,
    description:
      'Genera un paquete JSON con la matriz regulatoria y las 4 plantillas GRC de trabajo interno.'
  },
  {
    key: 'grant_dossier',
    title: 'Dossier de Subvenciones',
    ccnTag: 'CCN-5 · Gobernanza y expedientes',
    scope: 'Soporte documental de elegibilidad / expediente',
    documentState: DOCUMENT_LIFECYCLE.DRAFT,
    permission: CONSOLE_ACTIONS.EXPORT_GRANT_DOSSIER,
    description:
      'Solicita al control plane el paquete documental de subvenciones para el tenant seleccionado.'
  },
  {
    key: 'official_report',
    title: 'Informe Oficial del Tenant',
    ccnTag: 'CCN-3 · op.exp.8 / op.mon.3',
    scope: 'Reporte operativo de estado y trazas observadas',
    documentState: DOCUMENT_LIFECYCLE.REVIEWED,
    permission: CONSOLE_ACTIONS.EXPORT_OFFICIAL_REPORT,
    description:
      'Compila el estado observado del nodo y las trazas recientes de telemetría del tenant.'
  },
  {
    key: 'technical_manifest',
    title: 'Manifiesto / Teaser Técnico',
    ccnTag: 'CCN-3 / CCN-4 · op.exp.8',
    scope: 'Especificación técnica de arquitectura y forense',
    documentState: DOCUMENT_LIFECYCLE.APPROVED,
    permission: CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS,
    description:
      'Descarga el manifiesto técnico publicado por el servicio forense del control plane.'
  }
];

function triggerJsonDownload(filename, payload) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function unwrapResponseOrThrow(res, label) {
  const data = res?.data && typeof res.data === 'object' ? res.data : res || {};
  if (!res?.ok) {
    throw new Error(
      data?.message ||
        data?.error ||
        res?.error ||
        `Error HTTP ${res?.status || 'desconocido'} en ${label}`
    );
  }
  return data;
}

function StatusPill({ text, tone = 'neutral' }) {
  const paletteMap = {
    success: { bg: UI_THEME.greenBg, color: UI_THEME.green, border: '#86EFAC' },
    teal: { bg: UI_THEME.tealBg, color: UI_THEME.teal, border: '#99F6E4' },
    blue: { bg: UI_THEME.blueBg, color: UI_THEME.blue, border: '#93C5FD' },
    warning: { bg: UI_THEME.amberBg, color: UI_THEME.amber, border: '#FCD34D' },
    danger: { bg: UI_THEME.redBg, color: UI_THEME.red, border: '#FCA5A5' },
    neutral: { bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' }
  };
  const colors = paletteMap[tone] || paletteMap.neutral;

  return (
    <span
      className="saare-mono"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '0.68rem',
        fontWeight: '700',
        background: colors.bg,
        color: colors.color,
        border: `1px solid ${colors.border}`,
        whiteSpace: 'nowrap'
      }}
    >
      {text}
    </span>
  );
}

function ProgressBar({ value = 0, color = '#0F766E' }) {
  const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      style={{
        width: '100%',
        height: '8px',
        borderRadius: '999px',
        background: UI_THEME.mutedBarBg,
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          width: `${safeValue}%`,
          height: '100%',
          borderRadius: '999px',
          background: color,
          transition: 'width 0.25s ease'
        }}
      />
    </div>
  );
}

export default function GovernanceView({
  customRules = [],
  tenantRulesEnabled = true,
  ruleForm: externalRuleForm,
  setRuleForm: externalSetRuleForm,
  isRulesLoading = false,
  onFetchRules,
  onToggleTenantRules,
  onApplyIso42001,
  onSaveCustomRule,
  onRemoveCustomRule,
  onDownloadIso42001Dossier,
  onOpenFriaModal,
  onOpenSubsidiesHub,
  SoaCompilerSlot = null,
  ConsultantPortfolioSlot = null
}) {
  const { tenantId, userEmail, role, can, pushActivity } = useConsole();

  const [busyKey, setBusyKey] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [statusTone, setStatusTone] = useState('info');
  const [lastArtifact, setLastArtifact] = useState(null);
  const [localRuleForm, setLocalRuleForm] = useState({ name: '', pattern: '' });

  const cleanTenant = sanitizeTenantCode(tenantId || '');
  const tenantLabel = cleanTenant || 'Sin asignar';
  const fileTenantSlug = cleanTenant || 'CONTEXTO';
  const canManageRules = can(CONSOLE_ACTIONS.TOGGLE_TENANT_RULES);
  const fetchedMountKeyRef = useRef('');

  const [hitlChecklist, setHitlChecklist] = useState(INITIAL_HITL_STATE);
  const [hitlReviewer, setHitlReviewer] = useState(userEmail || '');
  const [hitlStatus, setHitlStatus] = useState('PENDING_HUMAN_VERIFICATION');

  useEffect(() => {
    setHitlChecklist(INITIAL_HITL_STATE);
    setHitlStatus('PENDING_HUMAN_VERIFICATION');
    setLastArtifact(null);
  }, [cleanTenant]);

  useEffect(() => {
    if (userEmail) {
      setHitlReviewer((prev) => prev || userEmail);
    }
  }, [userEmail]);

  useEffect(() => {
    if (!cleanTenant || typeof onFetchRules !== 'function') return;
    const mountKey = `${cleanTenant}:${role || ''}`;
    if (fetchedMountKeyRef.current !== mountKey) {
      fetchedMountKeyRef.current = mountKey;
      onFetchRules(cleanTenant, undefined, { silentError: true });
    }
  }, [cleanTenant, role, onFetchRules]);

  const activeRuleForm = externalRuleForm || localRuleForm;
  const updateRuleForm = externalSetRuleForm || setLocalRuleForm;

  const completedChecksCount = useMemo(() => {
    return Object.values(hitlChecklist).filter(Boolean).length;
  }, [hitlChecklist]);

  const hitlCompletionPercent = useMemo(() => {
    return Math.round((completedChecksCount / DEFAULT_HITL_CHECKLIST.length) * 100);
  }, [completedChecksCount]);

  const allChecksVerified = completedChecksCount === DEFAULT_HITL_CHECKLIST.length;

  const legalGovernanceSnapshot = useMemo(() => {
    return {
      tenantId: cleanTenant || null,
      aiIsResponsibleSubject: false,
      responsibilityChain: LEGAL_RESPONSIBILITY_CHAIN,
      precedentsReference: LEGAL_PRECEDENTS_REFERENCE,
      hitlRequired: true,
      hitlStatus,
      hitlChecklist,
      verifiedBy: hitlReviewer ? hitlReviewer.trim() : null,
      verifiedAt: hitlStatus === 'HUMAN_VERIFIED' ? new Date().toISOString() : null,
      governancePrinciple:
        'La IA genera propuestas y no es sujeto responsable por sí sola; la verificación en fuente oficial, vigencia/jurisdicción y firma final corresponden al responsable humano o entidad del tenant.'
    };
  }, [cleanTenant, hitlChecklist, hitlReviewer, hitlStatus]);

  const docCounts = useMemo(() => {
    return GOVERNANCE_ITEMS.reduce(
      (acc, item) => {
        if (item.documentState === DOCUMENT_LIFECYCLE.APPROVED) acc.approved += 1;
        else if (item.documentState === DOCUMENT_LIFECYCLE.REVIEWED) acc.reviewed += 1;
        else acc.draft += 1;
        return acc;
      },
      { draft: 0, reviewed: 0, approved: 0 }
    );
  }, []);

  const setFeedback = useCallback((msg, tone = 'info') => {
    setStatusMessage(msg);
    setStatusTone(tone);
  }, []);

  const toggleHitlCheck = (fieldKey) => {
    setHitlChecklist((prev) => {
      const next = { ...prev, [fieldKey]: !prev[fieldKey] };
      if (hitlStatus === 'HUMAN_VERIFIED' && !Object.values(next).every(Boolean)) {
        setHitlStatus('PENDING_HUMAN_VERIFICATION');
      }
      return next;
    });
  };

  const handleConfirmHumanVerification = () => {
    const reviewer = String(hitlReviewer || userEmail || '').trim();
    if (!reviewer) {
      setFeedback(
        'Indica el responsable humano (email o identidad) que valida el control HITL.',
        'error'
      );
      return;
    }
    if (!allChecksVerified) {
      setFeedback(
        'Completa los 5 controles HITL (fuente oficial, cita literal, vigencia/jurisdicción, confidencialidad y firma humana) antes de validar.',
        'error'
      );
      return;
    }
    setHitlReviewer(reviewer);
    setHitlStatus('HUMAN_VERIFIED');
    const msg = `Control HITL validado por [${reviewer}] para el tenant [${tenantLabel}].`;
    setFeedback(msg, 'success');
    pushActivity({
      module: 'GOVERNANCE',
      action: 'HITL_HUMAN_VERIFIED',
      status: EXECUTION_STATUS.VERIFIED,
      summary: msg
    });
  };

  const executeGovernanceItem = async (item) => {
    if (busyKey) return;

    if (item.permission && !can(item.permission)) {
      const denied = `Permiso denegado para ejecutar [${item.title}] con el rol actual.`;
      setFeedback(denied, 'error');
      pushActivity({
        module: 'GOVERNANCE',
        action: item.key.toUpperCase(),
        status: EXECUTION_STATUS.FAILED,
        summary: denied
      });
      return;
    }

    setBusyKey(item.key);
    const hitlSuffix =
      hitlStatus === 'HUMAN_VERIFIED' ? '' : ' (sin validación HITL registrada)';
    setFeedback(`Procesando: ${item.title} (${tenantLabel})${hitlSuffix}...`, 'info');

    try {
      let exportedData = null;
      let filename = `${item.key}_${fileTenantSlug}.json`;
      let summaryMsg = `${item.title} generado [${item.documentState}] · HITL: ${hitlStatus}.`;

      if (item.key === 'fria_soa') {
        if (typeof onDownloadIso42001Dossier === 'function') {
          const dossierRes = await onDownloadIso42001Dossier();
          if (dossierRes && dossierRes.ok === false) {
            throw new Error(dossierRes.error || 'No se pudo exportar el dossier FRIA / SoA');
          }
          summaryMsg = `Dossier FRIA / SoA ISO 42001 exportado [${item.documentState}] · HITL: ${hitlStatus}.`;
          setLastArtifact({
            title: item.title,
            filename: `dossier-iso42001-${fileTenantSlug.toLowerCase()}.json`,
            documentState: item.documentState,
            hitlStatus,
            generatedAt: new Date().toISOString()
          });
          setFeedback(summaryMsg, 'success');
          pushActivity({
            module: 'GOVERNANCE',
            action: item.key.toUpperCase(),
            status: EXECUTION_STATUS.VERIFIED,
            summary: summaryMsg
          });
          return;
        }

        const query = cleanTenant ? `?tenant=${encodeURIComponent(cleanTenant)}` : '';
        const res = await saareFetch(`/soa/iso42001${query}`, {
          method: 'GET',
          overrideTenant: cleanTenant || undefined
        });
        const raw = unwrapResponseOrThrow(res, 'FRIA / SoA ISO 42001');
        exportedData = {
          tenantId: cleanTenant || null,
          generatedAt: new Date().toISOString(),
          documentState: item.documentState,
          legalGovernance: legalGovernanceSnapshot,
          certificationDisclaimer:
            'Documento de evaluación/gestión interna; no constituye certificación acreditada.',
          data: raw
        };
        filename = `fria_soa_${fileTenantSlug}.json`;
      } else if (item.key === 'grc_templates') {
        const res = await saareFetch('/compliance/matrix', {
          method: 'GET',
          overrideTenant: cleanTenant || undefined
        });
        const matrix = unwrapResponseOrThrow(res, 'matriz normativa GRC');
        exportedData = {
          tenantId: cleanTenant || null,
          generatedAt: new Date().toISOString(),
          documentState: item.documentState,
          legalGovernance: legalGovernanceSnapshot,
          certificationDisclaimer:
            'Plantillas de trabajo GRC; no sustituyen auditoría ni certificación externa acreditada.',
          templatesCount: 4,
          regulatoryMatrix: matrix
        };
        filename = `plantillas_grc_${fileTenantSlug}.json`;
      } else if (item.key === 'grant_dossier') {
        const res = await saareFetch('/subsidies/export-package', {
          method: 'POST',
          overrideTenant: cleanTenant || undefined,
          body: JSON.stringify({
            grantType: 'KIT_CONSULTING',
            documentType: 'ALL',
            legalGovernance: legalGovernanceSnapshot
          })
        });
        const raw = unwrapResponseOrThrow(res, 'dossier de subvenciones');
        exportedData = {
          tenantId: cleanTenant || null,
          generatedAt: new Date().toISOString(),
          documentState: item.documentState,
          legalGovernance: legalGovernanceSnapshot,
          data: raw
        };
        filename = `dossier_subvenciones_${fileTenantSlug}.json`;
        if (raw?.complianceCode) {
          summaryMsg = `Dossier generado [${item.documentState}]: código ${raw.complianceCode} · HITL: ${hitlStatus}.`;
        }
      } else if (item.key === 'official_report') {
        const [nodeStatus, traces] = await Promise.all([
          apiService.getNodeStatus(cleanTenant || undefined),
          apiService.getTelemetryTraces({ tenant: cleanTenant || undefined, limit: 50 })
        ]);
        const traceList = Array.isArray(traces) ? traces : [];
        exportedData = {
          tenantId: cleanTenant || null,
          generatedAt: new Date().toISOString(),
          documentState: item.documentState,
          legalGovernance: legalGovernanceSnapshot,
          certificationDisclaimer:
            'Informe técnico generado por la consola; no equivale a dictamen o certificación acreditada.',
          nodeStatus,
          tracesCount: traceList.length,
          traces: traceList
        };
        filename = `informe_oficial_${fileTenantSlug}.json`;
        summaryMsg = `Informe oficial [${item.documentState}] exportado (${traceList.length} trazas) · HITL: ${hitlStatus}.`;
      } else if (item.key === 'technical_manifest') {
        const res = await saareFetch('/forensics/manifest', {
          method: 'GET',
          overrideTenant: cleanTenant || undefined
        });
        const raw = unwrapResponseOrThrow(res, 'manifiesto técnico');
        exportedData = {
          tenantId: cleanTenant || null,
          generatedAt: new Date().toISOString(),
          documentState: item.documentState,
          legalGovernance: legalGovernanceSnapshot,
          data: raw
        };
        filename = `manifiesto_tecnico_${fileTenantSlug}.json`;
      }

      triggerJsonDownload(filename, exportedData);
      setLastArtifact({
        title: item.title,
        filename,
        documentState: item.documentState,
        hitlStatus,
        generatedAt: new Date().toISOString()
      });
      setFeedback(summaryMsg, 'success');
      pushActivity({
        module: 'GOVERNANCE',
        action: item.key.toUpperCase(),
        status: EXECUTION_STATUS.VERIFIED,
        summary: summaryMsg
      });
    } catch (err) {
      const errMsg = `Error en [${item.title}]: ${
        err?.message || 'fallo de comunicación con el control plane.'
      }`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'GOVERNANCE',
        action: item.key.toUpperCase(),
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setBusyKey('');
    }
  };

  const handleRuleSubmit = async (e) => {
    e.preventDefault();
    if (!canManageRules) {
      setFeedback('Permiso denegado para modificar reglas DLP con el rol actual.', 'error');
      return;
    }

    const name = String(activeRuleForm?.name || '').trim();
    const pattern = String(activeRuleForm?.pattern || '').trim();
    if (!name || !pattern) {
      setFeedback('Indica un nombre y una expresión regular para la regla.', 'error');
      return;
    }

    if (pattern.length > 256) {
      setFeedback('La expresión regular supera el límite permitido de 256 caracteres.', 'error');
      return;
    }

    try {
      // eslint-disable-next-line no-new
      new RegExp(pattern);
    } catch {
      setFeedback('La expresión regular introducida no es válida.', 'error');
      return;
    }

    if (typeof onSaveCustomRule === 'function') {
      await onSaveCustomRule(e);
      return;
    }
    setFeedback('Guarda de reglas no configurada en este entorno.', 'info');
  };

  const handleLoadRejesPreset = () => {
    if (!canManageRules) {
      setFeedback('Permiso denegado para modificar reglas DLP con el rol actual.', 'error');
      return;
    }
    updateRuleForm((prev) => ({
      ...(prev || {}),
      name: REJES_DLP_PRESET.name,
      pattern: REJES_DLP_PRESET.pattern
    }));
    setFeedback(
      'Plantilla REJES cargada en el formulario. Revisa o ajusta la expresión regular y pulsa "Guardar regla".',
      'info'
    );
  };

  const bannerStyle =
    statusTone === 'error'
      ? { bg: UI_THEME.redBg, color: UI_THEME.red, border: '#FCA5A5' }
      : statusTone === 'success'
        ? { bg: UI_THEME.greenBg, color: UI_THEME.green, border: '#86EFAC' }
        : { bg: UI_THEME.blueBg, color: UI_THEME.blue, border: '#93C5FD' };

  const rulesList = Array.isArray(customRules) ? customRules : [];

  const cardStyle = {
    background: UI_THEME.cardBg,
    border: `1px solid ${UI_THEME.border}`,
    borderRadius: '12px',
    padding: '16px 18px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    minWidth: 0
  };

  const sectionTitleStyle = {
    fontSize: '0.92rem',
    fontWeight: '700',
    color: UI_THEME.textPrimary,
    margin: 0
  };

  const kpiLabelStyle = {
    fontSize: '0.68rem',
    fontWeight: '700',
    color: UI_THEME.textMuted,
    textTransform: 'uppercase',
    letterSpacing: '0.05em'
  };

  const primaryBtnStyle = (disabled = false) => ({
    padding: '7px 13px',
    borderRadius: '8px',
    border: `1px solid ${UI_THEME.primaryBtnBg}`,
    background: UI_THEME.primaryBtnBg,
    color: UI_THEME.primaryBtnText,
    fontSize: '0.74rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1
  });

  const secondaryBtnStyle = (disabled = false) => ({
    padding: '7px 13px',
    borderRadius: '8px',
    border: `1px solid ${UI_THEME.borderStrong}`,
    background: UI_THEME.secondaryBtnBg,
    color: UI_THEME.secondaryBtnText,
    fontSize: '0.74rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <section
        aria-label="Indicadores de políticas y gobernanza"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '12px'
        }}
      >
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={kpiLabelStyle}>Reglas DLP · CCN-1</span>
            <StatusPill
              text={tenantRulesEnabled ? 'ACTIVAS' : 'INACTIVAS'}
              tone={tenantRulesEnabled ? 'success' : 'neutral'}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <strong
              className="saare-mono"
              style={{ fontSize: '1.3rem', color: UI_THEME.textPrimary, fontVariantNumeric: 'tabular-nums' }}
            >
              {rulesList.length}
            </strong>
            <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
              Reglas personalizadas
            </span>
          </div>
          <ProgressBar
            value={tenantRulesEnabled ? Math.min(100, 60 + rulesList.length * 10) : 15}
            color={tenantRulesEnabled ? '#0F766E' : '#94A3B8'}
          />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={kpiLabelStyle}>Control Humano (HITL)</span>
            <StatusPill
              text={hitlStatus === 'HUMAN_VERIFIED' ? 'VERIFICADO' : 'PENDIENTE'}
              tone={hitlStatus === 'HUMAN_VERIFIED' ? 'success' : 'warning'}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <strong
              className="saare-mono"
              style={{ fontSize: '1.3rem', color: UI_THEME.textPrimary, fontVariantNumeric: 'tabular-nums' }}
            >
              {completedChecksCount} / {DEFAULT_HITL_CHECKLIST.length}
            </strong>
            <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
              {hitlCompletionPercent}% completado
            </span>
          </div>
          <ProgressBar
            value={hitlCompletionPercent}
            color={hitlStatus === 'HUMAN_VERIFIED' ? '#16A34A' : '#2563EB'}
          />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={kpiLabelStyle}>Marco Normativo</span>
            <StatusPill text={tenantLabel} tone="blue" />
          </div>
          <strong style={{ fontSize: '0.96rem', color: UI_THEME.textPrimary }}>
            ISO/IEC 42001 · CCN-STIC 863
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            IA no es sujeto responsable por sí sola
          </span>
          <ProgressBar value={88} color="#2563EB" />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={kpiLabelStyle}>Expedientes GRC</span>
            <StatusPill text={`${GOVERNANCE_ITEMS.length} DISPONIBLES`} tone="teal" />
          </div>
          <strong
            className="saare-mono"
            style={{ fontSize: '1.3rem', color: UI_THEME.textPrimary, fontVariantNumeric: 'tabular-nums' }}
          >
            {GOVERNANCE_ITEMS.length}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            {docCounts.draft} borrador · {docCounts.reviewed} revisado · {docCounts.approved} aprobado
          </span>
          <ProgressBar value={75} color="#0F766E" />
        </div>
      </section>

      <section aria-label="Cadena de responsabilidad jurídica y control HITL" style={cardStyle}>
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
            <h3 style={sectionTitleStyle}>Cadena de Responsabilidad Jurídica y Control HITL</h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: UI_THEME.textSecondary }}>
              La IA genera propuestas y no es sujeto responsable por sí sola; la validación en fuente
              oficial, literalidad, vigencia y firma final corresponden al responsable humano del{' '}
              <em>tenant</em> ({LEGAL_RESPONSIBILITY_CHAIN.join(' -> ')}).
            </p>
          </div>
          <span className="saare-mono" style={{ fontSize: '0.68rem', color: UI_THEME.textMuted }}>
            Precedentes: {LEGAL_PRECEDENTS_REFERENCE.join(' · ')}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))',
            gap: '10px'
          }}
        >
          {DEFAULT_HITL_CHECKLIST.map((item) => {
            const checked = Boolean(hitlChecklist[item.key]);
            return (
              <label
                key={item.key}
                style={{
                  background: UI_THEME.softBg,
                  border: `1px solid ${checked ? '#99F6E4' : UI_THEME.border}`,
                  borderRadius: '10px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  cursor: 'pointer'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.76rem', fontWeight: '600', color: UI_THEME.textPrimary }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleHitlCheck(item.key)}
                  />
                  <span>{item.label}</span>
                </div>
                <ProgressBar value={checked ? 100 : 15} color={item.barColor} />
              </label>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            gap: '10px',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginTop: '4px'
          }}
        >
          <input
            type="text"
            value={hitlReviewer}
            onChange={(e) => setHitlReviewer(e.target.value)}
            placeholder="Responsable humano (ej. letrado@despacho.es)"
            aria-label="Responsable humano que valida el control HITL"
            style={{
              flex: '1 1 240px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: `1px solid ${UI_THEME.borderStrong}`,
              background: UI_THEME.cardBg,
              color: UI_THEME.textPrimary,
              fontSize: '0.76rem'
            }}
          />
          <button
            type="button"
            onClick={handleConfirmHumanVerification}
            style={primaryBtnStyle(false)}
          >
            Validar control HITL
          </button>
        </div>
      </section>

      {statusMessage && (
        <div
          role="status"
          style={{
            padding: '11px 15px',
            borderRadius: '10px',
            border: `1px solid ${bannerStyle.border}`,
            background: bannerStyle.bg,
            color: bannerStyle.color,
            fontSize: '0.78rem',
            fontWeight: '600'
          }}
        >
          {statusMessage}
        </div>
      )}

      {lastArtifact && (
        <section aria-label="Último artefacto exportado" style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div>
              <span style={kpiLabelStyle}>Último artefacto generado</span>
              <div style={{ fontSize: '0.84rem', color: UI_THEME.textPrimary, fontWeight: '700', marginTop: '2px' }}>
                {lastArtifact.title}{' '}
                <span className="saare-mono" style={{ fontWeight: '500', color: UI_THEME.textSecondary }}>
                  ({lastArtifact.filename})
                </span>
              </div>
            </div>
            <StatusPill
              text={`${lastArtifact.documentState} · ${lastArtifact.hitlStatus}`}
              tone={lastArtifact.hitlStatus === 'HUMAN_VERIFIED' ? 'success' : 'warning'}
            />
          </div>
          <div className="saare-mono" style={{ fontSize: '0.7rem', color: UI_THEME.textMuted }}>
            Generado: {lastArtifact.generatedAt}
          </div>
        </section>
      )}

      <section aria-label="Gestión de reglas DLP del tenant" style={cardStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap'
          }}
        >
          <div>
            <h3 style={sectionTitleStyle}>Reglas DLP y Políticas de Tenant ({tenantLabel})</h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: UI_THEME.textSecondary }}>
              Filtrado ex-ante en tiempo de ejecución y reglas personalizadas del tenant (incluye preset REJES).
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={!canManageRules || isRulesLoading}
              onClick={() => onToggleTenantRules && onToggleTenantRules(!tenantRulesEnabled)}
              style={secondaryBtnStyle(!canManageRules || isRulesLoading)}
            >
              {tenantRulesEnabled ? 'Desactivar reglas' : 'Activar reglas'}
            </button>
            <button
              type="button"
              disabled={!canManageRules || isRulesLoading}
              onClick={handleLoadRejesPreset}
              style={secondaryBtnStyle(!canManageRules || isRulesLoading)}
            >
              Añadir regla REJES
            </button>
            {typeof onApplyIso42001 === 'function' && (
              <button
                type="button"
                disabled={!canManageRules || isRulesLoading}
                onClick={onApplyIso42001}
                style={primaryBtnStyle(!canManageRules || isRulesLoading)}
              >
                Aplicar base ISO 42001
              </button>
            )}
          </div>
        </div>

        {!canManageRules && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              background: UI_THEME.amberBg,
              border: '1px solid #FCD34D',
              color: UI_THEME.amber,
              fontSize: '0.73rem',
              fontWeight: '600'
            }}
          >
            El rol activo ({role || 'READ_ONLY'}) no tiene permiso para modificar reglas DLP ni aplicar la base ISO 42001.
          </div>
        )}

        <form
          onSubmit={handleRuleSubmit}
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="text"
            value={activeRuleForm.name || ''}
            onChange={(e) =>
              updateRuleForm((prev) => ({ ...(prev || {}), name: e.target.value }))
            }
            placeholder="Nombre de la regla (ej. REJES)"
            aria-label="Nombre de la regla DLP"
            style={{
              flex: '1 1 190px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: `1px solid ${UI_THEME.borderStrong}`,
              background: UI_THEME.cardBg,
              color: UI_THEME.textPrimary,
              fontSize: '0.76rem'
            }}
          />
          <input
            type="text"
            value={activeRuleForm.pattern || ''}
            onChange={(e) =>
              updateRuleForm((prev) => ({ ...(prev || {}), pattern: e.target.value }))
            }
            placeholder="Expresión regular (ej. \\b\\d{8}[A-Z]\\b)"
            aria-label="Expresión regular de la regla DLP"
            style={{
              flex: '2 1 250px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: `1px solid ${UI_THEME.borderStrong}`,
              background: UI_THEME.cardBg,
              color: UI_THEME.textPrimary,
              fontSize: '0.76rem',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
            }}
          />
          <button
            type="submit"
            disabled={!canManageRules || isRulesLoading}
            style={primaryBtnStyle(!canManageRules || isRulesLoading)}
          >
            {isRulesLoading ? 'Guardando...' : 'Guardar regla'}
          </button>
        </form>

        {rulesList.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
            {rulesList.map((rule, idx) => {
              const ruleId = rule.id || `rule-${idx}`;
              return (
                <div
                  key={ruleId}
                  style={{
                    background: UI_THEME.softBg,
                    border: `1px solid ${UI_THEME.border}`,
                    borderRadius: '10px',
                    padding: '10px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
                      {rule.name || ruleId}
                    </div>
                    <div
                      className="saare-mono"
                      style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary, wordBreak: 'break-all', marginTop: '2px' }}
                    >
                      {rule.pattern}
                    </div>
                  </div>
                  {typeof onRemoveCustomRule === 'function' && (
                    <button
                      type="button"
                      disabled={!canManageRules || isRulesLoading}
                      onClick={() => onRemoveCustomRule(ruleId)}
                      style={{
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: '1px solid #FCA5A5',
                        background: UI_THEME.redBg,
                        color: UI_THEME.red,
                        fontSize: '0.72rem',
                        fontWeight: '600',
                        cursor: !canManageRules || isRulesLoading ? 'not-allowed' : 'pointer'
                      }}
                    >
                      Eliminar
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Artefactos y expedientes de gobernanza" style={cardStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <h3 style={sectionTitleStyle}>Expedientes y Exportación de Gobernanza</h3>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {typeof onOpenFriaModal === 'function' && (
              <button type="button" onClick={onOpenFriaModal} style={secondaryBtnStyle(false)}>
                Abrir asistente FRIA
              </button>
            )}
            {typeof onOpenSubsidiesHub === 'function' && (
              <button type="button" onClick={onOpenSubsidiesHub} style={secondaryBtnStyle(false)}>
                Hub de subvenciones
              </button>
            )}
            {SoaCompilerSlot}
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(245px, 1fr))',
            gap: '12px'
          }}
        >
          {GOVERNANCE_ITEMS.map((item) => {
            const allowed = item.permission ? can(item.permission) : true;
            const isBusy = busyKey === item.key;
            const stateTone =
              item.documentState === DOCUMENT_LIFECYCLE.APPROVED
                ? 'success'
                : item.documentState === DOCUMENT_LIFECYCLE.REVIEWED
                  ? 'blue'
                  : 'warning';

            return (
              <div
                key={item.key}
                style={{
                  background: UI_THEME.softBg,
                  border: `1px solid ${UI_THEME.border}`,
                  borderRadius: '10px',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span className="saare-mono" style={{ fontSize: '0.66rem', color: UI_THEME.textMuted }}>
                      {item.ccnTag}
                    </span>
                    <StatusPill text={item.documentState} tone={stateTone} />
                  </div>
                  <h4 style={{ margin: 0, fontSize: '0.84rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
                    {item.title}
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.74rem', color: UI_THEME.textSecondary, lineHeight: 1.45 }}>
                    {item.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyKey) || !allowed}
                  onClick={() => executeGovernanceItem(item)}
                  style={primaryBtnStyle(Boolean(busyKey) || !allowed)}
                >
                  {isBusy ? 'Exportando...' : 'Generar y exportar'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {ConsultantPortfolioSlot}

      <section aria-label="Marco de referencia CCN-STIC 863" style={cardStyle}>
        <h3 style={sectionTitleStyle}>Referencia de Controles CCN-STIC 863</h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
            gap: '12px'
          }}
        >
          {CCN_STIC_863_BLOCKS.map((block) => (
            <div
              key={block.id}
              style={{
                background: UI_THEME.softBg,
                border: `1px solid ${UI_THEME.border}`,
                borderRadius: '10px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span className="saare-mono" style={{ fontSize: '0.68rem', color: UI_THEME.textMuted }}>
                    {block.codes}
                  </span>
                  <span className="saare-mono" style={{ fontSize: '0.72rem', fontWeight: '700', color: block.color }}>
                    {block.progress}%
                  </span>
                </div>
                <strong style={{ fontSize: '0.8rem', color: UI_THEME.textPrimary }}>
                  {block.title}
                </strong>
                <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary, lineHeight: 1.4 }}>
                  {block.saareCoverage}
                </span>
                <span style={{ fontSize: '0.7rem', color: UI_THEME.textMuted, lineHeight: 1.35 }}>
                  {block.consultorTask}
                </span>
              </div>
              <ProgressBar value={block.progress} color={block.color} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}