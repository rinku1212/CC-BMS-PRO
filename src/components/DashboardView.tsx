import React, {useMemo, useState} from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  CalendarClock,
  Camera,
  Cloud,
  FileSignature,
  FileText,
  FolderArchive,
  FolderOpen,
  HardHat,
  Mail,
  MapPin,
  Palette,
  Phone,
  Plus,
  Settings,
  Stethoscope,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {getDhakaDateStr} from '../lib/dhakaTime';
import type {
  AgreementCategory,
  AgreementSummary,
  CentralDocumentRecord,
  CustomerRecord,
  DocumentCustomizationSettings,
  DocumentStatus,
  FollowupRecord,
  ProjectRecord,
  QuotationSummary,
  SiteVisitRecord,
  WorkerCategoryRecord,
  WorkerRecord,
} from '../types';

export type DashboardRouteTarget =
  | 'dashboard'
  | 'customers'
  | 'projects'
  | 'workers'
  | 'visits'
  | 'quotation'
  | 'agreement'
  | 'followups'
  | 'documents'
  | 'knowledge'
  | 'doctor'
  | 'design'
  | 'history'
  | 'settings';

export interface HistoryFilterPreset {
  docType?: 'all' | 'quotation' | 'customer_agreement' | 'painter_agreement';
  status?: 'All' | DocumentStatus;
  month?: string; // YYYY-MM
}

interface DashboardViewProps {
  customers: CustomerRecord[];
  projects: ProjectRecord[];
  siteVisits: SiteVisitRecord[];
  followups: FollowupRecord[];
  documents: CentralDocumentRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  workers: WorkerRecord[];
  workerCategories: WorkerCategoryRecord[];
  docSettings?: DocumentCustomizationSettings;
  safeWebsiteUrl: string;
  safeFacebookUrl: string;
  onNavigate: (target: DashboardRouteTarget) => void;
  onOpenHistoryWithFilter: (preset: HistoryFilterPreset) => void;
  onOpenWorkersCategory: (categoryId: string) => void;
  onNewQuotation: () => void;
  onNewAgreement: (cat: AgreementCategory) => void;
  onEditQuotation: (id: string) => void;
  onEditAgreement: (id: string) => void;
  onQuickAddCustomer: () => void;
  onQuickAddWorker: () => void;
  onQuickAddVisit: () => void;
  onQuickAddFollowup: () => void;
  onOpenDriveSettings: () => void;
  driveSession?: {isSignedIn: boolean; email?: string};
}

