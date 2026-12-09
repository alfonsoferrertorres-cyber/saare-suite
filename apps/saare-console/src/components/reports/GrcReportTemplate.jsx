import React from 'react';

const formatDateEs = (value) => {
  if (!value) return new Date().toLocaleDateString('es-ES');
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('es-ES');
};

export const GrcReportTemplate = ({ data, id = 'grc-report-template' }) => {
  const gaps = Array.isArray(data?.gaps) && data.gaps.length > 0
    ? data.gaps
    : [
        {
          description: data?.gap_1_description || 'Transparencia de criterios de asignación laboral',
          action: data?.gap_1_action || 'Generar anexo informativo para trabajadores (<30 días hábiles)',
        },
        {
          description: data?.gap_2_description || 'Actualización de evaluación FRIA para IA de alto riesgo',
          action: data?.gap_2_action || 'Completar registro de mitigación de sesgos y supervisores asignados',
        },
      ];

  return (
    <div
      id={id}
      className="p-6 bg-white text-black font-sans border rounded max-w-4xl mx-auto print:shadow-none print:border-none"
    >
      <h1 className="text-xl font-bold mb-4 border-b-2 border-black pb-2">
        INFORME DE ANÁLISIS GAP Y MADUREZ GRC
      </h1>

      {/* 1. ALCANCE GENERAL */}
      <section className="mb-4 break-inside-avoid">
        <h2 className="font-semibold text-md border-b pb-1 mb-2">1. ALCANCE Y MADUREZ</h2>
        <p><strong>Entidad Evaluada:</strong> {data?.company_name ?? 'N/A'}</p>
        <p><strong>Fecha de Evaluación:</strong> {formatDateEs(data?.evaluation_date)}</p>
        <p>
          <strong>Índice Global de Madurez:</strong>{' '}
          <span className="font-bold">{data?.overall_score ?? 0}%</span>
        </p>
      </section>

      {/* 2. MATRIZ DE CUMPLIMIENTO */}
      <section className="mb-4 break-inside-avoid">
        <h2 className="font-semibold text-md border-b pb-1 mb-2">2. MATRIZ DE CUMPLIMIENTO NORMATIVO</h2>
        <table className="w-full text-left text-sm border-collapse border">
          <thead>
            <tr className="bg-gray-100 border-b">
              <th className="p-2 border">Normativa</th>
              <th className="p-2 border">% Cumplimiento</th>
              <th className="p-2 border">Estado</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="p-2 border">EU AI Act (Reglamento de IA)</td>
              <td className="p-2 border">{data?.ai_act_score ?? 0}%</td>
              <td className="p-2 border">{data?.ai_act_status ?? 'En Revisión'}</td>
            </tr>
            <tr>
              <td className="p-2 border">Real Decreto 723/2026 (Algoritmos)</td>
              <td className="p-2 border">{data?.rd723_score ?? 0}%</td>
              <td className="p-2 border">{data?.rd723_status ?? 'En Revisión'}</td>
            </tr>
            <tr>
              <td className="p-2 border">DORA / RGPD</td>
              <td className="p-2 border">{data?.dora_score ?? 0}%</td>
              <td className="p-2 border">{data?.dora_status ?? 'Conforme'}</td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* 3. PLAN DE ACCIÓN Y BRECHAS (GAPS) */}
      <section className="mb-4">
        <h2 className="font-semibold text-md border-b pb-1 mb-2">3. PLAN DE ACCIÓN Y BRECHAS DETECTADAS</h2>
        <div className="space-y-2 text-sm">
          {gaps.map((gap, index) => (
            <div key={gap.id ?? index} className="p-2 bg-gray-50 border break-inside-avoid">
              <p className="font-bold">
                Brecha {index + 1}: {gap.description ?? 'Sin descripción'}
              </p>
              <p className="text-xs text-gray-700">
                Acción recomendada: {gap.action ?? 'Pendiente de definir'}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

export default GrcReportTemplate;