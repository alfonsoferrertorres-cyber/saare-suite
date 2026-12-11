import { SAARE_CONFIG } from '../../config/saareState';
import { saareFetch as clientFetch } from '../../services/api/client';
import { apiService as serviceApi, saareFetch as serviceFetch } from '../../services/api/apiService';

export const API_BASE_URL =
  SAARE_CONFIG?.CONTROL_PLANE_URL ||
  SAARE_CONFIG?.API_BASE_URL ||
  'https://api.saare.es';

export const saareFetch = serviceFetch || clientFetch;
export const apiService = serviceApi;

export const api = {
  request: (endpoint, options = {}) => saareFetch(endpoint, options),
  get: (endpoint, options = {}) => saareFetch(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options = {}) =>
    saareFetch(endpoint, {
      ...options,
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body ?? {})
    }),
  put: (endpoint, body, options = {}) =>
    saareFetch(endpoint, {
      ...options,
      method: 'PUT',
      body: typeof body === 'string' ? body : JSON.stringify(body ?? {})
    }),
  patch: (endpoint, body, options = {}) =>
    saareFetch(endpoint, {
      ...options,
      method: 'PATCH',
      body: typeof body === 'string' ? body : JSON.stringify(body ?? {})
    }),
  delete: (endpoint, options = {}) =>
    saareFetch(endpoint, { ...options, method: 'DELETE' })
};

export default api;
