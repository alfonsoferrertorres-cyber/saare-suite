// saare-console/src/components/HeaderTenantSelector.jsx
import React, { useMemo } from 'react';
import { useConsole, normalizeConsoleTenantId } from '../context/ConsoleContext';

export const HeaderTenantSelector = ({ availableTenants = [], locked = false }) => {
  const { tenantId, selectTenant } = useConsole();
  const activeId = normalizeConsoleTenantId(tenantId || '');

  const options = useMemo(() => {
    const list = Array.isArray(availableTenants) ? availableTenants : [];
    const normalizedList = list
      .map((item) => {
        if (typeof item === 'string') {
          const id = normalizeConsoleTenantId(item);
          return id ? { id, name: id } : null;
        }
        const id = normalizeConsoleTenantId(item?.id || item?.tenantId || item?.tenant_id || '');
        if (!id) return null;
        return { id, name: item?.name || id };
      })
      .filter(Boolean);

    const hasActiveOption = normalizedList.some((t) => t.id === activeId);
    return !hasActiveOption && activeId
      ? [{ id: activeId, name: activeId }, ...normalizedList]
      : normalizedList;
  }, [availableTenants, activeId]);

  const handleChange = (e) => {
    const nextTenant = normalizeConsoleTenantId(e.target.value);
    if (nextTenant && typeof selectTenant === 'function') {
      selectTenant(nextTenant);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 p-3 rounded-lg flex flex-col">
      <label
        htmlFor="header-tenant-select"
        className="text-xs text-slate-400 font-bold uppercase tracking-wider"
      >
        Tenant / Organismo Activo
      </label>
      <select
        id="header-tenant-select"
        value={activeId}
        onChange={handleChange}
        disabled={locked || (options.length === 0 && !activeId)}
        className="bg-transparent text-emerald-400 font-semibold mt-1 focus:outline-none cursor-pointer disabled:opacity-60"
      >
        {options.length === 0 ? (
          <option value="" className="bg-slate-900 text-slate-400">
            Sin tenants asignados
          </option>
        ) : (
          options.map((t) => (
            <option key={t.id} value={t.id} className="bg-slate-900 text-white">
              {t.name && t.name !== t.id ? `${t.name} (${t.id})` : t.id}
            </option>
          ))
        )}
      </select>
    </div>
  );
};

export default HeaderTenantSelector;