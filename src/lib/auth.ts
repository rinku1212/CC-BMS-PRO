import {useEffect, useState} from 'react';
import {getApps, initializeApp, type FirebaseApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider, signInWithPopup, signOut} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {isNativeCapacitor, isNativeMissingServerUrl, resolveApiUrl} from './apiBase';
import {disconnectDriveAccount} from './googleDrive';
import {saveOrDownloadBlob} from './nativeDownload';

export type AppUserRole = 'admin' | 'staff' | 'viewer';

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  role: AppUserRole;
  auth_provider: string;
  token_version: number;
}

export interface AuthSessionState {
  loading: boolean;
  authenticated: boolean;
  bootstrapRequired: boolean;
  firebaseProjectId: string;
  user: AuthUser | null;
  token: string | null;
}

// Strict in-memory session store: NEVER persist Bearer tokens in localStorage or sessionStorage.
let state: AuthSessionState = {
  loading: true,
  authenticated: false,
  bootstrapRequired: false,
  firebaseProjectId: '',
  user: null,
  token: null,
};

const listeners = new Set<(next: AuthSessionState) => void>();
const activeObjectUrls = new Set<string>();

function notify() {
  for (const fn of listeners) {
    fn(state);
  }
}

function setState(patch: Partial<AuthSessionState>) {
  state = {...state, ...patch};
  notify();
}

export function getAuthState(): AuthSessionState {
  return state;
}

export function getSessionToken(): string | null {
  return state.token;
}

export function subscribeAuthState(listener: (next: AuthSessionState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export function useAuth(): AuthSessionState {
  const [snap, setSnap] = useState<AuthSessionState>(state);
  useEffect(() => {
    return subscribeAuthState(setSnap);
  }, []);
  return snap;
}

function getFirebaseAppInstance(): FirebaseApp {
  const existing = getApps();
  if (existing.length > 0) return existing[0];
  return initializeApp(firebaseConfig);
}

export function registerObjectUrl(url: string): string {
  activeObjectUrls.add(url);
  return url;
}

export function revokeObjectUrl(url: string | null | undefined): void {
  if (!url) return;
  activeObjectUrls.delete(url);
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke errors
  }
}

function revokeAllObjectUrls(): void {
  for (const u of activeObjectUrls) {
    try {
      URL.revokeObjectURL(u);
    } catch {
      // Ignore
    }
  }
  activeObjectUrls.clear();
}

async function clearRuntimeBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys
        .filter((k) => !k.startsWith('workbox-precache'))
        .map((k) => window.caches.delete(k)),
    );
  } catch {
    // Non-fatal in restricted contexts
  }
}

export function handleUnauthorizedResponse(): void {
  revokeAllObjectUrls();
  setState({
    loading: false,
    authenticated: false,
    user: null,
    token: null,
  });
}

export async function initializeAuthSession(): Promise<AuthSessionState> {
  if (isNativeMissingServerUrl()) {
    setState({
      loading: false,
      authenticated: false,
      bootstrapRequired: false,
      firebaseProjectId: '',
      user: null,
      token: null,
    });
    return state;
  }
  setState({loading: true});
  try {
    const res = await fetch(resolveApiUrl('/api/auth/status'), {
      headers: state.token ? {Authorization: `Bearer ${state.token}`} : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as {
      authenticated?: boolean;
      bootstrapRequired?: boolean;
      firebaseProjectId?: string;
      user?: AuthUser | null;
    };

    const bootstrapRequired = Boolean(data.bootstrapRequired);
    const firebaseProjectId = String(data.firebaseProjectId || '');

    if (data.authenticated && data.user && state.token) {
      setState({
        loading: false,
        authenticated: true,
        bootstrapRequired,
        firebaseProjectId,
        user: data.user,
      });
      return state;
    }

    // Attempt seamless exchange if Firebase Auth already has an active Google session
    if (!bootstrapRequired && firebaseProjectId && typeof window !== 'undefined') {
      try {
        const fbAuth = getAuth(getFirebaseAppInstance());
        const fbUser = fbAuth.currentUser;
        if (fbUser) {
          const idToken = await fbUser.getIdToken();
          const exRes = await fetch(resolveApiUrl('/api/auth/firebase'), {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({idToken}),
          });
          if (exRes.ok) {
            const exData = (await exRes.json()) as {user: AuthUser; token: string};
            setState({
              loading: false,
              authenticated: true,
              bootstrapRequired: false,
              firebaseProjectId,
              user: exData.user,
              token: exData.token,
            });
            return state;
          }
        }
      } catch {
        // Fall back to explicit sign-in screen
      }
    }

    setState({
      loading: false,
      authenticated: false,
      bootstrapRequired,
      firebaseProjectId,
      user: null,
      token: null,
    });
    return state;
  } catch {
    setState({
      loading: false,
      authenticated: false,
      user: null,
      token: null,
    });
    return state;
  }
}

export async function loginWithPassword(email: string, password: string): Promise<AuthUser> {
  const res = await fetch(resolveApiUrl('/api/auth/login'), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email, password}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    user?: AuthUser;
    token?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error || `Sign in failed (${res.status})`);
  }
  setState({
    loading: false,
    authenticated: true,
    bootstrapRequired: false,
    user: data.user,
    token: data.token,
  });
  return data.user;
}

