import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CalendarClock,
  Camera,
  Cloud,
  ExternalLink,
  FileSignature,
  FileText,
  FolderArchive,
  FolderOpen,
  Globe,
  HardHat,
  Palette,
  Plus,
  Settings,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  getDriveSessionSnapshot,
  subscribeDriveSession,
  type DriveSessionSnapshot,
} from '../lib/googleDrive';
import {getDhakaDateStr} from '../lib/dhakaTime';
import type {AppModuleId} from '../lib/moduleTheme';
import type {
  AgreementCategory,
  AgreementSummary,
  CentralDocumentRecord,
  CustomerRecord,
  FollowupRecord,
  ProjectRecord,
  QuotationSummary,
  SiteVisitRecord,
  WorkerCategoryRecord,
  WorkerRecord,
} from '../types';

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
  safeWebsiteUrl: string;
  safeFacebookUrl: string;
  onNavigate: (view: AppModuleId) => void;
  onNewQuotation: () => void;
  onNewAgreement: (category: AgreementCategory) => void;
  onEditQuotation: (id: string) => void;
  onEditAgreement: (id: string) => void;
  onQuickAddCustomer: () => void;
  onQuickAddWorker: () => void;
  onQuickAddVisit: () => void;
  onQuickAddFollowup: () => void;
  onOpenDriveSettings: () => void;
}

function getLastNMonths(count: number): Array<{key: string; label: string}> {
  const out: Array<{key: string; label: string}> = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const label = d.toLocaleDateString('en-US', {month: 'short'});
    out.push({key: `${yyyy}-${mm}`, label});
  }
  return out;
}

