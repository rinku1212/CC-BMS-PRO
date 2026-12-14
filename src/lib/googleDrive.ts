import {getApps, initializeApp, type FirebaseApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const DRIVE_ROOT_FOLDER_NAME = 'COLOUR CAT MANAGER';

export const EXACT_DESIGN_CATEGORIES = [
  'Poster Design',
  'Colour Combination',
  'Painting Design',
  '3D Visualization',
  'Waterproofing Design',
  'Epoxy & PU Design',
  'Marketing Materials',
  'Project Photos',
  'Material & Product Samples',
  'Document Templates',
] as const;

export type DesignCategoryName = (typeof EXACT_DESIGN_CATEGORIES)[number];

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

export type DriveErrorCode =
  | 'token_expired'
  | 'insufficient_permissions'
  | 'access_revoked'
  | 'popup_closed'
  | 'popup_blocked'
  | 'network_error'
  | 'not_connected'
  | 'drive_api_error';

export class DriveIntegrationError extends Error {
  readonly code: DriveErrorCode;
  readonly status?: number;

  constructor(code: DriveErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'DriveIntegrationError';
    this.code = code;
    this.status = status;
  }
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  modifiedTime?: string;
  parents?: string[];
}

export interface SyncedDriveFolders {
  rootFolderId: string;
  rootFolderName: string;
  categories: Record<DesignCategoryName, string>;
  syncedAt: string;
  accountEmail?: string | null;
}

export interface DriveSessionSnapshot {
  isSignedIn: boolean;
  hasToken: boolean;
  email: string | null;
  displayName: string | null;
  folders: SyncedDriveFolders | null;
}

/**
 * Per-user in-memory store keyed strictly by authenticated Firebase `uid`.
 * Never persisted to localStorage, sessionStorage, cookies, or shared backend DB.
 */
const tokenByUid = new Map<string, string>();
const foldersByUid = new Map<string, SyncedDriveFolders>();
const sessionListeners = new Set<(snapshot: DriveSessionSnapshot) => void>();

let activeUser: User | null = null;
let isSigningIn = false;
let authListenerInitialized = false;
let unsubscribeFirebaseAuth: (() => void) | null = null;

function getFirebaseApp(): FirebaseApp {
  const existing = getApps();
  if (existing.length > 0) return existing[0];
  return initializeApp(firebaseConfig);
}

function buildGoogleProvider(options: {
  prompt?: 'select_account' | 'consent' | 'consent select_account';
  loginHint?: string | null;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  const customParams: Record<string, string> = {};
  if (options.prompt) {
    customParams.prompt = options.prompt;
  }
  if (options.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }
  return provider;
}

function ensureAuthListener(): void {
  if (authListenerInitialized) return;
  if (typeof window === 'undefined') return;
  authListenerInitialized = true;
  const auth = getAuth(getFirebaseApp());
  activeUser = auth.currentUser;
  unsubscribeFirebaseAuth = onAuthStateChanged(auth, (user) => {
    const prevUid = activeUser?.uid || null;
    activeUser = user;
    if (!user && !isSigningIn) {
      tokenByUid.clear();
      foldersByUid.clear();
    } else if (user && prevUid && prevUid !== user.uid && !isSigningIn) {
      tokenByUid.delete(prevUid);
      foldersByUid.delete(prevUid);
    }
    notifySessionListeners();
  });
}

export function getDriveSessionSnapshot(): DriveSessionSnapshot {
  ensureAuthListener();
  const user = activeUser;
  if (!user) {
    return {
      isSignedIn: false,
      hasToken: false,
      email: null,
      displayName: null,
      folders: null,
    };
  }
  return {
    isSignedIn: true,
    hasToken: tokenByUid.has(user.uid),
    email: user.email || null,
    displayName: user.displayName || null,
    folders: foldersByUid.get(user.uid) || null,
  };
}

function notifySessionListeners(): void {
  const snap = getDriveSessionSnapshot();
  for (const listener of sessionListeners) {
    listener(snap);
  }
}

export function subscribeDriveSession(
  listener: (snapshot: DriveSessionSnapshot) => void,
): () => void {
  ensureAuthListener();
  sessionListeners.add(listener);
  listener(getDriveSessionSnapshot());
  return () => {
    sessionListeners.delete(listener);
  };
}

export function disposeDriveAuthListener(): void {
  if (unsubscribeFirebaseAuth) {
    unsubscribeFirebaseAuth();
    unsubscribeFirebaseAuth = null;
  }
  authListenerInitialized = false;
}

export function getCurrentDriveUser(): User | null {
  ensureAuthListener();
  return activeUser;
}

export function getCachedDriveAccessToken(): string | null {
  ensureAuthListener();
  if (!activeUser) return null;
  return tokenByUid.get(activeUser.uid) || null;
}

function clearTokenForUser(uid: string): void {
  tokenByUid.delete(uid);
  notifySessionListeners();
}

function clearTokenMatchingValue(token: string): void {
  let removed = false;
  for (const [uid, tok] of tokenByUid.entries()) {
    if (tok === token) {
      tokenByUid.delete(uid);
      removed = true;
    }
  }
  if (removed) {
    notifySessionListeners();
  }
}

function requireActiveToken(): {uid: string; token: string; email: string | null} {
  ensureAuthListener();
  if (!activeUser) {
    throw new DriveIntegrationError(
      'not_connected',
      'No Google Account is connected. Please connect your Google Account first.',
    );
  }
  const token = tokenByUid.get(activeUser.uid);
  if (!token) {
    throw new DriveIntegrationError(
      'token_expired',
      'Your Google Drive authorization is missing or expired. Please reconnect your Google Account.',
    );
  }
  return {
    uid: activeUser.uid,
    token,
    email: activeUser.email || null,
  };
}

export function toDriveIntegrationError(err: unknown): DriveIntegrationError {
  if (err instanceof DriveIntegrationError) {
    return err;
  }
  const firebaseCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code || '')
      : '';

  if (firebaseCode === 'auth/popup-closed-by-user') {
    return new DriveIntegrationError(
      'popup_closed',
      'Google sign-in popup was closed before completing authorization.',
    );
  }
  if (firebaseCode === 'auth/cancelled-popup-request') {
    return new DriveIntegrationError(
      'popup_closed',
      'Sign-in was interrupted by another sign-in request. Please try again.',
    );
  }
  if (firebaseCode === 'auth/popup-blocked') {
    return new DriveIntegrationError(
      'popup_blocked',
      'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.',
    );
  }
  if (firebaseCode === 'auth/network-request-failed') {
    return new DriveIntegrationError(
      'network_error',
      'Network error while connecting to Google. Please check your internet connection and retry.',
    );
  }
  if (
    firebaseCode === 'auth/user-token-expired' ||
    firebaseCode === 'auth/invalid-user-token' ||
    firebaseCode === 'auth/invalid-credential'
  ) {
    if (activeUser) clearTokenForUser(activeUser.uid);
    return new DriveIntegrationError(
      'token_expired',
      'Your Google session expired. Please reconnect your Google Account.',
    );
  }
  if (firebaseCode === 'auth/user-disabled') {
    if (activeUser) clearTokenForUser(activeUser.uid);
    return new DriveIntegrationError(
      'access_revoked',
      'This Google Account is currently unavailable. Please choose a different Google Account.',
    );
  }
  if (err instanceof TypeError) {
    return new DriveIntegrationError(
      'network_error',
      'Network connection failed while reaching Google Drive. Please check your connection and try again.',
    );
  }
  const msg = err instanceof Error ? err.message : 'Google Drive operation failed.';
  return new DriveIntegrationError('drive_api_error', msg);
}

async function performPopupAuthorization(options: {
  prompt?: 'select_account' | 'consent' | 'consent select_account';
  loginHint?: string | null;
}): Promise<{user: User; accessToken: string}> {
  const auth = getAuth(getFirebaseApp());
  const previousUid = auth.currentUser?.uid || null;
  const provider = buildGoogleProvider(options);
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new DriveIntegrationError(
        'insufficient_permissions',
        'Google sign-in completed, but no Drive access token was granted. Please try reconnecting and allow Google Drive permissions.',
      );
    }

    if (previousUid && previousUid !== result.user.uid) {
      tokenByUid.delete(previousUid);
      foldersByUid.delete(previousUid);
    }

    activeUser = result.user;
    tokenByUid.set(result.user.uid, credential.accessToken);
    notifySessionListeners();
    return {user: result.user, accessToken: credential.accessToken};
  } catch (err) {
    throw toDriveIntegrationError(err);
  } finally {
    isSigningIn = false;
  }
}

