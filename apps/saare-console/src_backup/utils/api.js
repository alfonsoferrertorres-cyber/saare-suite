import apiService, {
  api,
  getAuthContext,
  saareFetch,
  sanitizeTenantCode,
  isValidTenantCode,
  setUnauthorizedHandler
} from '../services/apiService';

const { cleanRoot, baseUrl } = getAuthContext();

export const API_HOST = cleanRoot;
export const API_BASE_URL = baseUrl;

export {
  api,
  apiService,
  saareFetch,
  sanitizeTenantCode,
  isValidTenantCode,
  setUnauthorizedHandler
};

export default api;