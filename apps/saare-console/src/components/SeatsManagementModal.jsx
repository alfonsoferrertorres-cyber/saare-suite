// saare-console/src/components/SeatsManagementModal.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { saareFetch, api } from '../utils/api';

const normalizeTenant = (val = '') =>
  String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, 32);

export default function SeatsManagementModal({ onClose, tenantId }) {
  const currentUser = api?.getCurrentUser?.() || {};
  const activeTenant = normalizeTenant(
    tenantId ||
      currentUser.tenantId ||
      currentUser.tenantName ||
      window.sessionStorage?.getItem('saare_tenant_domain') ||
      window.localStorage?.getItem('saare_tenant_domain') ||
      ''
  );

  const [seatsData, setSeatsData] = useState({ maxSeats: 10, usedSeats: 0, users: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ text: '', type: '' });

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('DPO_GRC_LEVEL_2');

  const loadSeats = useCallback(async () => {
    setLoading(true);
    setMsg({ text: '', type: '' });

    if (!activeTenant) {
      setMsg({ text: 'No hay un tenant activo configurado en la sesión.', type: 'error' });
      setLoading(false);
      return;
    }

    try {
      const res = await saareFetch(`/executive/seats?tenant=${encodeURIComponent(activeTenant)}`, {
        method: 'GET',
        headers: { 'x-saare-tenant': activeTenant }
      });
      const data = await res.json().catch(() => ({}));
      if (res && res.ok) {
        setSeatsData({
          maxSeats: data.maxSeats || 10,
          usedSeats: data.usedSeats || (Array.isArray(data.users) ? data.users.length : 0),
          users: Array.isArray(data.users) ? data.users : []
        });
      } else {
        setMsg({
          text: data.message || data.error || `Error ${res?.status || ''} al consultar asientos.`,
          type: 'error'
        });
      }
    } catch {
      setMsg({ text: 'Error de conexión al consultar los asientos del tenant.', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [activeTenant]);

  useEffect(() => {
    loadSeats();
  }, [loadSeats]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleAssignSeat = async (e) => {
    e.preventDefault();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanName = newName.trim() || cleanEmail.split('@')[0];

    if (!cleanEmail) return;
    if (!activeTenant) {
      setMsg({ text: 'Debe existir un tenant activo para asignar asientos.', type: 'error' });
      return;
    }

    setSaving(true);
    setMsg({ text: '', type: '' });

    try {
      const res = await saareFetch('/executive/seats/assign', {
        method: 'POST',
        headers: { 'x-saare-tenant': activeTenant },
        body: JSON.stringify({
          email: cleanEmail,
          role: newRole,
          name: cleanName,
          tenant: activeTenant
        })
      });
      const data = await res.json().catch(() => ({}));

      if (res && res.ok) {
        setMsg({ text: data.message || `Asiento asignado correctamente a ${cleanEmail}`, type: 'success' });
        setNewEmail('');
        setNewName('');
        await loadSeats();
      } else {
        setMsg({
          text: data.message || data.error || `Error ${res?.status || ''} al asignar el asiento.`,
          type: 'error'
        });
      }
    } catch {
      setMsg({ text: 'Error de conexión al asignar el asiento.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const getRoleBadge = (role) => {
    switch (role) {
      case 'CISO_ADMIN':
        return <span style={{ background: '#7c3aed', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: '800' }}>CISO ADMIN (NIVEL 4)</span>;
      case 'CISO_SECOPS_LEVEL_3':
        return <span style={{ background: '#0284c7', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: '800' }}>SECOPS (NIVEL 3)</span>;
      case 'DPO_GRC_LEVEL_2':
        return <span style={{ background: '#059669', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: '800' }}>DPO GRC (NIVEL 2)</span>;
      case 'BOARD_EXECUTIVE_LEVEL_1':
      default:
        return <span style={{ background: '#d97706', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: '800' }}>EXECUTIVE (NIVEL 1)</span>;
    }
  };

  return (
    <div
      onClick={(e) => e.target === e.currentTarget && onClose?.()}
      style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(3, 7, 18, 0.85)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }}
    >
      <div style={{ background: '#0b0f19', border: '1px solid #1e293b', borderRadius: '16px', width: '100%', maxWidth: '680px', color: '#f8fafc', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.9)', overflow: 'hidden' }}>

        <div style={{ padding: '20px 24px', background: '#020617', borderBottom: '1px solid #1e293b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem', color: '#38bdf8', fontWeight: '900', letterSpacing: '0.5px' }}>
              GESTIÓN DE ASIENTOS Y ROLES RBAC
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
              Licencias activas para el Organismo: <strong style={{ color: '#34d399' }}>{activeTenant || 'Sin tenant'}</strong>
            </p>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '1.2rem', cursor: 'pointer', fontWeight: 'bold' }}>✕</button>
        </div>

        <div style={{ padding: '24px', maxHeight: '75vh', overflowY: 'auto' }}>

          <div style={{ background: '#020617', border: '1px solid #1e293b', borderRadius: '10px', padding: '16px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '800', textTransform: 'uppercase' }}>Ocupación de la Licencia:</span>
              <div style={{ fontSize: '1.2rem', fontWeight: '900', color: '#f8fafc', marginTop: '2px' }}>
                {seatsData.usedSeats} / {seatsData.maxSeats} <span style={{ fontSize: '0.8rem', color: '#38bdf8' }}>Asientos Utilizados</span>
              </div>
            </div>
            <div style={{ width: '140px', background: '#1e293b', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ width: `${Math.min(100, (seatsData.usedSeats / (seatsData.maxSeats || 1)) * 100)}%`, background: 'linear-gradient(90deg, #38bdf8, #059669)', height: '100%', transition: 'width 0.3s ease' }}></div>
            </div>
          </div>

          <form onSubmit={handleAssignSeat} style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '10px', padding: '16px', marginBottom: '24px' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '0.85rem', color: '#f8fafc', fontWeight: '800' }}>Asignar Nuevo Asiento a Operador</h3>

            {msg.text && (
              <div style={{ padding: '8px 12px', borderRadius: '6px', fontSize: '0.75rem', marginBottom: '12px', background: msg.type === 'success' ? 'rgba(5, 150, 105, 0.2)' : 'rgba(239, 68, 68, 0.2)', color: msg.type === 'success' ? '#34d399' : '#f87171', border: `1px solid ${msg.type === 'success' ? '#059669' : '#ef4444'}` }}>
                {msg.text}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.68rem', color: '#94a3b8', fontWeight: '800', marginBottom: '4px' }}>CORREO CORPORATIVO</label>
                <input
                  type="email"
                  required
                  placeholder="empleado@organizacion.es"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', background: '#020617', border: '1px solid #1e293b', color: '#fff', borderRadius: '6px', fontSize: '0.8rem', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.68rem', color: '#94a3b8', fontWeight: '800', marginBottom: '4px' }}>NOMBRE / PUESTO</label>
                <input
                  type="text"
                  placeholder="Ej. Juan Pérez (Auditor GRC)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', background: '#020617', border: '1px solid #1e293b', color: '#fff', borderRadius: '6px', fontSize: '0.8rem', boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '0.68rem', color: '#94a3b8', fontWeight: '800', marginBottom: '4px' }}>RANGO Y ROL RBAC</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', background: '#020617', border: '1px solid #1e293b', color: '#38bdf8', borderRadius: '6px', fontSize: '0.8rem', fontWeight: '800', cursor: 'pointer', boxSizing: 'border-box' }}
              >
                <option value="BOARD_EXECUTIVE_LEVEL_1">BOARD EXECUTIVE (Nivel 1) — Métricas y Vistas de Dirección</option>
                <option value="DPO_GRC_LEVEL_2">DPO GRC (Nivel 2) — Informes Legal, FRIA y Dossiers de Subvención</option>
                <option value="CISO_SECOPS_LEVEL_3">CISO SECOPS (Nivel 3) — Reglas Custom, Webhooks y Resilience Lab</option>
                <option value="CISO_ADMIN">CISO ADMIN (Nivel 4) — Control Total de la Infraestructura</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={saving || !activeTenant || seatsData.usedSeats >= seatsData.maxSeats}
              style={{ width: '100%', padding: '10px', background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '800', fontSize: '0.8rem', cursor: 'pointer', opacity: saving || !activeTenant || seatsData.usedSeats >= seatsData.maxSeats ? 0.5 : 1 }}
            >
              {saving ? 'ASIGNANDO ASIENTO...' : 'Confirmar Asignación de Asiento'}
            </button>
          </form>

          <div style={{ background: '#020617', border: '1px solid #1e293b', borderRadius: '10px', padding: '16px' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '0.85rem', color: '#f8fafc', fontWeight: '800' }}>Asientos Asignados ({seatsData.users.length})</h3>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '20px', color: '#94a3b8', fontSize: '0.8rem' }}>Cargando asientos de la organización...</div>
            ) : seatsData.users.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '20px', color: '#64748b', fontSize: '0.8rem' }}>No hay asientos registrados en este tenant.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.75rem' }}>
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
                        <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{u.created_at || 'Activo'}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                          <span style={{ color: '#10b981', fontWeight: '800', fontSize: '0.7rem' }}>ACTIVO</span>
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