/**
 * Connects a user's own Google Account via Google OAuth and initializes
 * "COLOUR CAT MANAGER" and its 10 category folders inside that user's Drive.
 */
export async function connectDriveAccount(): Promise<DriveSessionSnapshot> {
  const {user, accessToken} = await performPopupAuthorization({
    prompt: 'select_account',
  });
  const synced = await ensureColourCatFolders(
    accessToken,
    foldersByUid.get(user.uid)?.rootFolderId,
    user.email || null,
  );
  foldersByUid.set(user.uid, synced);
  notifySessionListeners();
  return getDriveSessionSnapshot();
}

/**
 * Reconnects the currently signed-in Google Account (or prompts account choice if none).
 * Pass `requestConsent: true` when recovering from missing/revoked Drive permissions.
 */
export async function reconnectDriveAccount(options?: {
  requestConsent?: boolean;
}): Promise<DriveSessionSnapshot> {
  ensureAuthListener();
  const current = activeUser;
  const {user, accessToken} = await performPopupAuthorization({
    prompt: options?.requestConsent ? 'consent select_account' : 'select_account',
    loginHint: current?.email || null,
  });
  const synced = await ensureColourCatFolders(
    accessToken,
    foldersByUid.get(user.uid)?.rootFolderId,
    user.email || null,
  );
  foldersByUid.set(user.uid, synced);
  notifySessionListeners();
  return getDriveSessionSnapshot();
}

