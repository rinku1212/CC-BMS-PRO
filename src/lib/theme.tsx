import React, {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {Monitor, Moon, Sun} from 'lucide-react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'cc_bms_theme';

interface ThemeContextValue {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  resolvedTheme: 'dark',
  setMode: () => {},
});

function readStoredMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'system';
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyThemeToDom(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (resolved === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'dark' ? '#080B14' : '#F5F7FB');
  }
}

export const ThemeProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredMode());
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemPrefersDark());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: ResolvedTheme = useMemo(() => {
    if (mode === 'system') return systemDark ? 'dark' : 'light';
    return mode;
  }, [mode, systemDark]);

  useEffect(() => {
    applyThemeToDom(resolvedTheme);
  }, [resolvedTheme]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const value = useMemo(
    () => ({mode, resolvedTheme, setMode}),
    [mode, resolvedTheme, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export const ThemeSwitcher: React.FC<{
  variant?: 'compact' | 'cards';
}> = ({variant = 'compact'}) => {
  const {mode, resolvedTheme, setMode} = useTheme();

  const options: Array<{
    id: ThemeMode;
    label: string;
    shortLabel: string;
    desc: string;
    Icon: React.ComponentType<{className?: string}>;
  }> = [
    {
      id: 'light',
      label: 'Light',
      shortLabel: 'Light',
      desc: 'Crisp high-clarity workspace for bright daylight use',
      Icon: Sun,
    },
    {
      id: 'dark',
      label: 'Dark',
      shortLabel: 'Dark',
      desc: 'Vibrant Aurora Dark engineered for focused daily operations',
      Icon: Moon,
    },
    {
      id: 'system',
      label: 'System Default',
      shortLabel: 'Auto',
      desc: `Follows your device preference (currently ${resolvedTheme === 'dark' ? 'Dark' : 'Light'})`,
      Icon: Monitor,
    },
  ];

  if (variant === 'cards') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {options.map(({id, label, desc, Icon}) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              aria-pressed={active}
              className={`text-left rounded-xl border p-4 transition-all min-h-[84px] ${
                active
                  ? 'border-[var(--cc-blue)] bg-[var(--cc-blue)]/10 ring-1 ring-[var(--cc-blue)]/40'
                  : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] hover:border-[var(--cc-blue)]/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                      active
                        ? 'bg-[var(--cc-blue)] text-white'
                        : 'bg-[var(--cc-elevated)] text-[var(--cc-text-2)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="text-sm font-bold text-[var(--cc-text)]">{label}</span>
                </div>
                {active && (
                  <span className="text-[11px] font-semibold text-[var(--cc-blue)]">Active</span>
                )}
              </div>
              <p className="mt-2 text-xs text-[var(--cc-text-2)] leading-relaxed">{desc}</p>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme mode selector"
      className="inline-flex items-center rounded-lg border border-[var(--cc-border)] bg-[var(--cc-bg-2)] p-0.5 gap-0.5"
    >
      {options.map(({id, label, shortLabel, Icon}) => {
        const active = mode === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setMode(id)}
            title={label}
            aria-label={`Switch theme to ${label}`}
            aria-pressed={active}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-all min-h-[32px] ${
              active
                ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]'
            }`}
          >
            <Icon
              className={`w-3.5 h-3.5 ${
                active
                  ? id === 'light'
                    ? 'text-[var(--cc-amber)]'
                    : id === 'dark'
                      ? 'text-[var(--cc-cyan)]'
                      : 'text-[var(--cc-blue)]'
                  : ''
              }`}
            />
            <span className="hidden xl:inline">{shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
};
