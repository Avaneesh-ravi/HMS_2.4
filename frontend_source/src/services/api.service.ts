import { HospitalOption } from '../types';

export interface ApiResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage: string;
}

/**
 * Resolves the legacy XAMPP / Apache PHP fallback path relative to the current browser path
 * while keeping Vercel `/api/*` endpoints as primary routes.
 */
export function getLegacyApiUrl(
  endpoint: string,
  defaultPrefix = '/api/backend/ajax'
): string {
  const p = typeof window !== 'undefined' ? window.location.pathname : '';
  if (p.includes('api/backend/admin')) return `../ajax/${endpoint}`;
  if (p.includes('api/frontend')) return `../backend/ajax/${endpoint}`;
  if (defaultPrefix === 'auto') {
    return p.endsWith('/') || p === ''
      ? `api/backend/ajax/${endpoint}`
      : `../api/backend/ajax/${endpoint}`;
  }
  return `${defaultPrefix}/${endpoint}`;
}

export function getEffectiveHospitalId(): string {
  try {
    const authHid = sessionStorage.getItem('hms_auth_hospital_id');
    if (authHid && authHid.trim() !== '') return authHid.trim();
    if ((window as any).ADMIN_HOSPITAL_ID) return String((window as any).ADMIN_HOSPITAL_ID).trim();
    const storedHid =
      localStorage.getItem('selected_hospital_id') ||
      localStorage.getItem('hms_hospital_id') ||
      localStorage.getItem('selectedHospitalId');
    if (storedHid && storedHid.trim() !== '') return storedHid.trim();
    const urlParams = new URLSearchParams(window.location.search);
    const hidParam = urlParams.get('hospital_id') || urlParams.get('id');
    if (hidParam && hidParam.trim() !== '') return hidParam.trim();
  } catch (e) {}
  return '';
}

export function getAdminAuthHeaders(): Record<string, string> {
  try {
    const token = sessionStorage.getItem('hms_admin_token');
    if (token) return { Authorization: `Bearer ${token}` };
  } catch (e) {}
  return {};
}

export function getSessionAuthHeaders(): Record<string, string> {
  try {
    const token =
      sessionStorage.getItem('hms_admin_token') ||
      sessionStorage.getItem('hms_portal_token') ||
      '';
    if (token) return { Authorization: `Bearer ${token}` };
  } catch (e) {}
  return {};
}

async function requestFirstAvailable(
  endpoints: string[],
  init: RequestInit,
  options: { stopOnJsonServerError?: boolean } = {}
): Promise<{ response: Response | null; data: any; errorMessage: string }> {
  let lastResponse: Response | null = null;
  let lastData: any = null;
  let lastErrorMsg = '';

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, init);
      const parsed = await res.json().catch(() => null);
      lastResponse = res;
      lastData = parsed;

      if (parsed && (parsed.message || parsed.error)) {
        lastErrorMsg = parsed.message || parsed.error;
      }

      if (res.ok) {
        return { response: res, data: parsed, errorMessage: '' };
      }

      if (res.status === 401 || res.status === 403) {
        return { response: res, data: parsed, errorMessage: lastErrorMsg };
      }

      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        return { response: res, data: parsed, errorMessage: lastErrorMsg };
      }

      // Avoid double-POSTing/double-GETting when primary Vercel Node API returns structured JSON 500
      if (options.stopOnJsonServerError !== false && res.status >= 500 && parsed !== null) {
        return { response: res, data: parsed, errorMessage: lastErrorMsg };
      }
    } catch (e: any) {
      if (e?.message) lastErrorMsg = e.message;
    }
  }

  return { response: lastResponse, data: lastData, errorMessage: lastErrorMsg };
}

export async function fetchHospitalsList(preferLegacyFirst = false): Promise<{
  ok: boolean;
  hospitals: HospitalOption[];
  errorMessage: string;
}> {
  const legacyUrl = getLegacyApiUrl('get-hospitals.php', 'auto');
  const endpoints = preferLegacyFirst
    ? [legacyUrl, '/api/get-hospitals', '/api/backend/ajax/get-hospitals.php']
    : ['/api/get-hospitals', getLegacyApiUrl('get-hospitals.php', '../api/backend/ajax'), '/api/backend/ajax/get-hospitals.php'];

  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });

  if (response?.ok && data?.success && Array.isArray(data.hospitals)) {
    return { ok: true, hospitals: data.hospitals, errorMessage: '' };
  }
  return { ok: false, hospitals: [], errorMessage };
}

export async function loginAccount(payload: Record<string, any>): Promise<{
  response: Response | null;
  data: any;
  errorMessage: string;
}> {
  const endpoints = ['/api/login-ajax', getLegacyApiUrl('login-ajax.php', '../api/backend/ajax')];
  return requestFirstAvailable(endpoints, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    credentials: 'include',
    body: JSON.stringify(payload)
  });
}

