// saare-console/src/features/administration/AdministrationView.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { useConsole } from '../../context/ConsoleContext';
import { apiService, saareFetch, sanitizeTenantCode } from '../../services/apiService';
import { CONSOLE_ACTIONS, EXECUTION_STATUS } from '../../domain/contracts';
import StatusPill from '../../components/StatusPill';
import { UI_THEME } from '../../config/uiTheme';

const SEATS_STORAGE_PREFIX = 'saare_tenant_seats_v1_';

const RBAC_ROLE_OPTIONS = [
  'DPO GRC (Nivel 2) — Informes Legal, FRIA y Dossiers de Subvención',
  'OPERADOR L7 (Nivel 1) — Seguridad Operativa y Telemetría',
  'AUDITOR FORENSE (Nivel 3) — Evidencias, Custodia y Verificación',
  'ADMINISTRADOR TENANT (Nivel 4) — Gobernanza y Asientos'
];

function buildDefaultSeatsForTenant(cleanTenant = '', currentEmail = '') {
  const ownerEmail =
    String(currentEmail || '').trim().toLowerCase() || 'operador@saare.local';
  return [
    {
      id: `owner-${cleanTenant || 'GLOBAL_ORG'}`,
      name: 'Operador Principal',
      email: ownerEmail,
      role: 'CISO ADMIN (NIVEL 4)',
      createdAt: new Date().toISOString().slice(0, 10),
      status: 'ACTIVO',
      isOwner: true
    }
  ];
}