function extractYearMonth(raw?: string): string {
  if (!raw) return '';
  const m = String(raw).match(/^(\d{4}-\d{2})/);
  return m ? m[1] : '';
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  customers,
  projects,
  siteVisits,
  followups,
  documents,
  quotations,
  agreements,
  workers,
  workerCategories,
  safeWebsiteUrl,
  safeFacebookUrl,
  onNavigate,
  onNewQuotation,
  onNewAgreement,
  onEditQuotation,
  onEditAgreement,
  onQuickAddCustomer,
  onQuickAddWorker,
  onQuickAddVisit,
  onQuickAddFollowup,
  onOpenDriveSettings,
}) => {
  const [driveSession, setDriveSession] = useState<DriveSessionSnapshot>(() =>
    getDriveSessionSnapshot(),
  );

  useEffect(() => {
    return subscribeDriveSession((next) => setDriveSession(next));
  }, []);

  const todayIso = useMemo(() => getDhakaDateStr(), []);
  const formattedToday = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        timeZone: 'Asia/Dhaka',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [],
  );

  const dueFollowups = useMemo(
    () =>
      followups
        .filter((f) => f.status === 'Pending' && (!f.due_date || f.due_date <= todayIso))
        .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || '')),
    [followups, todayIso],
  );

  const pendingFollowupsCount = useMemo(
    () => followups.filter((f) => f.status === 'Pending').length,
    [followups],
  );

  const activeProjects = useMemo(
    () => projects.filter((p) => p.status === 'Active' || p.status === 'Lead'),
    [projects],
  );

  const painterAgreementCount = useMemo(
    () => agreements.filter((a) => a.agreement_category === 'painter').length,
    [agreements],
  );
  const customerAgreementCount = agreements.length - painterAgreementCount;

  const quotationStatusCounts = useMemo(() => {
    const map = {Draft: 0, Final: 0, Approved: 0, Rejected: 0};
    for (const q of quotations) {
      if (q.status in map) {
        map[q.status as keyof typeof map] += 1;
      }
    }
    return map;
  }, [quotations]);

  const months = useMemo(() => getLastNMonths(6), []);

  const monthlyActivity = useMemo(() => {
    return months.map((m) => {
      const qCount = quotations.filter(
        (q) => (extractYearMonth(q.quote_date) || extractYearMonth(q.created_at)) === m.key,
      ).length;
      const aCount = agreements.filter(
        (a) => (extractYearMonth(a.agreement_date) || extractYearMonth(a.created_at)) === m.key,
      ).length;
      const cCount = customers.filter(
        (c) => extractYearMonth(c.created_at) === m.key,
      ).length;
      const vCount = siteVisits.filter(
        (v) => (extractYearMonth(v.visit_date) || extractYearMonth(v.created_at)) === m.key,
      ).length;
      return {
        ...m,
        qCount,
        aCount,
        cCount,
        vCount,
        totalDocs: qCount + aCount,
      };
    });
  }, [months, quotations, agreements, customers, siteVisits]);

  const maxMonthlyDocs = useMemo(
    () => Math.max(1, ...monthlyActivity.map((m) => Math.max(m.qCount, m.aCount))),
    [monthlyActivity],
  );

  const maxGrowthVal = useMemo(
    () => Math.max(1, ...monthlyActivity.map((m) => Math.max(m.cCount, m.vCount))),
    [monthlyActivity],
  );

  const projectStatusRows = useMemo(() => {
    const counts: Record<string, number> = {
      Active: 0,
      Lead: 0,
      'On Hold': 0,
      Completed: 0,
      Cancelled: 0,
    };
    for (const p of projects) {
      counts[p.status] = (counts[p.status] || 0) + 1;
    }
    return [
      {label: 'Active', count: counts.Active, color: '#00BFA5'},
      {label: 'Lead', count: counts.Lead, color: '#00CFFF'},
      {label: 'On Hold', count: counts['On Hold'], color: '#FFB547'},
      {label: 'Completed', count: counts.Completed, color: '#27C98A'},
    ];
  }, [projects]);

  const growthPoints = useMemo(() => {
    const width = 280;
    const height = 96;
    const padX = 14;
    const padY = 14;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;
    const pts = monthlyActivity.map((m, i) => {
      const x = padX + (i / Math.max(1, monthlyActivity.length - 1)) * usableW;
      const y = padY + usableH - (m.cCount / maxGrowthVal) * usableH;
      return {x, y, label: m.label, val: m.cCount, visits: m.vCount};
    });
    const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const area =
      pts.length > 0
        ? `M ${pts[0].x.toFixed(1)},${height - padY} ` +
          pts.map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
          ` L ${pts[pts.length - 1].x.toFixed(1)},${height - padY} Z`
        : '';
    return {pts, line, area, width, height};
  }, [monthlyActivity, maxGrowthVal]);

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-12 pt-5 md:pt-7 space-y-5 sm:space-y-6 cc-fade-in">
      {/* Executive Welcome Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 sm:p-5 md:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-20 blur-3xl cc-grad-aurora"
        />

        <div className="relative flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--cc-text-muted)]">
              <span className="font-semibold text-[var(--cc-cyan)] uppercase tracking-wider">
                CC BMS PRO
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums">{formattedToday}</span>
              <span>·</span>
              <button
                type="button"
                onClick={onOpenDriveSettings}
                className="inline-flex items-center gap-1 hover:text-[var(--cc-text)] transition-colors"
              >
                <Cloud className="w-3.5 h-3.5 text-[var(--cc-blue)]" />
                <span>
                  {driveSession.isSignedIn
                    ? `Drive: ${driveSession.email || 'Connected'}`
                    : 'Drive: Not Connected'}
                </span>
              </button>
            </div>

            <h1 className="mt-1 font-display text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-[var(--cc-text)]">
              COLOUR CAT Business Command Center
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[var(--cc-text-2)] max-w-2xl">
              One Platform. Complete Business Control. Track clients, site visits, quotations, agreements, workers, and project documents in real time.
            </p>

            {(safeWebsiteUrl || safeFacebookUrl) && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                {safeWebsiteUrl && (
                  <a
                    href={safeWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors min-h-[36px]"
                  >
                    <Globe className="w-3.5 h-3.5 text-[var(--cc-amber)]" />
                    <span>Website</span>
                    <ExternalLink className="w-3 h-3 text-[var(--cc-text-muted)]" />
                  </a>
                )}
                {safeFacebookUrl && (
                  <a
                    href={safeFacebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors min-h-[36px]"
                  >
                    <svg
                      className="w-3.5 h-3.5 text-[#1677FF]"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.52 1.49-3.91 3.78-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.44 2.91h-2.34V22c4.78-.76 8.44-4.92 8.44-9.94Z" />
                    </svg>
                    <span>Facebook</span>
                    <ExternalLink className="w-3 h-3 text-[var(--cc-text-muted)]" />
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onNewQuotation}
              className="w-full min-[420px]:w-auto inline-flex items-center justify-center gap-2 rounded-xl cc-grad-blue px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-md hover:opacity-95 transition-opacity min-h-[44px]"
            >
              <FileText className="w-4 h-4" />
              New Quotation
            </button>
            <button
              type="button"
              onClick={() => onNewAgreement('customer')}
              className="flex-1 min-[420px]:flex-initial inline-flex items-center justify-center gap-2 rounded-xl cc-grad-purple px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-md hover:opacity-95 transition-opacity min-h-[44px]"
            >
              <FileSignature className="w-4 h-4 shrink-0" />
              <span>Customer Agreement</span>
            </button>
            <button
              type="button"
              onClick={() => onNewAgreement('painter')}
              className="flex-1 min-[420px]:flex-initial inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--cc-text)] hover:border-[var(--cc-amber)] transition-colors min-h-[44px]"
            >
              <HardHat className="w-4 h-4 text-[var(--cc-amber)] shrink-0" />
              <span>Painter Agreement</span>
            </button>
          </div>
        </div>
      </section>

      {/* Primary Real-Data KPI Summary Cards */}
      <section aria-label="Key business metrics" className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="text-left cc-card p-3.5 sm:p-4 hover:border-[var(--cc-cyan)] transition-colors group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--cc-text-2)]">Customers</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--cc-cyan)]/15 text-[var(--cc-cyan)]">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[var(--cc-text)] tabular-nums">
            {customers.length}
          </div>
          <div className="mt-1 text-xs text-[var(--cc-text-muted)] tabular-nums">
            {customers.filter((c) => c.priority === 'VIP' || c.priority === 'High').length} VIP/High ·{' '}
            {customers.filter((c) => c.status === 'Lead').length} leads
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="text-left cc-card p-4 hover:border-[var(--cc-emerald)] transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--cc-text-2)]">Projects</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--cc-emerald)]/15 text-[var(--cc-emerald)]">
              <Briefcase className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[var(--cc-text)] tabular-nums">
            {projects.length}
          </div>
          <div className="mt-1 text-xs text-[var(--cc-text-muted)] tabular-nums">
            {activeProjects.length} active or lead ·{' '}
            {projects.filter((p) => p.status === 'Completed').length} completed
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="text-left cc-card p-4 hover:border-[var(--cc-blue)] transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--cc-text-2)]">
              Quotations &amp; Contracts
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--cc-blue)]/15 text-[var(--cc-blue)]">
              <FileText className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[var(--cc-text)] tabular-nums">
            {quotations.length}
          </div>
          <div className="mt-1 text-xs text-[var(--cc-text-muted)] tabular-nums">
            {customerAgreementCount} customer · {painterAgreementCount} painter agr.
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('followups')}
          className="text-left cc-card p-4 hover:border-[var(--cc-amber)] transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--cc-text-2)]">
              Due Follow-ups
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--cc-amber)]/15 text-[var(--cc-amber)]">
              <CalendarClock className="w-4 h-4" />
            </span>
          </div>
          <div
            className={`mt-2 font-display text-2xl sm:text-3xl font-bold tabular-nums ${
              dueFollowups.length > 0 ? 'text-[var(--cc-amber)]' : 'text-[var(--cc-text)]'
            }`}
          >
            {dueFollowups.length}
          </div>
          <div className="mt-1 text-xs text-[var(--cc-text-muted)] tabular-nums">
            {pendingFollowupsCount} pending · {siteVisits.length} visits · {workers.length} workers
          </div>
        </button>
      </section>

      {/* 6 Fast Operational Quick Actions */}
      <section aria-label="Quick Actions" className="cc-card p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-2)]">
            Quick Actions
          </h2>
          <span className="text-xs text-[var(--cc-text-muted)]">Direct creation workflows</span>
        </div>
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <button
            type="button"
            onClick={onQuickAddCustomer}
            className="flex items-center gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-left hover:border-[var(--cc-cyan)] transition-colors min-h-[48px]"
          >
            <UserPlus className="w-4 h-4 text-[var(--cc-cyan)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--cc-text)]">Add Customer</span>
          </button>

          <button
            type="button"
            onClick={onQuickAddVisit}
            className="flex items-center gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-left hover:border-[var(--cc-purple)] transition-colors min-h-[48px]"
          >
            <Camera className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--cc-text)]">Create Site Visit</span>
          </button>

          <button
            type="button"
            onClick={onNewQuotation}
            className="flex items-center gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-left hover:border-[var(--cc-blue)] transition-colors min-h-[48px]"
          >
            <Plus className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--cc-text)]">Create Quotation</span>
          </button>

          <button
            type="button"
            onClick={() => onNewAgreement('customer')}
            className="flex items-center gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-left hover:border-[var(--cc-magenta)] transition-colors min-h-[48px]"
          >
            <FileSignature className="w-4 h-4 text-[var(--cc-magenta)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--cc-text)]">Create Agreement</span>
          </button>

          <button
            type="button"
            onClick={onQuickAddWorker}
            className="flex items-center gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-left hover:border-[var(--cc-amber)] transition-colors min-h-[48px]"
          >
            <HardHat className="w-4 h-4 text-[var(--cc-amber)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--cc-text)]">Add Worker</span>
          </button>

          <button
            type="button"
            onClick={onQuickAddFollowup}
            className="flex items-center gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-left hover:border-[var(--cc-emerald)] transition-colors min-h-[48px]"
          >
            <CalendarClock className="w-4 h-4 text-[var(--cc-emerald)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--cc-text)]">Add Follow-up</span>
          </button>
        </div>
      </section>

      {/* Real-Data Business Analytics Charts */}
      <section aria-label="Business Performance Analytics" className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart 1: Monthly Quotation & Agreement Performance */}
        <div className="cc-card p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)] flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[var(--cc-blue)]" />
                  Monthly Documents (6M)
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)]">
                  Quotations vs Agreements from live database
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-[var(--cc-cyan)] tabular-nums">
                {quotations.length + agreements.length} total
              </span>
            </div>

            <div className="mt-4 h-36 flex items-end justify-between gap-2 px-1">
              {monthlyActivity.map((m) => {
                const qH = Math.round((m.qCount / maxMonthlyDocs) * 100);
                const aH = Math.round((m.aCount / maxMonthlyDocs) * 100);
                return (
                  <div key={m.key} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                    <div className="w-full h-24 flex items-end justify-center gap-1">
                      <div
                        title={`${m.label}: ${m.qCount} quotation(s)`}
                        className="w-3 sm:w-3.5 rounded-t bg-[#1677FF] transition-all"
                        style={{height: `${m.qCount > 0 ? Math.max(10, qH) : 4}%`, opacity: m.qCount > 0 ? 1 : 0.2}}
                      />
                      <div
                        title={`${m.label}: ${m.aCount} agreement(s)`}
                        className="w-3 sm:w-3.5 rounded-t bg-[#E044C8] transition-all"
                        style={{height: `${m.aCount > 0 ? Math.max(10, aH) : 4}%`, opacity: m.aCount > 0 ? 1 : 0.2}}
                      />
                    </div>
                    <span className="text-[11px] font-mono text-[var(--cc-text-muted)] tabular-nums">
                      {m.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--cc-border-subtle)] flex items-center justify-between text-xs text-[var(--cc-text-2)]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#1677FF]" />
                Quotations ({quotations.length})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#E044C8]" />
                Agreements ({agreements.length})
              </span>
            </div>
          </div>
        </div>

        {/* Chart 2: Quotation & Project Status Distribution */}
        <div className="cc-card p-4 sm:p-5 flex flex-col justify-between space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Quotation &amp; Project Status
            </h2>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Live workflow distribution across saved records
            </p>
          </div>

          <div className="space-y-2.5">
            {(
              [
                {label: 'Draft Quotations', count: quotationStatusCounts.Draft, color: '#FFB547'},
                {label: 'Final Quotations', count: quotationStatusCounts.Final, color: '#00CFFF'},
                {label: 'Approved Quotations', count: quotationStatusCounts.Approved, color: '#27C98A'},
                {label: 'Rejected Quotations', count: quotationStatusCounts.Rejected, color: '#FF5C70'},
              ] as const
            ).map((row) => {
              const pct =
                quotations.length > 0 ? Math.round((row.count / quotations.length) * 100) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--cc-text-2)]">{row.label}</span>
                    <span className="font-mono font-semibold text-[var(--cc-text)] tabular-nums">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--cc-surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{width: `${pct}%`, backgroundColor: row.color}}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[var(--cc-border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {projectStatusRows.map((p) => (
              <div key={p.label} className="rounded-lg bg-[var(--cc-surface-2)] px-1.5 py-1.5">
                <div
                  className="text-xs font-bold font-mono tabular-nums"
                  style={{color: p.color}}
                >
                  {p.count}
                </div>
                <div className="text-[10px] text-[var(--cc-text-muted)] truncate">{p.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Chart 3: Customer Growth & Site Visits SVG Trend */}
        <div className="cc-card p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)]">
                  Client Growth &amp; Visits
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)]">
                  Monthly new customers registered
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-[var(--cc-emerald)] tabular-nums">
                {customers.length} clients
              </span>
            </div>

            <div className="mt-3">
              <svg
                viewBox={`0 0 ${growthPoints.width} ${growthPoints.height}`}
                className="w-full h-28 overflow-visible"
                role="img"
                aria-label="Customer growth over last 6 months"
              >
                <defs>
                  <linearGradient id="ccGrowthGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#00CFFF" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#00CFFF" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                {growthPoints.area && <path d={growthPoints.area} fill="url(#ccGrowthGrad)" />}
                {growthPoints.line && (
                  <polyline
                    fill="none"
                    stroke="#00CFFF"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={growthPoints.line}
                  />
                )}
                {growthPoints.pts.map((p) => (
                  <g key={p.label}>
                    <circle cx={p.x} cy={p.y} r="3.5" fill="#1677FF" stroke="#F5F7FC" strokeWidth="1.5" />
                    <title>{`${p.label}: ${p.val} new customer(s), ${p.visits} site visit(s)`}</title>
                  </g>
                ))}
              </svg>
              <div className="flex items-center justify-between px-2 text-[11px] font-mono text-[var(--cc-text-muted)]">
                {growthPoints.pts.map((p) => (
                  <span key={p.label}>{p.label}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--cc-border-subtle)] flex items-center justify-between text-xs text-[var(--cc-text-2)]">
            <span>Site Visits Logged: {siteVisits.length}</span>
            <span>Central Files: {documents.length}</span>
          </div>
        </div>
      </section>

      {/* Module Directory Grid */}
      <section aria-label="Workspace Modules" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="flex items-center justify-between cc-card px-4 py-3.5 text-left hover:border-[var(--cc-emerald)] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Briefcase className="w-5 h-5 text-[var(--cc-emerald)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cc-text)] truncate">Projects</div>
              <div className="text-xs text-[var(--cc-text-muted)] tabular-nums truncate">
                {projects.length} tracked
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('workers')}
          className="flex items-center justify-between cc-card px-4 py-3.5 text-left hover:border-[var(--cc-amber)] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <HardHat className="w-5 h-5 text-[var(--cc-amber)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cc-text)] truncate">
                Worker Book
              </div>
              <div className="text-xs text-[var(--cc-text-muted)] tabular-nums truncate">
                {workers.length} contacts · {workerCategories.length} trades
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('visits')}
          className="flex items-center justify-between cc-card px-4 py-3.5 text-left hover:border-[var(--cc-purple)] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Camera className="w-5 h-5 text-[var(--cc-purple)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cc-text)] truncate">Site Visits</div>
              <div className="text-xs text-[var(--cc-text-muted)] tabular-nums truncate">
                {siteVisits.length} inspections
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="flex items-center justify-between cc-card px-4 py-3.5 text-left hover:border-[var(--cc-purple)] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <FolderArchive className="w-5 h-5 text-[var(--cc-purple)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cc-text)] truncate">Documents</div>
              <div className="text-xs text-[var(--cc-text-muted)] tabular-nums truncate">
                {documents.length} files archived
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('design')}
          className="flex items-center justify-between cc-card px-4 py-3.5 text-left hover:border-[var(--cc-magenta)] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Palette className="w-5 h-5 text-[var(--cc-magenta)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cc-text)] truncate">
                Design Library
              </div>
              <div className="text-xs text-[var(--cc-text-muted)] truncate">
                Google Drive folders
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="flex items-center justify-between cc-card px-4 py-3.5 text-left hover:border-[var(--cc-blue)] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Settings className="w-5 h-5 text-[var(--cc-text-2)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--cc-text)] truncate">Settings</div>
              <div className="text-xs text-[var(--cc-text-muted)] truncate">
                Theme, form &amp; backup
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        </button>
      </section>

      {/* Live Operational Queues */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Today & Overdue Follow-ups + Active Projects */}
        <div className="cc-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--cc-text)] flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[var(--cc-amber)]" />
              Today&apos;s &amp; Overdue Follow-ups
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('followups')}
              className="text-xs font-semibold text-[var(--cc-amber)] hover:underline"
            >
              Open Queue
            </button>
          </div>

          {dueFollowups.length === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)] py-2">
              No overdue or due-today follow-ups pending.
            </p>
          ) : (
            <div className="divide-y divide-[var(--cc-border-subtle)]">
              {dueFollowups.slice(0, 5).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onNavigate('followups')}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-surface-2)] rounded-lg px-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                      {f.title}
                    </div>
                    <div className="text-[11px] text-[var(--cc-text-muted)] truncate">
                      {f.customer_name || 'General'} {f.next_action ? `· ${f.next_action}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-mono tabular-nums shrink-0 ${
                      f.due_date && f.due_date < todayIso
                        ? 'text-[var(--cc-danger)] font-semibold'
                        : 'text-[var(--cc-text-muted)]'
                    }`}
                  >
                    {f.due_date}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="border-t border-[var(--cc-border-subtle)] pt-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-[var(--cc-text)]">Recent Site Visits</h3>
              <button
                type="button"
                onClick={() => onNavigate('visits')}
                className="text-xs font-semibold text-[var(--cc-purple)] hover:underline"
              >
                View All
              </button>
            </div>
            {siteVisits.length === 0 ? (
              <p className="text-xs text-[var(--cc-text-muted)]">No site visits logged yet.</p>
            ) : (
              <div className="space-y-1.5">
                {siteVisits.slice(0, 3).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onNavigate('visits')}
                    className="w-full text-left flex items-center justify-between text-xs py-1.5 hover:bg-[var(--cc-surface-2)] rounded-lg px-2 transition-colors"
                  >
                    <span className="truncate font-medium text-[var(--cc-text)]">
                      {v.ref_number} · {v.customer_name || v.site_address || 'Site Visit'}
                    </span>
                    <span className="text-[11px] text-[var(--cc-text-muted)] font-mono tabular-nums shrink-0 ml-2">
                      {v.visit_date}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Quotations & Agreements */}
        <div className="cc-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--cc-text)] flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[var(--cc-blue)]" />
              Recent Quotations &amp; Agreements
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-[var(--cc-blue)] hover:underline"
            >
              All Documents
            </button>
          </div>

          {quotations.length === 0 && agreements.length === 0 ? (
            <div className="py-4 text-center space-y-2">
              <p className="text-xs text-[var(--cc-text-muted)]">
                No quotations or agreements saved yet.
              </p>
              <button
                type="button"
                onClick={onNewQuotation}
                className="inline-flex items-center gap-1.5 rounded-lg cc-grad-blue px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Plus className="w-3.5 h-3.5" />
                Create First Quotation
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--cc-border-subtle)]">
              {quotations.slice(0, 4).map((q) => (
                <button
                  key={`q_${q.id}`}
                  type="button"
                  onClick={() => onEditQuotation(q.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-surface-2)] rounded-lg px-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                      {q.client_name || 'Unnamed Client'}
                      {q.project_name ? ` — ${q.project_name}` : ''}
                    </div>
                    <div className="text-[11px] text-[var(--cc-text-muted)] font-mono tabular-nums">
                      Quotation · {q.quotation_no} · {q.status}
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--cc-text-muted)] font-mono tabular-nums shrink-0">
                    {q.quote_date}
                  </span>
                </button>
              ))}
              {agreements.slice(0, 3).map((a) => (
                <button
                  key={`a_${a.id}`}
                  type="button"
                  onClick={() => onEditAgreement(a.id)}
                  className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-surface-2)] rounded-lg px-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                      {a.agreement_category === 'painter'
                        ? a.painter_name || a.client_name || 'Painter Agreement'
                        : a.client_name || 'Customer Agreement'}
                      {a.project_name ? ` — ${a.project_name}` : ''}
                    </div>
                    <div className="text-[11px] text-[var(--cc-text-muted)] font-mono tabular-nums">
                      {a.agreement_category === 'painter' ? 'Painter Agreement' : 'Customer Agreement'} ·{' '}
                      {a.ref_number} · {a.status}
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--cc-text-muted)] font-mono tabular-nums shrink-0">
                    {a.agreement_date}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
