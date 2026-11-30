// saare-console/src/features/governance/GovernanceView.jsx
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useConsole } from '../../context/ConsoleContext';
import { apiService, saareFetch, sanitizeTenantCode } from '../../services/apiService';
import {
  CONSOLE_ACTIONS,
  DOCUMENT_LIFECYCLE,
  EXECUTION_STATUS
} from '../../domain/contracts';

const GOV_PALETTE = {
  cardBg: '#F6F6F5',
  insetBg: '#FFFFFF',
  mutedBg: '#E4E2DC',
  primaryBtnBg: '#4A5258',
  primaryBtnText: '#F6F6F5',
  secondaryBtnBg: '#FFFFFF',
  secondaryBtnText: '#1A1D20',
  textPrimary: '#1A1D20',
  textSecondary: '#4A5258',
  textMuted: '#5C646B',
  border: '#B5B7B9',
  charcoal: '#1A1D20',
  slate: '#4A5258',
  allowBg: '#E3ECE7',
  allowText: '#1B4332',
  allowBorder: '#749C88',
  denyBg: '#F3E4E2',
  denyText: '#6B211B',
  denyBorder: '#B87A74'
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

const DEFAULT_HITL_CHECKLIST = {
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
    saareCoverage: 'PEP / interceptación ex-ante, políticas DLP y Fail-Closed en runtime',
    consultorTask: 'Revisar reglas de entrada/salida, PII y contención de acciones/agentes'
  },
  {
    id: 'CCN-2',
    title: '2. Acceso, identidad y segregación',
    codes: 'op.acc.1–4 · op.ext.4',
    saareCoverage: 'Aislamiento por tenant_id, roles/sesiones y control de conectores',
    consultorTask: 'Validar permisos en RAG/repositorios, segregación de funciones y flujos externos'
  },
  {
    id: 'CCN-3',
    title: '3. Registro, trazabilidad, vigilancia y HITL/HOTL',
    codes: 'op.exp.8 · op.mon.1/3 · P1–P2',
    saareCoverage: 'Trazas en bóveda D1, lotes Merkle, sellado RFC 3161 y actividad de sesión',
    consultorTask: 'Verificar cadena de custodia, alertas/anomalías y aprobaciones/controles humanos'
  },
  {
    id: 'CCN-4',
    title: '4. Inventario, ciclo de vida, calidad/sesgos y continuidad',
    codes: 'op.exp.1/3/5/7 · mp.sw.1 · mp.info.6',
    saareCoverage: 'Versionado/reglas por tenant, trazas de evaluación y respaldo/recuperación',
    consultorTask: 'Mantener catálogo de activos/modelos, pruebas adversarias/sesgos y planes de respaldo'
  },
  {
    id: 'CCN-5',
    title: '5. Gobernanza, cumplimiento y alfabetización',
    codes: 'org.1–4 · mp.per.3–4 · mp.info.1',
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

export default function GovernanceView({
  customRules = [],
  tenantRulesEnabled = true,
  ruleForm: externalRuleForm,
  setRuleForm: externalSetRuleForm,
  isRulesLoading = false,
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
  const { tenantId, userEmail, can, pushActivity } = useConsole();

  const [busyKey, setBusyKey] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [statusTone, setStatusTone] = useState('info');
  const [lastArtifact, setLastArtifact] = useState(null);
  const [localRuleForm, setLocalRuleForm] = useState({ name: '', pattern: '' });

  const cleanTenant = sanitizeTenantCode(tenantId || '');
  const tenantLabel = cleanTenant || 'Sin asignar';
  const fileTenantSlug = cleanTenant || 'CONTEXTO';
  const canManageRules = can(CONSOLE_ACTIONS.TOGGLE_TENANT_RULES);

  const [hitlChecklist, setHitlChecklist] = useState(DEFAULT_HITL_CHECKLIST);
  const [hitlReviewer, setHitlReviewer] = useState(userEmail || '');
  const [hitlStatus, setHitlStatus] = useState('PENDING_HUMAN_VERIFICATION');

  useEffect(() => {
    setHitlChecklist(DEFAULT_HITL_CHECKLIST);
    setHitlStatus('PENDING_HUMAN_VERIFICATION');
    setLastArtifact(null);
  }, [cleanTenant]);

  useEffect(() => {
    if (userEmail) {
      setHitlReviewer((prev) => prev || userEmail);
    }
  }, [userEmail]);

  const activeRuleForm = externalRuleForm || localRuleForm;
  const updateRuleForm = externalSetRuleForm || setLocalRuleForm;

  const allChecksVerified = useMemo(() => {
    return Object.values(hitlChecklist).every(Boolean);
  }, [hitlChecklist]);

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

  const bannerColor =
    statusTone === 'error'
      ? GOV_PALETTE.denyText
      : statusTone === 'success'
        ? GOV_PALETTE.allowText
        : GOV_PALETTE.textPrimary;
  const bannerBg =
    statusTone === 'error'
      ? GOV_PALETTE.denyBg
      : statusTone === 'success'
        ? GOV_PALETTE.allowBg
        : GOV_PALETTE.cardBg;
  const bannerBorder =
    statusTone === 'error'
      ? GOV_PALETTE.denyBorder
      : statusTone === 'success'
        ? GOV_PALETTE.allowBorder
        : GOV_PALETTE.slate;

  const rulesList = Array.isArray(customRules) ? customRules : [];

  const cardStyle = {
    background: GOV_PALETTE.cardBg,
    border: `1px solid ${GOV_PALETTE.border}`,
    borderRadius: '10px',
    padding: '14px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    minWidth: 0
  };

  const labelStyle = {
    fontSize: '10px',
    fontWeight: '800',
    color: GOV_PALETTE.textMuted,
    textTransform: 'uppercase',
    letterSpacing: '0.06em'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <section
        aria-label="Indicadores de políticas y gobernanza"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '12px'
        }}
      >
        <div style={cardStyle}>
          <span style={labelStyle}>Reglas DLP · CCN-1 (op.exp.2)</span>
          <strong
            className="saare-mono"
            style={{
              fontSize: '1.2rem',
              color: tenantRulesEnabled ? GOV_PALETTE.allowText : GOV_PALETTE.textSecondary,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {tenantRulesEnabled ? 'ACTIVAS' : 'INACTIVAS'}
          </strong>
          <span style={{ fontSize: '0.72rem', color: GOV_PALETTE.textSecondary }}>
            Reglas personalizadas: {rulesList.length}
          </span>
        </div>

        <div style={cardStyle}>
          <span style={labelStyle}>Control humano (HITL)</span>
          <strong
            className="saare-mono"
            style={{
              fontSize: '0.95rem',
              color: hitlStatus === 'HUMAN_VERIFIED' ? GOV_PALETTE.allowText : GOV_PALETTE.denyText
            }}
          >
            {hitlStatus}
          </strong>
          <span style={{ fontSize: '0.72rem', color: GOV_PALETTE.textSecondary }}>
            IA no es sujeto responsable · Tenant: {tenantLabel}
          </span>
        </div>

        <div style={cardStyle}>
          <span style={labelStyle}>Contexto normativo</span>
          <strong
            className="saare-mono"
            style={{ fontSize: '0.9rem', color: GOV_PALETTE.textPrimary }}
          >
            ISO/IEC 42001 · CCN-STIC 863
          </strong>
          <span style={{ fontSize: '0.72rem', color: GOV_PALETTE.textSecondary }}>
            Tenant: {tenantLabel}
          </span>
        </div>

        <div style={cardStyle}>
          <span style={labelStyle}>Artefactos GRC</span>
          <strong
            className="saare-mono"
            style={{
              fontSize: '1.2rem',
              color: GOV_PALETTE.textPrimary,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {GOVERNANCE_ITEMS.length}
          </strong>
          <span style={{ fontSize: '0.72rem', color: GOV_PALETTE.textSecondary }}>
            {docCounts.draft} borrador · {docCounts.reviewed} revisado · {docCounts.approved} aprobado
          </span>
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
          <span style={labelStyle}>Cadena de responsabilidad jurídica, precedentes y control HITL</span>
          <span className="saare-mono" style={{ fontSize: '0.68rem', color: GOV_PALETTE.textMuted }}>
            Precedentes: {LEGAL_PRECEDENTS_REFERENCE.join(' · ')}
          </span>
        </div>

        <p style={{ margin: 0, fontSize: '0.74rem', color: GOV_PALETTE.textSecondary, lineHeight: 1.45 }}>
          <strong style={{ color: GOV_PALETTE.textPrimary }}>Principio vinculante:</strong> la IA propone
          borradores o análisis y <strong>no es sujeto responsable por sí sola</strong>; la verificación en
          fuente oficial, literalidad, vigencia/jurisdicción y firma final recaen en la cadena de
          responsabilidad del <em>tenant</em> ({LEGAL_RESPONSIBILITY_CHAIN.join(' -> ')}).
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '8px'
          }}
        >
          <label
            style={{
              background: GOV_PALETTE.insetBg,
              border: `1px solid ${GOV_PALETTE.border}`,
              borderRadius: '6px',
              padding: '8px 10px',
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={hitlChecklist.officialSourceVerified}
              onChange={() => toggleHitlCheck('officialSourceVerified')}
            />
            <span>Fuente oficial verificada</span>
          </label>

          <label
            style={{
              background: GOV_PALETTE.insetBg,
              border: `1px solid ${GOV_PALETTE.border}`,
              borderRadius: '6px',
              padding: '8px 10px',
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={hitlChecklist.citationLiteralTextVerified}
              onChange={() => toggleHitlCheck('citationLiteralTextVerified')}
            />
            <span>Cita y texto literal comprobados</span>
          </label>

          <label
            style={{
              background: GOV_PALETTE.insetBg,
              border: `1px solid ${GOV_PALETTE.border}`,
              borderRadius: '6px',
              padding: '8px 10px',
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={hitlChecklist.jurisdictionValidityDateChecked}
              onChange={() => toggleHitlCheck('jurisdictionValidityDateChecked')}
            />
            <span>Jurisdicción y vigencia verificadas</span>
          </label>

          <label
            style={{
              background: GOV_PALETTE.insetBg,
              border: `1px solid ${GOV_PALETTE.border}`,
              borderRadius: '6px',
              padding: '8px 10px',
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={hitlChecklist.confidentialDataProtected}
              onChange={() => toggleHitlCheck('confidentialDataProtected')}
            />
            <span>Datos confidenciales protegidos</span>
          </label>

          <label
            style={{
              background: GOV_PALETTE.insetBg,
              border: `1px solid ${GOV_PALETTE.border}`,
              borderRadius: '6px',
              padding: '8px 10px',
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={hitlChecklist.humanFinalSignOff}
              onChange={() => toggleHitlCheck('humanFinalSignOff')}
            />
            <span>Firma / validación humana final</span>
          </label>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '8px',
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
              flex: '1 1 220px',
              padding: '7px 10px',
              borderRadius: '6px',
              border: `1px solid ${GOV_PALETTE.border}`,
              background: GOV_PALETTE.insetBg,
              color: GOV_PALETTE.textPrimary,
              fontSize: '0.75rem'
            }}
          />
          <button
            type="button"
            onClick={handleConfirmHumanVerification}
            style={{
              padding: '7px 12px',
              borderRadius: '6px',
              border: `1px solid ${GOV_PALETTE.charcoal}`,
              background: GOV_PALETTE.primaryBtnBg,
              color: GOV_PALETTE.primaryBtnText,
              fontSize: '0.72rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            Validar control HITL
          </button>
        </div>
      </section>

      {statusMessage && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            border: `1px solid ${bannerBorder}`,
            background: bannerBg,
            color: bannerColor,
            fontSize: '0.76rem',
            fontWeight: '600'
          }}
        >
          {statusMessage}
        </div>
      )}

      {lastArtifact && (
        <section aria-label="Último artefacto exportado" style={cardStyle}>
          <span style={labelStyle}>Último artefacto generado</span>
          <div style={{ fontSize: '0.78rem', color: GOV_PALETTE.textPrimary, fontWeight: '700' }}>
            {lastArtifact.title}{' '}
            <span className="saare-mono" style={{ fontWeight: '500', color: GOV_PALETTE.textSecondary }}>
              ({lastArtifact.filename})
            </span>
          </div>
          <div className="saare-mono" style={{ fontSize: '0.7rem', color: GOV_PALETTE.textSecondary }}>
            Estado: {lastArtifact.documentState} · HITL: {lastArtifact.hitlStatus} ·{' '}
            {lastArtifact.generatedAt}
          </div>
        </section>
      )}

      <section aria-label="Gestión de reglas DLP del tenant" style={cardStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <span style={labelStyle}>Reglas DLP y políticas de tenant ({tenantLabel})</span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={!canManageRules || isRulesLoading}
              onClick={() => onToggleTenantRules && onToggleTenantRules(!tenantRulesEnabled)}
              style={{
                padding: '6px 11px',
                borderRadius: '6px',
                border: `1px solid ${GOV_PALETTE.border}`,
                background: GOV_PALETTE.secondaryBtnBg,
                color: GOV_PALETTE.secondaryBtnText,
                fontSize: '0.72rem',
                fontWeight: '700',
                cursor: !canManageRules || isRulesLoading ? 'not-allowed' : 'pointer',
                opacity: !canManageRules || isRulesLoading ? 0.55 : 1
              }}
            >
              {tenantRulesEnabled ? 'Desactivar reglas' : 'Activar reglas'}
            </button>
            {typeof onApplyIso42001 === 'function' && (
              <button
                type="button"
                disabled={!canManageRules || isRulesLoading}
                onClick={onApplyIso42001}
                style={{
                  padding: '6px 11px',
                  borderRadius: '6px',
                  border: `1px solid ${GOV_PALETTE.charcoal}`,
                  background: GOV_PALETTE.primaryBtnBg,
                  color: GOV_PALETTE.primaryBtnText,
                  fontSize: '0.72rem',
                  fontWeight: '700',
                  cursor: !canManageRules || isRulesLoading ? 'not-allowed' : 'pointer',
                  opacity: !canManageRules || isRulesLoading ? 0.55 : 1
                }}
              >
                Aplicar base ISO 42001
              </button>
            )}
          </div>
        </div>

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
            placeholder="Nombre de la regla"
            aria-label="Nombre de la regla DLP"
            style={{
              flex: '1 1 180px',
              padding: '7px 10px',
              borderRadius: '6px',
              border: `1px solid ${GOV_PALETTE.border}`,
              background: GOV_PALETTE.insetBg,
              color: GOV_PALETTE.textPrimary,
              fontSize: '0.75rem'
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
              flex: '2 1 240px',
              padding: '7px 10px',
              borderRadius: '6px',
              border: `1px solid ${GOV_PALETTE.border}`,
              background: GOV_PALETTE.insetBg,
              color: GOV_PALETTE.textPrimary,
              fontSize: '0.75rem',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
            }}
          />
          <button
            type="submit"
            disabled={!canManageRules || isRulesLoading}
            style={{
              padding: '7px 12px',
              borderRadius: '6px',
              border: `1px solid ${GOV_PALETTE.charcoal}`,
              background: GOV_PALETTE.primaryBtnBg,
              color: GOV_PALETTE.primaryBtnText,
              fontSize: '0.72rem',
              fontWeight: '700',
              cursor: !canManageRules || isRulesLoading ? 'not-allowed' : 'pointer',
              opacity: !canManageRules || isRulesLoading ? 0.55 : 1
            }}
          >
            {isRulesLoading ? 'Guardando...' : 'Guardar regla'}
          </button>
        </form>

        {rulesList.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
            {rulesList.map((rule, idx) => {
              const ruleId = rule.id || `rule-${idx}`;
              return (
                <div
                  key={ruleId}
                  style={{
                    background: GOV_PALETTE.insetBg,
                    border: `1px solid ${GOV_PALETTE.border}`,
                    borderRadius: '6px',
                    padding: '8px 10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: '700', color: GOV_PALETTE.textPrimary }}>
                      {rule.name || ruleId}
                    </div>
                    <div
                      className="saare-mono"
                      style={{ fontSize: '0.7rem', color: GOV_PALETTE.textSecondary, wordBreak: 'break-all' }}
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
                        padding: '5px 9px',
                        borderRadius: '5px',
                        border: `1px solid ${GOV_PALETTE.denyBorder}`,
                        background: GOV_PALETTE.denyBg,
                        color: GOV_PALETTE.denyText,
                        fontSize: '0.68rem',
                        fontWeight: '700',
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
          <span style={labelStyle}>Expedientes y exportación de gobernanza</span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {typeof onOpenFriaModal === 'function' && (
              <button
                type="button"
                onClick={onOpenFriaModal}
                style={{
                  padding: '6px 11px',
                  borderRadius: '6px',
                  border: `1px solid ${GOV_PALETTE.border}`,
                  background: GOV_PALETTE.secondaryBtnBg,
                  color: GOV_PALETTE.secondaryBtnText,
                  fontSize: '0.72rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Abrir asistente FRIA
              </button>
            )}
            {typeof onOpenSubsidiesHub === 'function' && (
              <button
                type="button"
                onClick={onOpenSubsidiesHub}
                style={{
                  padding: '6px 11px',
                  borderRadius: '6px',
                  border: `1px solid ${GOV_PALETTE.border}`,
                  background: GOV_PALETTE.secondaryBtnBg,
                  color: GOV_PALETTE.secondaryBtnText,
                  fontSize: '0.72rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Hub de subvenciones
              </button>
            )}
            {SoaCompilerSlot}
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '10px'
          }}
        >
          {GOVERNANCE_ITEMS.map((item) => {
            const allowed = item.permission ? can(item.permission) : true;
            const isBusy = busyKey === item.key;
            return (
              <div
                key={item.key}
                style={{
                  background: GOV_PALETTE.insetBg,
                  border: `1px solid ${GOV_PALETTE.border}`,
                  borderRadius: '8px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="saare-mono" style={{ fontSize: '0.66rem', color: GOV_PALETTE.textMuted }}>
                    {item.ccnTag} · {item.documentState}
                  </span>
                  <h4 style={{ margin: 0, fontSize: '0.82rem', fontWeight: '700', color: GOV_PALETTE.textPrimary }}>
                    {item.title}
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.72rem', color: GOV_PALETTE.textSecondary, lineHeight: 1.4 }}>
                    {item.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyKey) || !allowed}
                  onClick={() => executeGovernanceItem(item)}
                  style={{
                    padding: '7px 11px',
                    borderRadius: '6px',
                    border: `1px solid ${GOV_PALETTE.charcoal}`,
                    background: GOV_PALETTE.primaryBtnBg,
                    color: GOV_PALETTE.primaryBtnText,
                    fontSize: '0.72rem',
                    fontWeight: '700',
                    cursor: Boolean(busyKey) || !allowed ? 'not-allowed' : 'pointer',
                    opacity: Boolean(busyKey) || !allowed ? 0.5 : 1
                  }}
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
        <span style={labelStyle}>Referencia de controles CCN-STIC 863</span>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '8px'
          }}
        >
          {CCN_STIC_863_BLOCKS.map((block) => (
            <div
              key={block.id}
              style={{
                background: GOV_PALETTE.insetBg,
                border: `1px solid ${GOV_PALETTE.border}`,
                borderRadius: '6px',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
            >
              <strong style={{ fontSize: '0.74rem', color: GOV_PALETTE.textPrimary }}>
                {block.title}
              </strong>
              <span className="saare-mono" style={{ fontSize: '0.66rem', color: GOV_PALETTE.textMuted }}>
                {block.codes}
              </span>
              <span style={{ fontSize: '0.7rem', color: GOV_PALETTE.textSecondary }}>
                {block.saareCoverage}
              </span>
              <span style={{ fontSize: '0.68rem', color: GOV_PALETTE.textMuted }}>
                {block.consultorTask}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}