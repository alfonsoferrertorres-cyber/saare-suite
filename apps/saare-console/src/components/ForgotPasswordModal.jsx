// saare-console/src/components/ForgotPasswordModal.jsx
import React, { useState, useEffect, useRef } from 'react';
import { API_BASE_URL } from '../services/api/legacyApi';

export default function ForgotPasswordModal({ onClose }) {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState({ text: '', isError: false });
  const closeTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMsg({ text: '', isError: false });

    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({
          text: data?.error || data?.message || 'No se pudo solicitar el cÃ³digo de recuperaciÃ³n.',
          isError: true
        });
        return;
      }
      setMsg({
        text: data?.message || 'CÃ³digo de verificaciÃ³n enviado si el correo estÃ¡ registrado.',
        isError: false
      });
      setStep(2);
    } catch {
      setMsg({
        text: 'Error de conexiÃ³n con el servidor de autenticaciÃ³n.',
        isError: true
      });
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMsg({ text: '', isError: false });

    try {
      const res = await fetch(`${API_BASE_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
          newPassword
        })
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        setMsg({
          text: 'ContraseÃ±a restablecida con Ã©xito. Ya puedes iniciar sesiÃ³n.',
          isError: false
        });
        closeTimerRef.current = setTimeout(() => {
          if (typeof onClose === 'function') onClose();
        }, 1800);
      } else {
        setMsg({
          text: data?.error || data?.message || 'Error al verificar cÃ³digo.',
          isError: true
        });
      }
    } catch {
      setMsg({
        text: 'Error en la verificaciÃ³n de credenciales.',
        isError: true
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.85)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999
      }}
    >
      <div
        style={{
          background: '#0b0f19',
          border: '1px solid #1e293b',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '400px',
          padding: '28px',
          color: '#fff'
        }}
      >
        <h2 style={{ margin: '0 0 10px 0', fontSize: '1.1rem', color: '#38bdf8', fontWeight: '900' }}>
          RecuperaciÃ³n de Credenciales S.A.A.R.E.
        </h2>

        {msg.text && (
          <div
            role="status"
            style={{
              padding: '10px',
              borderRadius: '6px',
              fontSize: '0.75rem',
              marginBottom: '16px',
              background: msg.isError ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
              color: msg.isError ? '#f87171' : '#34d399',
              border: `1px solid ${msg.isError ? '#ef4444' : '#10b981'}`
            }}
          >
            {msg.text}
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: 0 }}>
              Introduce tu correo corporativo. Se enviarÃ¡ un cÃ³digo de verificaciÃ³n de 6 dÃ­gitos vÃ¡lido durante 15 minutos.
            </p>
            <input
              type="email"
              required
              placeholder="usuario@empresa.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{
                width: '100%',
                padding: '10px',
                background: '#020617',
                border: '1px solid #1e293b',
                color: '#fff',
                borderRadius: '6px',
                fontSize: '0.85rem',
                boxSizing: 'border-box'
              }}
            />
            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                padding: '10px',
                background: '#0284c7',
                color: '#fff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: '800',
                cursor: 'pointer'
              }}
            >
              {loading ? 'ENVIANDO CÃ“DIGO...' : 'Enviar CÃ³digo de VerificaciÃ³n'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.7rem', color: '#94a3b8', fontWeight: '800', marginBottom: '4px' }}>
                CÃ“DIGO DE VERIFICACIÃ“N (OTP)
              </label>
              <input
                type="text"
                required
                maxLength={6}
                placeholder="Ej. 870433"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  background: '#020617',
                  border: '1px solid #1e293b',
                  color: '#38bdf8',
                  letterSpacing: '4px',
                  textAlign: 'center',
                  fontWeight: 'bold',
                  fontSize: '1.2rem',
                  borderRadius: '6px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.7rem', color: '#94a3b8', fontWeight: '800', marginBottom: '4px' }}>
                NUEVA CONTRASEÃ‘A
              </label>
              <input
                type="password"
                required
                minLength={8}
                placeholder="MÃ­nimo 8 caracteres"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  background: '#020617',
                  border: '1px solid #1e293b',
                  color: '#fff',
                  borderRadius: '6px',
                  fontSize: '0.85rem',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                padding: '10px',
                background: '#059669',
                color: '#fff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: '800',
                cursor: 'pointer'
              }}
            >
              {loading ? 'ACTUALIZANDO...' : 'Restablecer ContraseÃ±a'}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={onClose}
          style={{
            width: '100%',
            padding: '8px',
            background: 'none',
            border: 'none',
            color: '#64748b',
            fontSize: '0.75rem',
            fontWeight: '700',
            cursor: 'pointer',
            marginTop: '12px'
          }}
        >
          Cancelar / Volver
        </button>
      </div>
    </div>
  );
}