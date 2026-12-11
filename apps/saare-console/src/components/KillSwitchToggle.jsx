import React, { useState, useEffect, useCallback } from 'react';
import { SAARE_CONFIG } from '../config/saareState';
import { sanitizeTenantCode, isValidTenantCode } from '../services/api/apiService';

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

const isExplicitlyLoggedOut = () => {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.sessionStorage?.getItem(LOGGED_OUT_FLAG_KEY) === '1' ||
      window.localStorage?.getItem(LOGGED_OUT_FLAG_KEY) === '1'
    );
  } catch {
    return false;
  }
};

const readStoredValue = (keys = []) => {
  if (typeof window === 'undefined' || isExplicitlyLoggedOut()) return '';
  try {
    for (const key of keys) {
      const val =
        window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
      if (val && String(val).trim()) return String(val).trim();
    }
  } catch {
    // Ignorar restricciones de almacenamiento
  }
  return '';
};

const resolveCleanBaseUrl = (apiBaseUrl) => {
  const envUrl =
    typeof import.meta !== 'undefined'
      ? import.meta.env?.VITE_CONTROL_PLANE_URL || import.meta.env?.VITE_API_URL
      : '';
  const raw = String(
    apiBaseUrl ||
      SAARE_CONFIG?.CONTROL_PLANE_URL ||
      envUrl ||
      SAARE_CONFIG?.API_BASE_URL ||
      'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '');

  return raw
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
};

const extractKillswitchState = (data, fallback = false) => {
  if (!data || typeof data !== 'object') return fallback;
  if (typeof data.killswitchActive === 'boolean') return data.killswitchActive;
  if (typeof data.active === 'boolean') return data.active;
  if (typeof data.locked === 'boolean') return data.locked;
  if (typeof data.status === 'string') {
    const upper = data.status.trim().toUpperCase();
    if (upper === 'LOCKED' || upper === 'ACTIVE' || upper === 'BLOCKED') return true;
    if (upper === 'OPERATIVE' || upper === 'INACTIVE' || upper === 'UNLOCKED') return false;
  }
  return fallback;
};

export const KillSwitchToggle = ({
  apiBaseUrl = 'https://api.saare.es',
  authToken = '',
  tenantId = ''
}) => {
  const [isLocked, setIsLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showConfirm, setShowConfirm] = useState(false);
  const [feedback, setFeedback] = useState({ message: '', isError: false });

  const cleanBaseUrl = resolveCleanBaseUrl(apiBaseUrl);

  const rawTenant =
    tenantId || readStoredValue(['saare_tenant_domain', 'saare_tenant']);
  const activeTenant = isValidTenantCode(rawTenant) ? sanitizeTenantCode(rawTenant) : '';

  const effectiveToken = String(
    authToken || readStoredValue(['saare_token', 'saare_auth_token']) || ''
  )
    .replace(/^Bearer\s+/i, '')
    .trim();

  const buildHeaders = useCallback(() => {
    const headers = {
      'Content-Type': 'application/json'
    };
    if (effectiveToken) {
      headers.Authorization = `Bearer ${effectiveToken}`;
    }
    if (activeTenant) {
      headers['x-saare-tenant'] = activeTenant;
    }
    return headers;
  }, [effectiveToken, activeTenant]);

  useEffect(() => {
    if (!showConfirm) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showConfirm]);

  useEffect(() => {
    let cancelled = false;

    const fetchStatus = async () => {
      if (!activeTenant) {
        if (!cancelled) {
          setFeedback({
            message: 'Selecciona un tenant vÃ¡lido para consultar el Kill-Switch.',
            isError: true
          });
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setFeedback({ message: '', isError: false });

      try {
        const res = await fetch(
          `${cleanBaseUrl}/api/v1/security/killswitch?tenant=${encodeURIComponent(activeTenant)}`,
          { method: 'GET', headers: buildHeaders() }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
        }
        if (!cancelled) {
          setIsLocked(extractKillswitchState(data, false));
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            message: err?.message || 'No se pudo consultar el estado del Kill-Switch.',
            isError: true
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchStatus();
    return () => {
      cancelled = true;
    };
  }, [cleanBaseUrl, activeTenant, buildHeaders]);

  const handleToggle = async () => {
    if (!activeTenant) {
      setFeedback({
        message: 'No hay un tenant activo para modificar el Kill-Switch.',
        isError: true
      });
      return;
    }

    setLoading(true);
    setShowConfirm(false);
    setFeedback({ message: '', isError: false });

    try {
      const targetState = !isLocked;
      const res = await fetch(`${cleanBaseUrl}/api/v1/security/killswitch`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          tenantId: activeTenant,
          tenant: activeTenant,
          active: targetState,
          killswitchActive: targetState
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }
      const nextLocked = extractKillswitchState(data, targetState);
      setIsLocked(nextLocked);
      setFeedback({
        message: nextLocked
          ? 'Bloqueo de emergencia L7 activado.'
          : 'Servicio de inferencia L7 restablecido.',
        isError: false
      });
    } catch (err) {
      setFeedback({
        message: err?.message || 'Error de conexiÃ³n con el Control Plane.',
        isError: true
      });
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div style={{ color: '#94a3b8', fontSize: '0.85rem' }}>
        Verificando circuito L7...
      </div>
    );
  }

  return (
    <div
      style={{
        background: isLocked ? '#450a0a' : '#0f172a',
        border: `1px solid ${isLocked ? '#dc2626' : '#334155'}`,
        borderRadius: '12px',
        padding: '20px',
        color: '#fff',
        maxWidth: '480px'
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px'
        }}
      >
        <div>
          <h3
            style={{
              margin: 0,
              fontSize: '16px',
              color: isLocked ? '#fca5a5' : '#f8fafc'
            }}
          >
            Corte de Emergencia L7 (Kill-Switch)
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#94a3b8' }}>
            Estado:{' '}
            <strong style={{ color: isLocked ? '#ef4444' : '#22c55e' }}>
              {isLocked ? 'BLOQUEADO (LOCKDOWN)' : 'OPERATIVO'}
            </strong>
          </p>
        </div>

        <button
          type="button"
          disabled={!activeTenant}
          onClick={() => setShowConfirm(true)}
          style={{
            background: isLocked ? '#22c55e' : '#dc2626',
            color: '#fff',
            border: 'none',
            padding: '10px 18px',
            borderRadius: '8px',
            fontWeight: 'bold',
            cursor: activeTenant ? 'pointer' : 'not-allowed',
            opacity: activeTenant ? 1 : 0.5,
            fontSize: '13px'
          }}
        >
          {isLocked ? 'Restablecer Servicio' : 'ACTIVAR BLOQUEO'}
        </button>
      </div>

      {feedback.message && (
        <div
          role="status"
          style={{
            marginTop: '12px',
            padding: '8px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            background: feedback.isError
              ? 'rgba(239, 68, 68, 0.15)'
              : 'rgba(16, 185, 129, 0.15)',
            color: feedback.isError ? '#fca5a5' : '#6ee7b7',
            border: `1px solid ${feedback.isError ? '#ef4444' : '#10b981'}`
          }}
        >
          {feedback.message}
        </div>
      )}

      {showConfirm && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px',
            background: '#1e293b',
            borderRadius: '8px',
            border: '1px solid #475569'
          }}
        >
          <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#f8fafc' }}>
            {isLocked
              ? 'Â¿Confirmas la reactivaciÃ³n del trÃ¡fico de inferencia y llamadas a proveedores LLM?'
              : 'Â¿Confirmas el bloqueo inmediato de todo el trÃ¡fico en la Capa 7 para este tenant?'}
          </p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={handleToggle}
              style={{
                background: isLocked ? '#16a34a' : '#b91c1c',
                color: '#fff',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                cursor: 'pointer',
                fontWeight: 'bold'
              }}
            >
              SÃ­, confirmar
            </button>
            <button
              type="button"
              onClick={() => setShowConfirm(false)}
              style={{
                background: '#475569',
                color: '#fff',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                cursor: 'pointer',
                fontWeight: 'bold'
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default KillSwitchToggle;