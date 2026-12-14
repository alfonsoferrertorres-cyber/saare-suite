import React, { useState } from 'react';

export interface EntityDictionaryProps {
  entities: readonly string[];
  allowedDomains: string[];
  onAddEntity: (entity: string) => void;
  onAddDomain: (domain: string) => void;
}

export const EntityDictionary: React.FC<EntityDictionaryProps> = ({
  entities,
  allowedDomains,
  onAddEntity,
  onAddDomain
}) => {
  const [entityInput, setEntityInput] = useState('');
  const [domainInput, setDomainInput] = useState('');

  const handleEntitySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = entityInput.trim();
    if (!clean) return;
    onAddEntity(clean);
    setEntityInput('');
  };

  const handleDomainSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = domainInput.trim().toLowerCase();
    if (!clean) return;
    onAddDomain(clean);
    setDomainInput('');
  };

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: '12px',
        padding: '12px',
        borderRadius: '8px',
        border: '1px solid #1e293b',
        backgroundColor: '#0b1120',
        color: '#e2e8f0',
        fontSize: '13px'
      }}
    >
      <div>
        <div style={{ fontWeight: 600, marginBottom: '6px' }}>
          Entidades Blindadas (Solo RAM)
        </div>
        <form onSubmit={handleEntitySubmit} style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            value={entityInput}
            onChange={(e) => setEntityInput(e.target.value)}
            placeholder="Ej. Iberdrola, Proyecto Muro..."
            style={{
              flex: 1,
              padding: '6px 8px',
              borderRadius: '6px',
              border: '1px solid #334155',
              backgroundColor: '#0f172a',
              color: '#f8fafc'
            }}
          />
          <button
            type="submit"
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#0284c7',
              color: '#fff',
              cursor: 'pointer'
            }}
          >
            Añadir
          </button>
        </form>
        <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {entities.map((item) => (
            <span
              key={item}
              style={{
                padding: '2px 8px',
                borderRadius: '999px',
                backgroundColor: '#1e293b',
                color: '#7dd3fc',
                fontSize: '12px'
              }}
            >
              {item}
            </span>
          ))}
        </div>
      </div>

      <div>
        <div style={{ fontWeight: 600, marginBottom: '6px' }}>
          Dominios Permitidos en Enlaces
        </div>
        <form onSubmit={handleDomainSubmit} style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="Ej. boe.es, eur-lex.europa.eu"
            style={{
              flex: 1,
              padding: '6px 8px',
              borderRadius: '6px',
              border: '1px solid #334155',
              backgroundColor: '#0f172a',
              color: '#f8fafc'
            }}
          />
          <button
            type="submit"
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#0284c7',
              color: '#fff',
              cursor: 'pointer'
            }}
          >
            Permitir
          </button>
        </form>
        <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {allowedDomains.map((dom) => (
            <span
              key={dom}
              style={{
                padding: '2px 8px',
                borderRadius: '999px',
                backgroundColor: '#1e293b',
                color: '#86efac',
                fontSize: '12px'
              }}
            >
              {dom}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};