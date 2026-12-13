import React from 'react';

export default function ForgotPasswordModal({ isOpen = false, onClose = () => {} }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-zinc-100">
        <h3 className="text-base font-bold">Recuperar acceso</h3>
        <p className="mt-2 text-xs text-zinc-400">
          Contacta con el administrador de tu organización para restablecer tus credenciales.
        </p>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
