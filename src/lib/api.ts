// Dev default only. Both staging and production supply NEXT_PUBLIC_API_URL at
// build time — never default to a deployed environment, or a missing env var
// silently points one environment at another.
const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080/api/v1';

const TOKEN_KEY = 'cc_token';
const REFRESH_KEY = 'cc_refresh_token';

interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Array<{ field: string; message: string; code: string }>;
  };
}

/** Custom error class for API failures. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public body: ApiErrorBody,
  ) {
    super(body.error.message);
    this.name = 'ApiError';
  }
}

/** Portal-aware login path — admin and artisan hosts have their own screens. */
function loginPathForHost(hostname: string): string {
  const label = hostname.split('.')[0].toLowerCase();
  if (label === 'admin' || label === 'stagingadmin') return '/admin/login';
  if (label === 'artisan' || label === 'stagingartisan') return '/dashboard/login';
  return '/login';
}

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(REFRESH_KEY);
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

let isRefreshing = false;
let refreshQueue: Array<(token: string | null) => void> = [];

async function tryRefresh(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  if (isRefreshing) {
    return new Promise((resolve) => { refreshQueue.push(resolve); });
  }

  isRefreshing = true;
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) {
      clearAuth();
      refreshQueue.forEach((cb) => cb(null));
      refreshQueue = [];
      return null;
    }

    const json = await res.json();
    const newAccess: string = json.data.accessToken;
    const newRefresh: string = json.data.refreshToken;

    localStorage.setItem(TOKEN_KEY, newAccess);
    localStorage.setItem(REFRESH_KEY, newRefresh);

    refreshQueue.forEach((cb) => cb(newAccess));
    refreshQueue = [];
    return newAccess;
  } catch {
    clearAuth();
    refreshQueue.forEach((cb) => cb(null));
    refreshQueue = [];
    return null;
  } finally {
    isRefreshing = false;
  }
}

/**
 * Core request handler with automatic 401 → refresh → retry.
 * When `skipContentType` is true the Content-Type header is omitted so the
 * browser can set it automatically (needed for multipart/form-data).
 * `responseType: 'blob'` returns the raw body (file downloads) instead of parsing JSON.
 */
async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  retry = true,
  skipContentType = false,
  responseType: 'json' | 'blob' = 'json',
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = skipContentType
    ? { ...(options.headers as Record<string, string>) }
    : { 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) };

  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(`${BASE_URL}${endpoint}`, { ...options, headers });

  // A 401 from the credential endpoints means "those credentials are wrong",
  // not "your session expired". Refreshing and redirecting on those would wipe
  // the page before the form could show why the sign-in failed — which is what
  // made a simple wrong password look like "Session expired".
  const isCredentialCheck =
    endpoint.startsWith('/auth/login') ||
    endpoint.startsWith('/auth/register') ||
    endpoint.startsWith('/auth/refresh') ||
    endpoint.startsWith('/auth/forgot-password') ||
    endpoint.startsWith('/auth/reset-password');

  if (response.status === 401 && retry && !isCredentialCheck) {
    const newToken = await tryRefresh();
    if (newToken) {
      return request<T>(endpoint, options, false, skipContentType, responseType);
    }
    // Refresh genuinely failed — send them to the login for the portal they are
    // on, not always the customer one.
    if (typeof window !== 'undefined') {
      clearAuth();
      window.location.href = loginPathForHost(window.location.hostname);
    }
    throw new ApiError(401, { error: { code: 'UNAUTHORIZED', message: 'Session expired' } });
  }

  if (!response.ok) {
    let body: ApiErrorBody;
    try {
      body = await response.json();
    } catch {
      body = { error: { code: 'UNKNOWN', message: response.statusText } };
    }
    throw new ApiError(response.status, body);
  }

  if (response.status === 204) return null as T;
  if (responseType === 'blob') return (await response.blob()) as T;
  return response.json();
}

/** API client with typed HTTP helpers. */
export const api = {
  get<T>(endpoint: string): Promise<T> {
    return request<T>(endpoint, { method: 'GET' });
  },
  post<T>(endpoint: string, data?: unknown): Promise<T> {
    return request<T>(endpoint, { method: 'POST', body: data ? JSON.stringify(data) : undefined });
  },
  put<T>(endpoint: string, data: unknown): Promise<T> {
    return request<T>(endpoint, { method: 'PUT', body: JSON.stringify(data) });
  },
  patch<T>(endpoint: string, data: unknown): Promise<T> {
    return request<T>(endpoint, { method: 'PATCH', body: JSON.stringify(data) });
  },
  delete<T>(endpoint: string): Promise<T> {
    return request<T>(endpoint, { method: 'DELETE' });
  },
  /** Fetches a file with the auth header (a plain link cannot send it). */
  download(endpoint: string): Promise<Blob> {
    return request<Blob>(endpoint, { method: 'GET' }, true, true, 'blob');
  },
  /** Sends multipart/form-data — do NOT set Content-Type manually, let the browser handle the boundary. */
  postForm<T>(endpoint: string, form: FormData): Promise<T> {
    return request<T>(endpoint, { method: 'POST', body: form }, true, true);
  },
  /** Sends multipart/form-data via PATCH — do NOT set Content-Type manually. */
  patchForm<T>(endpoint: string, form: FormData): Promise<T> {
    return request<T>(endpoint, { method: 'PATCH', body: form }, true, true);
  },
};
