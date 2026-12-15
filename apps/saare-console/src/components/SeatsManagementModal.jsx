import React, { useState, useEffect, useCallback } from 'react';
import { saareFetch, apiService } from '../services/api/apiService';
import { useConsole } from '../config/context/ConsoleContext';

const ROLE_CONFIG = {
  CISO_ADMIN: {
    label: 'CISO ADMIN (NIVEL 4)',
    bg: '#7c3aed'
  },
  CISO_SECOPS_LEVEL_3: {
    label: 'SECOPS (NIVEL 3)',
    bg: '#0284c7'
  },
  DPO_GRC_LEVEL_2: {
    label: 'DPO GRC (NIVEL 2)',
    bg: '#059669'
  },
  BOARD_EXECUTIVE_LEVEL_1: {
    label: 'EXECUTIVE (NIVEL 1)',
    bg: '#d97706'
  }
};

function readStoredSession() {
  try {
    const raw = localStorage.getItem('saare_master_session');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function readFetchResult(res) {
  if (!res) {
    return { ok: false, status: 0, data: {} };
  }
  if (typeof res.json === 'function') {
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok), status: res.status || 0, data };
  }
  const ok = res.ok !== undefined ? Boolean(res.ok) : res.status >= 200 && res.status < 300;
  const data = res.data && typeof res.data === 'object' ? res.data : res;
  return { ok, status: res.status || (ok ? 200 : 500), data };
}

