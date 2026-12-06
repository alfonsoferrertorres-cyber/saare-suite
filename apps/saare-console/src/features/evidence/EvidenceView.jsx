// saare-console/src/features/evidence/EvidenceView.jsx
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useConsole, normalizeConsoleTenantId } from '../../context/ConsoleContext';
import { sanitizeTenantCode } from '../../services/apiService';
import { CONSOLE_ACTIONS } from '../../domain/contracts';
import { SAARE_CONFIG } from '../../config/saareState';
import StatusPill from '../../components/StatusPill';
import { UI_THEME } from '../../config/uiTheme';

function cleanTenantValue(val) {
  const raw = String(val || '').trim();
  if (!raw) return '';
  if (typeof sanitizeTenantCode === 'function') {
    return sanitizeTenantCode(raw);
  }
  return normalizeConsoleTenantId(raw);
}

function normalizeDecision(ev) {
  return String(ev?.decision || ev?.verdict || '').trim().toUpperCase();
}

function extractEvidenceHash(ev) {
  if (!ev) return '';
  return (
    ev.hash ||
    ev.merkleRoot ||
    ev.merkle_root ||
    ev.leafHash ||
    ev.ms3v_hash ||
    ev.rawJson?.ms3v_hash ||
    ev.rawJson?.hash ||
    ev.rawJson?.merkleRoot ||
    ev.rawJson?.merkle_root ||
    ''
  );
}

function extractEvidenceTenant(ev, fallbackTenant = '') {
  if (!ev) return fallbackTenant;
  return (
    cleanTenantValue(
      ev.tenant ||
        ev.tenantId ||
        ev.tenant_id ||
        ev.rawJson?.tenant_id ||
        ev.rawJson?.tenantId ||
        ev.rawJson?.tenant
    ) || fallbackTenant
  );
}

function extractEvidenceReason(ev) {
  if (!ev) return 'Sin detalle adicional';
  return (
    ev.reason ||
    ev.policy ||
    ev.ruleName ||
    ev.rawJson?.reason ||
    ev.rawJson?.policy ||
    ev.rawJson?.verdictReason ||
    (normalizeDecision(ev) === 'DENY'
      ? 'Bloqueo preventivo por regla o umbral de seguridad'
      : 'Evaluación conforme sin incidencia crítica')
  );
}

function resolveBatchMetadata(batch) {
  if (!batch || typeof batch !== 'object') {
    return { batchId: '', merkleRoot: '', sealStatus: '', isSealed: false };
  }
  const batchId = String(batch.batchId || batch.batch_id || batch.id || '').trim();
  const merkleRoot = String(
    batch.merkleRoot || batch.merkle_root || batch.rootHash || batch.root || ''
  ).trim();
  const sealStatus = String(
    batch.timestampSeal?.status || batch.timestamp_seal?.status || batch.tsaStatus || ''
  ).trim();
  const isSealed = Boolean(batchId || merkleRoot || sealStatus.toUpperCase() === 'SEALED');

  return { batchId, merkleRoot, sealStatus, isSealed };
}

function normalizeBridgeTraceItem(item, fallbackTenant = '') {
  if (!item || typeof item !== 'object') return null;

  const id = String(item.id || item.evidence_id || item.trace_id || '').trim();
  if (!id) return null;

  const rawTs = item.timestamp || item.rawTimestamp || new Date().toISOString();
  const parsedDate = new Date(rawTs);
  const timeStr = Number.isNaN(parsedDate.getTime())
    ? String(item.time || '—')
    : parsedDate.toLocaleTimeString();

  const decision = String(
    item.decision ||
      (String(item.verdict || '').toUpperCase().includes('RECHAZ') ? 'DENY' : 'ALLOW')
  )
    .trim()
    .toUpperCase();

  const itemTenant = extractEvidenceTenant(item, fallbackTenant);
  const resolvedHash = item.ms3v_hash || item.merkleRoot || item.merkle_root || item.hash || '';

  return {
    id,
    evidenceId: String(item.evidence_id || item.evidenceId || id).trim(),
    time: item.time || timeStr,
    rawTimestamp: rawTs,
    cat: item.cat || (decision === 'DENY' ? 'POLICY_DENY' : 'EX_ANTE_L7'),
    prompt: item.prompt || item.sanitizedPrompt || '(Sin instrucción)',
    verdict: item.verdict || decision,
    decision,
    tenant: itemTenant,
    merkleRoot: resolvedHash,
    hash: resolvedHash,
    rawJson: item.rawJson || item.raw || item
  };
}

