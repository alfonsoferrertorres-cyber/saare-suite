// apps/saare-console/src/components/HeaderTenantSelector.jsx
import React, { useId, useMemo, useState } from 'react';

const normalizeTenantId = (raw = '') =>
  String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);

const normalizeOption = (item) => {
  if (typeof item === 'string') {
    const id = normalizeTenantId(item);
    return id ? { id, name: item.trim() || id } : null;
  }
  if (item && typeof item === 'object') {
    const rawId = item.id ?? item.tenantId ?? item.tenant_id ?? item.tenant ?? '';
    const id = normalizeTenantId(rawId);
    if (!id) return null;
    const rawName = item.name ?? item.tenantName ?? item.label ?? id;
    return { id, name: String(rawName || id).trim() || id };
  }
  return null;
};

const readInitialTenant = (propTenant) => {
  if (propTenant) return normalizeTenantId(propTenant);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem('saare_tenant_domain') || window.localStorage.getItem('saare_tenant') || '';
      return normalizeTenantId(stored);
    }
  } catch {
    // ignorar acceso restringido a storage
  }
  return '';
};

export const HeaderTenantSelector = ({
  availableTenants = [],
  activeTenant: propActiveTenant = '',
  onTenantChange = null
}) => {
  const selectId = useId();
  const [localTenant, setLocalTenant] = useState(() => readInitialTenant(propActiveTenant));

  const currentTenant = propActiveTenant ? normalizeTenantId(propActiveTenant) : localTenant;

  const options = useMemo(() => {
    const map = new Map();
    const list = Array.isArray(availableTenants) ? availableTenants : [];

    for (const item of list) {
      const opt = normalizeOption(item);
      if (opt && !map.has(opt.id)) {
        map.set(opt.id, opt);
      }
    }

    if (currentTenant && !map.has(currentTenant)) {
      map.set(currentTenant, {
        id: currentTenant,
        name: currentTenant
      });
    }

    return Array.from(map.values());
  }, [availableTenants, currentTenant]);

  const handleChange = (e) => {
    const nextValue = normalizeTenantId(e.target.value);
    setLocalTenant(nextValue);
    try {
      if (typeof window !== 'undefined' && window.localStorage && nextValue) {
        window.localStorage.setItem('saare_tenant_domain', nextValue);
      }
    } catch {
      // ignorar acceso restringido a storage
    }
    if (typeof onTenantChange === 'function') {
      onTenantChange(nextValue);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 p-3 rounded-lg flex flex-col">
      <label
        htmlFor={selectId}
        className="text-xs text-slate-400 font-bold uppercase tracking-wider"
      >
        Tenant / Organismo Activo
      </label>
      <select
        id={selectId}
        value={currentTenant}
        onChange={handleChange}
        disabled={options.length === 0}
        className="bg-transparent text-emerald-400 font-semibold mt-1 focus:outline-none cursor-pointer disabled:opacity-60"
      >
        {options.length === 0 ? (
          <option value="" className="bg-slate-900 text-slate-400">
            Sin tenants asignados
          </option>
        ) : (
          options.map((t) => (
            <option key={t.id} value={t.id} className="bg-slate-900 text-white">
              {t.name && t.name.toUpperCase() !== t.id ? `${t.name} (${t.id})` : t.id}
            </option>
          ))
        )}
      </select>
    </div>
  );
};

export default HeaderTenantSelector;