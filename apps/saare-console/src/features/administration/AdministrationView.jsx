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
    } catch (