/**
 * Switches to a different Google Account using Google's account picker.
 * Clears the previous user's in-memory token and folder map immediately.
 */
export async function changeDriveAccount(): Promise<DriveSessionSnapshot> {
  const {user, accessToken} = await performPopupAuthorization({
    prompt: 'select_account',
  });
  const synced = await ensureColourCatFolders(
    accessToken,
    foldersByUid.get(user.uid)?.rootFolderId,
    user.email || null,
  );
  foldersByUid.set(user.uid, synced);
  notifySessionListeners();
  return getDriveSessionSnapshot();
}

/**
 * Disconnects the current user's Google Account from this app only.
 * Clears all in-memory tokens and cached folder references without deleting any Drive files.
 */
export async function disconnectDriveAccount(): Promise<void> {
  const auth = getAuth(getFirebaseApp());
  tokenByUid.clear();
  foldersByUid.clear();
  activeUser = null;
  await signOut(auth);
  notifySessionListeners();
}

export async function syncActiveUserDriveFolders(): Promise<SyncedDriveFolders> {
  const {uid, token, email} = requireActiveToken();
  const synced = await ensureColourCatFolders(
    token,
    foldersByUid.get(uid)?.rootFolderId,
    email,
  );
  foldersByUid.set(uid, synced);
  notifySessionListeners();
  return synced;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function classifyHttpDriveError(
  status: number,
  data: unknown,
  fallbackMessage: string,
  token: string,
): DriveIntegrationError {
  const errObj =
    typeof data === 'object' && data !== null && 'error' in data
      ? (data as {
          error?: {
            message?: string;
            status?: string;
            errors?: Array<{reason?: string; message?: string}>;
          };
        }).error
      : undefined;

  const rawErrorStr =
    typeof data === 'object' && data !== null && 'error' in data && typeof (data as {error?: unknown}).error === 'string'
      ? String((data as {error?: unknown}).error)
      : '';

  const message = errObj?.message || fallbackMessage;
  const reason = errObj?.errors?.[0]?.reason || '';
  const combined = `${reason} ${errObj?.status || ''} ${message} ${rawErrorStr}`.toLowerCase();

  if (status === 401 || combined.includes('invalid_token') || combined.includes('unauthenticated')) {
    clearTokenMatchingValue(token);
    return new DriveIntegrationError(
      'token_expired',
      'Google Drive session expired. Please reconnect your Google Account.',
      401,
    );
  }

  if (rawErrorStr === 'invalid_grant' || combined.includes('revoked')) {
    clearTokenMatchingValue(token);
    return new DriveIntegrationError(
      'access_revoked',
      'Google Drive permission was revoked. Please reconnect your Google Account.',
      status,
    );
  }

  if (
    status === 403 &&
    (combined.includes('insufficient') ||
      combined.includes('scope') ||
      combined.includes('permission') ||
      combined.includes('accessnotconfigured') ||
      combined.includes('forbidden'))
  ) {
    if (combined.includes('insufficient') || combined.includes('scope')) {
      clearTokenMatchingValue(token);
      return new DriveIntegrationError(
        'insufficient_permissions',
        'Google Drive permissions are missing or insufficient. Please reconnect and allow Google Drive file access.',
        403,
      );
    }
    return new DriveIntegrationError(
      'insufficient_permissions',
      'You do not have permission to access this Google Drive file or folder.',
      403,
    );
  }

  return new DriveIntegrationError('drive_api_error', message, status);
}

async function driveFetchJson<T>(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    throw toDriveIntegrationError(err);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw classifyHttpDriveError(
      res.status,
      data,
      `Google Drive request failed (${res.status}).`,
      token,
    );
  }
  return data as T;
}