export async function loginWithGoogle(): Promise<AuthUser> {
  const fbAuth = getAuth(getFirebaseAppInstance());
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  let cred;
  try {
    cred = await signInWithPopup(fbAuth, provider);
  } catch (err) {
    if (isNativeCapacitor()) {
      throw new Error(
        'Google popup sign-in is restricted in Android WebView. Please sign in with your registered email and password.',
      );
    }
    throw err;
  }
  const idToken = await cred.user.getIdToken();

  const res = await fetch(resolveApiUrl('/api/auth/firebase'), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({idToken}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    user?: AuthUser;
    token?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    await signOut(fbAuth).catch(() => {});
    throw new Error(data.error || `Google sign-in rejected (${res.status})`);
  }
  setState({
    loading: false,
    authenticated: true,
    bootstrapRequired: false,
    user: data.user,
    token: data.token,
  });
  return data.user;
}

export async function bootstrapInitialAdmin(params: {
  email?: string;
  displayName?: string;
  password?: string;
  useGoogle?: boolean;
  bootstrapSecret?: string;
}): Promise<AuthUser> {
  let payload: Record<string, unknown> = {
    display_name: params.displayName || '',
    bootstrapSecret: params.bootstrapSecret || '',
  };
  if (params.useGoogle) {
    const fbAuth = getAuth(getFirebaseAppInstance());
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({prompt: 'select_account'});
    let cred;
    try {
      cred = await signInWithPopup(fbAuth, provider);
    } catch (err) {
      if (isNativeCapacitor()) {
        throw new Error(
          'Google popup sign-in is restricted in Android WebView. Please initialize the administrator account using Email and Password.',
        );
      }
      throw err;
    }
    const idToken = await cred.user.getIdToken();
    payload = {
      idToken,
      display_name: params.displayName || cred.user.displayName || '',
      bootstrapSecret: params.bootstrapSecret || '',
    };
  } else {
    payload = {
      email: params.email || '',
      display_name: params.displayName || '',
      password: params.password || '',
      bootstrapSecret: params.bootstrapSecret || '',
    };
  }

  const res = await fetch(resolveApiUrl('/api/auth/bootstrap-admin'), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    user?: AuthUser;
    token?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error || `Administrator setup failed (${res.status})`);
  }
  setState({
    loading: false,
    authenticated: true,
    bootstrapRequired: false,
    user: data.user,
    token: data.token,
  });
  return data.user;
}

export async function logoutSession(): Promise<void> {
  const token = state.token;
  if (token) {
    await fetch(resolveApiUrl('/api/auth/logout'), {
      method: 'POST',
      headers: {Authorization: `Bearer ${token}`},
    }).catch(() => {});
  }
  try {
    await disconnectDriveAccount();
  } catch {
    // Non-fatal
  }
  try {
    const fbAuth = getAuth(getFirebaseAppInstance());
    await signOut(fbAuth);
  } catch {
    // Non-fatal
  }
  revokeAllObjectUrls();
  await clearRuntimeBrowserCaches();
  setState({
    loading: false,
    authenticated: false,
    user: null,
    token: null,
  });
}

export async function fetchAuthorizedDocumentBlob(
  docId: string,
  download = false,
): Promise<Blob> {
  const token = getSessionToken();
  if (!token) {
    throw new Error('Authentication required.');
  }
  const url = resolveApiUrl(`/api/documents/${encodeURIComponent(docId)}/file${download ? '?download=1' : ''}`);
  const res = await fetch(url, {
    headers: {Authorization: `Bearer ${token}`},
  });
  if (res.status === 401) {
    handleUnauthorizedResponse();
    throw new Error('Your session has expired. Please sign in again.');
  }
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as {error?: string};
    throw new Error(errData.error || `Failed to load document (${res.status}).`);
  }
  return res.blob();
}

export async function downloadAuthorizedDocument(
  docId: string,
  fallbackFileName = 'document',
): Promise<void> {
  const blob = await fetchAuthorizedDocumentBlob(docId, true);
  await saveOrDownloadBlob(blob, fallbackFileName);
}