function readSeatsForTenant(cleanTenant = '', currentEmail = '') {
  if (typeof window === 'undefined') {
    return buildDefaultSeatsForTenant(cleanTenant, currentEmail);
  }
  const key = `${SEATS_STORAGE_PREFIX}${cleanTenant || 'GLOBAL_ORG'}`;
  try {
    const raw =
      window.sessionStorage?.getItem(key) ||
      window.localStorage?.getItem(key) ||
      '';
    if (!raw) {
      return buildDefaultSeatsForTenant(cleanTenant, currentEmail);
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Ignorar errores de almacenamiento
  }
  return buildDefaultSeatsForTenant(cleanTenant, currentEmail);
}

function writeSeatsForTenant(cleanTenant = '', seats = []) {
  if (typeof window === 'undefined') return;
  const key = `${SEATS_STORAGE_PREFIX}${cleanTenant || 'GLOBAL_ORG'}`;
  try {
    const serialized = JSON.stringify(Array.isArray(seats) ? seats : []);
    window.localStorage?.setItem(key, serialized);
    window.sessionStorage?.setItem(key, serialized);
  } catch {
    // Ignorar errores de almacenamiento
  }
}

function maskCredentialRef(rawRef = '') {
  const clean = String(rawRef || '').trim();
  if (!clean) return 'No disponible';
  if (clean.length <= 8) return `${clean.slice(0, 2)}***`;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

async function parseFetchPayload(res) {
  if (!res || typeof res !== 'object') {
    return { ok: false, status: 0, data: null, rawText: '', error: '' };
  }
  if (res.data && typeof res.data === 'object') {
    return {
      ok: Boolean(res.ok),
      status: res.status || 0,
      data: res.data,
      rawText: typeof res.rawText === 'string' ? res.rawText : JSON.stringify(res.data),
      error: res.error || ''
    };
  }
  const rawText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }
  return {
    ok: Boolean(res.ok),
    status: res.status || 0,
    data,
    rawText,
    error: res.error || ''
  };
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

  const activeTenant = sanitizeTenantCode(tenantId || '');
  const tenantLabel = activeTenant || 'GLOBAL_ORG';

  const [seatsPanelOpen, setSeatsPanelOpen] = useState(false);
  const [seatsList, setSeatsList] = useState(() => readSeatsForTenant(activeTenant, userEmail));
  const [newSeatEmail, setNewSeatEmail] = useState('');
  const [newSeatName, setNewSeatName] = useState('');
  const [newSeatRole, setNewSeatRole] = useState(RBAC_ROLE_OPTIONS[0]);

  useEffect(() => {
    setTenantDraft(tenantId || '');
  }, [tenantId]);

  useEffect(() => {
    setSeatsList(readSeatsForTenant(activeTenant, userEmail));
  }, [activeTenant, userEmail]);

  useEffect(() => {
    if (userEmail) {
      setLoginEmail((prev) => prev || userEmail);
    }
  }, [userEmail]);

  const effectiveTokenPresent = Boolean(
    hasSessionToken ||
      authToken ||
      (typeof apiService?.hasToken === 'function' && apiService.hasToken())
  );

  const setFeedback = useCallback((msg, tone = 'info') => {
    setStatusMessage(msg);
    setStatusTone(tone);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleExternalOpenSeats = (event) => {
      const requestedTenant = sanitizeTenantCode(event?.detail?.tenantId || '');
      if (requestedTenant && requestedTenant !== activeTenant) {
        if (typeof onTenantChange === 'function') {
          onTenantChange(requestedTenant);
        } else if (typeof selectTenant === 'function') {
          selectTenant(requestedTenant);
        }
        apiService.setTenant(requestedTenant);
      }
      if (typeof onOpenSeatsModal === 'function') {
        onOpenSeatsModal(requestedTenant || activeTenant);
      } else {
        setSeatsPanelOpen(true);
      }
    };

    window.addEventListener('saare:open-seats-modal', handleExternalOpenSeats);
    return () => window.removeEventListener('saare:open-seats-modal', handleExternalOpenSeats);
  }, [activeTenant, onOpenSeatsModal, onTenantChange, selectTenant]);

  const handleOpenSeatsManager = () => {
    if (typeof onOpenSeatsModal === 'function') {
      onOpenSeatsModal(activeTenant);
      return;
    }
    setSeatsPanelOpen((prev) => !prev);
  };

  const handleAssignSeat = (e) => {
    e.preventDefault();
    if (!can(CONSOLE_ACTIONS.MANAGE_TENANTS) && !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      setFeedback('Permiso denegado para asignar asientos en el organigrama.', 'error');
      return;
    }

    const cleanMail = String(newSeatEmail || '').trim().toLowerCase();
    const cleanName = String(newSeatName || '').trim() || cleanMail.split('@')[0] || 'Operador';
    if (!cleanMail || !cleanMail.includes('@')) {
      setFeedback('Indica un correo válido para asignar el asiento.', 'error');
      return;
    }

    const nextSeat = {
      id: `seat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanMail,
      role: newSeatRole,
      createdAt: new Date().toISOString().slice(0, 10),
      status: 'ACTIVO',
      isOwner: false
    };

    const updated = [...seatsList, nextSeat];
    setSeatsList(updated);
    writeSeatsForTenant(activeTenant, updated);
    setNewSeatEmail('');
    setNewSeatName('');

    const msg = `Asiento asignado a ${cleanMail} en [${tenantLabel}].`;
    setFeedback(msg, 'success');
    pushActivity({
      module: 'ADMINISTRATION',
      action: 'ASSIGN_SEAT',
      status: EXECUTION_STATUS.VERIFIED,
      summary: msg
    });
  };

  const handleRevokeSeat = (seatId) => {
    if (!can(CONSOLE_ACTIONS.MANAGE_TENANTS) && !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)) {
      setFeedback('Permiso denegado para retirar asientos del organigrama.', 'error');
      return;
    }

    const target = seatsList.find((s) => s.id === seatId);
    if (!target) return;
    if (target.isOwner) {
      setFeedback('No se puede quitar el asiento del operador principal.', 'error');
      return;
    }

    const updated = seatsList.filter((s) => s.id !== seatId);
    setSeatsList(updated);
    writeSeatsForTenant(activeTenant, updated);

    const msg = `Asiento revocado para ${target.email} en [${tenantLabel}].`;
    setFeedback(msg, 'success');
    pushActivity({
      module: 'ADMINISTRATION',
      action: 'REVOKE_SEAT',
      status: EXECUTION_STATUS.VERIFIED,
      summary: msg
    });
  };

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
    if (typeof syncSessionTokenState === 'function') {
      syncSessionTokenState();
    }
    setIssuedTokenOnce('');
    setLicenseSummary(null);
    const msg = `Token local limpiado para ${tenantLabel}.`;
    setFeedback(msg, 'info');
    pushActivity({
      module: 'ADMINISTRATION',
      action: 'CLEAR_TOKEN',
      status: EXECUTION_STATUS.VERIFIED,
      summary: msg
    });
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
      const rawRes = await saareFetch('/auth/verifylicense', {
        method: 'POST',
        overrideTenant: activeTenant || undefined,
        body: JSON.stringify({ purpose: 'AUDIT_TOKEN' })
      });
      const parsed = await parseFetchPayload(rawRes);
      const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};

      if (!parsed.ok) {
        const defaultMsg =
          parsed.status === 401
            ? 'Sesión no autorizada o token inválido (HTTP 401).'
            : `Error HTTP ${parsed.status || 'desconocido'}`;
        throw new Error(data?.message || data?.error || parsed.error || defaultMsg);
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

  const handleDownloadManifest = async (preferIso27037 = false) => {
    if (manifestBusy) return;
    if (!can(CONSOLE_ACTIONS.EXPORT_CUSTODY) && !can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)) {
      setFeedback('Permiso denegado para descargar manifiestos.', 'error');
      return;
    }

    setManifestBusy(true);
    setFeedback(
      preferIso27037
        ? `Solicitando manifiesto técnico ISO/IEC 27037 para ${tenantLabel}...`
        : `Solicitando manifiesto técnico para ${tenantLabel}...`,
      'info'
    );

    try {
      if (preferIso27037 && typeof onDownloadIso27037Manifest === 'function') {
        const result = await onDownloadIso27037Manifest();
        if (result && result.ok === false) {
          throw new Error(result.error || 'No se pudo descargar el manifiesto ISO/IEC 27037');
        }
        const msg = `Manifiesto ISO/IEC 27037 descargado para ${tenantLabel}.`;
        setFeedback(msg, 'success');
        pushActivity({
          module: 'ADMINISTRATION',
          action: 'DOWNLOAD_ISO27037_MANIFEST',
          status: EXECUTION_STATUS.VERIFIED,
          summary: msg
        });
        return;
      }

      const rawRes = await saareFetch('/forensics/manifest', {
        method: 'GET',
        overrideTenant: activeTenant || undefined
      });
      const parsed = await parseFetchPayload(rawRes);

      if (!parsed.ok) {
        const defaultMsg =
          parsed.status === 401
            ? 'Sesión no autorizada o token inválido (HTTP 401).'
            : `Error HTTP ${parsed.status || 'desconocido'}`;
        throw new Error(
          parsed.data?.message || parsed.data?.error || parsed.error || defaultMsg
        );
      }

      if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        const fileSlug = activeTenant || 'GLOBAL_ORG';
        const contentToSave = parsed.data
          ? JSON.stringify(parsed.data, null, 2)
          : parsed.rawText || '{}';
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
        const rawRes = await saareFetch('/auth/audit-token', {
          method: 'POST',
          overrideTenant: activeTenant || undefined,
          body: JSON.stringify({ purpose: 'AUDIT_TOKEN' })
        });
        const parsed = await parseFetchPayload(rawRes);
        const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};

        if (!parsed.ok) {
          throw new Error(
            data?.message ||
              data?.error ||
              parsed.error ||
              `Error HTTP ${parsed.status || 'desconocido'}`
          );
        }
        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
          const fileSlug = activeTenant || 'GLOBAL_ORG';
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
      ? UI_THEME.red
      : statusTone === 'success'
        ? UI_THEME.green
        : UI_THEME.blue;
  const bannerBg =
    statusTone === 'error'
      ? UI_THEME.redBg
      : statusTone === 'success'
        ? UI_THEME.greenBg
        : UI_THEME.blueBg;
  const bannerBorder =
    statusTone === 'error'
      ? UI_THEME.redBorder
      : statusTone === 'success'
        ? UI_THEME.greenBorder
        : UI_THEME.blueBorder;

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
    padding: '7px 14px',
    borderRadius: '8px',
    background: disabled ? UI_THEME.mutedBarBg : UI_THEME.primaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.primaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.primaryBtnBg}`,
    fontSize: '0.73rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer'
  });

  const secondaryBtnStyle = (disabled = false) => ({
    padding: '7px 12px',
    borderRadius: '8px',
    background: UI_THEME.secondaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.secondaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.borderStrong}`,
    fontSize: '0.73rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer'
  });

  const inputStyle = {
    padding: '7px 12px',
    borderRadius: '8px',
    background: UI_THEME.softBg,
    color: UI_THEME.textPrimary,
    border: `1px solid ${UI_THEME.borderStrong}`,
    fontSize: '0.76rem'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <section
        aria-label="Contexto de sesión y tenant"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '12px'
        }}
      >
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Tenant / Organigrama</span>
            <StatusPill
              tone={activeTenant ? 'teal' : 'neutral'}
              mono
              size="xs"
              style={{ fontWeight: '700' }}
            >
              {activeTenant ? 'AISLADO' : 'GLOBAL'}
            </StatusPill>
          </div>
          <strong
            className="saare-mono"
            style={{ fontSize: '1.05rem', color: UI_THEME.textPrimary, wordBreak: 'break-all' }}
          >
            {tenantLabel}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            {activeTenant ? 'Contexto de organigrama activo' : 'Sin tenant de organigrama asignado'}
          </span>
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Usuario y rol</span>
            <StatusPill tone="blue" mono size="xs" style={{ fontWeight: '700' }}>
              {role}
            </StatusPill>
          </div>
          <strong
            style={{ fontSize: '0.95rem', color: UI_THEME.textPrimary, wordBreak: 'break-word' }}
          >
            {userEmail || 'Sesión local'}
          </strong>
          <span
            className="saare-mono"
            style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}
          >
            Rol activo: {role}
          </span>
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Credencial de sesión</span>
            <StatusPill
              tone={effectiveTokenPresent ? 'green' : 'amber'}
              mono
              size="xs"
              style={{ fontWeight: '700' }}
            >
              {effectiveTokenPresent ? 'PRESENTE' : 'AUSENTE'}
            </StatusPill>
          </div>
          <strong
            className="saare-mono"
            style={{ fontSize: '1.05rem', color: UI_THEME.textPrimary }}
          >
            {effectiveTokenPresent ? 'TOKEN ACTIVO' : 'SIN TOKEN'}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            {billingInfo?.planId ? `Plan: ${billingInfo.planId}` : 'Autenticación por token/sesión'}
          </span>
        </div>
      </section>

      {statusMessage && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: bannerBg,
            border: `1px solid ${bannerBorder}`,
            color: bannerColor,
            fontSize: '0.76rem',
            fontWeight: '600'
          }}
        >
          {statusMessage}
        </div>
      )}

      {licenseSummary && (
        <section
          aria-label="Resumen de verificación de credencial"
          style={{ ...cardStyle, background: UI_THEME.softBg }}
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
              <span style={{ color: UI_THEME.textMuted }}>Tenant:</span>{' '}
              <strong className="saare-mono">{licenseSummary.tenant}</strong>
            </div>
            <div>
              <span style={{ color: UI_THEME.textMuted }}>Rol:</span>{' '}
              <strong className="saare-mono">{licenseSummary.role}</strong>
            </div>
            <div>
              <span style={{ color: UI_THEME.textMuted }}>Plan:</span>{' '}
              <strong className="saare-mono">{licenseSummary.plan}</strong>
            </div>
            <div>
              <span style={{ color: UI_THEME.textMuted }}>Referencia clave:</span>{' '}
              <strong className="saare-mono">{licenseSummary.keyRef}</strong>
            </div>
            <div>
              <span style={{ color: UI_THEME.textMuted }}>Caducidad:</span>{' '}
              <strong className="saare-mono">{licenseSummary.expiresAt}</strong>
            </div>
          </div>
        </section>
      )}

      <section style={cardStyle} aria-label="Cambio de contexto de tenant">
        <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
          Contexto de Tenant / Organigrama
        </h3>
        <form
          onSubmit={handleApplyTenantContext}
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="text"
            value={tenantDraft}
            onChange={(e) => setTenantDraft(e.target.value)}
            placeholder="Identificador de organigrama o tenant (ej. ORG_GRC)"
            aria-label="Identificador de tenant"
            style={{ ...inputStyle, minWidth: '220px', flex: '1 1 220px' }}
          />
          <button
            type="submit"
            disabled={!can(CONSOLE_ACTIONS.MANAGE_TENANTS)}
            style={primaryBtnStyle(!can(CONSOLE_ACTIONS.MANAGE_TENANTS))}
          >
            Aplicar tenant
          </button>
        </form>
      </section>

      {/* 1. SESIÓN */}
      <section style={cardStyle} aria-label="Sesión">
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
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              Sesión
            </h3>
            <span style={{ fontSize: '0.72rem', color: UI_THEME.textMuted }}>
              Autenticación del operador, rotación de token, plazas y cierre de sesión ({role})
            </span>
          </div>
          <StatusPill
            tone={effectiveTokenPresent ? 'green' : 'amber'}
            mono
            size="xs"
            style={{ fontWeight: '700' }}
          >
            {effectiveTokenPresent ? 'SESIÓN ACTIVA' : 'SIN SESIÓN'}
          </StatusPill>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={handleOpenTokenManager} style={primaryBtnStyle(false)}>
            {effectiveTokenPresent ? 'Gestionar token / sesión' : 'Cargar token / iniciar sesión'}
          </button>

          {effectiveTokenPresent && can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS) && (
            <button
              type="button"
              onClick={handleRotateActiveToken}
              disabled={tokenBusy}
              style={secondaryBtnStyle(tokenBusy)}
            >
              {tokenBusy ? 'Rotando...' : 'Rotar token'}
            </button>
          )}

          <button type="button" onClick={handleOpenSeatsManager} style={secondaryBtnStyle(false)}>
            Gestionar plazas
          </button>

          {effectiveTokenPresent && (
            <button type="button" onClick={handleCloseSession} style={secondaryBtnStyle(false)}>
              Cerrar sesión
            </button>
          )}
        </div>

        {seatsPanelOpen && typeof onOpenSeatsModal !== 'function' && (
          <div
            style={{
              marginTop: '6px',
              padding: '14px',
              borderRadius: '10px',
              background: UI_THEME.softBg,
              border: `1px solid ${UI_THEME.border}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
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
              <div>
                <strong style={{ fontSize: '0.84rem', color: UI_THEME.textPrimary }}>
                  Gestión de asientos y roles RBAC · {tenantLabel}
                </strong>
                <div style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
                  Asientos asignados: <strong className="saare-mono">{seatsList.length}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSeatsPanelOpen(false)}
                style={secondaryBtnStyle(false)}
              >
                Cerrar panel
              </button>
            </div>

            <form
              onSubmit={handleAssignSeat}
              style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
            >
              <input
                type="email"
                value={newSeatEmail}
                onChange={(e) => setNewSeatEmail(e.target.value)}
                placeholder="Correo del operador (ej. operador@empresa.es)"
                aria-label="Correo del operador"
                style={{ ...inputStyle, flex: '1 1 200px' }}
              />
              <input
                type="text"
                value={newSeatName}
                onChange={(e) => setNewSeatName(e.target.value)}
                placeholder="Nombre o puesto (opcional)"
                aria-label="Nombre o puesto del operador"
                style={{ ...inputStyle, flex: '1 1 170px' }}
              />
              <select
                value={newSeatRole}
                onChange={(e) => setNewSeatRole(e.target.value)}
                aria-label="Rol RBAC del asiento"
                style={{ ...inputStyle, flex: '1 1 220px' }}
              >
                {RBAC_ROLE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              <button type="submit" style={primaryBtnStyle(false)}>
                Asignar asiento
              </button>
            </form>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {seatsList.map((seat) => (
                <div
                  key={seat.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    background: UI_THEME.cardBg,
                    border: `1px solid ${UI_THEME.border}`,
                    fontSize: '0.73rem'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ color: UI_THEME.textPrimary }}>{seat.name}</strong>{' '}
                    <span className="saare-mono" style={{ color: UI_THEME.textMuted }}>
                      ({seat.email})
                    </span>
                    <div style={{ fontSize: '0.7rem', color: UI_THEME.textSecondary, marginTop: '2px' }}>
                      {seat.role} · Alta: {seat.createdAt}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <StatusPill tone="green" mono size="xs" style={{ fontWeight: '700' }}>
                      {seat.status || 'ACTIVO'}
                    </StatusPill>
                    {!seat.isOwner && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSeat(seat.id)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '7px',
                          border: `1px solid ${UI_THEME.redBorder}`,
                          background: UI_THEME.redBg,
                          color: UI_THEME.red,
                          fontSize: '0.7rem',
                          fontWeight: '600',
                          cursor: 'pointer'
                        }}
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tokenPanelOpen && typeof onOpenAuthModal !== 'function' && (
          <div
            style={{
              marginTop: '6px',
              padding: '14px',
              borderRadius: '10px',
              background: UI_THEME.softBg,
              border: `1px solid ${UI_THEME.border}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setTokenMode('MANUAL')}
                style={tokenMode === 'MANUAL' ? primaryBtnStyle(false) : secondaryBtnStyle(false)}
              >
                Pegar token
              </button>
              <button
                type="button"
                onClick={() => setTokenMode('LOGIN')}
                style={tokenMode === 'LOGIN' ? primaryBtnStyle(false) : secondaryBtnStyle(false)}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => setTokenMode('ISSUE')}
                style={tokenMode === 'ISSUE' ? primaryBtnStyle(false) : secondaryBtnStyle(false)}
              >
                Emitir API token
              </button>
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
                <button type="submit" disabled={tokenBusy} style={primaryBtnStyle(tokenBusy)}>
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
                <button type="submit" disabled={tokenBusy} style={primaryBtnStyle(tokenBusy)}>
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
                <button type="submit" disabled={tokenBusy} style={primaryBtnStyle(tokenBusy)}>
                  {tokenBusy ? 'Emitiendo...' : 'Emitir token'}
                </button>
              </form>
            )}

            {issuedTokenOnce && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: UI_THEME.amberBg,
                  border: `1px solid ${UI_THEME.amberBorder}`,
                  color: UI_THEME.amber,
                  fontSize: '0.73rem'
                }}
              >
                <strong>Token emitido (cópialo ahora, solo se muestra una vez):</strong>
                <div
                  className="saare-mono"
                  style={{
                    marginTop: '4px',
                    wordBreak: 'break-all',
                    userSelect: 'all',
                    color: UI_THEME.textPrimary
                  }}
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
                        padding: '8px 12px',
                        borderRadius: '8px',
                        background: UI_THEME.cardBg,
                        border: `1px solid ${UI_THEME.border}`,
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
                          style={secondaryBtnStyle(tokenBusy)}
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

      {/* 2. CREDENCIALES */}
      <section style={cardStyle} aria-label="Credenciales">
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
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              Credenciales
            </h3>
            <span style={{ fontSize: '0.72rem', color: UI_THEME.textMuted }}>
              Validación de licencia, tokens de auditoría y exportación de evidencias/certificados
            </span>
          </div>
          <StatusPill
            tone={effectiveTokenPresent ? 'teal' : 'neutral'}
            mono
            size="xs"
            style={{ fontWeight: '700' }}
          >
            {effectiveTokenPresent ? 'TOKEN ACTIVO' : 'SIN TOKEN'}
          </StatusPill>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={licenseBusy || !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)}
            onClick={handleVerifyCredential}
            style={{
              ...secondaryBtnStyle(licenseBusy || !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)),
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
              ...secondaryBtnStyle(tokenBusy || !can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)),
              cursor: tokenBusy
                ? 'wait'
                : can(CONSOLE_ACTIONS.MANAGE_CREDENTIALS)
                  ? 'pointer'
                  : 'not-allowed'
            }}
          >
            {tokenBusy ? 'Generando...' : 'Credencial auditoría'}
          </button>

          {effectiveTokenPresent && (
            <button
              type="button"
              onClick={handleClearTokenOnly}
              disabled={tokenBusy}
              style={secondaryBtnStyle(tokenBusy)}
            >
              Limpiar token
            </button>
          )}

          {typeof onDownloadIso42001Dossier === 'function' && (
            <button type="button" onClick={onDownloadIso42001Dossier} style={secondaryBtnStyle(false)}>
              Dossier ISO 42001
            </button>
          )}

          {typeof onExportSovereigntyCert === 'function' && (
            <button type="button" onClick={onExportSovereigntyCert} style={secondaryBtnStyle(false)}>
              Certificado soberanía
            </button>
          )}

          {typeof onExportTracesJson === 'function' && (
            <button type="button" onClick={onExportTracesJson} style={secondaryBtnStyle(false)}>
              Exportar trazas
            </button>
          )}
        </div>
      </section>

      {/* 3. DESPLIEGUE */}
      <section style={cardStyle} aria-label="Despliegue">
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
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              Despliegue
            </h3>
            <span style={{ fontSize: '0.72rem', color: UI_THEME.textMuted }}>
              Agentes L7, directivas de entorno y manifiestos técnicos para {tenantLabel}
            </span>
          </div>
          <StatusPill tone="blue" mono size="xs" style={{ fontWeight: '700' }}>
            ACTIVOS L7
          </StatusPill>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={!can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS)}
            onClick={handleDownloadSidecar}
            style={secondaryBtnStyle(!can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS))}
          >
            Descargar Sidecar L7
          </button>

          {typeof onDownloadL7Extension === 'function' && (
            <button type="button" onClick={onDownloadL7Extension} style={secondaryBtnStyle(false)}>
              Extensión L7
            </button>
          )}

          {typeof onDownloadGpoReg === 'function' && (
            <button type="button" onClick={onDownloadGpoReg} style={secondaryBtnStyle(false)}>
              Política GPO (.reg)
            </button>
          )}

          {typeof onDownloadK8sManifest === 'function' && (
            <button type="button" onClick={onDownloadK8sManifest} style={secondaryBtnStyle(false)}>
              Manifiesto K8s
            </button>
          )}

          <button
            type="button"
            disabled={
              manifestBusy ||
              (!can(CONSOLE_ACTIONS.EXPORT_CUSTODY) &&
                !can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS))
            }
            onClick={() => handleDownloadManifest(false)}
            style={{
              ...secondaryBtnStyle(
                manifestBusy ||
                  (!can(CONSOLE_ACTIONS.EXPORT_CUSTODY) &&
                    !can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS))
              ),
              cursor: manifestBusy ? 'wait' : 'pointer'
            }}
          >
            {manifestBusy ? 'Descargando...' : 'Manifiesto técnico'}
          </button>

          {typeof onDownloadIso27037Manifest === 'function' && (
            <button
              type="button"
              disabled={
                manifestBusy ||
                (!can(CONSOLE_ACTIONS.EXPORT_CUSTODY) &&
                  !can(CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS))
              }
              onClick={() => handleDownloadManifest(true)}
              style={secondaryBtnStyle(manifestBusy)}
            >
              Manifiesto ISO 27037
            </button>
          )}
        </div>
      </section>
    </div>
  );
}