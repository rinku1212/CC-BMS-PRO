import React, {useEffect, useRef, useState} from 'react';
import {
  Briefcase,
  FileSignature,
  FileText,
  FolderArchive,
  HardHat,
  Loader2,
  Search,
  Users,
  X,
} from 'lucide-react';
import {api} from '../lib/api';
import type {GlobalSearchResponse, GlobalSearchResultItem} from '../types';

export type GlobalSearchGroupKey =
  | 'customers'
  | 'projects'
  | 'quotations'
  | 'agreements'
  | 'documents'
  | 'workers';

interface Props {
  open: boolean;
  onClose: () => void;
  onSelectResult: (group: GlobalSearchGroupKey, item: GlobalSearchResultItem) => void;
}

const GROUP_META: Array<{
  key: GlobalSearchGroupKey;
  label: string;
  Icon: React.ComponentType<{className?: string}>;
}> = [
  {key: 'customers', label: 'Customers', Icon: Users},
  {key: 'projects', label: 'Projects', Icon: Briefcase},
  {key: 'quotations', label: 'Quotations', Icon: FileText},
  {key: 'agreements', label: 'Agreements', Icon: FileSignature},
  {key: 'documents', label: 'Documents', Icon: FolderArchive},
  {key: 'workers', label: 'Worker Contact Book', Icon: HardHat},
];

export const GlobalSearchModal: React.FC<Props> = ({open, onClose, onSelectResult}) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<GlobalSearchResponse | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setData(null);
      setError('');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const res = await api.globalSearch(trimmed);
        if (!cancelled) {
          setData(res);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to search workspace records.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 pt-12 sm:pt-20"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Workspace Search"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-2xl overflow-hidden flex flex-col max-h-[80dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Bar */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--cc-border)]">
          <Search className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customers, projects, quotations, agreements, documents, or workers..."
            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--cc-text)] placeholder:text-[var(--cc-text-muted)] focus:outline-none min-h-[38px]"
          />
          {loading && <Loader2 className="w-4 h-4 text-[var(--cc-blue)] animate-spin shrink-0" />}
          {query && !loading && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-xs font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] px-2 py-1"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
          {error && (
            <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3.5 py-2.5 text-xs text-[var(--cc-danger)]">
              {error}
            </div>
          )}

          {!query.trim() && (
            <div className="py-8 text-center space-y-1.5">
              <div className="text-sm font-semibold text-[var(--cc-text)]">
                Search across CC BMS PRO
              </div>
              <p className="text-xs text-[var(--cc-text-muted)] max-w-md mx-auto">
                Type a client name, phone number, reference code, project title, document name, or worker trade.
              </p>
            </div>
          )}

          {query.trim() && !loading && data && data.total === 0 && !error && (
            <div className="py-8 text-center space-y-1">
              <div className="text-sm font-semibold text-[var(--cc-text)]">No matching records</div>
              <p className="text-xs text-[var(--cc-text-muted)]">
                No records found matching &ldquo;{data.query}&rdquo;.
              </p>
            </div>
          )}

          {data && data.total > 0 && (
            <div className="space-y-4">
              {GROUP_META.map(({key, label, Icon}) => {
                const items = data.results[key] || [];
                if (items.length === 0) return null;
                return (
                  <section key={key} className="space-y-1.5">
                    <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--cc-text-muted)]">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{items.length}</span>
                    </div>
                    <div className="divide-y divide-[var(--cc-border)]/70 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/40 overflow-hidden">
                      {items.map((item) => (
                        <button
                          key={`${key}-${item.id}`}
                          type="button"
                          onClick={() => {
                            onSelectResult(key, item);
                            onClose();
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--cc-surface-2)] transition-colors flex items-center justify-between gap-3 min-h-[46px]"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-[var(--cc-text-muted)] truncate">
                              {item.subtitle}
                            </div>
                          </div>
                          {item.meta && (
                            <span className="text-[11px] text-[var(--cc-text-2)] whitespace-nowrap shrink-0 tabular-nums">
                              {item.meta}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="px-4 py-2.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-2)]/50 flex items-center justify-between text-[11px] text-[var(--cc-text-muted)]">
          <span>
            {data ? `${data.total} result${data.total === 1 ? '' : 's'}` : 'Ready to search'}
          </span>
          <span>Esc to close · Ctrl+K to open</span>
        </div>
      </div>
    </div>
  );
};