export async function fetchSessionStatus(): Promise<any | null> {
  try {
    const res = await fetch('/api/login-ajax?action=session', {
      method: 'GET',
      headers: { Accept: 'application/json', ...getSessionAuthHeaders() },
      credentials: 'include'
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch (e) {
    return null;
  }
}

export async function logoutAccount(adminOnly = false): Promise<void> {
  const action = adminOnly ? 'logout-admin' : 'logout';
  try {
    await fetch(`/api/login-ajax?action=${action}`, {
      method: 'POST',
      credentials: 'include'
    });
  } catch (e) {}
}

export async function fetchQuestionsConfig(
  hospitalId: string | number,
  options: { includeAuth?: boolean } = {}
): Promise<ApiResult> {
  const encodedHid = encodeURIComponent(String(hospitalId));
  const endpoints = [
    `/api/get-questions?hospital_id=${encodedHid}`,
    getLegacyApiUrl(`get-questions.php?hospital_id=${encodedHid}`),
    `api/get-questions.php?hospital_id=${encodedHid}`
  ];
  const init: RequestInit = options.includeAuth
    ? { headers: { ...getAdminAuthHeaders() }, credentials: 'include' }
    : {};

  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, init);
  return {
    ok: Boolean(response?.ok && data?.success && Array.isArray(data.data)),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function fetchPatientLookup(
  uhid: string,
  hospitalId: string | number
): Promise<ApiResult> {
  const query = `uhid=${encodeURIComponent(uhid)}&hospital_id=${encodeURIComponent(String(hospitalId))}`;
  const endpoints = [
    `/api/get-patient?${query}`,
    getLegacyApiUrl(`get-patient.php?${query}`, '../api/backend/ajax')
  ];
  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    headers: { Accept: 'application/json', ...getSessionAuthHeaders() },
    credentials: 'include'
  });

  return {
    ok: Boolean(response?.ok),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function submitFeedbackForm(payload: Record<string, any>): Promise<ApiResult> {
  const endpoints = ['/api/submit-feedback', getLegacyApiUrl('submit-feedback.php', '../api/backend/ajax')];
  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  return {
    ok: Boolean(response?.ok && data?.success),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function fetchResponsesForHospital(hospitalId: string): Promise<ApiResult> {
  const encodedHid = encodeURIComponent(hospitalId);
  const endpoints = [
    `/api/get-responses?hospital_id=${encodedHid}`,
    getLegacyApiUrl(`get-responses.php?hospital_id=${encodedHid}`),
    `api/get-responses.php?hospital_id=${encodedHid}`,
    `../get-responses.js?hospital_id=${encodedHid}`
  ];
  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    headers: { ...getAdminAuthHeaders() },
    credentials: 'include'
  });

  return {
    ok: Boolean(response?.ok && data?.success && Array.isArray(data.data)),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function saveQuestionsConfig(payload: Record<string, any>): Promise<ApiResult> {
  const endpoints = [
    '/api/save-questions',
    getLegacyApiUrl('save-questions.php'),
    'api/save-questions.php'
  ];
  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAdminAuthHeaders() },
    credentials: 'include',
    body: JSON.stringify(payload)
  });

  return {
    ok: Boolean(response?.ok && data?.success),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function saveBrandingConfig(formData: FormData): Promise<ApiResult> {
  const endpoints = [
    '/api/save-branding',
    getLegacyApiUrl('save-branding.php', '../api/backend/ajax'),
    'api/save-branding.php'
  ];
  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    method: 'POST',
    headers: { ...getAdminAuthHeaders() },
    credentials: 'include',
    body: formData
  });

  return {
    ok: Boolean(response?.ok && data?.success),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function persistOfficeUseAction(payload: Record<string, any>): Promise<ApiResult> {
  const endpoints = [
    '/api/save-office-use',
    getLegacyApiUrl('save-office-use.php', '../api/backend/ajax'),
    'api/save-office-use.php'
  ];
  const { response, data, errorMessage } = await requestFirstAvailable(endpoints, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAdminAuthHeaders() },
    credentials: 'include',
    body: JSON.stringify(payload)
  });

  return {
    ok: Boolean(response?.ok && data?.success),
    status: response?.status || 0,
    data,
    errorMessage
  };
}

export async function fetchHospitalResponses(hospitalId: string): Promise<any> {
  const result = await fetchResponsesForHospital(hospitalId);
  if (!result.ok) {
    throw new Error(result.errorMessage || `HTTP error ${result.status}`);
  }
  return result.data;
}

export async function saveOfficeUseAction(payload: {
  hospitalId: string;
  uhid: string;
  patientName?: string;
  date?: string;
  reviewOfComplaint: string;
  dateOfReview: string;
  correctiveAction: string;
  preventiveAction: string;
  inchargeName: string;
}): Promise<any> {
  const result = await persistOfficeUseAction(payload);
  if (!result.ok) {
    throw new Error(result.errorMessage || 'Failed to save office use details');
  }
  return result.data;
}