export async function findDriveFolderByName(
  token: string,
  folderName: string,
  parentId?: string,
): Promise<DriveFileItem | null> {
  const clauses = [
    `name = '${escapeDriveQueryValue(folderName)}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    `trashed = false`,
    `'me' in owners`,
  ];
  if (parentId) {
    clauses.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const res = await driveFetchJson<{files: DriveFileItem[]}>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,parents)&pageSize=10`,
    token,
  );
  return res.files?.[0] || null;
}

export async function createDriveFolder(
  token: string,
  folderName: string,
  parentId?: string,
): Promise<DriveFileItem> {
  const body: Record<string, unknown> = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) body.parents = [parentId];
  return driveFetchJson<DriveFileItem>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,parents',
    token,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    },
  );
}

export async function ensureColourCatFolders(
  token: string,
  preferredRootId?: string,
  accountEmail?: string | null,
): Promise<SyncedDriveFolders> {
  let rootId = preferredRootId?.trim() || '';

  if (rootId) {
    try {
      const check = await driveFetchJson<DriveFileItem & {trashed?: boolean; ownedByMe?: boolean}>(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootId)}?fields=id,name,mimeType,trashed,ownedByMe`,
        token,
      );
      if (!check.id || check.trashed || check.ownedByMe === false) {
        rootId = '';
      }
    } catch (err) {
      if (
        err instanceof DriveIntegrationError &&
        (err.code === 'token_expired' ||
          err.code === 'insufficient_permissions' ||
          err.code === 'access_revoked' ||
          err.code === 'network_error')
      ) {
        throw err;
      }
      rootId = '';
    }
  }

  if (!rootId) {
    const existingRoot = await findDriveFolderByName(token, DRIVE_ROOT_FOLDER_NAME);
    if (existingRoot) {
      rootId = existingRoot.id;
    } else {
      const created = await createDriveFolder(token, DRIVE_ROOT_FOLDER_NAME);
      rootId = created.id;
    }
  }

  // List existing subfolders under this user's COLOUR CAT MANAGER root folder
  const q = encodeURIComponent(
    `'${escapeDriveQueryValue(rootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const childrenRes = await driveFetchJson<{files: DriveFileItem[]}>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=100`,
    token,
  );
  const existingMap = new Map<string, string>();
  for (const f of childrenRes.files || []) {
    if (!existingMap.has(f.name.toLowerCase())) {
      existingMap.set(f.name.toLowerCase(), f.id);
    }
  }

  const categories = {} as Record<DesignCategoryName, string>;
  for (const cat of EXACT_DESIGN_CATEGORIES) {
    const foundId = existingMap.get(cat.toLowerCase());
    if (foundId) {
      categories[cat] = foundId;
    } else {
      const created = await createDriveFolder(token, cat, rootId);
      categories[cat] = created.id;
    }
  }

  return {
    rootFolderId: rootId,
    rootFolderName: DRIVE_ROOT_FOLDER_NAME,
    categories,
    syncedAt: new Date().toISOString(),
    accountEmail: accountEmail ?? activeUser?.email ?? null,
  };
}

export async function listFolderFiles(
  token: string,
  folderId: string,
): Promise<DriveFileItem[]> {
  const q = encodeURIComponent(
    `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
  );
  const res = await driveFetchJson<{files: DriveFileItem[]}>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,size,thumbnailLink,webViewLink,webContentLink,modifiedTime,parents)&pageSize=100`,
    token,
  );
  return res.files || [];
}

