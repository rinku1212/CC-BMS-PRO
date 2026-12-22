import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {App as CapacitorApp} from '@capacitor/app';
import {Capacitor} from '@capacitor/core';
import {
  Bell,
  BookOpen,
  Briefcase,
  CalendarClock,
  Camera,
  ChevronDown,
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
  Search,
  Settings,
  Stethoscope,
  User,
  Users,
  X,
} from 'lucide-react';
import {ActivitiesHubView} from './components/ActivitiesHubView';
import {AgreementBuilder} from './components/AgreementBuilder';
import {AiBuildingDoctorView} from './components/AiBuildingDoctorView';
import {AuthGate} from './components/AuthGate';
import {CustomersView} from './components/CustomersView';
import {DashboardView, type HistoryFilterPreset} from './components/DashboardView';
import {DesignLibraryView} from './components/DesignLibraryView';
import {DocumentsView} from './components/DocumentsView';
import {FollowupsView} from './components/FollowupsView';
import {
  GlobalSearchModal,
  type GlobalSearchGroupKey,
} from './components/GlobalSearchModal';
import {KnowledgeLibraryView} from './components/KnowledgeLibraryView';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {ProjectsView} from './components/ProjectsView';
import {QuotationBuilder} from './components/QuotationBuilder';
import {SavedDocumentsView} from './components/SavedDocumentsView';
import {
  DEFAULT_INTEGRATIONS_CONFIG,
  SettingsCustomizationView,
  type IntegrationsConfig,
  type SettingsSubTab,
} from './components/SettingsCustomizationView';
import {SiteVisitsView} from './components/SiteVisitsView';
import {SplashBoot} from './components/SplashBoot';
import {WorkersView} from './components/WorkersView';
import {DEFAULT_DOC_SETTINGS} from './data/defaultSettings';
import {DEFAULT_FORM_SECTIONS} from './data/quotationFormSchema';
import {api} from './lib/api';
import {initializeAuthSession, logoutSession, useAuth} from './lib/auth';
import {getDhakaDateStr} from './lib/dhakaTime';
import {
  getDriveSessionSnapshot,
  subscribeDriveSession,
  type DriveSessionSnapshot,
} from './lib/googleDrive';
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
  GlobalSearchResultItem,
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
  const [mobileBusinessOpen, setMobileBusinessOpen] = useState(false);
  const [mobileOperationsOpen, setMobileOperationsOpen] = useState(false);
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
  const [settingsInitialSubTab, setSettingsInitialSubTab] =
    useState<SettingsSubTab>('document');
  const [knowledgeDeepLink, setKnowledgeDeepLink] = useState<{
    docId?: string | null;
    pageNumber?: number | null;
  }>({});
  const [doctorInitialDocId, setDoctorInitialDocId] = useState<string | null>(null);
  const [workersInitialCategoryId, setWorkersInitialCategoryId] = useState<string | null>(null);
  const [historyFilterPreset, setHistoryFilterPreset] = useState<HistoryFilterPreset | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [driveSession, setDriveSession] = useState<DriveSessionSnapshot>(() =>
    getDriveSessionSnapshot(),
  );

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
        const isLegacyStub =
          savedForm.length === 9 &&
          savedForm.every(
            (s: {id?: string; questions?: Array<{id?: string}>}, idx: number) =>
              s?.id === `section_${idx + 1}` &&
              Array.isArray(s.questions) &&
              s.questions.length === 9 &&
              s.questions[0]?.id === `q_${idx + 1}_1`,
          );
        if (!isLegacyStub) {
          setFormSections(savedForm as FormSection[]);
        }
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

  useEffect(() => {
    return subscribeDriveSession((next) => setDriveSession(next));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!auth.authenticated) return;
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setCreateMenuOpen(false);
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [auth.authenticated]);

  function closeHeaderMenus() {
    setCreateMenuOpen(false);
    setNotifOpen(false);
    setProfileMenuOpen(false);
  }

  function navigateTo(nextView: AppView) {
    setMobileMoreOpen(false);
    closeHeaderMenus();
    if (nextView !== 'visits') setVisitsPreselectedCustomer(null);
    if (nextView !== 'followups') setFollowupsPreselectedCustomer(null);
    if (nextView !== 'workers') setWorkersInitialCategoryId(null);
    if (nextView !== 'history') setHistoryFilterPreset(null);
    if (nextView === 'settings') setSettingsInitialSubTab('document');
    setView(nextView);
  }

  function openWorkersCategory(categoryId: string) {
    setMobileMoreOpen(false);
    closeHeaderMenus();
    setWorkersInitialCategoryId(categoryId);
    setView('workers');
  }

  function openHistoryWithFilter(preset: HistoryFilterPreset) {
    setMobileMoreOpen(false);
    closeHeaderMenus();
    setHistoryFilterPreset({...preset});
    setView('history');
  }

  function openSettingsSubTab(tab: SettingsSubTab) {
    setMobileMoreOpen(false);
    closeHeaderMenus();
    setSettingsInitialSubTab(tab);
    setView('settings');
  }

  function handleSelectSearchResult(group: GlobalSearchGroupKey, item: GlobalSearchResultItem) {
    closeHeaderMenus();
    if (group === 'quotations') {
      openEditQuotation(item.id);
      return;
    }
    if (group === 'agreements') {
      openEditAgreement(item.id);
      return;
    }
    if (group === 'customers') {
      navigateTo('customers');
      return;
    }
    if (group === 'projects') {
      navigateTo('projects');
      return;
    }
    if (group === 'documents') {
      navigateTo('documents');
      return;
    }
    if (group === 'workers') {
      navigateTo('workers');
    }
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

  type SidebarItem = {
    id: string;
    label: string;
    moduleKey: AppModuleId;
    Icon: React.ComponentType<{className?: string}>;
    badge?: number;
    active: boolean;
    onClick: () => void;
  };

  const sidebarGroups: Array<{heading: string; items: SidebarItem[]}> = [
    {
      heading: 'Overview',
      items: [
        {
          id: 'dashboard',
          label: 'Dashboard',
          moduleKey: 'dashboard',
          Icon: Home,
          active: view === 'dashboard',
          onClick: () => navigateTo('dashboard'),
        },
        {
          id: 'activities',
          label: 'Activities Hub',
          moduleKey: 'followups',
          Icon: Layers,
          active: view === 'activities',
          onClick: () => navigateTo('activities'),
        },
      ],
    },
    {
      heading: 'Operations',
      items: [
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
          id: 'followups',
          label: 'Follow-ups',
          moduleKey: 'followups',
          Icon: CalendarClock,
          badge: dueFollowups.length || undefined,
          active: view === 'followups',
          onClick: () => navigateTo('followups'),
        },
      ],
    },
    {
      heading: 'Documents & History',
      items: [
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
          id: 'documents',
          label: 'Documents',
          moduleKey: 'documents',
          Icon: FolderArchive,
          badge: documents.length || undefined,
          active: view === 'documents',
          onClick: () => navigateTo('documents'),
        },
        {
          id: 'history',
          label: 'Saved History',
          moduleKey: 'history',
          Icon: FolderOpen,
          active: view === 'history',
          onClick: () => navigateTo('history'),
        },
      ],
    },
    {
      heading: 'Knowledge & AI',
      items: [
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
      ],
    },
    {
      heading: 'System',
      items: [
        {
          id: 'settings',
          label: 'Settings',
          moduleKey: 'settings',
          Icon: Settings,
          active: view === 'settings',
          onClick: () => navigateTo('settings'),
        },
      ],
    },
  ];

  const userInitials = useMemo(() => {
    const src = (auth.user?.display_name || auth.user?.email || 'U').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [auth.user?.display_name, auth.user?.email]);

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

        {/* Grouped Navigation Items */}
        <nav
          aria-label="Primary Workspace Navigation"
          className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3"
        >
          {sidebarGroups.map((group) => (
            <div key={group.heading} className="space-y-0.5">
              {!sidebarCollapsed && (
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--cc-text-muted)]">
                  {group.heading}
                </div>
              )}
              {group.items.map((item) => {
                const mod = MODULE_THEME[item.moduleKey];
                const Icon = item.Icon;
                return (
                  <React.Fragment key={item.id}>
                    <button
                      type="button"
                      onClick={item.onClick}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={`w-full flex items-center ${
                        sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                      } py-2 rounded-xl text-xs font-semibold border transition-colors min-h-[40px] ${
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
                          className={`ml-2 text-[11px] font-mono tabular-nums ${
                            item.id === 'followups' && dueFollowups.length > 0
                              ? 'text-[var(--cc-amber)] font-bold'
                              : 'text-[var(--cc-text-muted)]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                    {item.id === 'workers' && !sidebarCollapsed && (
                      <div className="ml-6 pl-2.5 border-l border-[var(--cc-border)]/70 py-0.5 space-y-0.5">
                        {[
                          ['wcat_painter', 'Painter Directory'],
                          ['wcat_engineer', 'Engineer'],
                          ['wcat_gypsum', 'Gypsum'],
                        ].map(([catId, label]) => (
                          <button
                            key={catId}
                            type="button"
                            onClick={() => openWorkersCategory(catId)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
                              view === 'workers' && workersInitialCategoryId === catId
                                ? 'text-[var(--cc-amber)] bg-[var(--cc-surface-2)] font-semibold'
                                : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]/60'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          ))}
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
      <div
        className={`flex-1 min-w-0 flex flex-col min-h-[100dvh] ${
          view === 'dashboard' ? 'lg:h-[100dvh] lg:overflow-hidden' : ''
        }`}
      >
        {/* Top Bar (Compact 56px) */}
        <header className="no-print shrink-0 sticky top-0 z-30 h-14 border-b border-[var(--cc-border)] bg-[var(--cc-surface)]/95 backdrop-blur-md">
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

            {/* Right Zone: Search, AI Doctor, Notifications, Create (+), Theme, PWA, Profile */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {/* Global Search */}
              <button
                type="button"
                onClick={() => {
                  closeHeaderMenus();
                  setSearchOpen(true);
                }}
                title="Search workspace (Ctrl+K)"
                aria-label="Open global search"
                className="inline-flex items-center justify-center rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]/80 min-h-[40px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>

              {/* AI Building Doctor */}
              <button
                type="button"
                onClick={() => navigateTo('doctor')}
                title="AI Building Doctor"
                aria-label="Open AI Building Doctor"
                className={`inline-flex items-center justify-center rounded-xl border min-h-[40px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] transition-colors ${
                  view === 'doctor'
                    ? 'border-[var(--cc-cyan)]/50 bg-[var(--cc-cyan)]/10 text-[var(--cc-cyan)]'
                    : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:text-[var(--cc-cyan)]'
                }`}
              >
                <Stethoscope className="w-4 h-4" />
              </button>

              {/* Notifications Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setProfileMenuOpen(false);
                    setNotifOpen((v) => !v);
                  }}
                  title="Notifications & Due Follow-ups"
                  aria-label="Open notifications"
                  aria-expanded={notifOpen}
                  className="relative inline-flex items-center justify-center rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[40px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {dueFollowups.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--cc-amber)] text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                      {dueFollowups.length > 99 ? '99+' : dueFollowups.length}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-xl z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[var(--cc-border)] flex items-center justify-between">
                      <span className="text-xs font-bold text-[var(--cc-text)]">
                        Due Follow-ups ({dueFollowups.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => navigateTo('followups')}
                        className="text-[11px] font-semibold text-[var(--cc-blue)] hover:underline"
                      >
                        View all
                      </button>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-[var(--cc-border)]/70">
                      {dueFollowups.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-[var(--cc-text-muted)]">
                          No follow-ups due right now.
                        </div>
                      ) : (
                        dueFollowups.slice(0, 6).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setFollowupsPreselectedCustomer(f.customer_id || null);
                              setNotifOpen(false);
                              setView('followups');
                            }}
                            className="w-full text-left px-4 py-2.5 hover:bg-[var(--cc-surface-2)] transition-colors"
                          >
                            <div className="text-xs font-semibold text-[var(--cc-text)] truncate">
                              {f.title || f.purpose || 'Follow-up call'}
                            </div>
                            <div className="text-[11px] text-[var(--cc-text-muted)] truncate mt-0.5 tabular-nums">
                              {f.customer_name || 'Client'} · {f.due_date || 'Pending'}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Create New (+) Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    setProfileMenuOpen(false);
                    setCreateMenuOpen((v) => !v);
                  }}
                  aria-label="Create new record"
                  aria-expanded={createMenuOpen}
                  className="inline-flex items-center gap-1 rounded-xl cc-grad-blue px-2.5 sm:px-3 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-[38px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New</span>
                  <ChevronDown className="w-3 h-3 hidden sm:inline" />
                </button>
                {createMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-xl z-50 p-1.5 space-y-0.5">
                    {[
                      ['Quotation', FileText, () => openNewQuotation()],
                      ['Customer Agreement', FileSignature, () => openNewAgreement('customer')],
                      ['Painter Agreement', HardHat, () => openNewAgreement('painter')],
                      ['Customer', Users, () => navigateTo('customers')],
                      ['Project', Briefcase, () => navigateTo('projects')],
                      ['Worker Contact', HardHat, () => navigateTo('workers')],
                      ['Site Visit', Camera, () => navigateTo('visits')],
                      ['Document', FolderArchive, () => navigateTo('documents')],
                    ].map(([label, IconComp, action]) => {
                      const Ico = IconComp as React.ComponentType<{className?: string}>;
                      return (
                        <button
                          key={label as string}
                          type="button"
                          onClick={() => {
                            setCreateMenuOpen(false);
                            (action as () => void)();
                          }}
                          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] transition-colors min-h-[38px]"
                        >
                          <Ico className="w-3.5 h-3.5 text-[var(--cc-text-2)] shrink-0" />
                          <span className="truncate">{label as string}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="hidden sm:flex items-center gap-1">
                <ThemeSwitcher variant="compact" />
                <PWAInstallButton />
              </div>

              {/* Real Authenticated User Profile Menu */}
              {auth.user && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      setCreateMenuOpen(false);
                      setProfileMenuOpen((v) => !v);
                    }}
                    aria-label="Open account menu"
                    aria-expanded={profileMenuOpen}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] pl-1.5 pr-2 py-1 min-h-[40px] sm:min-h-[38px] hover:bg-[var(--cc-surface-2)]/80 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-lg cc-grad-blue text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                      {userInitials}
                    </span>
                    <span className="hidden xl:flex flex-col items-start leading-tight max-w-[120px]">
                      <span className="text-[11px] font-semibold text-[var(--cc-text)] truncate w-full">
                        {auth.user.display_name}
                      </span>
                      <span className="text-[10px] uppercase text-[var(--cc-text-muted)]">
                        {auth.user.role}
                      </span>
                    </span>
                  </button>
                  {profileMenuOpen && (
                    <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-xl z-50 overflow-hidden">
                      <div className="px-4 py-3 border-b border-[var(--cc-border)]">
                        <div className="text-xs font-bold text-[var(--cc-text)] truncate">
                          {auth.user.display_name}
                        </div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] truncate">
                          {auth.user.email}
                        </div>
                        <div className="text-[10px] font-semibold uppercase text-[var(--cc-blue)] mt-1">
                          {auth.user.role}
                        </div>
                      </div>
                      <div className="p-1.5 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => openSettingsSubTab('profile')}
                          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[38px]"
                        >
                          <User className="w-3.5 h-3.5 text-[var(--cc-text-2)]" />
                          <span>Profile &amp; Account</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openSettingsSubTab('notifications')}
                          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[38px]"
                        >
                          <Bell className="w-3.5 h-3.5 text-[var(--cc-text-2)]" />
                          <span>Notifications</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openSettingsSubTab('document')}
                          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[38px]"
                        >
                          <Settings className="w-3.5 h-3.5 text-[var(--cc-text-2)]" />
                          <span>Workspace Settings</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeHeaderMenus();
                            void logoutSession();
                          }}
                          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/10 min-h-[38px]"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {(notifOpen || createMenuOpen || profileMenuOpen) && (
          <button
            type="button"
            aria-label="Close open menu"
            tabIndex={-1}
            onClick={closeHeaderMenus}
            className="no-print fixed inset-0 z-20 cursor-default bg-transparent"
          />
        )}

        {loadError && (
          <div className="no-print mx-auto w-full max-w-7xl px-4 sm:px-6 pt-4">
            <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
              {loadError}
            </div>
          </div>
        )}

        {/* Active View Content */}
        <main
          className={`flex-1 min-w-0 min-h-0 ${
            view === 'dashboard' ? 'lg:overflow-hidden' : ''
          }`}
        >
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
              docSettings={docSettings}
              safeWebsiteUrl={safeWebsiteUrl}
              safeFacebookUrl={safeFacebookUrl}
              driveSession={{
                isSignedIn: driveSession.isSignedIn,
                email: driveSession.email || undefined,
              }}
              onNavigate={navigateTo}
              onOpenHistoryWithFilter={openHistoryWithFilter}
              onOpenWorkersCategory={openWorkersCategory}
              onNewQuotation={() => openNewQuotation()}
              onNewAgreement={openNewAgreement}
              onEditQuotation={openEditQuotation}
              onEditAgreement={openEditAgreement}
              onQuickAddCustomer={() => navigateTo('customers')}
              onQuickAddWorker={() => navigateTo('workers')}
              onQuickAddVisit={() => navigateTo('visits')}
              onQuickAddFollowup={() => navigateTo('followups')}
              onOpenDriveSettings={() => openSettingsSubTab('integrations')}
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
              initialFilterPreset={historyFilterPreset}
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
              initialCategoryId={workersInitialCategoryId}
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
              currentUserName={auth.user?.display_name || ''}
              currentUserEmail={auth.user?.email || ''}
              currentUserProvider={auth.user?.auth_provider || ''}
              onSignOut={() => void logoutSession()}
              onUpdateFormSections={handleUpdateFormSections}
              onUpdateDocSettings={handleUpdateDocSettings}
              onSaveIntegrationsConfig={handleSaveIntegrationsConfig}
              onRestored={refreshAll}
            />
          )}
        </main>
      </div>

      {/* Mobile Business Drawer */}
      {mobileBusinessOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end"
          onClick={() => setMobileBusinessOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-[var(--cc-surface)] p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] space-y-3 border-t border-[var(--cc-border)] shadow-2xl max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-[var(--cc-text)]">Business Management</div>
                <div className="text-[11px] text-[var(--cc-text-muted)]">Customers &amp; Project Portfolios</div>
              </div>
              <button
                type="button"
                onClick={() => setMobileBusinessOpen(false)}
                aria-label="Close business menu"
                className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--cc-text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs">
              <button
                type="button"
                onClick={() => { setMobileBusinessOpen(false); navigateTo('customers'); }}
                className="flex items-center gap-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 font-semibold text-left text-[var(--cc-text)] min-h-[48px]"
              >
                <Users className="w-5 h-5 text-[var(--cc-cyan)] shrink-0" />
                <div>
                  <div>Customer Database</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">{customers.length} total records</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => { setMobileBusinessOpen(false); navigateTo('projects'); }}
                className="flex items-center gap-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 font-semibold text-left text-[var(--cc-text)] min-h-[48px]"
              >
                <Briefcase className="w-5 h-5 text-[var(--cc-emerald)] shrink-0" />
                <div>
                  <div>Project Management</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">{projects.length} active projects</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Operations Drawer */}
      {mobileOperationsOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end"
          onClick={() => setMobileOperationsOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-[var(--cc-surface)] p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] space-y-3 border-t border-[var(--cc-border)] shadow-2xl max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-[var(--cc-text)]">Field Operations</div>
                <div className="text-[11px] text-[var(--cc-text-muted)]">Site visits &amp; reminders</div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOperationsOpen(false)}
                aria-label="Close operations menu"
                className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--cc-text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs">
              <button
                type="button"
                onClick={() => { setMobileOperationsOpen(false); navigateTo('visits'); }}
                className="flex items-center gap-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 font-semibold text-left text-[var(--cc-text)] min-h-[48px]"
              >
                <Camera className="w-5 h-5 text-[var(--cc-purple)] shrink-0" />
                <div>
                  <div>Site Visit &amp; Inspection</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">{siteVisits.length} visits logged</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => { setMobileOperationsOpen(false); navigateTo('followups'); }}
                className="flex items-center gap-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 font-semibold text-left text-[var(--cc-text)] min-h-[48px]"
              >
                <CalendarClock className="w-5 h-5 text-[var(--cc-amber)] shrink-0" />
                <div>
                  <div>Follow-up &amp; Reminder</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">{dueFollowups.length} due reminders</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => { setMobileOperationsOpen(false); navigateTo('activities'); }}
                className="flex items-center gap-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 font-semibold text-left text-[var(--cc-text)] min-h-[48px]"
              >
                <Layers className="w-5 h-5 text-[var(--cc-cyan)] shrink-0" />
                <div>
                  <div>Activities &amp; Work Progress</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">Live timeline hub</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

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
                  Workforce, Documents &amp; Settings
                </div>
                <div className="text-[11px] text-[var(--cc-text-muted)] truncate">
                  COLOUR CAT Workspace Modules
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
                onClick={() => { setMobileMoreOpen(false); navigateTo('workers'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <HardHat className="w-4 h-4 text-[var(--cc-amber)] shrink-0" />
                <span>Workforce / Workers ({workers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); navigateTo('documents'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <FolderArchive className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
                <span>Documents &amp; Files</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); navigateTo('history'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <FolderOpen className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                <span>Saved History</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); navigateTo('knowledge'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <BookOpen className="w-4 h-4 text-[var(--cc-emerald)] shrink-0" />
                <span>Knowledge Library</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); navigateTo('doctor'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Stethoscope className="w-4 h-4 text-[var(--cc-cyan)] shrink-0" />
                <span>AI Building Doctor</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); navigateTo('design'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Palette className="w-4 h-4 text-[var(--cc-magenta)] shrink-0" />
                <span>Design Library</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); navigateTo('settings'); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 font-semibold text-left text-[var(--cc-text)] min-h-[46px]"
              >
                <Settings className="w-4 h-4 text-[var(--cc-text-2)] shrink-0" />
                <span>Settings &amp; Drive</span>
              </button>
              <button
                type="button"
                onClick={() => { setMobileMoreOpen(false); void logoutSession(); }}
                className="flex items-center gap-2 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 p-3 font-semibold text-left text-[var(--cc-danger)] min-h-[46px]"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation (Exact 4 Primary Items: Home, Business, Operations, More) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--cc-border)] bg-[var(--cc-surface)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-14">
          <button
            type="button"
            onClick={() => {
              setMobileBusinessOpen(false);
              setMobileOperationsOpen(false);
              setMobileMoreOpen(false);
              navigateTo('dashboard');
            }}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              view === 'dashboard' ? 'text-[var(--cc-blue)]' : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Home className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Home</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOperationsOpen(false);
              setMobileMoreOpen(false);
              setMobileBusinessOpen((v) => !v);
            }}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              mobileBusinessOpen || ['customers', 'projects'].includes(view)
                ? 'text-[var(--cc-cyan)]'
                : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Users className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Business</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileBusinessOpen(false);
              setMobileMoreOpen(false);
              setMobileOperationsOpen((v) => !v);
            }}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              mobileOperationsOpen || ['visits', 'followups', 'activities'].includes(view)
                ? 'text-[var(--cc-purple)]'
                : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Camera className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">Operations</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileBusinessOpen(false);
              setMobileOperationsOpen(false);
              setMobileMoreOpen((v) => !v);
            }}
            className={`flex flex-col items-center justify-center px-0.5 text-[10px] font-semibold min-h-[48px] min-w-0 ${
              mobileMoreOpen ||
              ['workers', 'quotation', 'agreement', 'documents', 'knowledge', 'doctor', 'design', 'history', 'settings'].includes(view)
                ? 'text-[var(--cc-magenta)]'
                : 'text-[var(--cc-text-2)]'
            }`}
          >
            <Menu className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">More</span>
          </button>
        </div>
      </nav>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectResult={handleSelectSearchResult}
      />

      <OfflineIndicator />
    </div>
      </AuthGate>
    </>
  );
}
