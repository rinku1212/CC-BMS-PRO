import React, {useMemo} from 'react';
import {
  ArrowRight,
  CalendarClock,
  Camera,
  FileSignature,
  FileText,
  HardHat,
  Layers,
  Plus,
} from 'lucide-react';
import {getDhakaDateStr} from '../lib/dhakaTime';
import type {AppModuleId} from '../lib/moduleTheme';
import type {
  AgreementCategory,
  AgreementSummary,
  FollowupRecord,
  QuotationSummary,
  SiteVisitRecord,
} from '../types';

interface ActivitiesHubViewProps {
  siteVisits: SiteVisitRecord[];
  followups: FollowupRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  onNavigate: (view: AppModuleId) => void;
  onNewQuotation: () => void;
  onNewAgreement: (category: AgreementCategory) => void;
  onEditQuotation: (id: string) => void;
  onEditAgreement: (id: string) => void;
}

export const ActivitiesHubView: React.FC<ActivitiesHubViewProps> = ({
  siteVisits,
  followups,
  quotations,
  agreements,
  onNavigate,
  onNewQuotation,
  onNewAgreement,
  onEditQuotation,
  onEditAgreement,
}) => {
  const todayIso = useMemo(() => getDhakaDateStr(), []);
  const pendingFollowups = useMemo(
    () => followups.filter((f) => f.status === 'Pending'),
    [followups],
  );
  const dueCount = useMemo(
    () => pendingFollowups.filter((f) => !f.due_date || f.due_date <= todayIso).length,
    [pendingFollowups, todayIso],
  );

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-12 pt-5 md:pt-7 space-y-5 cc-fade-in">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)] flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cc-cyan)]/15 text-[var(--cc-cyan)]">
            <Layers className="w-5 h-5" />
          </span>
          Operations &amp; Activities Hub
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--cc-text-2)]">
          Quickly launch or jump into site visits, follow-up reminders, quotations, and contracts.
        </p>
      </div>

      {/* 4 Primary Activity Channels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="cc-card p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cc-purple)]/15 text-[var(--cc-purple)]">
                <Camera className="w-4 h-4" />
              </span>
              <span className="font-mono text-lg font-bold text-[var(--cc-text)] tabular-nums">
                {siteVisits.length}
              </span>
            </div>
            <h2 className="mt-3 text-sm font-bold text-[var(--cc-text)]">Site Visits</h2>
            <p className="mt-0.5 text-xs text-[var(--cc-text-muted)]">
              Field inspections, measurements &amp; site logs
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('visits')}
            className="inline-flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-purple)] min-h-[40px]"
          >
            <span>Open Site Visits</span>
            <ArrowRight className="w-4 h-4 text-[var(--cc-purple)]" />
          </button>
        </div>

        <div className="cc-card p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cc-amber)]/15 text-[var(--cc-amber)]">
                <CalendarClock className="w-4 h-4" />
              </span>
              <span className="font-mono text-lg font-bold text-[var(--cc-amber)] tabular-nums">
                {dueCount} due
              </span>
            </div>
            <h2 className="mt-3 text-sm font-bold text-[var(--cc-text)]">Follow-ups</h2>
            <p className="mt-0.5 text-xs text-[var(--cc-text-muted)]">
              {pendingFollowups.length} total pending reminders
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('followups')}
            className="inline-flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-amber)] min-h-[40px]"
          >
            <span>Open Follow-up Queue</span>
            <ArrowRight className="w-4 h-4 text-[var(--cc-amber)]" />
          </button>
        </div>

        <div className="cc-card p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cc-blue)]/15 text-[var(--cc-blue)]">
                <FileText className="w-4 h-4" />
              </span>
              <span className="font-mono text-lg font-bold text-[var(--cc-text)] tabular-nums">
                {quotations.length}
              </span>
            </div>
            <h2 className="mt-3 text-sm font-bold text-[var(--cc-text)]">Quotations</h2>
            <p className="mt-0.5 text-xs text-[var(--cc-text-muted)]">
              Bilingual checklist &amp; BOQ quotes
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onNewQuotation}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl cc-grad-blue px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
            >
              List
            </button>
          </div>
        </div>

        <div className="cc-card p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cc-magenta)]/15 text-[var(--cc-magenta)]">
                <FileSignature className="w-4 h-4" />
              </span>
              <span className="font-mono text-lg font-bold text-[var(--cc-text)] tabular-nums">
                {agreements.length}
              </span>
            </div>
            <h2 className="mt-3 text-sm font-bold text-[var(--cc-text)]">Agreements</h2>
            <p className="mt-0.5 text-xs text-[var(--cc-text-muted)]">
              Customer &amp; painter legal contracts
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNewAgreement('customer')}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl cc-grad-purple px-3 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5" />
              Client
            </button>
            <button
              type="button"
              onClick={() => onNewAgreement('painter')}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
            >
              <HardHat className="w-3.5 h-3.5 text-[var(--cc-amber)]" />
              Painter
            </button>
          </div>
        </div>
      </div>

      {/* Recent Live Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="cc-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--cc-text)]">Pending Follow-ups</h3>
            <button
              type="button"
              onClick={() => onNavigate('followups')}
              className="text-xs font-semibold text-[var(--cc-amber)] hover:underline shrink-0"
            >
              View All
            </button>
          </div>
          {pendingFollowups.length === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)]">All follow-ups completed.</p>
          ) : (
            <div className="divide-y divide-[var(--cc-border-subtle)]">
              {pendingFollowups.slice(0, 6).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onNavigate('followups')}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-surface-2)] rounded-lg px-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                      {f.title}
                    </div>
                    <div className="text-[11px] text-[var(--cc-text-muted)] truncate">
                      {f.customer_name || 'General'}
                      {f.next_action ? ` · ${f.next_action}` : ''}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)] shrink-0">
                    {f.due_date || 'No date'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="cc-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--cc-text)]">Latest Quotations &amp; Contracts</h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-[var(--cc-blue)] hover:underline shrink-0"
            >
              Open History
            </button>
          </div>
          {quotations.length === 0 && agreements.length === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)]">No saved quotations or agreements yet.</p>
          ) : (
            <div className="divide-y divide-[var(--cc-border-subtle)]">
              {quotations.slice(0, 3).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onEditQuotation(q.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-surface-2)] rounded-lg px-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                      {q.client_name || 'Client'}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--cc-text-muted)] truncate">
                      Quotation · {q.quotation_no} · {q.status}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)] shrink-0">
                    {q.quote_date}
                  </span>
                </button>
              ))}
              {agreements.slice(0, 3).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onEditAgreement(a.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-surface-2)] rounded-lg px-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                      {a.agreement_category === 'painter'
                        ? a.painter_name || a.client_name
                        : a.client_name}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--cc-text-muted)] truncate">
                      {a.agreement_category === 'painter' ? 'Painter Agr.' : 'Customer Agr.'} ·{' '}
                      {a.ref_number}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)] shrink-0">
                    {a.agreement_date}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
