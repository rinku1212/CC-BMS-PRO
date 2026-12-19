import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Eye,
  FolderKanban,
  Grid,
  List,
  LogOut,
  MoveRight,
  Palette,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  changeDriveAccount,
  connectDriveAccount,
  disconnectDriveAccount,
  downloadDriveFileBlob,
  EXACT_DESIGN_CATEGORIES,
  getCachedDriveAccessToken,
  getDriveSessionSnapshot,
  listFolderFiles,
  moveDriveFile,
  reconnectDriveAccount,
  renameDriveFile,
  subscribeDriveSession,
  syncActiveUserDriveFolders,
  toDriveIntegrationError,
  trashDriveFile,
  uploadDriveFile,
  type DesignCategoryName,
  type DriveErrorCode,
  type DriveFileItem,
  type DriveSessionSnapshot,
} from '../lib/googleDrive';
import {saveOrDownloadBlob} from '../lib/nativeDownload';

interface Props {
  savedFavorites?: string[];
  onSaveFavorites: (ids: string[]) => Promise<void>;
  onOpenDriveSettings: () => void;
}

const COLOUR_COMBINATION_PRESETS = [
  {
    name: 'Modern Luxury Warm Cream + Charcoal',
    interiorExterior: 'Interior',
    swatches: [
      {label: 'Main Wall', hex: '#F3EFEA'},
      {label: 'Accent Wall', hex: '#2F3640'},
      {label: 'Ceiling / Trim', hex: '#FFFFFF'},
      {label: 'Wood / Door', hex: '#8B5A2B'},
    ],
  },
  {
    name: 'Coastal Calm Mist + Navy',
    interiorExterior: 'Exterior & Living',
    swatches: [
      {label: 'Body Wall', hex: '#E6EEF2'},
      {label: 'Band / Parapet', hex: '#0F3557'},
      {label: 'Highlight Groove', hex: '#F26A10'},
      {label: 'Soffit', hex: '#F8FAFC'},
    ],
  },
  {
    name: 'Tropical Limestone + Sage Olive',
    interiorExterior: 'Exterior Facade',
    swatches: [
      {label: 'Primary Facade', hex: '#EDE8DF'},
      {label: 'Feature Pillar', hex: '#5D6D5E'},
      {label: 'Cornice', hex: '#D8CFC2'},
      {label: 'Plinth', hex: '#3B4046'},
    ],
  },
  {
    name: 'Industrial Loft Concrete + Sand',
    interiorExterior: 'Commercial / Studio',
    swatches: [
      {label: 'Epoxy Floor', hex: '#7A828A'},
      {label: 'Wall Base', hex: '#ECEAE4'},
      {label: 'Beam Accent', hex: '#23282E'},
      {label: 'Safety Line', hex: '#EAB308'},
    ],
  },
];

type PendingMutation =
  | {kind: 'rename'; file: DriveFileItem; newName: string}
  | {kind: 'move'; file: DriveFileItem; targetCategory: DesignCategoryName}
  | {kind: 'trash'; file: DriveFileItem};

