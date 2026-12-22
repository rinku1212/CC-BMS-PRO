import React, {useEffect, useMemo, useState} from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Briefcase,
  CalendarClock,
  Camera,
  ChevronDown,
  ChevronUp,
  FileSignature,
  FileText,
  FolderArchive,
  FolderOpen,
  HardHat,
  Layers,
  Palette,
  Settings,
  Stethoscope,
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
  | 'activities'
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

type CategoryModalType = 'business' | 'workforce' | 'operations' | 'documents' | null;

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
  const todayDhaka = getDhakaDateStr();
  const currentMonth = todayDhaka.slice(0, 7);
  const [activeCategoryModal, setActiveCategoryModal] = useState<CategoryModalType>(null);
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveCategoryModal(null);
        setContactModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Monthly stats for current calendar month
  const monthlyStats = useMemo(() => {
    const monthQuotes = quotations.filter(
      (q) => q.quote_date && q.quote_date.slice(0, 7) === currentMonth,
    );
    const monthAgreements = agreements.filter(
      (a) => a.agreement_date && a.agreement_date.slice(0, 7) === currentMonth,
    );

    const pendingQuotes = monthQuotes.filter(
      (q) => q.status === 'Draft' || q.status === 'Final',
    ).length;

    const pendingAgreements = monthAgreements.filter(
      (a) => a.status === 'Draft' || !a.status || a.status === 'Approved' === false
    ).length;

    return {
      quotationsTotal: monthQuotes.length,
      quotationsPending: pendingQuotes,
      agreementsTotal: monthAgreements.length,
      agreementsPending: pendingAgreements,
    };
  }, [quotations, agreements, currentMonth]);

  // Unified Recent Activities from real records
  const allActivities = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      subtitle: string;
      timestamp: string;
      Icon: React.ComponentType<{className?: string}>;
      badgeColor: string;
      onClick: () => void;
    }> = [];

    for (const c of customers) {
      list.push({
        id: `cust_${c.id}`,
        title: `Customer Added: ${c.name}`,
        subtitle: c.phone || 'New client record',
        timestamp: c.created_at || todayDhaka,
        Icon: Users,
        badgeColor: 'text-[var(--cc-cyan)] bg-[var(--cc-cyan)]/10',
        onClick: () => onNavigate('customers'),
      });
    }

    for (const p of projects) {
      list.push({
        id: `proj_${p.id}`,
        title: `Project: ${p.name}`,
        subtitle: `${p.status} · ${p.address || 'Area'}`,
        timestamp: p.created_at || todayDhaka,
        Icon: Briefcase,
        badgeColor: 'text-[var(--cc-emerald)] bg-[var(--cc-emerald)]/10',
        onClick: () => onNavigate('projects'),
      });
    }

    for (const q of quotations) {
      list.push({
        id: `quote_${q.id}`,
        title: `Quotation #${q.quotation_no || q.id.slice(-6)}`,
        subtitle: `${q.client_name || 'Client'} · ${q.status || 'Draft'}`,
        timestamp: q.quote_date || q.created_at || todayDhaka,
        Icon: FileText,
        badgeColor: 'text-[var(--cc-blue)] bg-[var(--cc-blue)]/10',
        onClick: () => onOpenHistoryWithFilter({docType: 'quotation', status: 'All'}),
      });
    }

    for (const a of agreements) {
      const isPainter = a.agreement_category === 'painter';
      list.push({
        id: `agr_${a.id}`,
        title: `${isPainter ? 'Painter' : 'Customer'} Agreement #${a.ref_number || a.id.slice(-6)}`,
        subtitle: `${a.client_name || 'Party'} · ${a.status || 'Active'}`,
        timestamp: a.agreement_date || a.created_at || todayDhaka,
        Icon: FileSignature,
        badgeColor: 'text-[var(--cc-magenta)] bg-[var(--cc-magenta)]/10',
        onClick: () => onOpenHistoryWithFilter({docType: isPainter ? 'painter_agreement' : 'customer_agreement', status: 'All'}),
      });
    }

    for (const v of siteVisits) {
      list.push({
        id: `visit_${v.id}`,
        title: `Site Visit: ${v.customer_name || 'Inspection'}`,
        subtitle: v.purpose || v.site_address || 'Inspection completed',
        timestamp: v.visit_date || todayDhaka,
        Icon: Camera,
        badgeColor: 'text-[var(--cc-purple)] bg-[var(--cc-purple)]/10',
        onClick: () => onNavigate('visits'),
      });
    }

    for (const f of followups) {
      list.push({
        id: `fup_${f.id}`,
        title: `Follow-up: ${f.title || f.purpose || 'Call Reminder'}`,
        subtitle: `${f.customer_name || 'Client'} · Due: ${f.due_date || 'Soon'}`,
        timestamp: f.created_at || f.due_date || todayDhaka,
        Icon: CalendarClock,
        badgeColor: 'text-[var(--cc-amber)] bg-[var(--cc-amber)]/10',
        onClick: () => onNavigate('followups'),
      });
    }

    for (const w of workers) {
      list.push({
        id: `wrk_${w.id}`,
        title: `Worker Added: ${w.full_name}`,
        subtitle: `${w.primary_phone || 'Contact'} · ${w.primary_category_name || 'Worker'}`,
        timestamp: w.created_at || todayDhaka,
        Icon: HardHat,
        badgeColor: 'text-[#D97706] dark:text-[#FFB547] bg-[#D97706]/10',
        onClick: () => onNavigate('workers'),
      });
    }

    for (const d of documents) {
      list.push({
        id: `doc_${d.id}`,
        title: `Document: ${d.title}`,
        subtitle: `${d.category || 'General'} · Stored`,
        timestamp: String(d.created_at || todayDhaka).slice(0, 10),
        Icon: FolderArchive,
        badgeColor: 'text-[var(--cc-purple)] bg-[var(--cc-purple)]/10',
        onClick: () => onNavigate('documents'),
      });
    }

    // Sort newest first
    list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
    return list;
  }, [customers, projects, quotations, agreements, siteVisits, followups, workers, documents, todayDhaka, onNavigate, onOpenHistoryWithFilter]);

  const displayedActivities = recentExpanded ? allActivities : allActivities.slice(0, 2);

  const painterCat = useMemo(
    () => workerCategories.find((c) => c.id === 'wcat_painter' || c.name.toLowerCase() === 'painter'),
    [workerCategories],
  );
  const engineerCat = useMemo(
    () => workerCategories.find((c) => c.id === 'wcat_engineer' || c.name.toLowerCase() === 'engineer'),
    [workerCategories],
  );
  const gypsumCat = useMemo(
    () => workerCategories.find((c) => c.id === 'wcat_gypsum' || c.name.toLowerCase().includes('gypsum')),
    [workerCategories],
  );

  return (
    <div className="mx-auto max-w-[1440px] px-3 sm:px-5 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:py-4 flex flex-col gap-3 cc-fade-in">
      {/* Top Bar info / Drive status */}
      <div className="flex items-center justify-between text-xs px-1">
        <div className="text-[var(--cc-text-muted)] font-medium">
          Dashboard · {todayDhaka}
        </div>
        <button
          type="button"
          onClick={onOpenDriveSettings}
          className="inline-flex items-center gap-1.5 text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
        >
          <span className={`w-2 h-2 rounded-full ${driveSession.isSignedIn ? 'bg-[var(--cc-emerald)]' : 'bg-[var(--cc-text-muted)]'}`} />
          <span>{driveSession.isSignedIn ? `Drive Connected` : 'Google Drive Offline'}</span>
        </button>
      </div>

      {/* 2. Monthly Overview (Exactly two cards) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Card 1: Monthly Quotations */}
        <button
          type="button"
          onClick={() => onOpenHistoryWithFilter({docType: 'quotation', status: 'All', month: currentMonth})}
          className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-blue)]/60 p-4 text-left transition-colors flex items-center justify-between group shadow-xs"
        >
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] truncate">
              Monthly Quotations ({currentMonth})
            </div>
            <div className="flex items-baseline gap-3">
              <div className="font-display text-2xl font-extrabold text-[var(--cc-text)] tabular-nums">
                {monthlyStats.quotationsTotal}
              </div>
              <div className="text-xs font-semibold text-[var(--cc-amber)] tabular-nums">
                {monthlyStats.quotationsPending} pending
              </div>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--cc-blue)]/10 text-[var(--cc-blue)] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <FileText className="w-5 h-5" />
          </div>
        </button>

        {/* Card 2: Monthly Agreements */}
        <button
          type="button"
          onClick={() => onOpenHistoryWithFilter({docType: 'customer_agreement', status: 'All', month: currentMonth})}
          className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-magenta)]/60 p-4 text-left transition-colors flex items-center justify-between group shadow-xs"
        >
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] truncate">
              Monthly Agreements ({currentMonth})
            </div>
            <div className="flex items-baseline gap-3">
              <div className="font-display text-2xl font-extrabold text-[var(--cc-text)] tabular-nums">
                {monthlyStats.agreementsTotal}
              </div>
              <div className="text-xs font-semibold text-[var(--cc-amber)] tabular-nums">
                {monthlyStats.agreementsPending} pending
              </div>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--cc-magenta)]/10 text-[var(--cc-magenta)] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <FileSignature className="w-5 h-5" />
          </div>
        </button>
      </section>

      {/* 3. Main Categories (Two-column, two-row category grid) */}
      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          Main Categories
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {/* Category A: Business */}
          <button
            type="button"
            onClick={() => setActiveCategoryModal('business')}
            className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-blue)]/60 p-4 text-left transition-all flex flex-col justify-between min-h-[110px] group shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-[var(--cc-cyan)]/10 text-[var(--cc-cyan)] flex items-center justify-center group-hover:scale-105 transition-transform">
                <Users className="w-4 h-4" />
              </div>
              <span className="text-[10px] font-semibold text-[var(--cc-blue)]">2 modules</span>
            </div>
            <div>
              <div className="font-display text-sm font-bold text-[var(--cc-text)]">Business</div>
              <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Customers &amp; Projects</div>
            </div>
          </button>

          {/* Category B: Workforce */}
          <button
            type="button"
            onClick={() => setActiveCategoryModal('workforce')}
            className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-blue)]/60 p-4 text-left transition-all flex flex-col justify-between min-h-[110px] group shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-[#D97706]/10 text-[#D97706] dark:text-[#FFB547] flex items-center justify-center group-hover:scale-105 transition-transform">
                <HardHat className="w-4 h-4" />
              </div>
              <span className="text-[10px] font-semibold text-[var(--cc-blue)]">{workerCategories.length || 4} trades</span>
            </div>
            <div>
              <div className="font-display text-sm font-bold text-[var(--cc-text)]">Workforce</div>
              <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Painters, Engineers &amp; Crew</div>
            </div>
          </button>

          {/* Category C: Operations */}
          <button
            type="button"
            onClick={() => setActiveCategoryModal('operations')}
            className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-blue)]/60 p-4 text-left transition-all flex flex-col justify-between min-h-[110px] group shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-[var(--cc-purple)]/10 text-[var(--cc-purple)] flex items-center justify-center group-hover:scale-105 transition-transform">
                <Camera className="w-4 h-4" />
              </div>
              <span className="text-[10px] font-semibold text-[var(--cc-blue)]">3 modules</span>
            </div>
            <div>
              <div className="font-display text-sm font-bold text-[var(--cc-text)]">Operations</div>
              <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Visits, Follow-ups &amp; Progress</div>
            </div>
          </button>

          {/* Category D: Documents */}
          <button
            type="button"
            onClick={() => setActiveCategoryModal('documents')}
            className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-blue)]/60 p-4 text-left transition-all flex flex-col justify-between min-h-[110px] group shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-[var(--cc-magenta)]/10 text-[var(--cc-magenta)] flex items-center justify-center group-hover:scale-105 transition-transform">
                <FileText className="w-4 h-4" />
              </div>
              <span className="text-[10px] font-semibold text-[var(--cc-blue)]">6 modules</span>
            </div>
            <div>
              <div className="font-display text-sm font-bold text-[var(--cc-text)]">Documents</div>
              <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Quotations, Agreements &amp; History</div>
            </div>
          </button>
        </div>
      </section>

      {/* 4. Recent Activity (Expandable Option C) */}
      <section className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--cc-blue)]" />
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--cc-text)]">
              Recent Activity
            </h2>
          </div>
          {allActivities.length > 2 && (
            <button
              type="button"
              onClick={() => setRecentExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cc-blue)] hover:underline min-h-[36px] px-2 py-1"
            >
              <span>{recentExpanded ? 'Show Less' : `More (${allActivities.length})`}</span>
              {recentExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        <div className="space-y-2">
          {displayedActivities.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--cc-text-muted)]">
              No recent activity recorded yet. Create a customer or quotation to begin.
            </div>
          ) : (
            displayedActivities.map((act) => {
              const IconComp = act.Icon;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={act.onClick}
                  className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)]/70 bg-[var(--cc-surface-2)]/50 hover:bg-[var(--cc-surface-2)] p-2.5 text-left transition-colors min-h-[46px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${act.badgeColor}`}>
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--cc-text)] truncate">{act.title}</div>
                      <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{act.subtitle}</div>
                    </div>
                  </div>
                  <div className="text-[10px] text-[var(--cc-text-muted)] tabular-nums shrink-0 ml-2">
                    {act.timestamp}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* True Vertically & Horizontally Centered Category Modal */}
      {activeCategoryModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveCategoryModal(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Category Modules"
        >
          <div
            className="w-full max-w-[420px] max-h-[80vh] rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Fixed Header */}
            <div className="shrink-0 flex items-center justify-between border-b border-[var(--cc-border)] px-5 py-4 bg-[var(--cc-surface)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl cc-grad-blue text-white flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <h3 className="font-display text-base font-bold capitalize text-[var(--cc-text)] truncate">
                  {activeCategoryModal} Modules
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveCategoryModal(null)}
                aria-label="Close category modal"
                className="p-2 min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-2)] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content Area */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-2">
              {activeCategoryModal === 'business' && (
                <>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('customers'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Users className="w-5 h-5 text-[var(--cc-cyan)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Customer Database</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{customers.length} records available</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('projects'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Briefcase className="w-5 h-5 text-[var(--cc-emerald)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Project Management</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{projects.length} projects tracked</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                </>
              )}

              {activeCategoryModal === 'workforce' && (
                <>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onOpenWorkersCategory(painterCat?.id || 'wcat_painter'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <HardHat className="w-5 h-5 text-[#D97706] dark:text-[#FFB547] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Painter Directory</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Verified painters &amp; crew</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onOpenWorkersCategory(engineerCat?.id || 'wcat_engineer'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <HardHat className="w-5 h-5 text-[var(--cc-blue)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Engineer Directory</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Site engineers &amp; supervisors</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onOpenWorkersCategory(gypsumCat?.id || 'wcat_gypsum'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <HardHat className="w-5 h-5 text-[var(--cc-purple)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Gypsum Worker Directory</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Specialized ceiling &amp; drywall crew</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('workers'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Users className="w-5 h-5 text-[var(--cc-text-2)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Other Workers / Contacts</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{workers.length} total contacts</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                </>
              )}

              {activeCategoryModal === 'operations' && (
                <>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('visits'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Camera className="w-5 h-5 text-[var(--cc-purple)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Site Visit &amp; Inspection</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{siteVisits.length} visits logged</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('followups'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CalendarClock className="w-5 h-5 text-[var(--cc-amber)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Follow-up &amp; Reminder</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{followups.length} reminders set</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('activities'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Activity className="w-5 h-5 text-[var(--cc-cyan)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Activities &amp; Work Progress</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Live timeline &amp; logs</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                </>
              )}

              {activeCategoryModal === 'documents' && (
                <>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onOpenHistoryWithFilter({docType: 'quotation', status: 'All'}); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="w-5 h-5 text-[var(--cc-blue)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Quotation Management</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{quotations.length} quotations</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNewAgreement('customer'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileSignature className="w-5 h-5 text-[var(--cc-magenta)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Customer Agreement</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">11-section legal contract</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNewAgreement('painter'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <HardHat className="w-5 h-5 text-[#D97706] dark:text-[#FFB547] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Painter Agreement</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Subcontractor terms</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('documents'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderArchive className="w-5 h-5 text-[var(--cc-purple)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Document Management</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">{documents.length} stored files</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('design'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Palette className="w-5 h-5 text-[var(--cc-magenta)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Design Library</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">Color palettes &amp; references</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveCategoryModal(null); onNavigate('history'); }}
                    className="w-full flex items-center justify-between rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] p-3.5 text-left transition-colors min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderOpen className="w-5 h-5 text-[var(--cc-blue)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">Saved History</div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">All created documents</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0 ml-2" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Office Contact Modal */}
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
              <div>Shop no- 202, 2nd Floor, CPDL RB Mid Town Shopping Mall, Muradpur, Chattogram.</div>
              <div className="tabular-nums">Phone: 01937-634684</div>
              <div>Email: colourcat.helpline@gmail.com</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}