function monthRangeBounds(ym: string): {from: string; to: string} {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return {from: '', to: ''};
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return {
    from: `${y}-${mm}-01`,
    to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

function formatMonthLabel(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return ym;
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function recentMonthKeys(currentYm: string, count = 6): string[] {
  const [yStr, mStr] = currentYm.split('-');
  const baseY = Number(yStr);
  const baseM = Number(mStr) - 1;
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(baseY, baseM - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export function DashboardView({
  customers,
  projects,
  siteVisits,
  followups,
  documents,
  quotations,
  agreements,
  workers,
  workerCategories,
  docSettings,
  safeFacebookUrl,
  onNavigate,
  onOpenHistoryWithFilter,
  onOpenWorkersCategory,
  onNewQuotation,
  onNewAgreement,
  onQuickAddCustomer,
  onQuickAddWorker,
  onQuickAddVisit,
  onOpenDriveSettings,
  driveSession = {isSignedIn: false},
}: DashboardViewProps) {
  const todayDhaka = getDhakaDateStr(); // YYYY-MM-DD in Asia/Dhaka
  const currentMonth = todayDhaka.slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [contactModalOpen, setContactModalOpen] = useState(false);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>(recentMonthKeys(currentMonth, 12));
    for (const q of quotations) {
      if (q.quote_date && /^\d{4}-\d{2}/.test(q.quote_date)) keys.add(q.quote_date.slice(0, 7));
    }
    for (const a of agreements) {
      if (a.agreement_date && /^\d{4}-\d{2}/.test(a.agreement_date)) {
        keys.add(a.agreement_date.slice(0, 7));
      }
    }
    return Array.from(keys).sort().reverse();
  }, [currentMonth, quotations, agreements]);

  const bounds = useMemo(() => monthRangeBounds(selectedMonth), [selectedMonth]);

  const monthlyStats = useMemo(() => {
    const monthQuotes = quotations.filter(
      (q) => q.quote_date && q.quote_date.slice(0, 7) === selectedMonth,
    );
    const monthAgreements = agreements.filter(
      (a) => a.agreement_date && a.agreement_date.slice(0, 7) === selectedMonth,
    );
    const monthDocs = documents.filter((d) => {
      const created = String(d.created_at || '').slice(0, 10);
      return bounds.from && bounds.to ? created >= bounds.from && created <= bounds.to : false;
    });
    const pendingQuotes = monthQuotes.filter(
      (q) => q.status === 'Draft' || q.status === 'Final',
    ).length;
    const approvedQuotes = monthQuotes.filter((q) => q.status === 'Approved').length;
    return {
      quotations: monthQuotes.length,
      agreements: monthAgreements.length,
      totalDocuments: monthQuotes.length + monthAgreements.length + monthDocs.length,
      uploadedDocs: monthDocs.length,
      pendingQuotes,
      approvedQuotes,
    };
  }, [quotations, agreements, documents, selectedMonth, bounds]);

  const trendSeries = useMemo(() => {
    const keys = recentMonthKeys(currentMonth, 6);
    return keys.map((ym) => ({
      ym,
      label: formatMonthLabel(ym).split(' ')[0],
      quotations: quotations.filter((q) => q.quote_date?.slice(0, 7) === ym).length,
      agreements: agreements.filter((a) => a.agreement_date?.slice(0, 7) === ym).length,
    }));
  }, [currentMonth, quotations, agreements]);

  const maxTrend = Math.max(
    1,
    ...trendSeries.map((pt) => Math.max(pt.quotations, pt.agreements)),
  );

  const activeProjectsCount = useMemo(
    () => projects.filter((p) => p.status === 'Active' || p.status === 'Lead').length,
    [projects],
  );
  const completedProjectsCount = useMemo(
    () => projects.filter((p) => p.status === 'Completed').length,
    [projects],
  );
  const pendingFollowupsCount = useMemo(
    () => followups.filter((f) => f.status === 'Pending').length,
    [followups],
  );
  const dueFollowupsCount = useMemo(
    () =>
      followups.filter((f) => f.status === 'Pending' && (!f.due_date || f.due_date <= todayDhaka))
        .length,
    [followups, todayDhaka],
  );
  const activeWorkersCount = useMemo(
    () => workers.filter((w) => !w.archived).length,
    [workers],
  );
  const painterCat = useMemo(
    () => workerCategories.find((c) => c.id === 'wcat_painter' || c.name.toLowerCase() === 'painter'),
    [workerCategories],
  );
  const engineerCat = useMemo(
    () =>
      workerCategories.find((c) => c.id === 'wcat_engineer' || c.name.toLowerCase() === 'engineer'),
    [workerCategories],
  );
  const gypsumCat = useMemo(
    () => workerCategories.find((c) => c.id === 'wcat_gypsum' || c.name.toLowerCase().includes('gypsum')),
    [workerCategories],
  );

  const countWorkersInCat = (catId?: string) => {
    if (!catId) return 0;
    return workers.filter(
      (w) => !w.archived && (w.primary_category_id === catId || (w.category_ids || []).includes(catId)),
    ).length;
  };

  const modules: Array<{
    id: DashboardRouteTarget;
    title: string;
    detail: string;
    Icon: React.ComponentType<{className?: string}>;
  }> = [
    {id: 'projects', title: 'Projects', detail: `${projects.length} total · ${activeProjectsCount} active`, Icon: Briefcase},
    {id: 'customers', title: 'Customer Database', detail: `${customers.length} records`, Icon: Users},
    {id: 'workers', title: 'Worker Book', detail: `${activeWorkersCount} contacts · ${workerCategories.length} trades`, Icon: HardHat},
    {id: 'visits', title: 'Site Visit & Inspection', detail: `${siteVisits.length} visits logged`, Icon: Camera},
    {id: 'history', title: 'Quotation Management', detail: `${quotations.length} quotations`, Icon: FileText},
    {id: 'history', title: 'Agreement Management', detail: `${agreements.length} agreements`, Icon: FileSignature},
    {id: 'documents', title: 'Document Management', detail: `${documents.length} stored files`, Icon: FolderArchive},
    {id: 'design', title: 'Design Library', detail: 'Colour & inspiration library', Icon: Palette},
    {id: 'settings', title: 'Settings', detail: 'Defaults, users & Drive', Icon: Settings},
  ];

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 space-y-6 cc-fade-in">
      {/* 1. Monthly Documents & Quotations */}
      <section className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[var(--cc-text)]">
              Monthly Documents &amp; Quotations
            </h1>
            <p className="text-xs text-[var(--cc-text-muted)] tabular-nums">
              {formatMonthLabel(selectedMonth)} · Asia/Dhaka date: {todayDhaka}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="cc-month-select" className="text-xs font-medium text-[var(--cc-text-2)]">
              Month
            </label>
            <select
              id="cc-month-select"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
            >
              {monthOptions.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Clickable Monthly Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => onOpenHistoryWithFilter({docType: 'quotation', status: 'All', month: selectedMonth})}
            className="text-left rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 transition-colors"
          >
            <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Monthly Quotations</div>
            <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {monthlyStats.quotations}
            </div>
          </button>
          <button
            type="button"
            onClick={() =>
              onOpenHistoryWithFilter({docType: 'customer_agreement', status: 'All', month: selectedMonth})
            }
            className="text-left rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 transition-colors"
          >
            <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Monthly Agreements</div>
            <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {monthlyStats.agreements}
            </div>
          </button>
          <button
            type="button"
            onClick={() => onOpenHistoryWithFilter({docType: 'all', status: 'All', month: selectedMonth})}
            className="text-left rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 transition-colors"
          >
            <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Total Documents</div>
            <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {monthlyStats.totalDocuments}
            </div>
          </button>
          <button
            type="button"
            onClick={() =>
              onOpenHistoryWithFilter({docType: 'quotation', status: 'Draft', month: selectedMonth})
            }
            className="text-left rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 transition-colors"
          >
            <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Pending Quotations</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#D97706] dark:text-[#FFB547] tabular-nums">
              {monthlyStats.pendingQuotes}
            </div>
          </button>
          <button
            type="button"
            onClick={() =>
              onOpenHistoryWithFilter({docType: 'quotation', status: 'Approved', month: selectedMonth})
            }
            className="text-left rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 transition-colors col-span-2 sm:col-span-1"
          >
            <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Approved Quotations</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#16A34A] dark:text-[#27C98A] tabular-nums">
              {monthlyStats.approvedQuotes}
            </div>
          </button>
        </div>

        {/* Compact 6-Month Activity Bar Graph */}
        <div className="pt-3 border-t border-[var(--cc-border)]/70">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px] text-[var(--cc-text-muted)]">
            <span className="font-semibold text-[var(--cc-text-2)]">6-Month Activity Trend</span>
            <div className="flex items-center gap-4">
              <span>Blue: Quotations</span>
              <span>Emerald: Agreements</span>
            </div>
          </div>
          <div className="grid grid-cols-6 gap-2 sm:gap-4 h-28 items-end">
            {trendSeries.map((pt) => {
              const qPct = Math.round((pt.quotations / maxTrend) * 100);
              const aPct = Math.round((pt.agreements / maxTrend) * 100);
              const isSelected = pt.ym === selectedMonth;
              return (
                <button
                  key={pt.ym}
                  type="button"
                  onClick={() => setSelectedMonth(pt.ym)}
                  className="flex flex-col items-center h-full justify-end gap-1.5 group focus:outline-none"
                  title={`${formatMonthLabel(pt.ym)}: ${pt.quotations} quotations, ${pt.agreements} agreements`}
                >
                  <div className="w-full max-w-[44px] flex-1 flex items-end justify-center gap-1">
                    <div
                      className="w-3 sm:w-4 rounded-t bg-[var(--cc-blue)] transition-all"
                      style={{height: `${pt.quotations > 0 ? Math.max(10, qPct) : 3}%`, opacity: pt.quotations > 0 ? 1 : 0.2}}
                    />
                    <div
                      className="w-3 sm:w-4 rounded-t bg-[#16A34A] dark:bg-[#27C98A] transition-all"
                      style={{height: `${pt.agreements > 0 ? Math.max(10, aPct) : 3}%`, opacity: pt.agreements > 0 ? 1 : 0.2}}
                    />
                  </div>
                  <span
                    className={`text-[10px] sm:text-[11px] tabular-nums ${
                      isSelected
                        ? 'font-bold text-[var(--cc-blue)]'
                        : 'text-[var(--cc-text-muted)] group-hover:text-[var(--cc-text)]'
                    }`}
                  >
                    {pt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. COLOUR CAT Business Command Center */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[var(--cc-text)]">
            COLOUR CAT Business Command Center
          </h2>
          <button
            type="button"
            onClick={onOpenDriveSettings}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>
              {driveSession.isSignedIn
                ? `Drive connected${driveSession.email ? ` · ${driveSession.email}` : ''}`
                : 'Google Drive not connected'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('customers')}
            className="text-left rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 hover:border-[var(--cc-blue)]/50 transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--cc-text-2)]">
              <span>Customer Summary</span>
              <Users className="w-4 h-4 text-[var(--cc-text-muted)]" />
            </div>
            <div className="font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {customers.length}
            </div>
            <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
              {pendingFollowupsCount} pending follow-ups · {dueFollowupsCount} due
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="text-left rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 hover:border-[var(--cc-blue)]/50 transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--cc-text-2)]">
              <span>Project Summary</span>
              <Briefcase className="w-4 h-4 text-[var(--cc-text-muted)]" />
            </div>
            <div className="font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {projects.length}
            </div>
            <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
              {activeProjectsCount} active/lead · {completedProjectsCount} completed
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenHistoryWithFilter({docType: 'quotation', status: 'All'})}
            className="text-left rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 hover:border-[var(--cc-blue)]/50 transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--cc-text-2)]">
              <span>Quotation Summary</span>
              <FileText className="w-4 h-4 text-[var(--cc-text-muted)]" />
            </div>
            <div className="font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {quotations.length}
            </div>
            <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
              {agreements.length} agreements in tracking
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('workers')}
            className="text-left rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 hover:border-[var(--cc-blue)]/50 transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--cc-text-2)]">
              <span>Contact / Worker Summary</span>
              <HardHat className="w-4 h-4 text-[var(--cc-text-muted)]" />
            </div>
            <div className="font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
              {activeWorkersCount}
            </div>
            <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
              {countWorkersInCat(painterCat?.id)} painters · {workerCategories.length} categories
            </div>
          </button>
        </div>
      </section>

      {/* 3. Document Making & 4. Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--cc-text)]">
              Document Making
            </h2>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Create new documents here. Track issued records in Saved History and trades in Worker Book.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onNewQuotation}
              className="flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] px-3.5 py-3 text-left min-h-[48px] transition-colors"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cc-text)]">
                <FileText className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                <span>Customer Quotation</span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => onNewAgreement('customer')}
              className="flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] px-3.5 py-3 text-left min-h-[48px] transition-colors"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cc-text)]">
                <FileSignature className="w-4 h-4 text-[var(--cc-magenta)] shrink-0" />
                <span>Customer Agreement</span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => onNewAgreement('painter')}
              className="flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] px-3.5 py-3 text-left min-h-[48px] transition-colors"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cc-text)]">
                <HardHat className="w-4 h-4 text-[#D97706] dark:text-[#FFB547] shrink-0" />
                <span>Painter Agreement</span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] px-3.5 py-3 text-left min-h-[48px] transition-colors"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cc-text)]">
                <FolderArchive className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
                <span>Business Documents</span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            </button>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--cc-text)]">
              Quick Actions
            </h2>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Frequently used shortcuts for daily operations.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onQuickAddCustomer}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Customer</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Project</span>
            </button>
            <button
              type="button"
              onClick={onQuickAddWorker}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px]"
            >
              <HardHat className="w-3.5 h-3.5" />
              <span>Add Worker</span>
            </button>
            <button
              type="button"
              onClick={onQuickAddVisit}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px]"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>New Site Visit</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('followups')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px]"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Follow-ups</span>
            </button>
          </div>
          {/* Direct Trade Directories */}
          <div className="pt-2 border-t border-[var(--cc-border)]/70 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">Directories:</span>
            <button
              type="button"
              onClick={() => onOpenWorkersCategory(painterCat?.id || 'wcat_painter')}
              className="font-semibold text-[var(--cc-blue)] hover:underline whitespace-nowrap"
            >
              Painter Directory ({countWorkersInCat(painterCat?.id)})
            </button>
            <span aria-hidden="true" className="text-[var(--cc-text-muted)]">·</span>
            <button
              type="button"
              onClick={() => onOpenWorkersCategory(engineerCat?.id || 'wcat_engineer')}
              className="font-semibold text-[var(--cc-blue)] hover:underline whitespace-nowrap"
            >
              Engineer ({countWorkersInCat(engineerCat?.id)})
            </button>
            <span aria-hidden="true" className="text-[var(--cc-text-muted)]">·</span>
            <button
              type="button"
              onClick={() => onOpenWorkersCategory(gypsumCat?.id || 'wcat_gypsum')}
              className="font-semibold text-[var(--cc-blue)] hover:underline whitespace-nowrap"
            >
              Gypsum ({countWorkersInCat(gypsumCat?.id)})
            </button>
          </div>
        </section>
      </div>

      {/* 5. Main Module Navigation */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[var(--cc-text)]">
            Main Modules
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('knowledge')}
              className="inline-flex items-center gap-1 font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Knowledge Library</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('doctor')}
              className="inline-flex items-center gap-1 font-semibold text-[var(--cc-blue)] hover:underline"
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>Open AI Doctor</span>
            </button>
            <button
              type="button"
              onClick={() => setContactModalOpen(true)}
              className="font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
            >
              Contact Info
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {modules.map(({id, title, detail, Icon}) => (
            <button
              key={title}
              type="button"
              onClick={() => {
                if (title === 'Quotation Management') {
                  onOpenHistoryWithFilter({docType: 'quotation', status: 'All'});
                } else if (title === 'Agreement Management') {
                  onOpenHistoryWithFilter({docType: 'customer_agreement', status: 'All'});
                } else {
                  onNavigate(id);
                }
              }}
              className="text-left rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-blue)]/50 px-4 py-3 flex items-center justify-between gap-3 transition-colors min-h-[56px]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--cc-text)] truncate">{title}</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)] truncate tabular-nums">
                    {detail}
                  </div>
                </div>
              </div>
              <FolderOpen className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 opacity-60" />
            </button>
          ))}
        </div>
      </section>

      {/* Office Contact Modal (replaces dead 'contact' route) */}
      {contactModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setContactModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="COLOUR CAT Contact Information"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[var(--cc-text)]">
                {docSettings?.companyName || 'COLOUR CAT'} — Contact
              </h3>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                aria-label="Close contact info"
                className="p-2 min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs text-[var(--cc-text-2)]">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[var(--cc-blue)] shrink-0 mt-0.5" />
                <span>{docSettings?.officeAddress || 'Shop no- 202, 2nd Floor, CPDL RB Mid Town Shopping Mall, Muradpur, Chattogram.'}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                <span className="tabular-nums">{docSettings?.mobileHeader || '01937-634684'}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                <span>{docSettings?.email || 'colourcat.helpline@gmail.com'}</span>
              </div>
              {safeFacebookUrl && (
                <a
                  href={safeFacebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-[var(--cc-blue)] font-semibold hover:underline pt-1"
                >
                  {safeFacebookUrl}
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}