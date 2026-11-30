'use client';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ||
  (typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api/v1'
    : 'http://localhost:4000/api/v1');

const ACCESS_KEY = 'peoplecore_access_token';
const REFRESH_KEY = 'peoplecore_refresh_token';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly errors: unknown[];

  constructor(message: string, status: number, code = 'API_ERROR', errors: unknown[] = []) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

export function getStoredTokens(): { accessToken: string | null; refreshToken: string | null } {
  if (typeof window === 'undefined') return { accessToken: null, refreshToken: null };
  return {
    accessToken: window.sessionStorage.getItem(ACCESS_KEY),
    refreshToken: window.sessionStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredTokens(accessToken: string | null, refreshToken: string | null): void {
  if (typeof window === 'undefined') return;
  if (accessToken) window.sessionStorage.setItem(ACCESS_KEY, accessToken);
  else window.sessionStorage.removeItem(ACCESS_KEY);

  if (refreshToken) window.sessionStorage.setItem(REFRESH_KEY, refreshToken);
  else window.sessionStorage.removeItem(REFRESH_KEY);
}

let refreshPromise: Promise<string | null> | null = null;

async function performRefresh(): Promise<string | null> {
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      setStoredTokens(null, null);
      return null;
    }
    const json = await res.json();
    const nextAccess = json?.data?.accessToken ?? null;
    const nextRefresh = json?.data?.refreshToken ?? null;
    setStoredTokens(nextAccess, nextRefresh);
    return nextAccess;
  } catch {
    setStoredTokens(null, null);
    return null;
  }
}

async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<{ data: T; meta: unknown; message: string }> {
  const { accessToken } = getStoredTokens();
  const isFormData = options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (accessToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && !options.skipAuthRefresh && !path.startsWith('/auth/login')) {
    const nextToken = await refreshAccessTokenSingleFlight();
    if (nextToken) {
      headers.Authorization = `Bearer ${nextToken}`;
      const retryRes = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: 'include',
      });
      const retryJson = await retryRes.json().catch(() => ({}));
      if (!retryRes.ok) {
        throw new ApiClientError(
          retryJson.message || 'Request failed',
          retryRes.status,
          retryJson.code,
          retryJson.errors
        );
      }
      return retryJson;
    }
  }

  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiClientError(
      json.message || `HTTP ${response.status}`,
      response.status,
      json.code,
      json.errors
    );
  }
  return json;
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await apiFetch<T>(path, { method: 'GET' });
  return res.data;
}

export async function apiGetPaged<T>(path: string): Promise<{ data: T; meta: unknown }> {
  const res = await apiFetch<T>(path, { method: 'GET' });
  return { data: res.data, meta: res.meta };
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await apiFetch<T>(path, {
    method: 'POST',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res.data;
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  const res = await apiFetch<T>(path, {
    method: 'PATCH',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res.data;
}

export async function apiPut<T>(path: string, body?: unknown): Promise<T> {
  const res = await apiFetch<T>(path, {
    method: 'PUT',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res.data;
}

export async function apiUpload<T>(path: string, formData: FormData): Promise<T> {
  const res = await apiFetch<T>(path, {
    method: 'POST',
    body: formData,
  });
  return res.data;
}

export async function apiDownloadBlob(path: string, filename: string): Promise<void> {
  const { accessToken } = getStoredTokens();
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    credentials: 'include',
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiClientError(json.message || 'Download failed', res.status, json.code);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
