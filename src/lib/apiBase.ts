import {Capacitor} from '@capacitor/core';

const SERVER_URL_STORAGE_KEY = 'cc_bms_server_url';

export function normalizeServerUrl(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getEnvApiBaseUrl(): string {
  const envVal = (import.meta as unknown as {env?: Record<string, string | undefined>}).env
    ?.VITE_API_BASE_URL;
  return normalizeServerUrl(envVal);
}

export function getApiBaseUrl(): string {
  if (isNativeCapacitor() && typeof window !== 'undefined') {
    try {
      const saved = normalizeServerUrl(window.localStorage.getItem(SERVER_URL_STORAGE_KEY));
      if (saved) return saved;
    } catch {
      // Ignore storage access errors in restricted webviews
    }
  }
  return getEnvApiBaseUrl();
}

export function setConfiguredServerUrl(rawUrl: string): string {
  const normalized = normalizeServerUrl(rawUrl);
  if (!normalized) {
    throw new Error('Please enter a valid http:// or https:// server URL.');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export function clearConfiguredServerUrl(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

export function isNativeMissingServerUrl(): boolean {
  return isNativeCapacitor() && !getApiBaseUrl();
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = getApiBaseUrl();
  if (!base) return pathOrUrl;
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${normalizedPath}`;
}