export async function uploadDriveFile(
  token: string,
  folderId: string,
  file: File,
  customName?: string,
): Promise<DriveFileItem> {
  const metadata = {
    name: customName?.trim() || file.name,
    parents: [folderId],
  };
  const boundary = `cc_boundary_${Date.now().toString(36)}`;
  const metaPart = JSON.stringify(metadata);
  const headerPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metaPart}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;
  const footerPart = `\r\n--${boundary}--`;

  const fileBytes = await file.arrayBuffer();
  const enc = new TextEncoder();
  const bodyBlob = new Blob([enc.encode(headerPart), fileBytes, enc.encode(footerPart)]);

  return driveFetchJson<DriveFileItem>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,thumbnailLink,webViewLink,modifiedTime,parents',
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    },
  );
}

export async function downloadDriveFileBlob(
  token: string,
  fileId: string,
): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: {Authorization: `Bearer ${token}`},
      },
    );
  } catch (err) {
    throw toDriveIntegrationError(err);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw classifyHttpDriveError(
      res.status,
      data,
      `Failed to fetch Drive file (${res.status}).`,
      token,
    );
  }
  return res.blob();
}

export async function renameDriveFile(
  token: string,
  fileId: string,
  newName: string,
): Promise<DriveFileItem> {
  return driveFetchJson<DriveFileItem>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,modifiedTime,parents`,
    token,
    {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: newName.trim()}),
    },
  );
}

export async function moveDriveFile(
  token: string,
  fileId: string,
  fromFolderId: string,
  toFolderId: string,
): Promise<DriveFileItem> {
  const params = new URLSearchParams({
    addParents: toFolderId,
    removeParents: fromFolderId,
    fields: 'id,name,mimeType,modifiedTime,parents',
  });
  return driveFetchJson<DriveFileItem>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    token,
    {method: 'PATCH'},
  );
}

export async function trashDriveFile(
  token: string,
  fileId: string,
): Promise<DriveFileItem> {
  return driveFetchJson<DriveFileItem>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,trashed`,
    token,
    {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({trashed: true}),
    },
  );
}

/**
 * Pure per-user session isolation helper for automated verification in non-DOM tests.
 * Mirrors the exact uid-keyed token & folder lifecycle without browser popup dependencies.
 */
export class PerUserDriveSessionStore {
  private readonly tokens = new Map<string, string>();
  private readonly folders = new Map<string, SyncedDriveFolders>();
  private activeUid: string | null = null;
  private activeEmail: string | null = null;
  private activeDisplayName: string | null = null;

  connectUser(params: {
    uid: string;
    email: string | null;
    displayName?: string | null;
    accessToken: string;
  }): void {
    if (this.activeUid && this.activeUid !== params.uid) {
      this.tokens.delete(this.activeUid);
      this.folders.delete(this.activeUid);
    }
    this.activeUid = params.uid;
    this.activeEmail = params.email;
    this.activeDisplayName = params.displayName || null;
    this.tokens.set(params.uid, params.accessToken);
  }

  async ensureFoldersForActiveUser(): Promise<SyncedDriveFolders> {
    if (!this.activeUid) {
      throw new DriveIntegrationError('not_connected', 'No Google Account connected.');
    }
    const token = this.tokens.get(this.activeUid);
    if (!token) {
      throw new DriveIntegrationError('token_expired', 'Google Drive token expired.');
    }
    try {
      const synced = await ensureColourCatFolders(
        token,
        this.folders.get(this.activeUid)?.rootFolderId,
        this.activeEmail,
      );
      this.folders.set(this.activeUid, synced);
      return synced;
    } catch (err) {
      if (
        err instanceof DriveIntegrationError &&
        (err.code === 'token_expired' ||
          err.code === 'insufficient_permissions' ||
          err.code === 'access_revoked')
      ) {
        this.tokens.delete(this.activeUid);
      }
      throw err;
    }
  }

  disconnect(): void {
    this.tokens.clear();
    this.folders.clear();
    this.activeUid = null;
    this.activeEmail = null;
    this.activeDisplayName = null;
  }

  getSnapshot(): DriveSessionSnapshot {
    if (!this.activeUid) {
      return {
        isSignedIn: false,
        hasToken: false,
        email: null,
        displayName: null,
        folders: null,
      };
    }
    return {
      isSignedIn: true,
      hasToken: this.tokens.has(this.activeUid),
      email: this.activeEmail,
      displayName: this.activeDisplayName,
      folders: this.folders.get(this.activeUid) || null,
    };
  }

  getActiveTokenForUser(uid: string): string | null {
    if (this.activeUid !== uid) return null;
    return this.tokens.get(uid) || null;
  }
}