const GoogleLogoSvg: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export const DesignLibraryView: React.FC<Props> = ({
  savedFavorites = [],
  onSaveFavorites,
  onOpenDriveSettings,
}) => {
  const [activeCategory, setActiveCategory] = useState<DesignCategoryName>('Poster Design');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const [session, setSession] = useState<DriveSessionSnapshot>(() => getDriveSessionSnapshot());
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [syncError, setSyncError] = useState<{message: string; code?: DriveErrorCode} | null>(null);
  const [okMsg, setOkMsg] = useState('');

  const [previewItem, setPreviewItem] = useState<{
    file: DriveFileItem;
    blobUrl: string;
  } | null>(null);
  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);

  const lastAccountEmailRef = useRef<string | null>(session.email);

  useEffect(() => {
    return subscribeDriveSession((next) => {
      const accountChanged = lastAccountEmailRef.current !== next.email;
      lastAccountEmailRef.current = next.email;

      setSession(next);

      if (!next.isSignedIn || !next.hasToken || accountChanged) {
        setFiles([]);
        setPendingMutation(null);
        setPreviewItem((prev) => {
          if (prev) URL.revokeObjectURL(prev.blobUrl);
          return null;
        });
      }
    });
  }, []);

  const loadActiveFolderFiles = useCallback(async () => {
    const token = getCachedDriveAccessToken();
    const folderId = session.folders?.categories?.[activeCategory];
    if (!token || !folderId) {
      setFiles([]);
      return;
    }
    setLoading(true);
    setSyncError(null);
    try {
      const list = await listFolderFiles(token, folderId);
      setFiles(list);
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, [session.folders, activeCategory]);

  useEffect(() => {
    if (session.hasToken && session.folders?.categories?.[activeCategory]) {
      loadActiveFolderFiles();
    }
  }, [session.hasToken, session.folders, activeCategory, loadActiveFolderFiles]);

  async function handleConnect() {
    setSyncError(null);
    setOkMsg('');
    setAuthBusy(true);
    try {
      const next = await connectDriveAccount();
      setOkMsg(
        `Connected ${next.email || 'Google Account'} and verified "COLOUR CAT MANAGER" with all 10 folders.`,
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleReconnect(requestConsent = false) {
    setSyncError(null);
    setOkMsg('');
    setAuthBusy(true);
    try {
      const next = await reconnectDriveAccount({requestConsent});
      setOkMsg(
        `Reconnected ${next.email || 'Google Account'} and synced "COLOUR CAT MANAGER" folders.`,
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleChangeAccount() {
    setSyncError(null);
    setOkMsg('');
    setAuthBusy(true);
    try {
      const next = await changeDriveAccount();
      setOkMsg(
        `Switched to ${next.email || 'Google Account'} and synced its "COLOUR CAT MANAGER" folders.`,
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleDisconnect() {
    setSyncError(null);
    setOkMsg('');
    setAuthBusy(true);
    try {
      await disconnectDriveAccount();
      setOkMsg(
        'Disconnected Google Account from this app. Your files and folders in Google Drive were not modified or deleted.',
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSyncFolders() {
    setSyncError(null);
    setOkMsg('');
    setLoading(true);
    try {
      const synced = await syncActiveUserDriveFolders();
      setOkMsg(
        `Synced "COLOUR CAT MANAGER" with all 10 category folders for ${synced.accountEmail || session.email || 'your Google Account'}.`,
      );
      const token = getCachedDriveAccessToken();
      if (token && synced.categories[activeCategory]) {
        const list = await listFolderFiles(token, synced.categories[activeCategory]);
        setFiles(list);
      }
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files || []);
    if (!selected.length) return;
    const token = getCachedDriveAccessToken();
    const folderId = session.folders?.categories?.[activeCategory];
    if (!token || !folderId) {
      setSyncError({
        message: 'Connect Google Drive and sync folders before uploading.',
        code: 'not_connected',
      });
      return;
    }
    setUploading(true);
    setSyncError(null);
    setOkMsg('');
    try {
      for (const f of selected) {
        await uploadDriveFile(token, folderId, f);
      }
      setOkMsg(`Uploaded ${selected.length} file(s) to "${activeCategory}" on Google Drive.`);
      await loadActiveFolderFiles();
    } catch (err) {
      const parsed = toDriveIntegrationError(err);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handlePreviewFile(file: DriveFileItem) {
    const token = getCachedDriveAccessToken();
    if (!token) {
      setSyncError({
        message: 'Your Google Drive authorization expired. Please reconnect your account.',
        code: 'token_expired',
      });
      return;
    }
    setSyncError(null);
    try {
      const blob = await downloadDriveFileBlob(token, file.id);
      const url = URL.createObjectURL(blob);
      setPreviewItem({file, blobUrl: url});
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    }
  }

  async function handleDownloadFile(file: DriveFileItem) {
    const token = getCachedDriveAccessToken();
    if (!token) {
      setSyncError({
        message: 'Your Google Drive authorization expired. Please reconnect your account.',
        code: 'token_expired',
      });
      return;
    }
    setSyncError(null);
    try {
      const blob = await downloadDriveFileBlob(token, file.id);
      await saveOrDownloadBlob(blob, file.name);
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    }
  }

  async function handleExecuteMutation() {
    if (!pendingMutation) return;
    const token = getCachedDriveAccessToken();
    if (!token) {
      setSyncError({
        message: 'Your Google Drive authorization expired. Please reconnect first.',
        code: 'token_expired',
      });
      setPendingMutation(null);
      return;
    }
    setExecutingMutation(true);
    setSyncError(null);
    setOkMsg('');
    try {
      if (pendingMutation.kind === 'rename') {
        await renameDriveFile(token, pendingMutation.file.id, pendingMutation.newName);
        setOkMsg(`Renamed "${pendingMutation.file.name}" to "${pendingMutation.newName}".`);
      } else if (pendingMutation.kind === 'move') {
        const fromId = session.folders?.categories?.[activeCategory] || '';
        const toId = session.folders?.categories?.[pendingMutation.targetCategory] || '';
        if (!toId) throw new Error('Target Drive folder is not synced.');
        await moveDriveFile(token, pendingMutation.file.id, fromId, toId);
        setOkMsg(
          `Moved "${pendingMutation.file.name}" to "${pendingMutation.targetCategory}".`,
        );
      } else if (pendingMutation.kind === 'trash') {
        await trashDriveFile(token, pendingMutation.file.id);
        setOkMsg(`Moved "${pendingMutation.file.name}" to Google Drive Trash.`);
      }
      setPendingMutation(null);
      await loadActiveFolderFiles();
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setSyncError({message: parsed.message, code: parsed.code});
    } finally {
      setExecutingMutation(false);
    }
  }

  async function toggleFavorite(fileId: string) {
    const next = savedFavorites.includes(fileId)
      ? savedFavorites.filter((id) => id !== fileId)
      : [...savedFavorites, fileId];
    await onSaveFavorites(next);
  }

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (favoritesOnly && !savedFavorites.includes(f.id)) return false;
      if (q && !f.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, search, favoritesOnly, savedFavorites]);

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)]">
            Design &amp; Sample Library
          </h1>
          <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
            Connect your own Google Account to browse and manage the 10{' '}
            <code className="font-mono text-[var(--cc-magenta)]">COLOUR CAT MANAGER</code> folders in your Google Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!session.isSignedIn ? (
            <button
              type="button"
              disabled={authBusy || loading}
              onClick={handleConnect}
              className="inline-flex items-center gap-2 rounded-xl border border-[#747775] bg-white px-4 py-2 text-xs font-semibold text-[#1F1F1F] shadow-xs hover:bg-slate-50 disabled:opacity-60 min-h-[40px]"
            >
              <GoogleLogoSvg />
              {authBusy ? 'Connecting...' : 'Connect Google Drive'}
            </button>
          ) : (
            <>
              {session.hasToken ? (
                <button
                  type="button"
                  onClick={handleSyncFolders}
                  disabled={loading || authBusy}
                  className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap min-h-[40px] disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  {session.folders ? 'Sync Folders' : 'Initialize 10 Folders'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleReconnect(false)}
                  disabled={authBusy || loading}
                  className="inline-flex items-center gap-1.5 rounded-xl cc-grad-amber px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap min-h-[40px] disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${authBusy ? 'animate-spin' : ''}`} />
                  {authBusy ? 'Reconnecting...' : 'Reconnect'}
                </button>
              )}

              {session.hasToken && (
                <button
                  type="button"
                  onClick={() => handleReconnect(false)}
                  disabled={authBusy || loading}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-magenta)] whitespace-nowrap min-h-[40px] disabled:opacity-60"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reconnect
                </button>
              )}

              <button
                type="button"
                onClick={handleChangeAccount}
                disabled={authBusy || loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap min-h-[40px] disabled:opacity-60"
              >
                <Users className="w-3.5 h-3.5" />
                Change Google Account
              </button>

              <button
                type="button"
                onClick={handleDisconnect}
                disabled={authBusy || loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:border-[var(--cc-danger)] hover:text-[var(--cc-danger)] whitespace-nowrap min-h-[40px] disabled:opacity-60"
                title="Disconnects your account in this app only. Files in Google Drive are never deleted."
              >
                <LogOut className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenDriveSettings}
            className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap min-h-[40px]"
          >
            Drive Settings
          </button>
        </div>
      </div>

      {/* Connected Account Status Bar */}
      <div className="mb-4 cc-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[var(--cc-text-2)]">
          <UserCheck className="w-4 h-4 text-[var(--cc-magenta)] shrink-0" />
          <span className="font-semibold text-[var(--cc-text)]">Google Account:</span>
          {session.isSignedIn ? (
            <span>
              <span className="font-semibold text-[var(--cc-text)]">
                {session.email || session.displayName || 'Connected Account'}
              </span>
              {session.hasToken ? (
                <span className="ml-2 text-[var(--cc-success)] font-medium">· Active session</span>
              ) : (
                <span className="ml-2 text-[var(--cc-warning)] font-medium">
                  · Reconnect required to access Drive
                </span>
              )}
              {session.folders?.syncedAt && (
                <span className="text-[var(--cc-text-muted)]">
                  {' '}
                  · Synced {session.folders.syncedAt.slice(0, 10)}
                </span>
              )}
            </span>
          ) : (
            <span>Not connected — sign in with your own Google Account</span>
          )}
        </div>
        <div className="text-[var(--cc-text-muted)] font-mono">
          Root: COLOUR CAT MANAGER · 10 Categories
        </div>
      </div>

      {syncError && (
        <div className="mb-4 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{syncError.message}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {syncError.code === 'insufficient_permissions' && (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => handleReconnect(true)}
                className="rounded-xl bg-[var(--cc-danger)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Reconnect &amp; Grant Permissions
              </button>
            )}
            {(syncError.code === 'token_expired' || syncError.code === 'access_revoked') && (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => handleReconnect(false)}
                className="rounded-xl bg-[var(--cc-danger)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Reconnect Account
              </button>
            )}
            {(syncError.code === 'popup_closed' ||
              syncError.code === 'popup_blocked' ||
              syncError.code === 'network_error') && (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => (session.isSignedIn ? handleReconnect(false) : handleConnect())}
                className="rounded-xl bg-[var(--cc-danger)] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Retry
              </button>
            )}
            {session.isSignedIn && (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleChangeAccount}
                className="rounded-xl border border-[var(--cc-danger)]/50 bg-[var(--cc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)]"
              >
                Change Account
              </button>
            )}
          </div>
        </div>
      )}

      {okMsg && (
        <div className="mb-4 rounded-xl border border-[var(--cc-success)]/40 bg-[var(--cc-success)]/10 px-4 py-3 text-sm text-[var(--cc-success)]">
          {okMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Exact 10 Categories Sidebar (horizontal compact strip on mobile/tablet, vertical sidebar on lg+) */}
        <aside className="cc-card p-3 space-y-2 lg:space-y-1 h-fit min-w-0">
          <div className="px-2 py-1 text-xs font-bold text-[var(--cc-text-muted)]">
            Categories (10 Folders)
          </div>
          <div className="flex lg:flex-col gap-1.5 lg:gap-1 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
            {EXACT_DESIGN_CATEGORIES.map((cat) => {
              const isSynced = Boolean(session.hasToken && session.folders?.categories?.[cat]);
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`shrink-0 lg:shrink lg:w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors min-h-[40px] lg:min-h-[38px] whitespace-nowrap lg:whitespace-normal ${
                    active
                      ? 'cc-grad-purple text-white shadow-sm'
                      : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]'
                  }`}
                >
                  <span className="lg:truncate">{cat}</span>
                  <span className="text-[10px] opacity-80 shrink-0">
                    {isSynced ? 'Ready' : 'Drive'}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="lg:col-span-3 space-y-4 min-w-0">
          {/* Toolbar */}
          <div className="cc-card p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:w-auto sm:min-w-[200px]">
              <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search in ${activeCategory}...`}
                className="cc-input w-full pl-9 pr-3 py-1.5 text-xs min-h-[40px] sm:min-h-[38px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFavoritesOnly((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold min-h-[36px] ${
                  favoritesOnly
                    ? 'border-[var(--cc-amber)] bg-[var(--cc-amber)]/15 text-[var(--cc-amber)]'
                    : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)]'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                Favorites
              </button>

              <div className="flex rounded-xl bg-[var(--cc-surface-2)] p-0.5 border border-[var(--cc-border)]">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`rounded-lg p-1.5 ${
                    viewMode === 'grid'
                      ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs'
                      : 'text-[var(--cc-text-muted)]'
                  }`}
                  title="Grid View"
                >
                  <Grid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`rounded-lg p-1.5 ${
                    viewMode === 'list'
                      ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs'
                      : 'text-[var(--cc-text-muted)]'
                  }`}
                  title="List View"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>

              {session.hasToken && session.folders?.categories?.[activeCategory] && (
                <label className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:opacity-95 min-h-[36px]">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Uploading...' : 'Upload to Folder'}
                  <input
                    type="file"
                    multiple
                    disabled={uploading}
                    onChange={handleUploadFiles}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Curated Swatch Reference inside Colour Combination */}
          {activeCategory === 'Colour Combination' && (
            <div className="cc-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--cc-text)]">
                <Palette className="w-4 h-4 text-[var(--cc-magenta)]" />
                Curated Colour Combination Swatch Reference
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {COLOUR_COMBINATION_PRESETS.map((preset) => (
                  <div
                    key={preset.name}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-bold text-[var(--cc-text)]">{preset.name}</span>
                      <span className="text-[var(--cc-text-muted)]">{preset.interiorExterior}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {preset.swatches.map((sw) => (
                        <div key={sw.label} className="space-y-1">
                          <div
                            className="h-9 rounded-lg border border-[var(--cc-border)]"
                            style={{backgroundColor: sw.hex}}
                          />
                          <div className="text-[10px] font-medium text-[var(--cc-text-2)] truncate">
                            {sw.label}
                          </div>
                          <div className="text-[10px] font-mono text-[var(--cc-text-muted)]">
                            {sw.hex}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Files View */}
          {!session.isSignedIn ? (
            <div className="cc-card p-8 text-center space-y-3">
              <FolderKanban className="w-8 h-8 text-[var(--cc-magenta)] mx-auto" />
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Connect Your Google Account to Browse &ldquo;{activeCategory}&rdquo;
              </h2>
              <p className="text-xs text-[var(--cc-text-2)] max-w-md mx-auto leading-relaxed">
                Each user connects their own Google Account independently. COLOUR CAT will locate
                or create <code className="font-mono text-[var(--cc-magenta)]">COLOUR CAT MANAGER</code> and its 10 design
                subfolders in your personal Drive. Disconnecting never deletes files from Google Drive.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={handleConnect}
                className="inline-flex items-center gap-2 rounded-xl border border-[#747775] bg-white px-4 py-2.5 text-xs font-semibold text-[#1F1F1F] shadow-xs hover:bg-slate-50 disabled:opacity-60"
              >
                <GoogleLogoSvg />
                {authBusy ? 'Connecting...' : 'Connect Google Drive'}
              </button>
            </div>
          ) : !session.hasToken ? (
            <div className="rounded-2xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 p-8 text-center space-y-3">
              <FolderKanban className="w-8 h-8 text-[var(--cc-warning)] mx-auto" />
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Reconnect {session.email || 'Your Google Account'}
              </h2>
              <p className="text-xs text-[var(--cc-text-2)] max-w-md mx-auto leading-relaxed">
                For security, Google Drive authorization tokens stay in memory only and must be
                refreshed after a page reload or expiry. Reconnect to access your{' '}
                <code className="font-mono">COLOUR CAT MANAGER</code> folders.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleReconnect(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl cc-grad-amber px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${authBusy ? 'animate-spin' : ''}`} />
                  {authBusy ? 'Reconnecting...' : 'Reconnect Google Drive'}
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleChangeAccount}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)]"
                >
                  <Users className="w-3.5 h-3.5" />
                  Change Google Account
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-danger)]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              </div>
            </div>
          ) : !session.folders?.categories?.[activeCategory] ? (
            <div className="cc-card p-8 text-center space-y-3">
              <FolderKanban className="w-8 h-8 text-[var(--cc-magenta)] mx-auto" />
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Initialize COLOUR CAT MANAGER Folders
              </h2>
              <p className="text-xs text-[var(--cc-text-2)] max-w-md mx-auto">
                Click below to locate or create the 10 category folders inside{' '}
                <strong>{session.email || 'your Google Account'}</strong>&apos;s Drive.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleSyncFolders}
                className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-4 py-2 text-xs font-semibold text-white"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Initialize 10 Folders
              </button>
            </div>
          ) : loading ? (
            <div className="cc-card p-10 text-center text-xs text-[var(--cc-text-muted)]">
              Loading files from Google Drive...
            </div>
          ) : filteredFiles.length === 0 ? (
            <div className="cc-card p-10 text-center text-xs text-[var(--cc-text-muted)]">
              No files inside &ldquo;{activeCategory}&rdquo; yet. Upload images, PDFs, or templates above.
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredFiles.map((f) => {
                const isFav = savedFavorites.includes(f.id);
                return (
                  <div key={f.id} className="cc-card overflow-hidden flex flex-col">
                    <div className="h-36 bg-[var(--cc-surface-2)] flex items-center justify-center relative">
                      {f.thumbnailLink ? (
                        <img
                          src={f.thumbnailLink}
                          alt={f.name}
                          className="h-full w-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="text-xs font-mono text-[var(--cc-text-muted)] px-3 text-center truncate">
                          {f.mimeType.split('/').pop()}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleFavorite(f.id)}
                        className="absolute top-2 right-2 rounded-lg bg-[var(--cc-surface)]/90 p-1.5 text-[var(--cc-text-2)] hover:text-[var(--cc-amber)]"
                        title="Toggle Favorite"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            isFav ? 'fill-[#FF941F] text-[#FF941F]' : ''
                          }`}
                        />
                      </button>
                    </div>
                    <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">
                          {f.name}
                        </div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
                          {f.modifiedTime ? f.modifiedTime.slice(0, 10) : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handlePreviewFile(f)}
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:px-2 sm:py-1 text-[11px] font-semibold text-[var(--cc-text)] min-h-[36px] sm:min-h-0"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadFile(f)}
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:px-2 sm:py-1 text-[11px] font-semibold text-[var(--cc-text)] min-h-[36px] sm:min-h-0"
                        >
                          Download
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingMutation({kind: 'rename', file: f, newName: f.name})
                          }
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2 sm:p-1 text-[var(--cc-text-2)] min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                          title="Rename"
                        >
                          <Edit3 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingMutation({
                              kind: 'move',
                              file: f,
                              targetCategory: activeCategory,
                            })
                          }
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2 sm:p-1 text-[var(--cc-text-2)] min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                          title="Move Category"
                        >
                          <MoveRight className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingMutation({kind: 'trash', file: f})}
                          className="rounded-lg border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 p-2 sm:p-1 text-[var(--cc-danger)] min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                          title="Move to Trash"
                        >
                          <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-[var(--cc-border-subtle)] cc-card overflow-hidden">
              {filteredFiles.map((f) => (
                <div
                  key={f.id}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-bold text-[var(--cc-text)] break-words">{f.name}</span>
                    {f.modifiedTime && (
                      <span className="ml-2 text-[var(--cc-text-muted)] tabular-nums">
                        · {f.modifiedTime.slice(0, 10)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePreviewFile(f)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 font-semibold text-[var(--cc-text)] min-h-[38px] sm:min-h-0"
                    >
                      <Eye className="w-3 h-3" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadFile(f)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 font-semibold text-[var(--cc-text)] min-h-[38px] sm:min-h-0"
                    >
                      <Download className="w-3 h-3" /> Download
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingMutation({kind: 'rename', file: f, newName: f.name})
                      }
                      className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:px-2 sm:py-1 text-[var(--cc-text)] min-h-[38px] sm:min-h-0"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingMutation({
                          kind: 'move',
                          file: f,
                          targetCategory: activeCategory,
                        })
                      }
                      className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:px-2 sm:py-1 text-[var(--cc-text)] min-h-[38px] sm:min-h-0"
                    >
                      Move
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingMutation({kind: 'trash', file: f})}
                      className="rounded-lg border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-2.5 py-1.5 sm:px-2 sm:py-1 text-[var(--cc-danger)] min-h-[38px] sm:min-h-0"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Mandatory Confirmation Modal before ANY Drive Mutation */}
      {pendingMutation && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md cc-card p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-bold text-[var(--cc-text)]">
              {pendingMutation.kind === 'trash'
                ? 'Confirm Move to Google Drive Trash'
                : pendingMutation.kind === 'rename'
                  ? 'Confirm Rename on Google Drive'
                  : 'Confirm Move Across Drive Folders'}
            </h3>
            <p className="text-xs text-[var(--cc-text-2)]">
              File: <strong>{pendingMutation.file.name}</strong>
            </p>
            {pendingMutation.kind === 'rename' && (
              <input
                type="text"
                value={pendingMutation.newName}
                onChange={(e) =>
                  setPendingMutation({...pendingMutation, newName: e.target.value})
                }
                className="cc-input w-full px-3 py-2 text-sm"
              />
            )}
            {pendingMutation.kind === 'move' && (
              <select
                value={pendingMutation.targetCategory}
                onChange={(e) =>
                  setPendingMutation({
                    ...pendingMutation,
                    targetCategory: e.target.value as DesignCategoryName,
                  })
                }
                className="cc-input w-full px-3 py-2 text-sm"
              >
                {EXACT_DESIGN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingMutation(null)}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingMutation}
                onClick={handleExecuteMutation}
                className={`rounded-xl px-4 py-1.5 text-xs font-semibold text-white ${
                  pendingMutation.kind === 'trash' ? 'bg-[var(--cc-danger)]' : 'cc-grad-purple'
                }`}
              >
                {executingMutation ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            URL.revokeObjectURL(previewItem.blobUrl);
            setPreviewItem(null);
          }}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] flex flex-col cc-card overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--cc-border)]">
              <div className="text-sm font-bold text-[var(--cc-text)] truncate">
                {previewItem.file.name}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadFile(previewItem.file)}
                  className="inline-flex items-center gap-1.5 rounded-lg cc-grad-blue px-3 py-1.5 text-xs font-semibold text-white min-h-[36px]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download / Open</span>
                </button>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => {
                    URL.revokeObjectURL(previewItem.blobUrl);
                    setPreviewItem(null);
                  }}
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[var(--cc-bg-2)] p-4 flex items-center justify-center">
              {previewItem.file.mimeType.startsWith('image/') ? (
                <img
                  src={previewItem.blobUrl}
                  alt={previewItem.file.name}
                  className="max-h-[75vh] w-auto object-contain rounded"
                />
              ) : (
                <iframe
                  title={previewItem.file.name}
                  src={previewItem.blobUrl}
                  className="w-full h-[75vh] rounded border border-[var(--cc-border)] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
