import React, {useState} from 'react';
import {Eye, EyeOff, Globe, KeyRound, Lock, Mail, ShieldCheck, UserPlus} from 'lucide-react';
import {
  getApiBaseUrl,
  isNativeCapacitor,
  isNativeMissingServerUrl,
  setConfiguredServerUrl,
} from '../lib/apiBase';
import {
  bootstrapInitialAdmin,
  initializeAuthSession,
  loginWithGoogle,
  loginWithPassword,
  resetCacheAndRecheckAuth,
  useAuth,
} from '../lib/auth';

export const AuthGate: React.FC<{children: React.ReactNode}> = ({children}) => {
  const auth = useAuth();
  const isNative = isNativeCapacitor();

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [showBootstrapKey, setShowBootstrapKey] = useState(false);
  const [showBootstrapKeyValue, setShowBootstrapKeyValue] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [showServerConfig, setShowServerConfig] = useState(() => isNativeMissingServerUrl());
  const [serverStatusMsg, setServerStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (auth.loading && !import.meta.env.DEV) {
    return (
      <div className="min-h-[100dvh] bg-[var(--cc-bg)] text-[var(--cc-text)] flex items-center justify-center p-4 sm:p-6">
        <div className="cc-card p-6 text-center space-y-2 max-w-sm w-full">
          <div className="font-display text-base font-bold tracking-tight">CC BMS PRO</div>
          <p className="text-xs text-[var(--cc-text-muted)]">Verifying workspace session...</p>
        </div>
      </div>
    );
  }

  if (import.meta.env.DEV || auth.authDisabled || (auth.authenticated && auth.user)) {
    return <>{children}</>;
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (auth.bootstrapRequired) {
        await bootstrapInitialAdmin({
          email,
          displayName,
          password,
          bootstrapSecret: showBootstrapKey ? bootstrapSecret : undefined,
        });
      } else {
        await loginWithPassword(email, password);
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleAction() {
    setError('');
    setBusy(true);
    try {
      if (auth.bootstrapRequired) {
        await bootstrapInitialAdmin({
          useGoogle: true,
          bootstrapSecret: showBootstrapKey ? bootstrapSecret : undefined,
        });
      } else {
        await loginWithGoogle();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveServerUrl(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setServerStatusMsg('');
    setBusy(true);
    try {
      const normalized = setConfiguredServerUrl(serverUrlInput);
      const healthRes = await fetch(`${normalized}/api/health`);
      if (!healthRes.ok) {
        throw new Error(`Server responded with status ${healthRes.status}`);
      }
      setServerUrlInput(normalized);
      setServerStatusMsg(`Connected to ${normalized}`);
      setShowServerConfig(false);
      await initializeAuthSession();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Unable to reach server: ${err.message}`
          : 'Unable to connect to the specified server URL.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--cc-bg)] text-[var(--cc-text)] flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-md cc-card p-5 sm:p-7 space-y-5 shadow-2xl">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/colourcat_logo1_f1175d71.png"
            alt="COLOUR CAT"
            className="h-10 w-10 rounded-xl bg-white p-1 object-contain border border-[var(--cc-border)]"
          />
          <div>
            <div className="font-display text-base font-bold text-[var(--cc-text)]">
              CC BMS PRO
            </div>
            <div className="text-xs text-[var(--cc-text-muted)]">
              {auth.bootstrapRequired
                ? 'Add First Administrator Account'
                : 'Sign in to access your COLOUR CAT workspace'}
            </div>
          </div>
        </div>

        {auth.statusError && (
          <div className="rounded-xl border border-[var(--cc-amber)]/40 bg-[var(--cc-amber)]/10 px-3.5 py-2.5 text-xs text-[var(--cc-text)] space-y-2">
            <div className="break-words">{auth.statusError}</div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError('');
                  void initializeAuthSession();
                }}
                className="font-semibold text-[var(--cc-blue)] hover:underline"
              >
                Retry Connection
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError('');
                  void resetCacheAndRecheckAuth();
                }}
                className="font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:underline"
              >
                Clear Cache &amp; Retry
              </button>
            </div>
          </div>
        )}

        {auth.bootstrapRequired && (
          <div className="rounded-xl border border-[var(--cc-blue)]/30 bg-[var(--cc-blue)]/10 px-3.5 py-2.5 text-xs text-[var(--cc-text-2)] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--cc-blue)] shrink-0 mt-0.5" />
            <div>
              No administrator account exists yet. Create your new Administrator account below to
              access and secure the workspace.
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3.5 py-2.5 text-xs text-[var(--cc-danger)]">
            {error}
          </div>
        )}

        <form onSubmit={handlePasswordSubmit} className="space-y-3">
          {auth.bootstrapRequired && (
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Administrator Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Workspace Admin"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[42px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={auth.bootstrapRequired ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  auth.bootstrapRequired
                    ? 'Min 10 chars (uppercase, lowercase & number/symbol)'
                    : 'Enter your password'
                }
                className="cc-input w-full pl-9 pr-11 py-2 text-sm min-h-[42px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                title={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] min-h-[34px] min-w-[34px]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {auth.bootstrapRequired && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowBootstrapKey((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
              >
                <KeyRound className="w-3 h-3" />
                {showBootstrapKey ? 'Hide optional setup key' : 'Server requires a setup key?'}
              </button>
              {showBootstrapKey && (
                <div className="relative mt-1.5">
                  <input
                    type={showBootstrapKeyValue ? 'text' : 'password'}
                    value={bootstrapSecret}
                    onChange={(e) => setBootstrapSecret(e.target.value)}
                    placeholder="Optional server bootstrap secret"
                    className="cc-input w-full pl-3 pr-10 py-2 text-xs min-h-[38px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBootstrapKeyValue((v) => !v)}
                    aria-label={showBootstrapKeyValue ? 'Hide setup key' : 'Show setup key'}
                    aria-pressed={showBootstrapKeyValue}
                    className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center rounded-lg p-1 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] min-h-[32px] min-w-[32px]"
                  >
                    {showBootstrapKeyValue ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full cc-grad-blue inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 min-h-[44px]"
          >
            {auth.bootstrapRequired ? (
              <>
                <UserPlus className="w-4 h-4" />
                {busy ? 'Creating Account...' : 'Add Admin Account & Sign In'}
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                {busy ? 'Signing in...' : 'Sign In'}
              </>
            )}
          </button>
        </form>

        {auth.firebaseProjectId && (
          <div className="space-y-3 pt-1">
            <div className="relative flex items-center justify-center">
              <span className="h-px w-full bg-[var(--cc-border)]" />
              <span className="px-2.5 bg-[var(--cc-surface)] text-[11px] text-[var(--cc-text-muted)] shrink-0">
                or
              </span>
              <span className="h-px w-full bg-[var(--cc-border)]" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleAction}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-[#747775]/40 bg-white px-4 py-2.5 text-xs font-semibold text-[#1F1F1F] shadow-2xs hover:bg-slate-50 disabled:opacity-60 min-h-[44px]"
            >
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
              <span>
                {auth.bootstrapRequired
                  ? 'Add Admin with Google Account'
                  : 'Sign In with Google'}
              </span>
            </button>
          </div>
        )}

        {!auth.bootstrapRequired && !auth.statusError && (
          <div className="text-center pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('');
                void initializeAuthSession();
              }}
              className="text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] underline-offset-2 hover:underline"
            >
              No account yet? Refresh setup status
            </button>
          </div>
        )}

        {isNative && (
          <div className="pt-2 border-t border-[var(--cc-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowServerConfig((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
              >
                <Globe className="w-3.5 h-3.5" />
                {showServerConfig ? 'Hide server connection' : 'Configure backend server URL'}
              </button>
              {getApiBaseUrl() && !showServerConfig && (
                <span className="text-[10px] font-mono text-[var(--cc-text-muted)] truncate max-w-[170px]">
                  {getApiBaseUrl()}
                </span>
              )}
            </div>

            {serverStatusMsg && (
              <div className="rounded-lg border border-[var(--cc-blue)]/30 bg-[var(--cc-blue)]/10 px-3 py-1.5 text-[11px] text-[var(--cc-text-2)]">
                {serverStatusMsg}
              </div>
            )}

            {showServerConfig && (
              <form onSubmit={handleSaveServerUrl} className="space-y-2">
                <label className="block text-[11px] font-semibold text-[var(--cc-text-2)]">
                  CC BMS PRO Server URL
                </label>
                <div className="flex flex-col min-[380px]:flex-row gap-2">
                  <input
                    type="url"
                    required
                    value={serverUrlInput}
                    onChange={(e) => setServerUrlInput(e.target.value)}
                    placeholder="https://your-bms-server.example.com"
                    className="cc-input flex-1 min-w-0 px-3 py-2 text-xs min-h-[42px]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-60 shrink-0 min-h-[42px]"
                  >
                    Connect
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