export default function SeatsManagementModal({ isOpen = false, onClose, tenantId }) {
  const ctx = useConsole?.() || {};
  const currentUser = apiService?.getCurrentUser?.() || {};
  const storedSession = readStoredSession();

  const activeEmail = String(
    ctx.userEmail || currentUser.email || storedSession.email || ''
  )
    .trim()
    .toLowerCase();

  const activeRole = String(
    ctx.role || currentUser.role || storedSession.role || 'CISO_ADMIN'
  ).trim();

  const activeTenant = String(
    tenantId || ctx.tenantId || currentUser.tenantId || storedSession.tenantId || ''
  )
    .trim()
    .toUpperCase();

  const [seatsData, setSeatsData] = useState({ maxSeats: 2, usedSeats: 0, users: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ text: '', type: '' });

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('DPO_GRC_LEVEL_2');

  const loadSeats = useCallback(async () => {
    setMsg({ text: '', type: '' });

    if (!activeTenant) {
      setLoading(false);
      setSeatsData({ maxSeats: 2, usedSeats: 0, users: [] });
      setMsg({
        text: 'No hay un tenant activo configurado para consultar los asientos.',
        type: 'error'
      });
      return;
    }

    setLoading(true);
    try {
      const rawRes = await saareFetch(
        `/api/v1/executive/seats?tenant=${encodeURIComponent(activeTenant)}`,
        {
          method: 'GET',
          overrideTenant: activeTenant,
          overrideUser: activeEmail,
          overrideRole: activeRole,
          headers: {
            'x-saare-tenant': activeTenant,
            ...(activeEmail ? { 'x-saare-user': activeEmail } : {})
          }
        }
      );

      const { ok, status, data } = await readFetchResult(rawRes);
      if (!ok) {
        if (status === 404) {
          const fallbackUsers = activeEmail
            ? [
                {
                  email: activeEmail,
                  name: activeEmail.split('@')[0],
                  role: activeRole,
                  status: 'ACTIVO'
                }
              ]
            : [];
          setSeatsData({
            maxSeats: 2,
            usedSeats: fallbackUsers.length,
            users: fallbackUsers
          });
          return;
        }
        throw new Error(data?.message || data?.error || `Error HTTP ${status || 'de red'}`);
      }

      const usersList = Array.isArray(data?.users)
        ? data.users
        : Array.isArray(data?.seats)
        ? data.seats
        : [];
      const maxSeats = Math.max(1, Number(data?.maxSeats ?? data?.seatsLimit) || 2);
      const usedSeats = Number.isFinite(Number(data?.usedSeats))
        ? Number(data.usedSeats)
        : usersList.length;

      setSeatsData({
        maxSeats,
        usedSeats,
        users: usersList
      });
    } catch (err) {
      setMsg({
        text: err?.message || 'No se pudieron cargar los asientos desde el Control Plane.',
        type: 'error'
      });
    } finally {
      setLoading(false);
    }
  }, [activeTenant, activeEmail, activeRole]);

  useEffect(() => {
    if (!isOpen) return;
    loadSeats();
  }, [isOpen, loadSeats]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);  const isMasterFreeMode = () => {
    try {
      const raw =
        sessionStorage.getItem('saare_master_session_v1') ||
        localStorage.getItem('saare_master_session_v1') ||
        sessionStorage.getItem('saare_auth_session') ||
        localStorage.getItem('saare_auth_session') ||
        '';
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(
        parsed?.isMasterLogin === true ||
          parsed?.unrestrictedAccess === true ||
          parsed?.user?.isMasterLogin === true ||
          parsed?.user?.unrestrictedAccess === true
      );
    } catch {
      return false;
    }
  };



  const handleAssignSeat = async (e) => {
    e.preventDefault();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanName = newName.trim() || cleanEmail.split('@')[0];

    if (!activeTenant) {
      setMsg({ text: 'Inicia sesión con un correo válido antes de asignar asientos.', type: 'error' });
      return;
    }
    if (!cleanEmail) return;
    const masterMaxSeats = isMasterFreeMode() ? Math.max(100, Number(seatsData.maxSeats) || 100) : seatsData.maxSeats; if (seatsData.usedSeats >= masterMaxSeats) {
      setMsg({
        text: 'Se ha alcanzado el límite de asientos activos para este tenant.',
        type: 'error'
      });
      return;
    }

    setSaving(true);
    setMsg({ text: '', type: '' });

    try {
      const rawRes = await saareFetch('/api/v1/executive/seats/assign', {
        method: 'POST',
        overrideTenant: activeTenant,
        overrideUser: activeEmail,
        overrideRole: activeRole,
        headers: {
          'Content-Type': 'application/json',
          'x-saare-tenant': activeTenant,
          ...(activeEmail ? { 'x-saare-user': activeEmail } : {})
        },
        body: JSON.stringify({
          email: cleanEmail,
          role: newRole,
          name: cleanName,
          tenantId: activeTenant,
          ownerEmail: activeEmail
        })
      });

      const { ok, data } = await readFetchResult(rawRes);
      if (!ok) {
        throw new Error(data?.message || data?.error || 'No se pudo asignar el asiento.');
      }

      setMsg({ text: `Asiento asignado correctamente a ${cleanEmail}`, type: 'success' });
      setNewEmail('');
      setNewName('');
      await loadSeats();
    } catch (err) {
      setMsg({
        text: err?.message || 'Error al asignar el asiento.',
        type: 'error'
      });
    } finally {
      setSaving(false);
    }
  };

  const getRoleBadge = (roleName) => {
    const cfg = ROLE_CONFIG[roleName] || ROLE_CONFIG.BOARD_EXECUTIVE_LEVEL_1;
    return (
      <span
        style={{
          background: cfg.bg,
          color: '#fff',
          padding: '2px 8px',
          borderRadius: '4px',
          fontSize: '0.68rem',
          fontWeight: '800',
          display: 'inline-block'
        }}
      >
        {cfg.label}
      </span>
    );
  };

  if (!isOpen) return null;

  const effectiveMax = isMasterFreeMode() ? Math.max(100, Number(seatsData.maxSeats) || 100) : seatsData.maxSeats; const isSeatLimitReached = seatsData.usedSeats >= effectiveMax;
  const occupancyPct = Math.min(100, (seatsData.usedSeats / (effectiveMax || 1)) * 100);

  return (
    <div
      onClick={(e) => e.target === e.currentTarget && typeof onClose === 'function' && onClose()}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(3, 7, 18, 0.85)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '20px'
      }}
    >
      <div
        style={{
          background: '#0b0f19',
          border: '1px solid #1e293b',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '680px',
          color: '#f8fafc',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.9)',
          overflow: 'hidden'
        }}
      >
        <div
          style={{
            padding: '20px 24px',
            background: '#020617',
            borderBottom: '1px solid #1e293b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: '1.1rem',
                color: '#38bdf8',
                fontWeight: '900',
                letterSpacing: '0.5px'
              }}
            >
              GESTIÓN DE ASIENTOS Y ROLES RBAC
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
              Tenant activo:{' '}
              <strong style={{ color: activeTenant ? '#34d399' : '#f87171' }}>
                {activeTenant || 'No definido'}
              </strong>
              {activeEmail ? ` · Titular: ${activeEmail}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              fontSize: '1.2rem',
              cursor: 'pointer',
              fontWeight: 'bold'
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: '24px', maxHeight: '75vh', overflowY: 'auto' }}>
          <div
            style={{
              background: '#020617',
              border: '1px solid #1e293b',
              borderRadius: '10px',
              padding: '16px',
              marginBottom: '20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px'
            }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  color: '#94a3b8',
                  fontWeight: '800',
                  textTransform: 'uppercase'
                }}
              >
                Ocupación de Asientos:
              </span>
              <div style={{ fontSize: '1.2rem', fontWeight: '900', color: '#f8fafc', marginTop: '2px' }}>
                {seatsData.usedSeats} / {seatsData.maxSeats}{' '}
                <span style={{ fontSize: '0.8rem', color: '#38bdf8' }}>Asientos Utilizados</span>
              </div>
            </div>
            <div
              style={{
                width: '140px',
                background: '#1e293b',
                height: '8px',
                borderRadius: '4px',
                overflow: 'hidden'
              }}
            >
              <div
                style={{
                  width: `${occupancyPct}%`,
                  background: isSeatLimitReached
                    ? 'linear-gradient(90deg, #f59e0b, #ef4444)'
                    : 'linear-gradient(90deg, #38bdf8, #059669)',
                  height: '100%',
                  transition: 'width 0.3s ease'
                }}
              />
            </div>
          </div>

          <form
            onSubmit={handleAssignSeat}
            style={{
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: '10px',
              padding: '16px',
              marginBottom: '24px'
            }}
          >
            <h3 style={{ margin: '0 0 12px 0', fontSize: '0.85rem', color: '#f8fafc', fontWeight: '800' }}>
              Asignar Nuevo Asiento a Operador
            </h3>

            {msg.text && (
              <div
                role="status"
                style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  fontSize: '0.75rem',
                  marginBottom: '12px',
                  background:
                    msg.type === 'success' ? 'rgba(5, 150, 105, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                  color: msg.type === 'success' ? '#34d399' : '#f87171',
                  border: `1px solid ${msg.type === 'success' ? '#059669' : '#ef4444'}`
                }}
              >
                {msg.text}
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '12px',
                marginBottom: '12px'
              }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.68rem',
                    color: '#94a3b8',
                    fontWeight: '800',
                    marginBottom: '4px'
                  }}
                >
                  CORREO DEL OPERADOR
                </label>
                <input
                  type="email"
                  required
                  placeholder="operador@empresa.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    background: '#020617',
                    border: '1px solid #1e293b',
                    color: '#fff',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.68rem',
                    color: '#94a3b8',
                    fontWeight: '800',
                    marginBottom: '4px'
                  }}
                >
                  NOMBRE / PUESTO
                </label>
                <input
                  type="text"
                  placeholder="Ej. Ana López (Auditoría)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    background: '#020617',
                    border: '1px solid #1e293b',
                    color: '#fff',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.68rem',
                  color: '#94a3b8',
                  fontWeight: '800',
                  marginBottom: '4px'
                }}
              >
                RANGO Y ROL RBAC
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  background: '#020617',
                  border: '1px solid #1e293b',
                  color: '#38bdf8',
                  borderRadius: '6px',
                  fontSize: '0.8rem',
                  fontWeight: '800',
                  cursor: 'pointer',
                  boxSizing: 'border-box'
                }}
              >
                <option value="BOARD_EXECUTIVE_LEVEL_1">
                  BOARD EXECUTIVE (Nivel 1) — Métricas y Vistas de Dirección
                </option>
                <option value="DPO_GRC_LEVEL_2">
                  DPO GRC (Nivel 2) — Informes Legal, FRIA y Dossiers de Subvención
                </option>
                <option value="CISO_SECOPS_LEVEL_3">
                  CISO SECOPS (Nivel 3) — Reglas Custom, Webhooks y Resilience Lab
                </option>
                <option value="CISO_ADMIN">
                  CISO ADMIN (Nivel 4) — Control Total del Tenant
                </option>
              </select>
            </div>

            <button
              type="submit"
              disabled={saving || !activeTenant || isSeatLimitReached}
              style={{
                width: '100%',
                padding: '10px',
                background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                color: '#fff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: '800',
                fontSize: '0.8rem',
                cursor: saving || !activeTenant || isSeatLimitReached ? 'not-allowed' : 'pointer',
                opacity: saving || !activeTenant || isSeatLimitReached ? 0.5 : 1
              }}
            >
              {saving
                ? 'ASIGNANDO ASIENTO...'
                : isSeatLimitReached
                ? 'Límite de Asientos Alcanzado'
                : 'Confirmar Asignación de Asiento ↗'}
            </button>
          </form>

          <div
            style={{
              background: '#020617',
              border: '1px solid #1e293b',
              borderRadius: '10px',
              padding: '16px'
            }}
          >
            <h3 style={{ margin: '0 0 12px 0', fontSize: '0.85rem', color: '#f8fafc', fontWeight: '800' }}>
              Asientos Asignados ({seatsData.users.length})
            </h3>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '20px', color: '#94a3b8', fontSize: '0.8rem' }}>
                Cargando asientos del tenant...
              </div>
            ) : seatsData.users.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '20px', color: '#64748b', fontSize: '0.8rem' }}>
                No hay asientos registrados en este tenant.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: '0.75rem'
                  }}
                >
                  <thead>
                    <tr style={{ borderBottom: '1px solid #1e293b', color: '#64748b' }}>
                      <th style={{ padding: '8px 12px' }}>OPERADOR</th>
                      <th style={{ padding: '8px 12px' }}>ROL ASIGNADO</th>
                      <th style={{ padding: '8px 12px' }}>FECHA ALTA</th>
                      <th style={{ padding: '8px 12px', textAlign: 'right' }}>ESTADO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {seatsData.users.map((u, idx) => (
                      <tr key={u.email || idx} style={{ borderBottom: '1px solid #0f172a' }}>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: '700', color: '#f8fafc' }}>{u.name || 'Operador'}</div>
                          <div style={{ color: '#64748b', fontSize: '0.7rem' }}>{u.email}</div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>{getRoleBadge(u.role)}</td>
                        <td style={{ padding: '10px 12px', color: '#94a3b8' }}>
                          {u.created_at || '—'}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                          <span style={{ color: '#10b981', fontWeight: '800', fontSize: '0.7rem' }}>
                            ● {u.status || 'ACTIVO'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
