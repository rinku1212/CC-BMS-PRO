import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  CalendarClock,
  Camera,
  FileSignature,
  FileText,
  FolderArchive,
  FolderOpen,
  Globe,
  HardHat,
  MessageSquare,
  Palette,
  Settings,
  Stethoscope,
  Users,
} from 'lucide-react';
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
  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 md:pt-7 space-y-6 cc-fade-in">
      {/* Category Header */}
      <div className="cc-card p-5 sm:p-6 relative overflow-hidden">
        <div aria-hidden="true" className="absolute -right-16 -top-16 w-48 h-48 rounded-full bg-[var(--cc-cyan)]/15 blur-2xl pointer-events-none" />
        <div className="relative">
          <span className="text-xs font-semibold text-[var(--cc-cyan)] uppercase tracking-wider">
            Workspace Hub &amp; Categories
          </span>
          <h1 className="mt-1 font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)]">
            Explore Categories &amp; Quick Workflows
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--cc-text-2)] max-w-2xl">
            Quickly navigate across Dashboard, Document Making, Knowledge Library, Project Details, Phone Book, AI Doctor, Design Gallery, and Contact Us.
          </p>
        </div>
      </div>

      {/* Category Section 1: Core Dashboard & Overview */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          1. Dashboard &amp; Overview
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-blue)] transition-colors group"
          >
            <div className="flex items-center gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[var(--cc-blue)]/15 text-[var(--cc-blue)] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-blue)] transition-colors">
                  Dashboard &amp; Business Metrics
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">
                  Live KPI cards, monthly trends &amp; operational queues
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('customers')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-cyan)] transition-colors group"
          >
            <div className="flex items-center gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[var(--cc-cyan)]/15 text-[var(--cc-cyan)] flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-cyan)] transition-colors">
                  Customer Database (CRM)
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">
                  Manage clients, priority tags &amp; project history
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>

      {/* Category Section 2: Document Making */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          2. Document Making &amp; Agreements
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={onNewQuotation}
            className="cc-card p-4 text-left flex flex-col justify-between hover:border-[var(--cc-blue)] transition-colors group min-h-[110px]"
          >
            <div className="flex items-center justify-between">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-blue)]/15 text-[var(--cc-blue)] flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
              <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-blue)] transition-colors mt-2">
                New Quotation Builder
              </div>
              <div className="text-xs text-[var(--cc-text-muted)]">
                Bilingual BOQ, auto-math &amp; PDF/Word export
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNewAgreement('customer')}
            className="cc-card p-4 text-left flex flex-col justify-between hover:border-[var(--cc-magenta)] transition-colors group min-h-[110px]"
          >
            <div className="flex items-center justify-between">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-magenta)]/15 text-[var(--cc-magenta)] flex items-center justify-center">
                <FileSignature className="w-4 h-4" />
              </div>
              <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-magenta)] transition-colors mt-2">
                Customer Agreement
              </div>
              <div className="text-xs text-[var(--cc-text-muted)]">
                Stamp paper / Letterhead contract clauses
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNewAgreement('painter')}
            className="cc-card p-4 text-left flex flex-col justify-between hover:border-[var(--cc-amber)] transition-colors group min-h-[110px]"
          >
            <div className="flex items-center justify-between">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-amber)]/15 text-[var(--cc-amber)] flex items-center justify-center">
                <HardHat className="w-4 h-4" />
              </div>
              <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-amber)] transition-colors mt-2">
                Painter Agreement
              </div>
              <div className="text-xs text-[var(--cc-text-muted)]">
                Worker engagement &amp; daily/contract rates
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Category Section 3: Project Details & Field Operations */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          3. Project Details &amp; Field Operations
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-emerald)] transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-emerald)]/15 text-[var(--cc-emerald)] flex items-center justify-center shrink-0">
                <Briefcase className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-emerald)]">
                  Project Details
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">Tracking &amp; site status</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('visits')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-purple)] transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-purple)]/15 text-[var(--cc-purple)] flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-purple)]">
                  Site Visit Logs
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">{siteVisits.length} inspections</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('followups')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-amber)] transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-amber)]/15 text-[var(--cc-amber)] flex items-center justify-center shrink-0">
                <CalendarClock className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-amber)]">
                  Follow-up Queue
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">{followups.length} tasks</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)]" />
          </button>
        </div>
      </div>

      {/* Category Section 4: Phone Book & Workers */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          4. Phone Book &amp; Workers Directory
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('workers')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-amber)] transition-colors group"
          >
            <div className="flex items-center gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[var(--cc-amber)]/15 text-[var(--cc-amber)] flex items-center justify-center shrink-0">
                <HardHat className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-amber)]">
                  Phone Book &amp; Workers Directory
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">
                  Painters, engineers, daily rates &amp; contact picker
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-purple)] transition-colors group"
          >
            <div className="flex items-center gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[var(--cc-purple)]/15 text-[var(--cc-purple)] flex items-center justify-center shrink-0">
                <FolderArchive className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-purple)]">
                  Central Document Archive
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">
                  All uploaded PDFs, photos &amp; files
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>

      {/* Category Section 5: Knowledge Library & AI Doctor */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          5. Knowledge Library &amp; AI Doctor
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('knowledge')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-emerald)] transition-colors group"
          >
            <div className="flex items-center gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[var(--cc-emerald)]/15 text-[var(--cc-emerald)] flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-emerald)]">
                  Knowledge Library
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">
                  Technical handbooks, waterproofing manuals &amp; specs
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('doctor')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-cyan)] transition-colors group"
          >
            <div className="flex items-center gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[var(--cc-cyan)]/15 text-[var(--cc-cyan)] flex items-center justify-center shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-cyan)]">
                  AI Building Doctor
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">
                  Groundes diagnosis for dampness, salt &amp; peeling
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)] group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>

      {/* Category Section 6: Design Gallery & Contact Us */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
          6. Design Gallery &amp; Contact Us
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('design')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-magenta)] transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-magenta)]/15 text-[var(--cc-magenta)] flex items-center justify-center shrink-0">
                <Palette className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-magenta)]">
                  Design Gallery
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">Google Drive inspiration</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-blue)] transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-blue)]/15 text-[var(--cc-blue)] flex items-center justify-center shrink-0">
                <FolderOpen className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-blue)]">
                  Saved History
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">Past quotations</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="cc-card p-4 text-left flex items-center justify-between hover:border-[var(--cc-blue)] transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-[var(--cc-surface-2)] text-[var(--cc-text)] flex items-center justify-center shrink-0 border border-[var(--cc-border)]">
                <Settings className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-[var(--cc-text)] group-hover:text-[var(--cc-blue)]">
                  Contact Us &amp; Settings
                </div>
                <div className="text-xs text-[var(--cc-text-muted)]">Office, helpline &amp; drive</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--cc-text-muted)]" />
          </button>
        </div>
      </div>
    </div>
  );
};
