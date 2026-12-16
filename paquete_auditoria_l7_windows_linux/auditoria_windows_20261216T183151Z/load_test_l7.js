import http from 'k6/http';
import { check } from 'k6';

// Configuración estricta: 500 RPS constantes en interfaz local
export const options = {
  scenarios: {
    sustained_stress_500rps: {
      executor: 'constant-arrival-rate',
      rate: 500,                // 500 peticiones por segundo
      timeUnit: '1s',
      duration: __ENV.TEST_DURATION || '60s',
      preAllocatedVUs: 250,
      maxVUs: 1000,
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

// Bloque determinista de ~4096 tokens (~16.384 caracteres)
const PAYLOAD_TEXT = 'audit_token_block '.repeat(910);

export default function () {
  const url = __ENV.TARGET_URL || 'http://127.0.0.1:8080/v1/filter';

  const payload = JSON.stringify({
    prompt: PAYLOAD_TEXT,
    audit_mode: true
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
      ...( __ENV.AUTH_HEADER ? { 'Authorization': __ENV.AUTH_HEADER } : {} ),
    },
    timeout: '10s',
  };

  const res = http.post(url, payload, params);

  check(res, {
    'status is 200': (r) => r.status === 200,
  });
}

export function handleSummary(data) {
  return {
    'evidencia_metricas_l7.json': JSON.stringify(data, null, 2),
  };
}
