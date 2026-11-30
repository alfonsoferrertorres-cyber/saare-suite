// saare-console/src/components/KillSwitchToggle.jsx
import React, { useState, useEffect, useMemo } from 'react';

const normalizeTenant = (val = '') =>
  String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, 32);

export const KillSwitchToggle = ({ apiBaseUrl, authToken, tenantId, userRole }) => {
  const [isLocked, setIsLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const cleanBaseUrl = String(apiBaseUrl || '').trim().replace(/\/+$/, '');
  const cleanToken = String(authToken || '').replace(/^Bearer\s+/i, '').trim();
  const cleanTenant = normalizeTenant(tenantId || '');

  const headers = useMemo(() => {
    const h = { 'Content-Type': 'application/json' };
    if (cleanToken) h.Authorization = `Bearer ${cleanToken}`;
    if (cleanTenant) h['x-saare-tenant'] = cleanTenant;
    if (userRole) h['x-saare-role'] = userRole;
    return h;
  }, [cleanToken, cleanTenant, userRole]);

  useEffect(() => {
    let active = true;
    if (!cleanBaseUrl) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg('');
    fetch(`${cleanBaseUrl}/api/v1/security/killswitch`, { method: 'GET', headers })
      .then(async (res) => {
        if (!active) return;
        const data = await res.json().catch(() => ({}));
        if (res.ok && typeof data.killswitchActive === 'boolean') {
          setIsLocked(data.killswitchActive);
        } else if (res.status === 401 || res.status === 403) {
          setErrorMsg(data.message || data.error || `Acceso denegado (HTTP ${res.status}).`);
        }
      })
      .catch(() => {
        if (active) setErrorMsg('No se pudo consultar el estado del circuito L7.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cleanBaseUrl, headers]);

  const handleToggle = async () => {
    if (!cleanBaseUrl) {
      setErrorMsg('URL del Control Plane no configurada.');
      return;
    }
    setLoading(true);
    setShowConfirm(false);
    setErrorMsg('');

    try {
      const targetState = !isLocked;
      const res = await fetch(`${cleanBaseUrl}/api/v1/security/killswitch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ active: targetState, tenantId: cleanTenant || undefined })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.killswitchActive === 'boolean') {
        setIsLocked(data.killswitchActive);
      } else {
        setErrorMsg(data.message || data.error || `Error HTTP ${res.status} al cambiar estado.`);
      }
    } catch {
      setErrorMsg('Error de conexión con el Control Plane.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div style={{ color: '#94a3b8' }}>Verificando circuito L7...</div>;

  return (
    <div style={{
      background: isLocked ? '#450a0a' : '#0f172a',
      border: `1px solid ${isLocked ? '#dc2626' : '#334155'}`,
      borderRadius: '12px',
      padding: '20px',
      color: '#fff',
      maxWidth: '480px'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', color: isLocked ? '#fca5a5' : '#f8fafc' }}>
            Corte de Emergencia L7 (Kill-Switch)
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#94a3b8' }}>
            Estado: <strong style={{ color: isLocked ? '#ef4444' : '#22c55e' }}>
              {isLocked ? 'BLOQUEADO (LOCKDOWN)' : 'OPERATIVO'}
            </strong>
            {cleanTenant ? <span> · Tenant: <strong>{cleanTenant}</strong></span> : null}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowConfirm(true)}
          style={{
            background: isLocked ? '#22c55e' : '#dc2626',
            color: '#fff',
            border: 'none',
            padding: '10px 18px',
            borderRadius: '8px',
            fontWeight: 'bold',
            cursor: 'pointer',
            fontSize: '13px'
          }}
        >
          {isLocked ? 'Restablecer Servicio' : 'ACTIVAR BLOQUEO'}
        </button>
      </div>

      {errorMsg && (
        <div style={{ marginTop: '12px', padding: '8px 12px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', color: '#fca5a5', fontSize: '12px' }}>
          {errorMsg}
        </div>
      )}

      {showConfirm && (
        <div style={{
          marginTop: '16px',
          padding: '12px',
          background: '#1e293b',
          borderRadius: '8px',
          border: '1px solid #475569'
        }}>
          <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#f8fafc' }}>
            {isLocked
              ? '¿Confirmas la reactivación del tráfico de inferencia y llamadas a proveedores LLM?'
              : '¿Confirmas el bloqueo inmediato de todo el tráfico en la Capa 7?'}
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
                cursor: 'pointer'
              }}
            >
              Sí, confirmar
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
                cursor: 'pointer'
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