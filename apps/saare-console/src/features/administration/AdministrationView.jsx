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

  const handleGenerateAuditToken = async () => {
    if (tokenBusy) return;
    if (!can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      const denied = 'Permiso denegado para emitir credenciales de auditoría.';
      setFeedback(denied, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'GENERATE_AUDIT_TOKEN',
        status: EXECUTION_STATUS.FAILED,
        summary: denied
      });
      return;
    }

    setTokenBusy(true);
    setFeedback(`Generando credencial de auditoría para ${tenantLabel}...`, 'info');

    try {
      if (typeof onGenerateAuditToken === 'function') {
        await onGenerateAuditToken();
      } else {
        const res = await saareFetch('/auth/audit-token', {
          method: 'POST',
          overrideTenant: activeTenant || undefined,
          body: JSON.stringify({ purpose: 'AUDIT_TOKEN' })
        });
        const data = res?.data && typeof res.data === 'object' ? res.data : res || {};
        if (!res?.ok) {
          throw new Error(
            data?.message || data?.error || res?.error || `Error HTTP ${res?.status || 'desconocido'}`
          );
        }
        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
          const fileSlug = activeTenant || 'CONTEXTO';
          const blob = new Blob([JSON.stringify(data, null, 2)], {
            type: 'application/json;charset=utf-8'
          });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `credencial_auditoria_${fileSlug}.json`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        }
      }

      const msg = `Credencial de auditoría emitida para ${tenantLabel}.`;
      setFeedback(msg, 'success');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'GENERATE_AUDIT_TOKEN',
        status: EXECUTION_STATUS.VERIFIED,
        summary: msg
      });
    } catch (err) {
      const errMsg = `Error generando credencial: ${err?.message || 'fallo de red'}.`;
      setFeedback(errMsg, 'error');
      pushActivity({
        module: 'ADMINISTRATION',
        action: 'GENERATE_AUDIT_TOKEN',
        status: EXECUTION_STATUS.FAILED,
        summary: errMsg
      });
    } finally {
      setTokenBusy(false);
    }
  };

  const handleCloseSession = () => {
    clearSession('Sesión cerrada manualmente desde Administración.');
    setLicenseSummary(null);
    setIssuedTokenOnce('');
    setApiTokensList([]);
    setFeedback('Sesión cerrada y estado local limpiado.', 'info');
  };

  const bannerColor =
    statusTone === 'error'
      ? '#6B211B'
      : statusTone === 'success'
        ? '#1B4332'
        : ADMIN_PALETTE.textPrimary;
  const bannerBg =
    statusTone === 'error' ? '#F3E4E2' : statusTone === 'success' ? '#E3ECE7' : ADMIN_PALETTE.cardBg;
  const bannerBorder =
    statusTone === 'error'
      ? '#B87A74'
      : statusTone === 'success'
        ? '#749C88'
        : ADMIN_PALETTE.textSecondary;

  const cardStyle = {
    background: ADMIN_PALETTE.cardBg,
    border: `1px solid ${ADMIN_PALETTE.border}`,
    borderRadius: '10px',
    padding: '14px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    minWidth: 0
  };

  const labelStyle = {
    fontSize: '10px',
    fontWeight: '800',
    color: ADMIN_PALETTE.textMuted,
    textTransform: 'uppercase',
    letterSpacing: '0.06em'
  };

  const secondaryBtnStyle = {
    padding: '7px 12px',
    borderRadius: '6px',
    background: ADMIN_PALETTE.secondaryBtnBg,
    color: ADMIN_PALETTE.secondaryBtnText,
    border: `1px solid ${ADMIN_PALETTE.border}`,
    fontSize: '0.73rem',
    fontWeight: '700',
    cursor: 'pointer'
  };

  const primaryBtnStyle = {
    padding: '7px 14px',
    borderRadius: '6px',
    background: ADMIN_PALETTE.primaryBtnBg,
    color: ADMIN_PALETTE.primaryBtnText,
    border: `1px solid ${ADMIN_PALETTE.charcoal}`,
    fontSize: '0.73rem',
    fontWeight: '800',
    cursor: 'pointer'
  };

  const inputStyle = {
    padding: '7px 10px',
    borderRadius: '6px',
    background: ADMIN_PALETTE.insetBg,
    color: ADMIN_PALETTE.textPrimary,
    border: `1px solid ${ADMIN_PALETTE.border}`,
    fontSize: '0.76rem'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <section
        aria-label="Contexto de sesión y tenant"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '12px'
        }}
      >
        <div style={cardStyle}>
          <span style={labelStyle}>Tenant activo</span>
          <strong
            className="saare-mono"
            style={{ fontSize: '1rem', color: ADMIN_PALETTE.textPrimary, wordBreak: 'break-all' }}
          >
            {tenantLabel}
          </strong>
          <span style={{ fontSize: '0.72rem', color: ADMIN_PALETTE.textSecondary }}>
            {activeTenant ? 'Contexto aislado por tenant' : 'Sin tenant seleccionado'}
          </span>
        </div>

        <div style={cardStyle}>
          <span style={labelStyle}>Usuario y rol</span>
          <strong
            style={{ fontSize: '0.95rem', color: ADMIN_PALETTE.textPrimary, wordBreak: 'break-word' }}
          >
            {userEmail || 'Sesión local'}
          </strong>
          <span
            className="saare-mono"
            style={{ fontSize: '0.72rem', color: ADMIN_PALETTE.textSecondary }}
          >
            Rol: {role}
          </span>
        </div>

        <div style={cardStyle}>
          <span style={labelStyle}>Credencial de sesión</span>
          <strong
            className="saare-mono"
            style={{ fontSize: '1rem', color: ADMIN_PALETTE.textPrimary }}
          >
            {effectiveTokenPresent ? 'PRESENTE' : 'AUSENTE'}
          </strong>
          <span style={{ fontSize: '0.72rem', color: ADMIN_PALETTE.textSecondary }}>
            {billingInfo?.planId ? `Plan: ${billingInfo.planId}` : 'Autenticación por token/sesión'}
          </span>
        </div>
      </section>

      {statusMessage && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            background: bannerBg,
            border: `1px solid ${bannerBorder}`,
            color: bannerColor,
            fontSize: '0.76rem',
            fontWeight: '700'
          }}
        >
          {statusMessage}
        </div>
      )}

      {licenseSummary && (
        <section
          aria-label="Resumen de verificación de credencial"
          style={{ ...cardStyle, background: ADMIN_PALETTE.insetBg }}
        >
          <span style={labelStyle}>Resultado de verificación de licencia / credencial</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: '10px',
              fontSize: '0.74rem'
            }}
          >
            <div>
              <span style={{ color: ADMIN_PALETTE.textMuted }}>Tenant:</span>{' '}
              <strong className="saare-mono">{licenseSummary.tenant}</strong>
            </div>
            <div>
              <span style={{ color: ADMIN_PALETTE.textMuted }}>Rol:</span>{' '}
              <strong className="saare-mono">{licenseSummary.role}</strong>
            </div>
            <div>
              <span style={{ color: ADMIN_PALETTE.textMuted }}>Plan:</span>{' '}
              <strong className="saare-mono">{licenseSummary.plan}</strong>
            </div>
            <div>
              <span style={{ color: ADMIN_PALETTE.textMuted }}>Referencia clave:</span>{' '}
              <strong className="saare-mono">{licenseSummary.keyRef}</strong>
            </div>
          </div>
        </section>
      )}

      <section style={cardStyle} aria-label="Cambio de contexto de tenant">
        <span style={labelStyle}>Contexto de tenant</span>
        <form
          onSubmit={handleApplyTenantContext}
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="text"
            value={tenantDraft}
            onChange={(e) => setTenantDraft(e.target.value)}
            placeholder="Identificador de tenant (ej. TENANT_DEMO)"
            aria-label="Identificador de tenant"
            style={{ ...inputStyle, minWidth: '220px', flex: '1 1 220px' }}
          />
          <button
            type="submit"
            disabled={!can(CONSOLE_ACTIONS.MANAGE_TENANTS)}
            style={{
              ...primaryBtnStyle,
              background: can(CONSOLE_ACTIONS.MANAGE_TENANTS)
                ? ADMIN_PALETTE.primaryBtnBg
                : ADMIN_PALETTE.mutedBg,
              color: can(CONSOLE_ACTIONS.MANAGE_TENANTS)
                ? ADMIN_PALETTE.primaryBtnText
                : ADMIN_PALETTE.textMuted,
              cursor: can(CONSOLE_ACTIONS.MANAGE_TENANTS) ? 'pointer' : 'not-allowed'
            }}
          >
            Aplicar tenant
          </button>
        </form>
      </section>

      <section style={cardStyle} aria-label="Credenciales, sesión y despliegue">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <span style={labelStyle}>Credenciales, sesión y despliegue</span>
          <span style={{ fontSize: '0.7rem', color: ADMIN_PALETTE.textMuted }}>
            El acceso y las operaciones dependen del rol activo ({role})
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={handleOpenTokenManager} style={primaryBtnStyle}>
            {effectiveTokenPresent ? 'Gestionar token / sesión' : 'Cargar token / iniciar sesión'}
          </button>

          {effectiveTokenPresent && (
            <button
              type="button"
              onClick={handleClearTokenOnly}
              disabled={tokenBusy}
              style={secondaryBtnStyle}
            >
              Limpiar token
            </button>
          )}

          <button
            type="button"
            disabled={licenseBusy || !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)}
            onClick={handleVerifyCredential}
            style={{
              ...secondaryBtnStyle,
              color: can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)
                ? ADMIN_PALETTE.textPrimary
                : ADMIN_PALETTE.textMuted,
              cursor: licenseBusy
                ? 'wait'
                : can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)
                  ? 'pointer'
                  : 'not-allowed'
            }}
          >
            {licenseBusy ? 'Verificando...' : 'Verificar credencial'}
          </button>

          <button
            type="button"
            disabled={tokenBusy || !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)}
            onClick={handleGenerateAuditToken}
            style={{
              ...secondaryBtnStyle,
              color: can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)
                ? ADMIN_PALETTE.textPrimary
                : ADMIN_PALETTE.textMuted,
              cursor: tokenBusy
                ? 'wait'
                : can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)
                  ? 'pointer'
                  : 'not-allowed'
            }}
          >
            {tokenBusy ? 'Generando...' : 'Credencial auditoría'}
          </button>

          <button
            type="button"
            disabled={!can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)}
            onClick={handleDownloadSidecar}
            style={{
              ...secondaryBtnStyle,
              color: can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)
                ? ADMIN_PALETTE.textPrimary
                : ADMIN_PALETTE.textMuted,
              cursor: can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)
                ? 'pointer'
                : 'not-allowed'
            }}
          >
            Descargar Sidecar L7
          </button>

          <button
            type="button"
            disabled={
              manifestBusy ||
              (!can(CONSOLE_ACTIONS.EXPORT_CUSTODY) &&
                !can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS))
            }
            onClick={handleDownloadManifest}
            style={{
              ...secondaryBtnStyle,
              color:
                can(CONSOLE_ACTIONS.EXPORT_CUSTODY) ||
                can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)
                  ? ADMIN_PALETTE.textPrimary
                  : ADMIN_PALETTE.textMuted,
              cursor: manifestBusy ? 'wait' : 'pointer'
            }}
          >
            {manifestBusy ? 'Descargando...' : 'Manifiesto técnico'}
          </button>

          {typeof onOpenSeatsModal === 'function' && (
            <button type="button" onClick={onOpenSeatsModal} style={secondaryBtnStyle}>
              Gestionar plazas
            </button>
          )}

          {typeof onDownloadL7Extension === 'function' && (
            <button type="button" onClick={onDownloadL7Extension} style={secondaryBtnStyle}>
              Extensión L7
            </button>
          )}

          {typeof onDownloadGpoReg === 'function' && (
            <button type="button" onClick={onDownloadGpoReg} style={secondaryBtnStyle}>
              Política GPO (.reg)
            </button>
          )}

          {typeof onDownloadK8sManifest === 'function' && (
            <button type="button" onClick={onDownloadK8sManifest} style={secondaryBtnStyle}>
              Manifiesto K8s
            </button>
          )}

          {typeof onDownloadIso42001Dossier === 'function' && (
            <button type="button" onClick={onDownloadIso42001Dossier} style={secondaryBtnStyle}>
              Dossier ISO 42001
            </button>
          )}

          {typeof onExportSovereigntyCert === 'function' && (
            <button type="button" onClick={onExportSovereigntyCert} style={secondaryBtnStyle}>
              Certificado soberanía
            </button>
          )}

          {typeof onExportTracesJson === 'function' && (
            <button type="button" onClick={onExportTracesJson} style={secondaryBtnStyle}>
              Exportar trazas
            </button>
          )}

          {effectiveTokenPresent && (
            <button type="button" onClick={handleCloseSession} style={secondaryBtnStyle}>
              Cerrar sesión
            </button>
          )}
        </div>

        {tokenPanelOpen && typeof onOpenAuthModal !== 'function' && (
          <div
            style={{
              marginTop: '8px',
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
                style={tokenMode === 'MANUAL' ? primaryBtnStyle : secondaryBtnStyle}
              >
                Pegar token
              </button>
              <button
                type="button"
                onClick={() => setTokenMode('LOGIN')}
                style={tokenMode === 'LOGIN' ? primaryBtnStyle : secondaryBtnStyle}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => setTokenMode('ISSUE')}
                style={tokenMode === 'ISSUE' ? primaryBtnStyle : secondaryBtnStyle}
              >
                Emitir API token
              </button>
              {effectiveTokenPresent && can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS) && (
                <button
                  type="button"
                  onClick={handleRotateActiveToken}
                  disabled={tokenBusy}
                  style={secondaryBtnStyle}
                >
                  Rotar token activo
                </button>
              )}
            </div>

            {tokenMode === 'MANUAL' && (
              <form
                onSubmit={handleApplyManualToken}
                style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
              >
                <input
                  type="password"
                  value={manualTokenInput}
                  onChange={(e) => setManualTokenInput(e.target.value)}
                  placeholder="Pega tu Bearer / API token..."
                  aria-label="Token de acceso"
                  style={{ ...inputStyle, flex: '1 1 260px' }}
                />
                <button type="submit" disabled={tokenBusy} style={primaryBtnStyle}>
                  {tokenBusy ? 'Aplicando...' : 'Aplicar token'}
                </button>
              </form>
            )}

            {tokenMode === 'LOGIN' && (
              <form
                onSubmit={handleLoginWithCredentials}
                style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
              >
                <input
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Correo electrónico"
                  aria-label="Correo electrónico"
                  style={{ ...inputStyle, flex: '1 1 200px' }}
                />
                <input
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Contraseña"
                  aria-label="Contraseña"
                  style={{ ...inputStyle, flex: '1 1 180px' }}
                />
                <button type="submit" disabled={tokenBusy} style={primaryBtnStyle}>
                  {tokenBusy ? 'Autenticando...' : 'Entrar'}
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
                  value={tokenLabel}
                  onChange={(e) => setTokenLabel(e.target.value)}
                  placeholder="Etiqueta del token"
                  aria-label="Etiqueta del token"
                  style={{ ...inputStyle, flex: '1 1 180px' }}
                />
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={tokenExpiryDays}
                  onChange={(e) => setTokenExpiryDays(e.target.value)}
                  aria-label="Días de validez"
                  style={{ ...inputStyle, width: '90px' }}
                />
                <button type="submit" disabled={tokenBusy} style={primaryBtnStyle}>
                  {tokenBusy ? 'Emitiendo...' : 'Emitir token'}
                </button>
              </form>
            )}

            {issuedTokenOnce && (
              <div
                style={{
                  padding: '10px',
                  borderRadius: '6px',
                  background: ADMIN_PALETTE.mutedBg,
                  border: `1px solid ${ADMIN_PALETTE.border}`,
                  fontSize: '0.73rem'
                }}
              >
                <strong>Token emitido (cópialo ahora, solo se muestra una vez):</strong>
                <div
                  className="saare-mono"
                  style={{ marginTop: '4px', wordBreak: 'break-all', userSelect: 'all' }}
                >
                  {issuedTokenOnce}
                </div>
              </div>
            )}

            {apiTokensList.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={labelStyle}>Tokens registrados en {tenantLabel}</span>
                {apiTokensList.map((tk) => {
                  const tkId = tk?.id || tk?.tokenId;
                  return (
                    <div
                      key={tkId || JSON.stringify(tk)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        background: ADMIN_PALETTE.cardBg,
                        border: `1px solid ${ADMIN_PALETTE.border}`,
                        fontSize: '0.72rem'
                      }}
                    >
                      <span className="saare-mono">
                        {tk?.label || tkId} · {maskCredentialRef(tk?.prefix || tkId)}
                      </span>
                      {tkId && can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS) && (
                        <button
                          type="button"
                          onClick={() => handleRevokeListedToken(tkId)}
                          disabled={tokenBusy}
                          style={secondaryBtnStyle}
                        >
                          Revocar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}