function ProgressBar({ value = 0, color = UI_THEME.teal }) {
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

export default function EvidenceView({
  evidences = [],
  forensicBatch = null,
  isSealingBatch = false,
  inclusionStatusByEvidence = {},
  isFetchingVault = false,
  onSyncVault,
  onSealForensicBatch,
  onDownloadForensicBatchBundle,
  onDownloadTsaToken,
  onVerifyEvidenceInclusion,
  onOpenPdfReport,
  onExportTracesJson,
  onExportSovereigntyCert,
  onSelectEvidence
}) {
  const { tenantId, can } = useConsole();

  const [decisionFilter, setDecisionFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [showRawJson, setShowRawJson] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [bridgeTraces, setBridgeTraces] = useState([]);
  const [localInclusionMap, setLocalInclusionMap] = useState({});
  const [verifyingId, setVerifyingId] = useState('');

  const onSelectEvidenceRef = useRef(onSelectEvidence);
  useEffect(() => {
    onSelectEvidenceRef.current = onSelectEvidence;
  }, [onSelectEvidence]);

  const cleanTenant = cleanTenantValue(tenantId || '');
  const canVerify = can(CONSOLE_ACTIONS.VERIFY_SIGNATURE) || can(CONSOLE_ACTIONS.SYNC_VAULT);

  const requestBridgeTraces = useCallback((targetTenant) => {
    if (typeof window === 'undefined') return;
    const msg = {
      source: 'SAARE_CONSOLE_WEB',
      type: 'SAARE_GET_EVIDENCE_TRACES',
      payload: targetTenant ? { tenantId: targetTenant } : {}
    };
    try {
      window.postMessage(msg, window.location.origin);
    } catch {
      // Ignorar si no hay receptor
    }
    try {
      window.dispatchEvent(new CustomEvent('saare:console:bridge', { detail: msg }));
    } catch {
      // Ignorar errores de evento
    }
  }, []);

  useEffect(() => {
    requestBridgeTraces(cleanTenant);
  }, [cleanTenant, requestBridgeTraces]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const ingestTracesPayload = (detail) => {
      if (!detail || detail.source !== 'SAARE_L7_EXTENSION') return;
      if (
        detail.type !== 'SAARE_EVIDENCE_TRACES_STATE' &&
        detail.type !== 'SAARE_INSPECT_PROMPT_RESULT'
      ) {
        return;
      }

      const incomingList = Array.isArray(detail.traces) ? detail.traces : [];
      if (incomingList.length > 0) {
        const msgTenant = cleanTenantValue(detail.tenantId || '');
        const normalized = incomingList
          .map((item) => normalizeBridgeTraceItem(item, msgTenant || cleanTenant))
          .filter(Boolean);

        setBridgeTraces((prev) => {
          const map = new Map();
          normalized.forEach((item) => map.set(item.evidenceId || item.id, item));
          prev.forEach((item) => {
            const key = item.evidenceId || item.id;
            if (!map.has(key)) map.set(key, item);
          });
          return Array.from(map.values()).slice(0, 300);
        });
      }
    };

    const onWindowMessage = (event) => {
      if (event.source !== window) return;
      ingestTracesPayload(event.data);
    };

    const onCustomEvent = (event) => {
      ingestTracesPayload(event?.detail);
    };

    window.addEventListener('message', onWindowMessage);
    window.addEventListener('saare:extension:bridge', onCustomEvent);
    return () => {
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('saare:extension:bridge', onCustomEvent);
    };
  }, [cleanTenant]);

  const effectiveInclusionMap = useMemo(
    () => ({
      ...(inclusionStatusByEvidence || {}),
      ...localInclusionMap
    }),
    [inclusionStatusByEvidence, localInclusionMap]
  );

  const activeBatch = forensicBatch || null;
  const batchMeta = useMemo(() => resolveBatchMetadata(activeBatch), [activeBatch]);

  // Muestra todas las evidencias disponibles sin exigir coincidencia de tenant
  const allEvidences = useMemo(() => {
    const primaryList = Array.isArray(evidences) ? evidences : [];
    const mergedMap = new Map();

    bridgeTraces.forEach((item, idx) => {
      const key = String(item.evidenceId || item.id || `bridge_${idx}`).trim();
      if (key) {
        mergedMap.set(key, {
          ...item,
          id: String(item.id || key).trim(),
          evidenceId: String(item.evidenceId || key).trim(),
          tenant: extractEvidenceTenant(item, cleanTenant)
        });
      }
    });

    primaryList.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const key = String(item.evidenceId || item.id || `ev_${idx}`).trim();
      const evTenant = extractEvidenceTenant(item, cleanTenant);
      mergedMap.set(key, {
        ...(mergedMap.get(key) || {}),
        ...item,
        id: String(item.id || key).trim(),
        evidenceId: String(item.evidenceId || key).trim(),
        tenant: evTenant
      });
    });

    return Array.from(mergedMap.values());
  }, [evidences, bridgeTraces, cleanTenant]);

  const filteredEvidences = useMemo(() => {
    const q = String(searchQuery || '').trim().toLowerCase();
    return allEvidences.filter((ev) => {
      const decision = normalizeDecision(ev);
      if (decisionFilter !== 'ALL' && decision !== decisionFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        ev?.id,
        ev?.evidenceId,
        ev?.cat,
        ev?.prompt,
        ev?.verdict,
        ev?.tenant,
        ev?.merkleRoot,
        extractEvidenceHash(ev)
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allEvidences, decisionFilter, searchQuery]);

  useEffect(() => {
    if (selectedId && !filteredEvidences.some((ev) => ev.id === selectedId)) {
      setSelectedId('');
      setShowRawJson(false);
    }
  }, [filteredEvidences, selectedId]);

  const deniedCount = useMemo(
    () => allEvidences.filter((ev) => normalizeDecision(ev) === 'DENY').length,
    [allEvidences]
  );

  const allowedCount = useMemo(
    () => allEvidences.filter((ev) => normalizeDecision(ev) === 'ALLOW').length,
    [allEvidences]
  );

  const verifiedCount = useMemo(() => {
    const ids = new Set(allEvidences.map((ev) => ev.id));
    return Object.entries(effectiveInclusionMap).filter(
      ([id, status]) => ids.has(id) && status === 'VERIFIED'
    ).length;
  }, [effectiveInclusionMap, allEvidences]);

  const hasBatch = batchMeta.isSealed;
  const canSealBatch = allEvidences.length > 0 && !isSealingBatch;

  const verificationPct =
    allEvidences.length > 0 ? Math.round((verifiedCount / allEvidences.length) * 100) : 0;

  const selectedEvidence = useMemo(
    () => filteredEvidences.find((ev) => ev.id === selectedId) || null,
    [filteredEvidences, selectedId]
  );

  const handleSelectRow = (ev) => {
    const nextId = selectedId === ev.id ? '' : ev.id;
    setSelectedId(nextId);
    setCopiedHash(false);
    if (!nextId) {
      setShowRawJson(false);
    }
    if (typeof onSelectEvidenceRef.current === 'function') {
      if (!nextId) {
        onSelectEvidenceRef.current(null);
      } else {
        const decision = normalizeDecision(ev);
        onSelectEvidenceRef.current({
          ...ev,
          id: ev.id,
          evidenceId: ev.evidenceId || ev.id,
          verdict: ev.verdict || ev.decision || 'N/A',
          lifecycle: decision === 'DENY' ? 'SANITIZED_EX_ANTE' : 'RECORDED',
          hash: extractEvidenceHash(ev),
          raw: ev
        });
      }
    }
  };

  const handleCopyHash = async (hashValue) => {
    const cleanHash = String(hashValue || '').trim();
    if (!cleanHash || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(cleanHash);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      setCopiedHash(false);
    }
  };

  const handleSyncVaultClick = () => {
    requestBridgeTraces(cleanTenant);
    if (typeof onSyncVault === 'function') {
      onSyncVault(cleanTenant || undefined);
    }
  };

  const handleVerifyClick = async (ev) => {
    if (!canVerify || !hasBatch || typeof onVerifyEvidenceInclusion !== 'function' || verifyingId) {
      return;
    }
    setVerifyingId(ev.id);
    setActionNotice(`Verificando prueba de inclusión Merkle para ${ev.id}...`);
    try {
      const res = await onVerifyEvidenceInclusion(ev);
      if (typeof res === 'string' && res.trim()) {
        const normalizedStatus = res.trim().toUpperCase();
        setLocalInclusionMap((prev) => ({ ...prev, [ev.id]: normalizedStatus }));
        setActionNotice(`Verificación de ${ev.id}: ${normalizedStatus}`);
      } else if (res && typeof res === 'object' && res.status) {
        const normalizedStatus = String(res.status).trim().toUpperCase();
        setLocalInclusionMap((prev) => ({ ...prev, [ev.id]: normalizedStatus }));
        setActionNotice(`Verificación de ${ev.id}: ${normalizedStatus}`);
      } else {
        setActionNotice(`Comprobación de inclusión enviada para ${ev.id}.`);
      }
    } catch (err) {
      setActionNotice(err?.message || `Error al verificar la inclusión de ${ev.id}.`);
    } finally {
      setVerifyingId('');
    }
  };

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

  const labelStyle = {
    fontSize: '0.68rem',
    fontWeight: '700',
    color: UI_THEME.textMuted,
    textTransform: 'uppercase',
    letterSpacing: '0.05em'
  };

  const primaryBtnStyle = (disabled = false) => ({
    padding: '7px 13px',
    borderRadius: '8px',
    background: disabled ? UI_THEME.mutedBarBg : UI_THEME.primaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.primaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.primaryBtnBg}`,
    fontSize: '0.73rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  const secondaryBtnStyle = (disabled = false) => ({
    padding: '7px 12px',
    borderRadius: '8px',
    background: UI_THEME.secondaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.secondaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.borderStrong}`,
    fontSize: '0.73rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  const selectedHash = extractEvidenceHash(selectedEvidence);
  const selectedReason = extractEvidenceReason(selectedEvidence);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <section
        aria-label="Resumen de evidencias e integridad criptográfica"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '12px'
        }}
      >
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Evidencias registradas</span>
            <StatusPill tone="teal" mono size="xs" style={{ fontWeight: '700' }}>
              {allEvidences.length} TOTAL
            </StatusPill>
          </div>
          <strong
            className="saare-mono"
            style={{
              fontSize: '1.3rem',
              color: UI_THEME.textPrimary,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {allEvidences.length}
          </strong>
          <span
            style={{
              fontSize: '0.72rem',
              color: UI_THEME.textSecondary,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            Permitidas: {allowedCount} · Denegadas: {deniedCount}
          </span>
          <ProgressBar
            value={allEvidences.length > 0 ? Math.round((allowedCount / allEvidences.length) * 100) : 0}
            color={UI_THEME.teal}
          />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Verificaciones de integridad</span>
            <StatusPill
              tone={verificationPct === 100 && allEvidences.length > 0 ? 'green' : 'blue'}
              mono
              size="xs"
              style={{ fontWeight: '700' }}
            >
              {verificationPct}%
            </StatusPill>
          </div>
          <strong
            className="saare-mono"
            style={{
              fontSize: '1.3rem',
              color: UI_THEME.textPrimary,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {verifiedCount} / {allEvidences.length}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            {verifiedCount === 0 && allEvidences.length > 0
              ? 'Sin verificaciones ejecutadas aún'
              : 'Pruebas verificadas en sesión'}
          </span>
          <ProgressBar value={verificationPct} color={UI_THEME.blue} />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Lote Merkle y TSA</span>
            <StatusPill
              tone={hasBatch ? 'green' : 'amber'}
              mono
              size="xs"
              style={{ fontWeight: '700' }}
            >
              {hasBatch ? 'SELLADO' : 'SIN LOTE'}
            </StatusPill>
          </div>
          <strong
            className="saare-mono"
            style={{ fontSize: '1rem', color: UI_THEME.textPrimary }}
          >
            {hasBatch ? batchMeta.batchId || 'LOTE_ACTIVO' : 'SIN_LOTE'}
          </strong>
          <span
            className="saare-mono"
            style={{
              fontSize: '0.7rem',
              color: UI_THEME.textSecondary,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {batchMeta.merkleRoot
              ? `Raíz: ${batchMeta.merkleRoot}`
              : 'Sin lote consolidado aún (pendiente de sellado)'}
          </span>
          <ProgressBar value={hasBatch ? 100 : 20} color={UI_THEME.green} />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Sellado temporal TSA</span>
            <StatusPill
              tone={batchMeta.sealStatus ? 'green' : 'neutral'}
              mono
              size="xs"
              style={{ fontWeight: '700' }}
            >
              {batchMeta.sealStatus || activeBatch?.assuranceLevel || 'PENDIENTE'}
            </StatusPill>
          </div>
          <strong style={{ fontSize: '0.92rem', color: UI_THEME.textPrimary }}>
            RFC 3161 · {cleanTenant || 'Global / Bóveda'}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            {SAARE_CONFIG.MERKLE_ROOT_VERSION} · Cadena de custodia forense
          </span>
          <ProgressBar value={batchMeta.sealStatus ? 100 : 35} color={UI_THEME.blue} />
        </div>
      </section>

      {actionNotice && (
        <div
          role="status"
          style={{
            padding: '9px 14px',
            borderRadius: '10px',
            background: UI_THEME.tealBg,
            border: `1px solid ${UI_THEME.tealBorder}`,
            color: UI_THEME.teal,
            fontSize: '0.74rem',
            fontWeight: '600'
          }}
        >
          {actionNotice}
        </div>
      )}

      {allEvidences.length > 0 && (!hasBatch || verifiedCount === 0) && (
        <div
          role="note"
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: UI_THEME.blueBg,
            border: `1px solid ${UI_THEME.blueBorder}`,
            fontSize: '0.74rem',
            color: UI_THEME.blue,
            lineHeight: 1.45
          }}
        >
          <strong>Estado inicial normal:</strong> {allEvidences.length} evidencia(s) en bóveda sin
          lote Merkle sellado ni pruebas de inclusión verificadas todavía. Sella el lote Merkle para
          habilitar la verificación individual y la exportación de expedientes.
        </div>
      )}

      <section style={cardStyle} aria-label="Controles forenses y de bóveda">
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
            Bóveda de Evidencias y Pruebas de Inclusión
          </h3>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              disabled={isFetchingVault}
              onClick={handleSyncVaultClick}
              style={{
                ...secondaryBtnStyle(isFetchingVault),
                cursor: isFetchingVault ? 'wait' : 'pointer'
              }}
            >
              {isFetchingVault ? 'Sincronizando...' : 'Sincronizar bóveda'}
            </button>

            {typeof onSealForensicBatch === 'function' && (
              <button
                type="button"
                disabled={!canSealBatch}
                onClick={() => onSealForensicBatch(cleanTenant || undefined)}
                style={{
                  ...primaryBtnStyle(!canSealBatch),
                  cursor: isSealingBatch ? 'wait' : !canSealBatch ? 'not-allowed' : 'pointer'
                }}
              >
                {isSealingBatch ? 'Sellando lote...' : 'Sellar lote Merkle'}
              </button>
            )}

            {activeBatch && typeof onDownloadForensicBatchBundle === 'function' && (
              <button type="button" onClick={onDownloadForensicBatchBundle} style={secondaryBtnStyle(false)}>
                Descargar lote JSON
              </button>
            )}

            {activeBatch?.timestampSeal?.tsrBase64 && typeof onDownloadTsaToken === 'function' && (
              <button type="button" onClick={onDownloadTsaToken} style={secondaryBtnStyle(false)}>
                Descargar sello (.tsr)
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {['ALL', 'DENY', 'ALLOW'].map((mode) => {
            const active = decisionFilter === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setDecisionFilter(mode)}
                style={{
                  padding: '6px 11px',
                  borderRadius: '8px',
                  background: active ? UI_THEME.primaryBtnBg : UI_THEME.secondaryBtnBg,
                  color: active ? UI_THEME.primaryBtnText : UI_THEME.secondaryBtnText,
                  border: `1px solid ${active ? UI_THEME.primaryBtnBg : UI_THEME.borderStrong}`,
                  fontSize: '0.72rem',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                {mode === 'ALL' ? 'Todas' : mode}
              </button>
            );
          })}

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por ID, categoría, veredicto, organización o hash..."
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              background: UI_THEME.cardBg,
              color: UI_THEME.textPrimary,
              border: `1px solid ${UI_THEME.borderStrong}`,
              fontSize: '0.75rem',
              minWidth: '220px',
              flex: 1
            }}
          />
        </div>

        {filteredEvidences.length === 0 ? (
          <div style={{ fontSize: '0.76rem', color: UI_THEME.textSecondary, padding: '8px 0' }}>
            No hay evidencias que coincidan con el filtro actual.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '0.74rem',
                textAlign: 'left'
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: `1px solid ${UI_THEME.borderStrong}`,
                    color: UI_THEME.textMuted
                  }}
                >
                  <th style={{ padding: '8px 10px' }}>ID / Hora</th>
                  <th style={{ padding: '8px 10px' }}>Decisión</th>
                  <th style={{ padding: '8px 10px' }}>Categoría</th>
                  <th style={{ padding: '8px 10px' }}>Carga / Resumen</th>
                  <th style={{ padding: '8px 10px' }}>Inclusión</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredEvidences.map((ev) => {
                  const decision = normalizeDecision(ev);
                  const isDeny = decision === 'DENY';
                  const isSelected = selectedId === ev.id;
                  const inclusionState = effectiveInclusionMap?.[ev.id];
                  const isVerified = inclusionState === 'VERIFIED';
                  const isRowVerifying = verifyingId === ev.id;
                  const rowVerifyDisabled = !canVerify || !hasBatch || Boolean(verifyingId);

                  return (
                    <tr
                      key={ev.id}
                      tabIndex={0}
                      onClick={() => handleSelectRow(ev)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectRow(ev);
                        }
                      }}
                      style={{
                        borderBottom: `1px solid ${UI_THEME.border}`,
                        background: isSelected ? UI_THEME.softBg : 'transparent',
                        cursor: 'pointer'
                      }}
                    >
                      <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                        <div
                          className="saare-mono"
                          style={{
                            color: UI_THEME.textPrimary,
                            fontWeight: '700',
                            fontVariantNumeric: 'tabular-nums'
                          }}
                        >
                          {ev.id}
                        </div>
                        <div
                          style={{
                            fontSize: '0.68rem',
                            color: UI_THEME.textMuted,
                            fontVariantNumeric: 'tabular-nums'
                          }}
                        >
                          {ev.time || '—'}
                        </div>
                      </td>

                      <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                        <StatusPill
                          tone={isDeny ? 'red' : 'green'}
                          mono
                          size="xs"
                          style={{ fontWeight: '700' }}
                        >
                          {decision || 'ALLOW'}
                        </StatusPill>
                      </td>

                      <td
                        style={{
                          padding: '9px 10px',
                          color: UI_THEME.textSecondary,
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {ev.cat || '—'}
                      </td>

                      <td
                        style={{
                          padding: '9px 10px',
                          color: UI_THEME.textPrimary,
                          maxWidth: '300px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {ev.prompt || '—'}
                      </td>

                      <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                        <StatusPill
                          tone={isVerified ? 'green' : 'neutral'}
                          mono
                          size="xs"
                          style={{ fontWeight: '700' }}
                        >
                          {inclusionState || 'NO_VERIFICADA'}
                        </StatusPill>
                      </td>

                      <td
                        style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          {typeof onVerifyEvidenceInclusion === 'function' && (
                            <button
                              type="button"
                              disabled={rowVerifyDisabled}
                              title={
                                !canVerify
                                  ? 'Permiso insuficiente para verificar evidencias'
                                  : !hasBatch
                                    ? 'Sella primero un lote Merkle para verificar inclusión'
                                    : 'Verificar prueba de inclusión'
                              }
                              onClick={() => handleVerifyClick(ev)}
                              style={{
                                ...secondaryBtnStyle(rowVerifyDisabled),
                                cursor: isRowVerifying
                                  ? 'wait'
                                  : rowVerifyDisabled
                                    ? 'not-allowed'
                                    : 'pointer'
                              }}
                            >
                              {isRowVerifying ? 'Verificando...' : 'Verificar'}
                            </button>
                          )}

                          {typeof onOpenPdfReport === 'function' && (
                            <button
                              type="button"
                              onClick={() => onOpenPdfReport(ev)}
                              style={secondaryBtnStyle(false)}
                            >
                              Informe
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedEvidence && (
        <section
          aria-label="Detalle de evidencia seleccionada"
          style={{
            ...cardStyle,
            background: UI_THEME.softBg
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
            <span style={labelStyle}>
              Evidencia seleccionada · <span className="saare-mono">{selectedEvidence.id}</span>
            </span>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {selectedHash && (
                <button
                  type="button"
                  onClick={() => handleCopyHash(selectedHash)}
                  style={secondaryBtnStyle(false)}
                >
                  {copiedHash ? 'Hash copiado' : 'Copiar hash'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowRawJson((prev) => !prev)}
                style={secondaryBtnStyle(false)}
              >
                {showRawJson ? 'Ocultar JSON raw' : 'Ver JSON raw'}
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '10px',
              fontSize: '0.73rem',
              color: UI_THEME.textSecondary
            }}
          >
            <div>
              <strong style={{ color: UI_THEME.textPrimary }}>Veredicto:</strong>{' '}
              <span className="saare-mono">
                {selectedEvidence.verdict || selectedEvidence.decision || 'N/A'}
              </span>
            </div>
            <div>
              <strong style={{ color: UI_THEME.textPrimary }}>Organismo / Contexto:</strong>{' '}
              <span className="saare-mono">
                {selectedEvidence.tenant || cleanTenant || 'Global'}
              </span>
            </div>
            <div>
              <strong style={{ color: UI_THEME.textPrimary }}>Motivo / Regla:</strong>{' '}
              {selectedReason}
            </div>
            <div
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
            >
              <strong style={{ color: UI_THEME.textPrimary }}>Hash / Hoja:</strong>{' '}
              <span className="saare-mono">{selectedHash || 'No registrado en fila'}</span>
            </div>
          </div>

          {showRawJson && (
            <pre
              className="saare-mono"
              style={{
                margin: 0,
                padding: '12px 14px',
                borderRadius: '8px',
                background: UI_THEME.cardBg,
                border: `1px solid ${UI_THEME.border}`,
                color: UI_THEME.textPrimary,
                fontSize: '0.7rem',
                overflowX: 'auto'
              }}
            >
              {JSON.stringify(selectedEvidence.rawJson || selectedEvidence, null, 2)}
            </pre>
          )}
        </section>
      )}

      <section style={cardStyle} aria-label="Exportaciones y certificaciones de soporte">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <span style={labelStyle}>Exportaciones y certificaciones de soporte</span>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {typeof onExportTracesJson === 'function' && (
              <button type="button" onClick={onExportTracesJson} style={secondaryBtnStyle(false)}>
                Exportar trazas (JSON)
              </button>
            )}

            {typeof onExportSovereigntyCert === 'function' && (
              <button type="button" onClick={onExportSovereigntyCert} style={secondaryBtnStyle(false)}>
                Certificado soberanía D1
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}