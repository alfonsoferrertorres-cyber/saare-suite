import React, { useState } from 'react';
import { API_HOST } from '../services/api/legacyApi';

const PRESET_VAULTS = [
  { label: 'BÃ³veda ProducciÃ³n (D1 Cloudflare)', url: 'https://api.saare.es' },
  { label: 'Nodo Local L7 (Zero Trust - 8080)', url: 'http://127.0.0.1:8080' },
  {
    label: 'BÃ³veda Worker Directo (control-plane)',
    url: 'https://control-plane.alfonsoferrertorres.workers.dev'
  },
  { label: 'BÃ³veda Dev Emulator (D1 Local)', url: 'http://127.0.0.1:3001' }
];

function isValidVaultUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost';
    }
    return false;
  } catch {
    return false;
  }
}

function readOverrideVaultHost() {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.sessionStorage?.getItem('saare_override_vault_host') ||
      window.localStorage?.getItem('saare_override_vault_host') ||
      ''
    );
  } catch {
    return '';
  }
}

function writeOverrideVaultHost(value) {
  if (typeof window === 'undefined') return;
  try {
    const clean = String(value || '').trim();
    if (clean) {
      window.localStorage?.setItem('saare_override_vault_host', clean);
      window.sessionStorage?.setItem('saare_override_vault_host', clean);
    } else {
      window.localStorage?.removeItem('saare_override_vault_host');
      window.sessionStorage?.removeItem('saare_override_vault_host');
    }
  } catch {
    // Ignorar restricciones de almacenamiento
  }
}

export default function VaultRouterButton({ onVaultTargetChange }) {
  const getDefaultHost = () => {
    const saved = readOverrideVaultHost();
    if (saved && isValidVaultUrl(saved)) {
      return saved.replace(/\/+$/, '');
    }
    const envUrl =
      typeof import.meta !== 'undefined'
        ? import.meta.env?.VITE_CONTROL_PLANE_URL || import.meta.env?.VITE_API_URL
        : '';
    return String(envUrl || API_HOST || 'https://api.saare.es').replace(/\/+$/, '');
  };

  const [currentVaultHost, setCurrentVaultHost] = useState(getDefaultHost);
  const [isOpen, setIsOpen] = useState(false);
  const [customHost, setCustomHost] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSelectVault = (targetUrl) => {
    const cleanUrl = String(targetUrl || '').trim().replace(/\/+$/, '');
    if (!isValidVaultUrl(cleanUrl)) {
      setErrorMsg('Usa https:// o http:// en 127.0.0.1 / localhost.');
      return;
    }

    setErrorMsg('');
    writeOverrideVaultHost(cleanUrl);
    setCurrentVaultHost(cleanUrl);
    setIsOpen(false);

    if (typeof onVaultTargetChange === 'function') {
      onVaultTargetChange(cleanUrl);
    }

    if (typeof window !== 'undefined' && window.location?.reload) {
      window.location.reload();
    }
  };

  const handleResetDefault = () => {
    setErrorMsg('');
    writeOverrideVaultHost('');
    const fallback = getDefaultHost();
    setCurrentVaultHost(fallback);
    setIsOpen(false);
    if (typeof onVaultTargetChange === 'function') {
      onVaultTargetChange(fallback);
    }
    if (typeof window !== 'undefined' && window.location?.reload) {
      window.location.reload();
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setErrorMsg('');
        }}
        className="flex items-center gap-2 bg-slate-900 border border-cyan-500/40 text-cyan-400 hover:border-cyan-400 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all shadow-md"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
        <span>BÃ“VEDA: {currentVaultHost.replace(/^https?:\/\//, '')}</span>
        <span className="text-[10px]">â–¼</span>
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 bg-slate-950 border border-slate-800 rounded-xl p-3 shadow-2xl z-50 text-slate-200">
          <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-slate-400 mb-2 border-b border-slate-800 pb-1">
            <span>Enrutamiento DinÃ¡mico de BÃ³veda D1 / PEP L7</span>
            <button
              type="button"
              onClick={handleResetDefault}
              className="text-cyan-400 hover:text-cyan-300 underline cursor-pointer"
            >
              Reset
            </button>
          </div>

          <div className="space-y-1.5 mb-3">
            {PRESET_VAULTS.map((vault) => (
              <button
                key={vault.url}
                type="button"
                onClick={() => handleSelectVault(vault.url)}
                className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-mono transition-colors cursor-pointer ${
                  currentVaultHost === vault.url
                    ? 'bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30'
                    : 'bg-slate-900/60 hover:bg-slate-800 text-slate-300'
                }`}
              >
                {vault.label}
              </button>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <label className="block text-[9px] font-mono uppercase text-slate-400 mb-1">
              Ruta Personalizada / Custom Origin
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                placeholder="https://api.saare.es"
                value={customHost}
                onChange={(e) => setCustomHost(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={() => handleSelectVault(customHost)}
                className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold px-2 py-1 rounded text-xs cursor-pointer"
              >
                Aplicar
              </button>
            </div>
            {errorMsg && <p className="mt-1.5 text-[11px] text-rose-400 font-mono">{errorMsg}</p>}
          </div>
        </div>
      )}
    </div>
  );
}