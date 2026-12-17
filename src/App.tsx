import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {App as CapacitorApp} from '@capacitor/app';
import {Capacitor} from '@capacitor/core';
import {
  BookOpen,
  Briefcase,
  CalendarClock,
  Camera,
  FileSignature,
  FileText,
  FolderArchive,
  FolderOpen,
  HardHat,
  Home,
  Layers,
  LogOut,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import {ActivitiesHubView} from './components/ActivitiesHubView';
import {AgreementBuilder} from './components/AgreementBuilder';
import {AiBuildingDoctorView} from './components/AiBuildingDoctorView';
import {AuthGate} from './components/AuthGate';
import {CustomersView} from './components/CustomersView';
import {DashboardView} from './components/DashboardView';
import {DesignLibraryView} from './components/DesignLibraryView';
import {DocumentsView} from './components/DocumentsView';
import {FollowupsView} from './components/FollowupsView';
import {KnowledgeLibraryView} from './components/KnowledgeLibraryView';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {ProjectsView} from './components/ProjectsView';
import {QuotationBuilder} from './components/QuotationBuilder';
import {SavedDocumentsView} from './components/SavedDocumentsView';
import {
  DEFAULT_INTEGRATIONS_CONFIG,
  SettingsCustomizationView,
  type IntegrationsConfig,
} from './components/SettingsCustomizationView';
import {SiteVisitsView} from './components/SiteVisitsView';
import {SplashBoot} from './components/SplashBoot';
import {WorkersView} from './components/WorkersView';
import {DEFAULT_DOC_SETTINGS} from './data/defaultSettings';
import {DEFAULT_FORM_SECTIONS} from './data/quotationFormSchema';
import {api} from './lib/api';
import {initializeAuthSession, logoutSession, useAuth} from './lib/auth';
import {getDhakaDateStr} from './lib/dhakaTime';
import {MODULE_THEME, type AppModuleId} from './lib/moduleTheme';
import {ThemeSwitcher} from './lib/theme';
import type {
  AgreementCategory,
  AgreementSummary,
  CentralDocumentRecord,
  CustomerRecord,
  DocumentCustomizationSettings,
  FollowupRecord,
  FormSection,
  ProjectRecord,
  QuotationSummary,
  SiteVisitRecord,
  WorkerCategoryRecord,
  WorkerRecord,
} from './types';

type AppView =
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

export default function App() {
  const auth = useAuth();
  const [view, setView] = useState<AppView>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [bootFinished, setBootFinished] = useState(false);

  const [editingQuotationId, setEditingQuotationId] = useState<string | null>(null);
  const [quotationInitialTab, setQuotationInitialTab] = useState<'form' | 'preview'>('form');
  const [quotationCtx, setQuotationCtx] = useState<{
    customerId?: string | null;
    projectId?: string | null;
    siteVisitId?: string | null;
  }>({});

  const [editingAgreementId, setEditingAgreementId] = useState<string | null>(null);
  const [agreementInitialCategory, setAgreementInitialCategory] =
    useState<AgreementCategory>('customer');

  const [visitsPreselectedCustomer, setVisitsPreselectedCustomer] = useState<string | null>(null);
  const [followupsPreselectedCustomer, setFollowupsPreselectedCustomer] = useState<string | null>(
    null,
  );
  const [settingsInitialSubTab, setSettingsInitialSubTab] = useState<
    'document' | 'form' | 'backup' | 'integrations' | 'access' | 'cloudflare'
  >('document');
  const [knowledgeDeepLink, setKnowledgeDeepLink] = useState<{
    docId?: string | null;
    pageNumber?: number | null;
  }>({});
  const [doctorInitialDocId, setDoctorInitialDocId] = useState<string | null>(null);

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [siteVisits, setSiteVisits] = useState<SiteVisitRecord[]>([]);
  const [followups, setFollowups] = useState<FollowupRecord[]>([]);
  const [documents, setDocuments] = useState<CentralDocumentRecord[]>([]);
  const [quotations, setQuotations] = useState<QuotationSummary[]>([]);
  const [agreements, setAgreements] = useState<AgreementSummary[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [workerCategories, setWorkerCategories] = useState<WorkerCategoryRecord[]>([]);

  const [formSections, setFormSections] = useState<FormSection[]>(DEFAULT_FORM_SECTIONS);
  const [docSettings, setDocSettings] = useState<DocumentCustomizationSettings>(DEFAULT_DOC_SETTINGS);
  const [designFavorites, setDesignFavorites] = useState<string[]>([]);
  const [integrationsConfig, setIntegrationsConfig] = useState<IntegrationsConfig>(
    DEFAULT_INTEGRATIONS_CONFIG,
  );
  const [loadError, setLoadError] = useState('');

  const refreshAll = useCallback(async () => {
    try {
      setLoadError('');
      const [
        custRes,
        projRes,
        visitRes,
        fupRes,
        docRes,
        qtRes,
        agrRes,
        wrkRes,
        wcatRes,
        setRes,
      ] = await Promise.all([
        api.listCustomers(),
        api.listProjects(),
        api.listSiteVisits(),
        api.listFollowups(),
        api.listDocuments(),
        api.listQuotations(),
        api.listAgreements(),
        api.listWorkers(),
        api.listWorkerCategories(),
        api.getSettings(),
      ]);

      setCustomers(custRes.customers || []);
      setProjects(projRes.projects || []);
      setSiteVisits(visitRes.site_visits || []);
      setFollowups(fupRes.followups || []);
      setDocuments(docRes.documents || []);
      setQuotations(qtRes.quotations || []);
      setAgreements(agrRes.agreements || []);
      setWorkers(wrkRes.workers || []);
      setWorkerCategories(wcatRes.categories || []);

      const savedForm = setRes.settings?.form_schema;
      if (Array.isArray(savedForm) && savedForm.length > 0) {
        setFormSections(savedForm as FormSection[]);
      }
      const savedDoc = setRes.settings?.doc_settings;
      if (savedDoc && typeof savedDoc === 'object') {
        setDocSettings({
          ...DEFAULT_DOC_SETTINGS,
          ...(savedDoc as Partial<DocumentCustomizationSettings>),
        });
      }
      if (Array.isArray(setRes.settings?.design_favorites)) {
        setDesignFavorites(setRes.settings.design_favorites as string[]);
      }
      if (
        setRes.settings?.integrations_config &&
        typeof setRes.settings.integrations_config === 'object'
      ) {
        setIntegrationsConfig({
          ...DEFAULT_INTEGRATIONS_CONFIG,
          ...(setRes.settings.integrations_config as Partial<IntegrationsConfig>),
        });
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not connect to database.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    const minSplash = new Promise<void>((resolve) => setTimeout(resolve, 260));
    Promise.all([initializeAuthSession(), minSplash]).finally(() => {
      if (active) setBootFinished(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      if (mobileMoreOpen) {
        setMobileMoreOpen(false);
        return;
      }
      if (view !== 'dashboard') {
        setView('dashboard');
        return;
      }
      void CapacitorApp.exitApp();
    });
    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, [mobileMoreOpen, view]);

  useEffect(() => {
    if (auth.authenticated) {
      void refreshAll();
    } else {
      setCustomers([]);
      setProjects([]);
      setSiteVisits([]);
      setFollowups([]);
      setDocuments([]);
      setQuotations([]);
      setAgreements([]);
      setWorkers([]);
      setWorkerCategories([]);
      setLoadError('');
    }
  }, [auth.authenticated, refreshAll]);

  function navigateTo(nextView: AppView) {
    setMobileMoreOpen(false);
    if (nextView !== 'visits') setVisitsPreselectedCustomer(null);
    if (nextView !== 'followups') setFollowupsPreselectedCustomer(null);
    if (nextView === 'settings') setSettingsInitialSubTab('document');
    setView(nextView);
  }

  function openNewQuotation(ctx?: {
    customerId?: string | null;
    projectId?: string | null;
    siteVisitId?: string | null;
  }) {
    setMobileMoreOpen(false);
    setEditingQuotationId(null);
    setQuotationInitialTab('form');
    setQuotationCtx(ctx || {});
    setView('quotation');
  }

  function openEditQuotation(id: string) {
    setMobileMoreOpen(false);
    setEditingQuotationId(id);
    setQuotationInitialTab('form');
    setQuotationCtx({});
    setView('quotation');
  }

  function openPreviewQuotation(id: string) {
    setMobileMoreOpen(false);
    setEditingQuotationId(id);
    setQuotationInitialTab('preview');
    setQuotationCtx({});
    setView('quotation');
  }

  function openNewAgreement(cat: AgreementCategory = 'customer') {
    setMobileMoreOpen(false);
    setEditingAgreementId(null);
    setAgreementInitialCategory(cat);
    setView('agreement');
  }

  function openEditAgreement(id: string) {
    setMobileMoreOpen(false);
    setEditingAgreementId(id);
    setView('agreement');
  }

  async function handleUpdateFormSections(next: FormSection[]) {
    await api.saveSetting('form_schema', next);
    setFormSections(next);
  }

  async function handleUpdateDocSettings(next: DocumentCustomizationSettings) {
    await api.saveSetting('doc_settings', next);
    setDocSettings(next);
  }

  async function handleSaveDesignFavorites(ids: string[]) {
    await api.saveSetting('design_favorites', ids);
    setDesignFavorites(ids);
  }

  async function handleSaveIntegrationsConfig(cfg: IntegrationsConfig) {
    await api.saveSetting('integrations_config', cfg);
    setIntegrationsConfig(cfg);
  }

  const todayIso = getDhakaDateStr();
  const dueFollowups = useMemo(
    () =>
      followups
        .filter((f) => f.status === 'Pending' && (!f.due_date || f.due_date <= todayIso))
        .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || '')),
    [followups, todayIso],
  );

  const safeWebsiteUrl = useMemo(() => {
    try {
      const u = new URL(docSettings.websiteUrl || DEFAULT_DOC_SETTINGS.websiteUrl);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
    } catch {
      return '';
    }
  }, [docSettings.websiteUrl]);

  const safeFacebookUrl = useMemo(() => {
    try {
      const u = new URL(docSettings.facebookUrl || DEFAULT_DOC_SETTINGS.facebookUrl);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
    } catch {
      return '';
    }
  }, [docSettings.facebookUrl]);

  const activeMeta = MODULE_THEME[view as AppModuleId] || MODULE_THEME.dashboard;

  const sidebarItems: Array<{
    id: string;
    label: string;
    moduleKey: AppModuleId;
    Icon: React.ComponentType<{className?: string}>;
    badge?: number;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      moduleKey: 'dashboard',
      Icon: Home,
      active: view === 'dashboard',
      onClick: () => navigateTo('dashboard'),
    },
    {
      id: 'customers',
      label: 'Customers',
      moduleKey: 'customers',
      Icon: Users,
      badge: customers.length || undefined,
      active: view === 'customers',
      onClick: () => navigateTo('customers'),
    },
    {
      id: 'projects',
      label: 'Projects',
      moduleKey: 'projects',
      Icon: Briefcase,
      badge: projects.length || undefined,
      active: view === 'projects',
      onClick: () => navigateTo('projects'),
    },
    {
      id: 'workers',
      label: 'Worker Contact Book',
      moduleKey: 'workers',
      Icon: HardHat,
      badge: workers.length || undefined,
      active: view === 'workers',
      onClick: () => navigateTo('workers'),
    },
    {
      id: 'visits',
      label: 'Site Visits',
      moduleKey: 'visits',
      Icon: Camera,
      badge: siteVisits.length || undefined,
      active: view === 'visits',
      onClick: () => navigateTo('visits'),
    },
    {
      id: 'quotation',
      label: 'Quotations',
      moduleKey: 'quotation',
      Icon: FileText,
      active: view === 'quotation',
      onClick: () => openNewQuotation(),
    },
    {
      id: 'agreement_customer',
      label: 'Customer Agreement',
      moduleKey: 'agreement',
      Icon: FileSignature,
      active: view === 'agreement' && agreementInitialCategory === 'customer',
      onClick: () => openNewAgreement('customer'),
    },
    {
      id: 'agreement_painter',
      label: 'Painter Agreement',
      moduleKey: 'workers',
      Icon: HardHat,
      active: view === 'agreement' && agreementInitialCategory === 'painter',
      onClick: () => openNewAgreement('painter'),
    },
    {
      id: 'followups',
      label: 'Follow-ups',
      moduleKey: 'followups',
      Icon: CalendarClock,
      badge: dueFollowups.length || undefined,
      active: view === 'followups',
      onClick: () => navigateTo('followups'),
    },
    {
      id: 'documents',
      label: 'Documents',
      moduleKey: 'documents',
      Icon: FolderArchive,
      badge: documents.length || undefined,
      active: view === 'documents',
      onClick: () => navigateTo('documents'),
    },
    {
      id: 'knowledge',
      label: 'Knowledge Library',
      moduleKey: 'knowledge',
      Icon: BookOpen,
      active: view === 'knowledge',
      onClick: () => navigateTo('knowledge'),
    },
    {
      id: 'doctor',
      label: 'AI Building Doctor',
      moduleKey: 'doctor',
      Icon: Stethoscope,
      active: view === 'doctor',
      onClick: () => navigateTo('doctor'),
    },
    {
      id: 'design',
      label: 'Design Library',
      moduleKey: 'design',
      Icon: Palette,
      active: view === 'design',
      onClick: () => navigateTo('design'),
    },
    {
      id: 'history',
      label: 'Saved History',
      moduleKey: 'history',
      Icon: FolderOpen,
      active: view === 'history',
      onClick: () => navigateTo('history'),
    },
    {
      id: 'settings',
      label: 'Settings',
      moduleKey: 'settings',
      Icon: Settings,
      active: view === 'settings',
      onClick: () => navigateTo('settings'),
    },
  ];

  return (
    <>
      <SplashBoot visible={!bootFinished} />
      <AuthGate>
        <div className="min-h-[100dvh] bg-[var(--cc-bg)] text-[var(--cc-text)] flex">

      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 sticky top-0 h-screen border-r border-[var(--cc-border)] bg-[var(--cc-sidebar)] transition-all duration-200 ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        {/* Sidebar Brand Header */}
        <div
          className={`h-14 px-3.5 flex items-center border-b border-[var(--cc-border)] ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className="flex items-center min-w-0 text-left"
            >
              <div className="min-w-0">
                <div className="font-display text-sm font-bold tracking-tight text-[var(--cc-text)] truncate">
                  CC BMS PRO
                </div>
                <div className="text-[10px] font-medium text-[var(--cc-text-muted)] truncate">
                  COLOUR CAT Workspace
                </div>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] transition-colors"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Navigation Items */}
        <nav
          aria-label="Primary Workspace Navigation"
          className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1"
        >
          {sidebarItems.map((item) => {
            const mod = MODULE_THEME[item.moduleKey];
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                } py-2.5 rounded-xl text-xs font-semibold border transition-colors min-h-[42px] ${
                  item.active
                    ? mod.activeNavClass
                    : 'border-transparent text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.badge !== undefined && (
                  <span
                    className={`ml-2 rounded-md px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                      item.id === 'followups' && dueFollowups.length > 0
                        ? 'bg-[var(--cc-amber)]/20 text-[var(--cc-amber)] font-bold'
                        : 'bg-[var(--cc-surface-2)] text-[var(--cc-text-muted)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer Brand Note */}
        {!sidebarCollapsed && (
          <div className="p-3 border-t border-[var(--cc-border)] text-[11px] text-[var(--cc-text-muted)]">
            <div className="font-semibold text-[var(--cc-text-2)]">CC BMS PRO</div>
            <div className="truncate">One Platform. Complete Business Control.</div>
          </div>
        )}
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-[100dvh]">
        {/* Top Bar (Compact 56px) */}
        <header className="no-print sticky top-0 z-30 h-14 border-b border-[var(--cc-border)] bg-[var(--cc-surface)]/95 backdrop-blur-md">
          <div className="h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Zone: Brand on mobile, Active Module context on desktop */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => navigateTo('dashboard')}
                className="lg:hidden flex items-center gap-2 text-left min-w-0 min-h-[44px]"
              >
                <span className="font-display text-sm font-bold tracking-tight text-[var(--cc-text)] truncate">
                  CC BMS PRO
                </span>
              </button>

              <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                <span className={`rounded-lg px-2 py-1 text-xs font-bold ${activeMeta.badgeClass}`}>
                  {activeMeta.title}
                </span>
                <span className="text-xs text-[var(--cc-text-muted)] truncate">
                  {activeMeta.subtitle}
                </span>
              </div>
            </div>

            {/* Right Zone: User Role, Theme Switcher, PWA Install, Primary CTA */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {auth.user && (
                <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1 text-[11px]">
                  <span className="font-semibold text-[var(--cc-text)] max-w-[110px] truncate">
                    {auth.user.display_name}
                  </span>
                  <span className="rounded bg-[var(--cc-blue)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--cc-blue)]">
                    {auth.user.role}
                  </span>
                  <button
                    type="button"
                    onClick={() => void logoutSession()}
                    title="Sign out"
                    aria-label="Sign out"
                    className="ml-0.5 rounded p-1 text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)]"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <ThemeSwitcher variant="compact" />
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => openNewQuotation()}
                className="inline-flex items-center gap-1.5 rounded-xl cc-grad-blue px-3 sm:px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-[38px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Quotation</span>
                <span className="sm:hidden">Quote</span>
              </button>
            </div>
          </div>
        </header>

        {loadError && (
          <div className="no-print mx-auto w-full max-w-7xl px-4 sm:px-6 pt-4">
            <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
              {loadError}
            </div>
          </div>
        )}

        {/* Active View Content */}
        <main className="flex-1 min-w-0">
          {view === 'dashboard' && (
            <DashboardView
              customers={customers}
              projects={projects}
              siteVisits={siteVisits}
              followups={followups}
              documents={documents}
              quotations={quotations}
              agreements={agreements}
              workers={workers}
              workerCategories={workerCategories}
              safeWebsiteUrl={safeWebsiteUrl}
              safeFacebookUrl={safeFacebookUrl}
              onNavigate={(target) => navigateTo(target)}
              onNewQuotation={() => openNewQuotation()}
              onNewAgreement={(cat) => openNewAgreement(cat)}
              onEditQuotation={openEditQuotation}
              onEditAgreement={openEditAgreement}
              onQuickAddCustomer={() => navigateTo('customers')}
              onQuickAddWorker={() => navigateTo('workers')}
              onQuickAddVisit={() => navigateTo('visits')}
              onQuickAddFollowup={() => navigateTo('followups')}
              onOpenDriveSettings={() => {
                setSettingsInitialSubTab('integrations');
                setView('settings');
              }}
            />
          )}

          {view === 'projects' && (
            <ProjectsView
              projects={projects}
              customers={customers}
              quotations={quotations}
              agreements={agreements}
              siteVisits={siteVisits}
              followups={followups}
              onRefresh={refreshAll}
              onStartQuotationForProject={(cid, pid) =>
                openNewQuotation({customerId: cid, projectId: pid})
              }
              onOpenClients={() => navigateTo('customers')}
            />
          )}

          {view === 'activities' && (
            <ActivitiesHubView
              siteVisits={siteVisits}
              followups={followups}
              quotations={quotations}
              agreements={agreements}
              onNavigate={(target) => navigateTo(target)}
              onNewQuotation={() => openNewQuotation()}
              onNewAgreement={(cat) => openNewAgreement(cat)}
              onEditQuotation={openEditQuotation}
              onEditAgreement={openEditAgreement}
            />
          )}

          {view === 'quotation' && (
            <QuotationBuilder
              editingId={editingQuotationId}
              initialTab={quotationInitialTab}
              initialCustomerId={quotationCtx.customerId}
              initialProjectId={quotationCtx.projectId}
              initialSiteVisitId={quotationCtx.siteVisitId}
              formSections={formSections}
              settings={docSettings}
              customers={customers}
              projects={projects}
              siteVisits={siteVisits}
              onSaved={() => {
                refreshAll();
              }}
              onCustomersRefresh={refreshAll}
              onBack={() => navigateTo('dashboard')}
            />
          )}

          {view === 'agreement' && (
            <AgreementBuilder
              editingId={editingAgreementId}
              initialCategory={agreementInitialCategory}
              quotations={quotations}
              customers={customers}
              projects={projects}
              workers={workers}
              settings={docSettings}
              onSaved={() => {
                refreshAll();
              }}
              onBack={() => navigateTo('dashboard')}
            />
          )}

          {view === 'history' && (
            <SavedDocumentsView
              quotations={quotations}
              agreements={agreements}
              settings={docSettings}
              onEditQuotation={openEditQuotation}
              onPreviewQuotation={openPreviewQuotation}
              onEditAgreement={openEditAgreement}
              onRefresh={refreshAll}
            />
          )}

          {view === 'customers' && (
            <CustomersView
              customers={customers}
              quotations={quotations}
              agreements={agreements}
              projects={projects}
              siteVisits={siteVisits}
              followups={followups}
              onRefresh={refreshAll}
              onStartQuotationForCustomer={(cid, pid) =>
                openNewQuotation({customerId: cid, projectId: pid || null})
              }
              onEditQuotation={openEditQuotation}
              onEditAgreement={openEditAgreement}
              onOpenSiteVisitsForCustomer={(cid) => {
                setVisitsPreselectedCustomer(cid);
                setView('visits');
              }}
              onOpenFollowupsForCustomer={(cid) => {
                setFollowupsPreselectedCustomer(cid);
                setView('followups');
              }}
            />
          )}

          {view === 'workers' && (
            <WorkersView
              workers={workers}
              categories={workerCategories}
              customers={customers}
              projects={projects}
              siteVisits={siteVisits}
              agreements={agreements}
              onRefresh={refreshAll}
              onEditAgreement={openEditAgreement}
              onOpenDocuments={() => navigateTo('documents')}
            />
          )}

          {view === 'visits' && (
            <SiteVisitsView
              siteVisits={siteVisits}
              customers={customers}
              projects={projects}
              workers={workers}
              settings={docSettings}
              preselectedCustomerId={visitsPreselectedCustomer}
              onRefresh={refreshAll}
              onCreateQuotationFromVisit={(visit) =>
                openNewQuotation({
                  customerId: visit.customer_id,
                  projectId: visit.project_id,
                  siteVisitId: visit.id,
                })
              }
            />
          )}

          {view === 'followups' && (
            <FollowupsView
              followups={followups}
              customers={customers}
              projects={projects}
              quotations={quotations}
              agreements={agreements}
              siteVisits={siteVisits}
              preselectedCustomerId={followupsPreselectedCustomer}
              onRefresh={refreshAll}
            />
          )}

          {view === 'documents' && (
            <DocumentsView
              documents={documents}
              customers={customers}
              projects={projects}
              siteVisits={siteVisits}
              quotations={quotations}
              agreements={agreements}
              workers={workers}
              onRefresh={refreshAll}
              onOpenKnowledgeLibrary={() => navigateTo('knowledge')}
              onOpenAiDoctor={() => navigateTo('doctor')}
            />
          )}

          {view === 'knowledge' && (
            <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
              <KnowledgeLibraryView
                userRole={auth.user?.role || 'viewer'}
                initialDocId={knowledgeDeepLink.docId}
                initialPageNumber={knowledgeDeepLink.pageNumber}
                onClearDeepLink={() => setKnowledgeDeepLink({})}
                onOpenAiDoctor={(docId) => {
                  setDoctorInitialDocId(docId || null);
                  navigateTo('doctor');
                }}
              />
            </div>
          )}

          {view === 'doctor' && (
            <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
              <AiBuildingDoctorView
                initialDocId={doctorInitialDocId}
                onOpenKnowledgePage={(docId, pageNumber) => {
                  setKnowledgeDeepLink({docId, pageNumber});
                  navigateTo('knowledge');
                }}
                onOpenLibrary={() => navigateTo('knowledge')}
              />
            </div>
          )}

          {view === 'design' && (
            <DesignLibraryView
              savedFavorites={designFavorites}
              onSaveFavorites={handleSaveDesignFavorites}
              onOpenDriveSettings={() => {
                setSettingsInitialSubTab('integrations');
                setView('settings');
              }}
            />
          )}

          {view === 'settings' && (
            <SettingsCustomizationView
              formSections={formSections}
              docSettings={docSettings}
              initialSubTab={settingsInitialSubTab}
              integrationsConfig={integrationsConfig}
              currentUserRole={auth.user?.role || 'viewer'}
              currentUserId={auth.user?.id || ''}
              onUpdateFormSections={handleUpdateFormSections}
              onUpdateDocSettings={handleUpdateDocSettings}
              onSaveIntegrationsConfig={handleSaveIntegrationsConfig}
              onRestored={refreshAll}
            />
          )}
        </main>
      </div>

      {/* Mobile More Drawer */}
      {mobileMoreOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-[var(--cc-surface)] p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] space-y-3 border-t border-[var(--cc-border)] shadow-2xl max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-[var(--cc-text)] truncate">
                  CC BMS PRO Workspace
                </div>
                <div className="text-[11px] text-[var(--cc-text-muted)] truncate">
                  One Platform. Complete Business Control.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => openNewQuotation()}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <FileText className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                <span>New Quotation</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('workers')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <HardHat className="w-4 h-4 text-[var(--cc-amber)] shrink-0" />
                <span>Worker Book ({workers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => openNewAgreement('customer')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <FileSignature className="w-4 h-4 text-[var(--cc-magenta)] shrink-0" />
                <span>Customer Agr.</span>
              </button>
              <button
                type="button"
                onClick={() => openNewAgreement('painter')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <HardHat className="w-4 h-4 text-[var(--cc-amber)] shrink-0" />
                <span>Painter Agr.</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('visits')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Camera className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
                <span>Site Visits ({siteVisits.length})</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('followups')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <CalendarClock className="w-4 h-4 text-[var(--cc-amber)] shrink-0" />
                <span>Follow-ups ({dueFollowups.length})</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('documents')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <FolderArchive className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
                <span>Central Docs</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('knowledge')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <BookOpen className="w-4 h-4 text-[var(--cc-emerald)] shrink-0" />
                <span>Knowledge Lib.</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('doctor')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Stethoscope className="w-4 h-4 text-[var(--cc-cyan)] shrink-0" />
                <span>AI Doctor</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('design')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Palette className="w-4 h-4 text-[var(--cc-magenta)] shrink-0" />
                <span>Design Library</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('history')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <FolderOpen className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                <span>Saved History</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('settings')}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Settings className="w-4 h-4 text-[var(--cc-text-2)] shrink-0" />
                <span>Settings &amp; Drive</span>
              </button>
              <button
                type="button"
                onClick={() => void logoutSession()}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 p-3 font-semibold text-left text-[var(--cc-danger)] min-h-[46px]"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out ({auth.user?.role || ''})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation (Compact 56px + safe-area inset, exact 5 items: Home, Customers, Projects, Activities, More) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--cc-border)] bg-[var(--cc-surface)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14">
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              view === 'dashboard' ? 'text-[var(--cc-blue)]' : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Home className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Home</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('customers')}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              view === 'customers' ? 'text-[var(--cc-cyan)]' : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Users className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Customers</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('projects')}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              view === 'projects' ? 'text-[var(--cc-emerald)]' : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Briefcase className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Projects</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('activities')}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              view === 'activities' ? 'text-[var(--cc-cyan)]' : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Layers className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Activities</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              mobileMoreOpen ||
              ['workers', 'visits', 'quotation', 'agreement', 'followups', 'documents', 'knowledge', 'doctor', 'design', 'history', 'settings'].includes(view)
                ? 'text-[var(--cc-magenta)]'
                : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Menu className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">More</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />
    </div>
      </AuthGate>
    </>
  );
}
