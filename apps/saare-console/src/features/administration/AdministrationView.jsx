// saare-console/src/features/administration/AdministrationView.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { useConsole } from '../../context/ConsoleContext';
import { apiService, saareFetch, sanitizeTenantCode } from '../../services/apiService';
import { CONSOLE_ACTIONS, EXECUTION_STATUS } from '../../domain/contracts';

const ADMIN_PALETTE = {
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
  charcoal: '#1A1D20'
};

function maskCredentialRef(rawRef = '') {
  const clean = String(rawRef || '').trim();
  if (!clean) return 'No disponible';
  if (clean.length <= 8) return `${clean.slice(0, 2)}***`;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

export default function AdministrationView({
  authToken = '',
  billingInfo = null,
  onTenantChange,
  onOpenAuthModal,
  onOpenSeatsModal,
  onExportSovereigntyCert,
  onDownloadL7Extension,
  onDownloadSidecarPackage,
  onDownloadGpoReg,
  onDownloadK8sManifest,
  onDownloadIso42001Dossier,
  onDownloadIso27037Manifest,
  onExportTracesJson,
  onGenerateAuditToken
}) {
  const {
    tenantId,
    selectTenant,
    userEmail,
    role,
    hasSessionToken,
    applySession,
    clearSession,
    syncSessionTokenState,
    can,
    pushActivity
  } = useConsole();

  const [tenantDraft, setTenantDraft] = useState(tenantId || '');
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [manifestBusy, setManifestBusy] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [licenseSummary, setLicenseSummary] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusTone, setStatusTone] = useState('info');

  // Estado para gestión directa de sesión y tokens
  const [tokenPanelOpen, setTokenPanelOpen] = useState(false);
  const [tokenMode, setTokenMode] = useState('MANUAL'); // 'MANUAL' | 'LOGIN' | 'ISSUE'
  const [manualTokenInput, setManualTokenInput] = useState('');
  const [loginEmail, setLoginEmail] = useState(userEmail || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [tokenLabel, setTokenLabel] = useState('console-operativo');
  const [tokenExpiryDays, setTokenExpiryDays] = useState(30);
  const [issuedTokenOnce, setIssuedTokenOnce] = useState('');
  const [apiTokensList, setApiTokensList] = useState([]);

  useEffect(() => {
    setTenantDraft(tenantId || '');
  }, [tenantId]);

  useEffect(() => {
    if (userEmail && !loginEmail) {
      setLoginEmail(userEmail);
    }
  }, [userEmail, loginEmail]);

  const activeTenant = sanitizeTenantCode(tenantId || '');
  const tenantLabel = activeTenant || 'Sin asignar';
  const effectiveTokenPresent = Boolean(
    hasSessionToken ||
      authToken ||
      (typeof apiService?.hasToken === 'function' && apiService.hasToken())
  );

  const setFeedback = useCallback((msg, tone = 'info') => {
    setStatusMessage(msg);
    setStatusTone(tone);
  }, []);

  const refreshTokensList = useCallback(
    async (targetTenant = '') => {
      const cleanTarget = sanitizeTenantCode(targetTenant || activeTenant || '');
      if (!cleanTarget || typeof apiService?.listApiTokens !== 'function') {
        setApiTokensList([]);
        return;
      }
      try {
        const items = await apiService.listApiTokens(cleanTarget);
        setApiTokensList(Array.isArray(items) ? items : []);
      } catch {
        setApiTokensList([]);
      }
    },
    [activeTenant]
  );

  useEffect(() => {
    if (tokenPanelOpen && activeTenant && effectiveTokenPresent) {
      refreshTokensList(activeTenant);
    }
  }, [tokenPanelOpen, activeTenant, effectiveTokenPresent, refreshTokensList]);

  const handleOpenTokenManager = () => {
    if (typeof onOpenAuthModal === 'function') {
      onOpenAuthModal('TOKEN');
      return;
    }
    setTokenPanelOpen((prev) => !prev);
  };

  const handleApplyManualToken = (e) => {
    e.preventDefault();
    if (tokenBusy) return;
    const cleanToken = String(manualTokenInput || '')
      .replace(/^Bearer\s+/i, '')
      .trim();
    if (!cleanToken) {
      setFeedback('Introduce un token válido antes de aplicarlo.', 'error');
      return;
    }

    const targetTenant = sanitizeTenantCode(tenantDraft || activeTenant || '');
    setTokenBusy(true);
    try {
      if (typeof apiService?.setToken === 'function') {
        apiService.setToken(cleanToken, { tenantId: targetTenant });
      }
      if (typeof applySession === 'function') {
        applySession({
          token: cleanToken,
          tenantId: targetTenant,
          email: userEmail || '',
          role: role || undefined
        });
      } else if (typeof syncSessionTokenState === 'function') {
        syncSessionTokenState();
      }
      setManualTokenInput('');
      setIssuedTokenOnce('');
      const msg = `Token de sesión aplicado${targetTenant ? ` para [${targetTenant}]` : ''}.`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'SET_TOKEN',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
      if (targetTenant) {
        refreshTokensList(targetTenant);
      }
    } catch (err) {
      setFeedback(`Error aplicando token: ${err?.message || 'fallo inesperado'}.`, 'error');
    } finally {
      setTokenBusy(false);
    }
  };

  const handleLoginWithCredentials = async (e) => {
    e.preventDefault();
    if (tokenBusy) return;
    const cleanEmail = String(loginEmail || '').trim().toLowerCase();
    const targetTenant = sanitizeTenantCode(tenantDraft || activeTenant || '');

    if (!cleanEmail || !loginPassword) {
      setFeedback('Indica correo y contraseña para iniciar sesión.', 'error');
      return;
    }

    setTokenBusy(true);
    setFeedback(`Autenticando usuario ${cleanEmail}...`, 'info');
    try {
      const loginRes = await apiService.login(cleanEmail, loginPassword, targetTenant);
      const resolvedTenant = sanitizeTenantCode(
        loginRes?.user?.tenantId || loginRes?.tenantId || targetTenant || ''
      );
      if (typeof applySession === 'function') {
        applySession({
          token: loginRes?.token || '',
          tenantId: resolvedTenant,
          email: loginRes?.user?.email || cleanEmail,
          role: loginRes?.user?.role || role
        });
      } else if (typeof syncSessionTokenState === 'function') {
        syncSessionTokenState();
      }
      setLoginPassword('');
      setIssuedTokenOnce('');
      const msg = `Sesión iniciada para ${cleanEmail}${resolvedTenant ? ` en [${resolvedTenant}]` : ''}.`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'LOGIN_TOKEN',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
      if (resolvedTenant) {
        refreshTokensList(resolvedTenant);
      }
    } catch (err) {
      const errMsg = `Error de autenticación: ${err?.message || 'credenciales inválidas'}.`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'LOGIN_TOKEN',
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setTokenBusy(false);
    }
  };

  const handleIssueApiToken = async (e) => {
    e.preventDefault();
    if (tokenBusy) return;
    if (!can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      setFeedback('Permiso denegado para emitir tokens.', 'error');
      return;
    }
    const targetTenant = sanitizeTenantCode(tenantDraft || activeTenant || '');
    if (!targetTenant) {
      setFeedback('Establece un Tenant ID válido antes de emitir un token.', 'error');
      return;
    }

    setTokenBusy(true);
    setFeedback(`Emitiendo token para [${targetTenant}]...`, 'info');
    try {
      const created = await apiService.createApiToken({
        tenantId: targetTenant,
        label: tokenLabel,
        expiresInDays: Number(tokenExpiryDays) || 30
      });
      if (created?.token) {
        setIssuedTokenOnce(created.token);
      }
      const msg = `Token emitido para [${targetTenant}] (${tokenLabel || 'sin etiqueta'}).`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'ISSUE_TOKEN',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
      refreshTokensList(targetTenant);
    } catch (err) {
      const errMsg = `No se pudo emitir el token: ${err?.message || 'error de red'}.`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'ISSUE_TOKEN',
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setTokenBusy(false);
    }
  };

  const handleRotateActiveToken = async () => {
    if (tokenBusy) return;
    if (!can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      setFeedback('Permiso denegado para rotar tokens.', 'error');
      return;
    }
    setTokenBusy(true);
    setFeedback(`Rotando token para ${tenantLabel}...`, 'info');
    try {
      const rotated = await apiService.rotateToken({ tenantId: activeTenant || undefined });
      if (rotated?.token && typeof applySession === 'function') {
        applySession({
          token: rotated.token,
          tenantId: activeTenant,
          email: userEmail,
          role
        });
        setIssuedTokenOnce(rotated.token);
      }
      const msg = `Token rotado correctamente para ${tenantLabel}.`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'ROTATE_TOKEN',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
      if (activeTenant) refreshTokensList(activeTenant);
    } catch (err) {
      const errMsg = `Error rotando token: ${err?.message || 'error de red'}.`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'ROTATE_TOKEN',
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setTokenBusy(false);
    }
  };

  const handleRevokeListedToken = async (tokenId) => {
    if (tokenBusy || !tokenId) return;
    if (!can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      setFeedback('Permiso denegado para revocar tokens.', 'error');
      return;
    }
    setTokenBusy(true);
    try {
      await apiService.revokeApiToken(tokenId, activeTenant || undefined);
      const msg = `Token [${tokenId}] revocado.`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'REVOKE_TOKEN',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
      refreshTokensList(activeTenant);
    } catch (err) {
      setFeedback(`Error revocando token: ${err?.message || 'error de red'}.`, 'error');
    } finally {
      setTokenBusy(false);
    }
  };

  const handleClearTokenOnly = () => {
    if (typeof apiService?.clearToken === 'function') {
      apiService.clearToken();
    }
    if (typeof clearSession === 'function') {
      clearSession('Token y sesión revocados desde administración.');
    } else if (typeof syncSessionTokenState === 'function') {
      syncSessionTokenState();
    }
    setIssuedTokenOnce('');
    setApiTokensList([]);
    setLicenseSummary(null);
    setFeedback('Token eliminado y sesión cerrada.', 'info');
  };

  const handleApplyTenantContext = (e) => {
    e.preventDefault();
    if (!can(CONSOLE_ACTIONS.MANAGE_TENANTS)) {
      const denied = 'Permiso denegado para cambiar el contexto de tenant en administración.';
      setFeedback(denied, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'SWITCH_TENANT',
        status: EXECUTION_STATUS.FAILED,
        summary: denied
      });
      return;
    }

    const next = sanitizeTenantCode(tenantDraft || '');
    setTenantDraft(next);
    setLicenseSummary(null);
    setIssuedTokenOnce('');

    if (typeof onTenantChange === 'function') {
      onTenantChange(next);
    } else {
      selectTenant(next);
    }

    setFeedback(
      next ? `Tenant activo actualizado a [${next}].` : 'Contexto de tenant restablecido.',
      'success'
    );
  };

  const handleVerifyCredential = async () => {
    if (licenseBusy) return;
    if (!can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      const denied = 'Permiso denegado para verificar credenciales o licencias.';
      setFeedback(denied, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'VERIFY_LICENSE',
        status: EXECUTION_STATUS.FAILED,
        summary: denied
      });
      return;
    }

    setLicenseBusy(true);
    setFeedback(`Verificando credencial y licencia para ${tenantLabel}...`, 'info');

    try {
      const res = await saareFetch('/auth/verifylicense', {
        method: 'POST',
        overrideTenant: activeTenant || undefined,
        body: JSON.stringify({ purpose: 'AUDIT_TOKEN' })
      });
      const data = res?.data && typeof res.data === 'object' ? res.data : res || {};
      if (!res?.ok) {
        const defaultMsg =
          res?.status === 401
            ? 'Sesión no autorizada o token inválido (HTTP 401).'
            : `Error HTTP ${res?.status || 'desconocido'}`;
        throw new Error(data?.message || data?.error || res?.error || defaultMsg);
      }

      const summary = {
        tenant: sanitizeTenantCode(data.tenant || activeTenant) || tenantLabel,
        role: data.role || role,
        plan: data.plan || data.tier || billingInfo?.planId || 'NO_ESPECIFICADO',
        keyRef: maskCredentialRef(data.keyId || data.key_id || data.tokenId || data.id),
        expiresAt: data.expiresAt || data.expires_at || 'No indicada',
        verifiedAt: new Date().toISOString()
      };

      setLicenseSummary(summary);
      const okMsg = `Credencial verificada para ${summary.tenant} (rol: ${summary.role}).`;
      setFeedback(okMsg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'VERIFY_LICENSE',
        status: EXECUTION_STATUS.VERIFIED,
        summary: okMsg
      });
    } catch (err) {
      const errMsg = `Error verificando credencial: ${err?.message || 'fallo de red'}.`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'VERIFY_LICENSE',
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setLicenseBusy(false);
    }
  };

  const handleDownloadSidecar = () => {
    if (!can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)) {
      setFeedback('Permiso denegado para descargar activos de despliegue.', 'error');
      return;
    }

    if (typeof onDownloadSidecarPackage === 'function') {
      onDownloadSidecarPackage();
    } else if (typeof apiService?.downloadNativeSidecar === 'function') {
      apiService.downloadNativeSidecar(activeTenant || undefined);
    }

    const msg = `Descarga de Sidecar L7 iniciada para ${tenantLabel}.`;
    setFeedback(msg, 'success');
    pushActivity({
      module: 'ADMINISTRATION',
      action: 'DOWNLOAD_SIDECAR',
      status: EXECUTION_STATUS.VERIFIED,
      summary: msg
    });
  };

  const handleDownloadManifest = async () => {
    if (manifestBusy) return;
    if (!can(CONSOLE_ACTIONS.EXPORT_CUSTODY) && !can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)) {
      setFeedback('Permiso denegado para descargar manifiestos.', 'error');
      return;
    }

    setManifestBusy(true);
    setFeedback(`Solicitando manifiesto técnico ISO/IEC 27037 para ${tenantLabel}...`, 'info');

    try {
      if (typeof onDownloadIso27037Manifest === 'function') {
        const result = await onDownloadIso27037Manifest();
        if (result && result.ok === false) {
          throw new Error(result.error || 'No se pudo descargar el manifiesto ISO/IEC 27037');
        }
        const msg = `Manifiesto ISO/IEC 27037 descargado para ${tenantLabel}.`;
        setFeedback(msg, 'success');
        pushActivity({
          module: 'ADMINISTRATION',
          action: 'DOWNLOAD_MANIFEST',
          status: EXECUTION_STATUS.VERIFIED,
          summary: msg
        });
        return;
      }

      const res = await saareFetch('/forensics/manifest', {
        method: 'GET',
        overrideTenant: activeTenant || undefined
      });
      const rawText = typeof res?.rawText === 'string' ? res.rawText : '';
      const parsedData = res?.data && typeof res.data === 'object' ? res.data : null;

      if (!res?.ok) {
        const defaultMsg =
          res?.status === 401
            ? 'Sesión no autorizada o token inválido (HTTP 401).'
            : `Error HTTP ${res?.status || 'desconocido'}`;
        throw new Error(parsedData?.message || parsedData?.error || res?.error || defaultMsg);
      }

      if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        const fileSlug = activeTenant || 'CONTEXTO';
        const contentToSave = parsedData ? JSON.stringify(parsedData, null, 2) : rawText || '{}';
        const blob = new Blob([contentToSave], {
          type: 'application/json;charset=utf-8'
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `manifiesto_despliegue_${fileSlug}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }

      const msg = `Manifiesto técnico descargado para ${tenantLabel}.`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'DOWNLOAD_MANIFEST',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
    } catch (err) {
      const errMsg = `Error descargando manifiesto: ${err?.message || 'fallo de red'}.`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'DOWNLOAD_MANIFEST',
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setManifestBusy(false);
    }
  };

  const sectionStyle = {
    background: ADMIN_PALETTE.cardBg,
    border: `1px solid ${ADMIN_PALETTE.border}`,
    borderRadius: '10px',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px'
  };

  const labelStyle = {
    fontSize: '10px',
    fontWeight: '800',
    color: ADMIN_PALETTE.textMuted,
    textTransform: 'uppercase',
    letterSpacing: '0.06em'
  };

  const inputStyle = {
    padding: '8px 10px',
    borderRadius: '6px',
    background: ADMIN_PALETTE.insetBg,
    color: ADMIN_PALETTE.textPrimary,
    border: `1px solid ${ADMIN_PALETTE.border}`,
    fontSize: '0.78rem'
  };

  const buttonSecondaryStyle = {
    padding: '8px 14px',
    borderRadius: '6px',
    background: ADMIN_PALETTE.secondaryBtnBg,
    color: ADMIN_PALETTE.secondaryBtnText,
    border: `1px solid ${ADMIN_PALETTE.border}`,
    fontSize: '0.75rem',
    fontWeight: '800',
    cursor: 'pointer',
    whiteSpace: 'nowrap'
  };

  const bannerColor =
    statusTone === 'error'
      ? '#5C231E'
      : statusTone === 'success'
        ? '#1F3A2D'
        : ADMIN_PALETTE.textPrimary;
  const bannerBg =
    statusTone === 'error'
      ? '#E7D8D6'
      : statusTone === 'success'
        ? '#DCE3DF'
        : ADMIN_PALETTE.cardBg;
  const bannerBorder =
    statusTone === 'error'
      ? '#9E3B33'
      : statusTone === 'success'
        ? '#6D8779'
        : ADMIN_PALETTE.primaryBtnBg;

  const canManageTenants = can(CONSOLE_ACTIONS.MANAGE_TENANTS);
  const canManageCredentials = can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS);
  const canDownloadAssets = can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS);
  const canExportCustody = can(CONSOLE_ACTIONS.EXPORT_CUSTODY);
  const canExportGrc = can(CONSOLE_ACTIONS.EXPORT_GRC_PACKAGE);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      {statusMessage && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            background: bannerBg,
            border: `1px solid ${ADMIN_PALETTE.border}`,
            borderLeft: `3px solid ${bannerBorder}`,
            fontSize: '0.76rem',
            color: bannerColor,
            fontWeight: '700'
          }}
        >
          {statusMessage}
        </div>
      )}

      <section style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap'
          }}
        >
          <span style={labelStyle}>1. Multi-tenant, organismo y sesión</span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleOpenTokenManager}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                background: ADMIN_PALETTE.primaryBtnBg,
                color: ADMIN_PALETTE.primaryBtnText,
                border: `1px solid ${ADMIN_PALETTE.charcoal}`,
                fontSize: '0.72rem',
                fontWeight: '800',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {effectiveTokenPresent ? 'Gestionar token / acceso' : 'Cargar token / acceso'}
            </button>
            {typeof onOpenSeatsModal === 'function' && (
              <button type="button" onClick={onOpenSeatsModal} style={buttonSecondaryStyle}>
                Gestionar asientos
              </button>
            )}
          </div>
        </div>

        <div style={{ fontSize: '0.78rem', color: ADMIN_PALETTE.textSecondary, lineHeight: 1.5 }}>
          Tenant activo: <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{tenantLabel}</strong> ·
          Usuario:{' '}
          <strong style={{ color: ADMIN_PALETTE.textPrimary }}>
            {userEmail || 'No autenticado'}
          </strong>{' '}
          · Rol: <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{role}</strong> · Token:{' '}
          <strong style={{ color: ADMIN_PALETTE.textPrimary }}>
            {effectiveTokenPresent ? 'Activo' : 'Sin token'}
          </strong>
          {billingInfo?.planId ? (
            <>
              {' '}
              · Plan:{' '}
              <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{billingInfo.planId}</strong>
            </>
          ) : null}
        </div>

        <form
          onSubmit={handleApplyTenantContext}
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
        >
          <input
            type="text"
            aria-label="Identificador de tenant"
            value={tenantDraft}
            onChange={(e) => setTenantDraft(e.target.value)}
            placeholder="Identificador de tenant / organismo"
            style={{
              ...inputStyle,
              minWidth: '220px'
            }}
          />
          <button
            type="submit"
            disabled={!canManageTenants}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              background: canManageTenants ? ADMIN_PALETTE.primaryBtnBg : ADMIN_PALETTE.mutedBg,
              color: canManageTenants ? ADMIN_PALETTE.primaryBtnText : ADMIN_PALETTE.textMuted,
              border: `1px solid ${canManageTenants ? ADMIN_PALETTE.charcoal : ADMIN_PALETTE.border}`,
              fontSize: '0.75rem',
              fontWeight: '800',
              cursor: canManageTenants ? 'pointer' : 'not-allowed',
              whiteSpace: 'nowrap'
            }}
          >
            Establecer tenant
          </button>
        </form>

        {tokenPanelOpen && (
          <div
            style={{
              padding: '14px',
              borderRadius: '8px',
              background: ADMIN_PALETTE.insetBg,
              border: `1px solid ${ADMIN_PALETTE.border}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setTokenMode('MANUAL')}
                style={{
                  ...buttonSecondaryStyle,
                  background:
                    tokenMode === 'MANUAL' ? ADMIN_PALETTE.primaryBtnBg : ADMIN_PALETTE.secondaryBtnBg,
                  color:
                    tokenMode === 'MANUAL' ? ADMIN_PALETTE.primaryBtnText : ADMIN_PALETTE.textPrimary
                }}
              >
                Pegar token
              </button>
              <button
                type="button"
                onClick={() => setTokenMode('LOGIN')}
                style={{
                  ...buttonSecondaryStyle,
                  background:
                    tokenMode === 'LOGIN' ? ADMIN_PALETTE.primaryBtnBg : ADMIN_PALETTE.secondaryBtnBg,
                  color:
                    tokenMode === 'LOGIN' ? ADMIN_PALETTE.primaryBtnText : ADMIN_PALETTE.textPrimary
                }}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => setTokenMode('ISSUE')}
                style={{
                  ...buttonSecondaryStyle,
                  background:
                    tokenMode === 'ISSUE' ? ADMIN_PALETTE.primaryBtnBg : ADMIN_PALETTE.secondaryBtnBg,
                  color:
                    tokenMode === 'ISSUE' ? ADMIN_PALETTE.primaryBtnText : ADMIN_PALETTE.textPrimary
                }}
              >
                Emitir token API
              </button>
              {effectiveTokenPresent && (
                <>
                  <button
                    type="button"
                    disabled={tokenBusy || !canManageCredentials}
                    onClick={handleRotateActiveToken}
                    style={buttonSecondaryStyle}
                  >
                    Rotar token
                  </button>
                  <button
                    type="button"
                    disabled={tokenBusy}
                    onClick={handleClearTokenOnly}
                    style={buttonSecondaryStyle}
                  >
                    Limpiar token
                  </button>
                </>
              )}
            </div>

            {tokenMode === 'MANUAL' && (
              <form
                onSubmit={handleApplyManualToken}
                style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
              >
                <input
                  type="password"
                  aria-label="Token de acceso"
                  value={manualTokenInput}
                  onChange={(e) => setManualTokenInput(e.target.value)}
                  placeholder="Pega aquí el token Bearer o JWT..."
                  style={{ ...inputStyle, flex: '1 1 260px' }}
                />
                <button
                  type="submit"
                  disabled={tokenBusy}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    background: ADMIN_PALETTE.primaryBtnBg,
                    color: ADMIN_PALETTE.primaryBtnText,
                    border: `1px solid ${ADMIN_PALETTE.charcoal}`,
                    fontSize: '0.75rem',
                    fontWeight: '800',
                    cursor: 'pointer'
                  }}
                >
                  {tokenBusy ? 'Aplicando...' : 'Aplicar token'}
                </button>
              </form>
            )}

            {tokenMode === 'LOGIN' && (
              <form
                onSubmit={handleLoginWithCredentials}
                style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
              >
                <input
                  type="email"
                  aria-label="Correo electrónico"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="usuario@organismo.es"
                  style={{ ...inputStyle, minWidth: '200px' }}
                />
                <input
                  type="password"
                  aria-label="Contraseña"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Contraseña"
                  style={{ ...inputStyle, minWidth: '180px' }}
                />
                <button
                  type="submit"
                  disabled={tokenBusy}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    background: ADMIN_PALETTE.primaryBtnBg,
                    color: ADMIN_PALETTE.primaryBtnText,
                    border: `1px solid ${ADMIN_PALETTE.charcoal}`,
                    fontSize: '0.75rem',
                    fontWeight: '800',
                    cursor: 'pointer'
                  }}
                >
                  {tokenBusy ? 'Autenticando...' : 'Obtener token'}
                </button>
              </form>
            )}

            {tokenMode === 'ISSUE' && (
              <form
                onSubmit={handleIssueApiToken}
                style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
              >
                <input
                  type="text"
                  aria-label="Etiqueta del token"
                  value={tokenLabel}
                  onChange={(e) => setTokenLabel(e.target.value)}
                  placeholder="Etiqueta (ej. integracion-siem)"
                  style={{ ...inputStyle, minWidth: '180px' }}
                />
                <input
                  type="number"
                  min={1}
                  max={365}
                  aria-label="Días de validez"
                  value={tokenExpiryDays}
                  onChange={(e) => setTokenExpiryDays(e.target.value)}
                  style={{ ...inputStyle, width: '90px' }}
                />
                <button
                  type="submit"
                  disabled={tokenBusy || !canManageCredentials}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    background: canManageCredentials
                      ? ADMIN_PALETTE.primaryBtnBg
                      : ADMIN_PALETTE.mutedBg,
                    color: canManageCredentials
                      ? ADMIN_PALETTE.primaryBtnText
                      : ADMIN_PALETTE.textMuted,
                    border: `1px solid ${ADMIN_PALETTE.charcoal}`,
                    fontSize: '0.75rem',
                    fontWeight: '800',
                    cursor: canManageCredentials ? 'pointer' : 'not-allowed'
                  }}
                >
                  {tokenBusy ? 'Generando...' : 'Generar token'}
                </button>
              </form>
            )}

            {issuedTokenOnce && (
              <div
                className="saare-mono"
                style={{
                  padding: '10px',
                  borderRadius: '6px',
                  background: ADMIN_PALETTE.cardBg,
                  border: `1px solid ${ADMIN_PALETTE.border}`,
                  fontSize: '0.72rem',
                  color: ADMIN_PALETTE.textPrimary,
                  wordBreak: 'break-all'
                }}
              >
                Token generado (guárdalo ahora, solo se muestra una vez):{' '}
                <strong>{issuedTokenOnce}</strong>
              </div>
            )}

            {apiTokensList.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={labelStyle}>Tokens registrados en tenant</span>
                {apiTokensList.map((item, idx) => {
                  const tokId = String(item?.id || item?.tokenId || `tok-${idx}`);
                  return (
                    <div
                      key={tokId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        background: ADMIN_PALETTE.cardBg,
                        border: `1px solid ${ADMIN_PALETTE.border}`,
                        fontSize: '0.73rem'
                      }}
                    >
                      <span>
                        <strong>{item?.label || tokId}</strong> · Ref:{' '}
                        <span className="saare-mono">
                          {maskCredentialRef(item?.prefix || item?.tokenPreview || tokId)}
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={tokenBusy || !canManageCredentials}
                        onClick={() => handleRevokeListedToken(tokId)}
                        style={buttonSecondaryStyle}
                      >
                        Revocar
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      <section style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap'
          }}
        >
          <span style={labelStyle}>2. Credenciales, licencia y auditoría</span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                if (typeof onGenerateAuditToken === 'function') {
                  onGenerateAuditToken();
                } else {
                  setTokenPanelOpen(true);
                  setTokenMode('ISSUE');
                }
              }}
              style={buttonSecondaryStyle}
            >
              Generar token de auditoría
            </button>
            <button
              type="button"
              disabled={licenseBusy || !canManageCredentials}
              onClick={handleVerifyCredential}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                background: canManageCredentials
                  ? ADMIN_PALETTE.primaryBtnBg
                  : ADMIN_PALETTE.mutedBg,
                color: canManageCredentials
                  ? ADMIN_PALETTE.primaryBtnText
                  : ADMIN_PALETTE.textMuted,
                border: `1px solid ${
                  canManageCredentials ? ADMIN_PALETTE.charcoal : ADMIN_PALETTE.border
                }`,
                fontSize: '0.75rem',
                fontWeight: '800',
                cursor: licenseBusy
                  ? 'wait'
                  : canManageCredentials
                    ? 'pointer'
                    : 'not-allowed',
                whiteSpace: 'nowrap'
              }}
            >
              {licenseBusy ? 'Verificando...' : 'Verificar credencial'}
            </button>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: '0.74rem', color: ADMIN_PALETTE.textSecondary }}>
          Por seguridad, las credenciales completas nunca se muestran ni se copian en texto plano en
          la interfaz. Para conexión directa por red al Gateway API (`/v1/chat/completions`), utiliza
          la credencial vinculada al tenant y la cabecera `x-saare-tenant`.
        </p>

        {licenseSummary && (
          <div
            className="saare-mono"
            style={{
              padding: '12px',
              borderRadius: '6px',
              background: ADMIN_PALETTE.insetBg,
              border: `1px solid ${ADMIN_PALETTE.border}`,
              fontSize: '0.74rem',
              color: ADMIN_PALETTE.textSecondary,
              display: 'flex',
              flexDirection: 'column',
              gap: '4px'
            }}
          >
            <div>
              Tenant:{' '}
              <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{licenseSummary.tenant}</strong> ·
              Rol: <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{licenseSummary.role}</strong>{' '}
              · Plan: <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{licenseSummary.plan}</strong>
            </div>
            <div>
              Referencia parcial:{' '}
              <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{licenseSummary.keyRef}</strong> ·
              Expiración:{' '}
              <strong style={{ color: ADMIN_PALETTE.textPrimary }}>{licenseSummary.expiresAt}</strong>
            </div>
          </div>
        )}
      </section>

      <section style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <span style={labelStyle}>3. Paquetes y configuraciones de despliegue</span>
          <span style={{ fontSize: '0.72rem', color: ADMIN_PALETTE.textSecondary }}>
            4 modos instalables/configurables (Gateway API opera directo por red)
          </span>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {typeof onDownloadL7Extension === 'function' && (
            <button
              type="button"
              disabled={!canDownloadAssets}
              onClick={onDownloadL7Extension}
              style={{
                ...buttonSecondaryStyle,
                background: canDownloadAssets ? ADMIN_PALETTE.secondaryBtnBg : ADMIN_PALETTE.mutedBg,
                color: canDownloadAssets ? ADMIN_PALETTE.textPrimary : ADMIN_PALETTE.textMuted,
                cursor: canDownloadAssets ? 'pointer' : 'not-allowed'
              }}
            >
              Extensión L7 (.ZIP)
            </button>
          )}

          <button
            type="button"
            disabled={!canDownloadAssets}
            onClick={handleDownloadSidecar}
            style={{
              ...buttonSecondaryStyle,
              background: canDownloadAssets ? ADMIN_PALETTE.secondaryBtnBg : ADMIN_PALETTE.mutedBg,
              color: canDownloadAssets ? ADMIN_PALETTE.textPrimary : ADMIN_PALETTE.textMuted,
              cursor: canDownloadAssets ? 'pointer' : 'not-allowed'
            }}
          >
            Sidecar L7 (.ZIP / Bootstrap)
          </button>

          {typeof onDownloadGpoReg === 'function' && (
            <button
              type="button"
              disabled={!canDownloadAssets}
              onClick={onDownloadGpoReg}
              style={{
                ...buttonSecondaryStyle,
                background: canDownloadAssets ? ADMIN_PALETTE.secondaryBtnBg : ADMIN_PALETTE.mutedBg,
                color: canDownloadAssets ? ADMIN_PALETTE.textPrimary : ADMIN_PALETTE.textMuted,
                cursor: canDownloadAssets ? 'pointer' : 'not-allowed'
              }}
            >
              Directiva GPO (.REG)
            </button>
          )}

          {typeof onDownloadK8sManifest === 'function' && (
            <button
              type="button"
              disabled={!canDownloadAssets}
              onClick={onDownloadK8sManifest}
              style={{
                ...buttonSecondaryStyle,
                background: canDownloadAssets ? ADMIN_PALETTE.secondaryBtnBg : ADMIN_PALETTE.mutedBg,
                color: canDownloadAssets ? ADMIN_PALETTE.textPrimary : ADMIN_PALETTE.textMuted,
                cursor: canDownloadAssets ? 'pointer' : 'not-allowed'
              }}
            >
              Manifiesto K8s (.YAML)
            </button>
          )}
        </div>
      </section>

      <section style={sectionStyle}>
        <span style={labelStyle}>4. Certificados, manifiestos forenses y exportación</span>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {typeof onExportSovereigntyCert === 'function' && (
            <button
              type="button"
              disabled={!canExportCustody}
              onClick={onExportSovereigntyCert}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                background: canExportCustody ? ADMIN_PALETTE.primaryBtnBg : ADMIN_PALETTE.mutedBg,
                color: canExportCustody ? ADMIN_PALETTE.primaryBtnText : ADMIN_PALETTE.textMuted,
                border: `1px solid ${
                  canExportCustody ? ADMIN_PALETTE.charcoal : ADMIN_PALETTE.border
                }`,
                fontSize: '0.75rem',
                fontWeight: '800',
                cursor: canExportCustody ? 'pointer' : 'not-allowed',
                whiteSpace: 'nowrap'
              }}
            >
              Certificado de Soberanía D1
            </button>
          )}

          {typeof onDownloadIso42001Dossier === 'function' && (
            <button
              type="button"
              disabled={!canExportGrc}
              onClick={onDownloadIso42001Dossier}
              style={{
                ...buttonSecondaryStyle,
                background: canExportGrc ? ADMIN_PALETTE.secondaryBtnBg : ADMIN_PALETTE.mutedBg,
                color: canExportGrc ? ADMIN_PALETTE.textPrimary : ADMIN_PALETTE.textMuted,
                cursor: canExportGrc ? 'pointer' : 'not-allowed'
              }}
            >
              Dossier ISO/IEC 42001
            </button>
          )}

          <button
            type="button"
            disabled={manifestBusy || (!canExportCustody && !canDownloadAssets)}
            onClick={handleDownloadManifest}
            style={{
              ...buttonSecondaryStyle,
              background:
                !canExportCustody && !canDownloadAssets
                  ? ADMIN_PALETTE.mutedBg
                  : ADMIN_PALETTE.secondaryBtnBg,
              color:
                !canExportCustody && !canDownloadAssets
                  ? ADMIN_PALETTE.textMuted
                  : ADMIN_PALETTE.textPrimary,
              cursor: manifestBusy
                ? 'wait'
                : !canExportCustody && !canDownloadAssets
                  ? 'not-allowed'
                  : 'pointer'
            }}
          >
            {manifestBusy ? 'Descargando...' : 'Manifiesto Forense (ISO 27037)'}
          </button>

          {typeof onExportTracesJson === 'function' && (
            <button
              type="button"
              disabled={!canExportCustody}
              onClick={onExportTracesJson}
              style={{
                ...buttonSecondaryStyle,
                background: canExportCustody ? ADMIN_PALETTE.secondaryBtnBg : ADMIN_PALETTE.mutedBg,
                color: canExportCustody ? ADMIN_PALETTE.textPrimary : ADMIN_PALETTE.textMuted,
                cursor: canExportCustody ? 'pointer' : 'not-allowed'
              }}
            >
              Exportar Trazas (.JSON)
            </button>
          )}
        </div>
      </section>
    </div>
  );
}