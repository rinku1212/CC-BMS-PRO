import React, {useEffect, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Check,
  Cloud,
  Download,
  ExternalLink,
  Globe,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react';
import {ThemeSwitcher} from '../lib/theme';
import {
  DEFAULT_DOC_SETTINGS,
  QUOTATION_SECTION_LABELS,
} from '../data/defaultSettings';
import {DEFAULT_FORM_SECTIONS} from '../data/quotationFormSchema';
import {api} from '../lib/api';
import type {AppUserRole} from '../lib/auth';
import {getDhakaDateStr} from '../lib/dhakaTime';
import {validateEmailOptional} from '../lib/formValidation';
import {
  changeDriveAccount,
  connectDriveAccount,
  disconnectDriveAccount,
  DRIVE_ROOT_FOLDER_NAME,
  EXACT_DESIGN_CATEGORIES,
  getDriveSessionSnapshot,
  reconnectDriveAccount,
  subscribeDriveSession,
  syncActiveUserDriveFolders,
  toDriveIntegrationError,
  type DriveErrorCode,
  type DriveSessionSnapshot,
} from '../lib/googleDrive';
import type {
  AgreementPageSetup,
  DocumentCustomizationSettings,
  DocumentFormatPref,
  DocumentLanguage,
  FormQuestion,
  FormSection,
  QuestionFieldType,
  QuotationLengthMode,
} from '../types';

export interface IntegrationsConfig {
  replyToEmail: string;
  notificationEmail: string;
  companyFooterNote: string;
  autoSyncDrive: boolean;
}

export const DEFAULT_INTEGRATIONS_CONFIG: IntegrationsConfig = {
  replyToEmail: 'colourcat.helpline@gmail.com',
  notificationEmail: 'colourcat.helpline@gmail.com',
  companyFooterNote: 'COLOUR CAT — Painting & Decoration Agency, Chattogram',
  autoSyncDrive: false,
};

export type SettingsSubTab =
  | 'profile'
  | 'document'
  | 'form'
  | 'notifications'
  | 'integrations'
  | 'backup'
  | 'access'
  | 'cloudflare';

interface NotificationPrefs {
  dueFollowupBadge: boolean;
  overdueAlertBanner: boolean;
  dailySummaryHint: boolean;
}

const NOTIF_PREFS_KEY = 'cc_bms_notif_prefs';

function loadNotifPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
      return {
        dueFollowupBadge: parsed.dueFollowupBadge !== false,
        overdueAlertBanner: parsed.overdueAlertBanner !== false,
        dailySummaryHint: parsed.dailySummaryHint !== false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {dueFollowupBadge: true, overdueAlertBanner: true, dailySummaryHint: true};
}

interface Props {
  formSections: FormSection[];
  docSettings: DocumentCustomizationSettings;
  initialSubTab?: SettingsSubTab;
  integrationsConfig?: IntegrationsConfig;
  currentUserRole?: AppUserRole;
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmail?: string;
  currentUserProvider?: string;
  onSignOut?: () => void;
  onUpdateFormSections: (sections: FormSection[]) => Promise<void>;
  onUpdateDocSettings: (settings: DocumentCustomizationSettings) => Promise<void>;
  onSaveIntegrationsConfig?: (cfg: IntegrationsConfig) => Promise<void>;
  onRestored: () => void;
}

export const SettingsCustomizationView: React.FC<Props> = ({
  formSections,
  docSettings,
  initialSubTab = 'document',
  integrationsConfig = DEFAULT_INTEGRATIONS_CONFIG,
  currentUserRole = 'admin',
  currentUserId = '',
  currentUserName = '',
  currentUserEmail = '',
  currentUserProvider = '',
  onSignOut,
  onUpdateFormSections,
  onUpdateDocSettings,
  onSaveIntegrationsConfig,
  onRestored,
}) => {
  const isAdmin = currentUserRole === 'admin';
  const [subTab, setSubTab] = useState<SettingsSubTab>(initialSubTab);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => loadNotifPrefs());
  const [localSettings, setLocalSettings] = useState<DocumentCustomizationSettings>(docSettings);
  const [localSections, setLocalSections] = useState<FormSection[]>(formSections);
  const [localIntConfig, setLocalIntConfig] = useState<IntegrationsConfig>(integrationsConfig);
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    formSections[0]?.id || 'sec_client_project',
  );

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Access Control & Users state (Admin Only)
  const [users, setUsers] = useState<
    Array<{
      id: string;
      email: string;
      display_name: string;
      role: AppUserRole;
      status: 'active' | 'disabled';
      auth_provider: string;
      last_login_at: string;
    }>
  >([]);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<AppUserRole>('staff');
  const [newUserProvider, setNewUserProvider] = useState<'password' | 'firebase'>('password');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [reconcileResult, setReconcileResult] = useState<{
    missingIds: string[];
    orphanFiles: string[];
    deletedOrphans: string[];
  } | null>(null);

  // Per-user Drive Auth state
  const [driveSession, setDriveSession] = useState<DriveSessionSnapshot>(() =>
    getDriveSessionSnapshot(),
  );
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveError, setDriveError] = useState<{message: string; code?: DriveErrorCode} | null>(
    null,
  );

  // Restore confirmation state
  const [pendingBackup, setPendingBackup] = useState<Record<string, unknown> | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setLocalSettings(docSettings);
  }, [docSettings]);

  useEffect(() => {
    setLocalSections(formSections);
  }, [formSections]);

  useEffect(() => {
    setLocalIntConfig(integrationsConfig);
  }, [integrationsConfig]);

  useEffect(() => {
    return subscribeDriveSession((next) => {
      setDriveSession(next);
    });
  }, []);

  useEffect(() => {
    if (isAdmin && subTab === 'access') {
      api
        .listAuthUsers()
        .then((res) => setUsers(res.users || []))
        .catch((e) => setErr(e instanceof Error ? e.message : 'Could not load users.'));
    }
  }, [isAdmin, subTab]);

  async function handleCreateAuthUser(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    setSaving(true);
    try {
      await api.createAuthUser({
        email: newUserEmail,
        display_name: newUserName,
        role: newUserRole,
        auth_provider: newUserProvider,
        password: newUserProvider === 'password' ? newUserPassword : '',
      });
      setNewUserEmail('');
      setNewUserName('');
      setNewUserPassword('');
      const refreshed = await api.listAuthUsers();
      setUsers(refreshed.users || []);
      setMsg('Workspace user added successfully.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to create user.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateUserRoleOrStatus(
    id: string,
    patch: Partial<{role: AppUserRole; status: 'active' | 'disabled'}>,
  ) {
    setErr('');
    setMsg('');
    try {
      await api.updateAuthUser(id, patch);
      const refreshed = await api.listAuthUsers();
      setUsers(refreshed.users || []);
      setMsg('User access updated.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to update user.');
    }
  }

  async function handleReconcileDocuments(cleanupOrphans: boolean) {
    setErr('');
    setMsg('');
    setSaving(true);
    try {
      const res = await api.reconcileDocuments(cleanupOrphans);
      setReconcileResult(res);
      setMsg(
        cleanupOrphans
          ? `Reconciliation complete. Deleted ${res.deletedOrphans.length} orphan file(s).`
          : `Reconciliation complete: ${res.missingIds.length} missing, ${res.orphanFiles.length} orphan file(s).`,
      );
      onRestored();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Document reconciliation failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConnectDriveAccount() {
    setErr('');
    setMsg('');
    setDriveError(null);
    setDriveBusy(true);
    try {
      const next = await connectDriveAccount();
      setMsg(
        `Connected ${next.email || 'Google Account'} and verified ${DRIVE_ROOT_FOLDER_NAME} with 10 category folders.`,
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setDriveError({message: parsed.message, code: parsed.code});
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleReconnectDriveAccount(requestConsent = false) {
    setErr('');
    setMsg('');
    setDriveError(null);
    setDriveBusy(true);
    try {
      const next = await reconnectDriveAccount({requestConsent});
      setMsg(
        `Reconnected ${next.email || 'Google Account'} and synced ${DRIVE_ROOT_FOLDER_NAME} folders.`,
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setDriveError({message: parsed.message, code: parsed.code});
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleChangeDriveAccount() {
    setErr('');
    setMsg('');
    setDriveError(null);
    setDriveBusy(true);
    try {
      const next = await changeDriveAccount();
      setMsg(
        `Switched to ${next.email || 'Google Account'} and verified ${DRIVE_ROOT_FOLDER_NAME} folders.`,
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setDriveError({message: parsed.message, code: parsed.code});
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleSyncDriveFoldersOnly() {
    setErr('');
    setMsg('');
    setDriveError(null);
    setDriveBusy(true);
    try {
      await syncActiveUserDriveFolders();
      setMsg(`Synced "${DRIVE_ROOT_FOLDER_NAME}" and all 10 design folders.`);
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setDriveError({message: parsed.message, code: parsed.code});
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleSignOutDrive() {
    setErr('');
    setMsg('');
    setDriveError(null);
    setDriveBusy(true);
    try {
      await disconnectDriveAccount();
      setMsg(
        'Disconnected Google Account from this app. No files or folders were deleted from Google Drive.',
      );
    } catch (e) {
      const parsed = toDriveIntegrationError(e);
      setDriveError({message: parsed.message, code: parsed.code});
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleSaveIntegrationsConfig() {
    setErr('');
    setMsg('');
    const replyErr = validateEmailOptional(localIntConfig.replyToEmail, 'Reply-To Email');
    if (replyErr) {
      setErr(replyErr);
      return;
    }
    const notifErr = validateEmailOptional(localIntConfig.notificationEmail, 'Notification Copy Email');
    if (notifErr) {
      setErr(notifErr);
      return;
    }
    setSaving(true);
    try {
      if (onSaveIntegrationsConfig) {
        await onSaveIntegrationsConfig(localIntConfig);
      } else {
        await api.saveSetting('integrations_config', localIntConfig);
      }
      setMsg('Email & integration defaults saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save integration defaults.');
    } finally {
      setSaving(false);
    }
  }

  function isValidExternalHttpUrl(raw: string): boolean {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return true;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  async function saveDocSettings() {
    setSaving(true);
    setErr('');
    setMsg('');
    if (!isValidExternalHttpUrl(localSettings.websiteUrl || '')) {
      setErr('Official Website URL must start with http:// or https://.');
      setSaving(false);
      return;
    }
    if (!isValidExternalHttpUrl(localSettings.facebookUrl || '')) {
      setErr('Official Facebook Page URL must start with http:// or https://.');
      setSaving(false);
      return;
    }
    try {
      await onUpdateDocSettings(localSettings);
      setMsg('Document & Business Profile settings saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save document settings.');
    } finally {
      setSaving(false);
    }
  }

  async function resetDocSettings() {
    setLocalSettings(DEFAULT_DOC_SETTINGS);
    await onUpdateDocSettings(DEFAULT_DOC_SETTINGS);
    setMsg('Restored default document settings.');
  }

  async function saveFormSchema() {
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await onUpdateFormSections(localSections);
      setMsg('Form customization saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save form customization.');
    } finally {
      setSaving(false);
    }
  }

  async function restoreDefaultFormSchema() {
    setLocalSections(DEFAULT_FORM_SECTIONS);
    await onUpdateFormSections(DEFAULT_FORM_SECTIONS);
    setMsg('Restored original 81-question master form.');
  }

  async function handleExportBackup() {
    setErr('');
    try {
      const backup = await api.downloadBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `COLOUR_CAT_Backup_${getDhakaDateStr()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMsg('Backup downloaded successfully.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Backup export failed.');
    }
  }

  function handleBackupFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setErr('');
    setConfirmOverwrite(false);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const isNativeBackup = Array.isArray(parsed.customers) && Array.isArray(parsed.quotations);
        const isV3HtmlBackup =
          parsed &&
          parsed.app === 'colourcat-quotation' &&
          Array.isArray(parsed.customers) &&
          Array.isArray(parsed.issued);
        if (!isNativeBackup && !isV3HtmlBackup) {
          setErr('Selected file is not a valid COLOUR CAT backup JSON.');
          return;
        }
        setPendingBackup(parsed);
      } catch {
        setErr('Could not parse backup JSON file.');
      }
    };
    reader.readAsText(file);
  }

  async function handleConfirmRestore() {
    if (!pendingBackup) return;
    if (restoreMode === 'overwrite' && !confirmOverwrite) {
      setErr('Please confirm that you want to replace existing records before restoring.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      const res = await api.restoreBackup(pendingBackup, restoreMode);
      setPendingBackup(null);
      setConfirmOverwrite(false);
      onRestored();
      setMsg(
        `Restore complete: ${res.counts.customers} customers, ${res.counts.quotations} quotations, ${res.counts.agreements} agreements.`,
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setSaving(false);
    }
  }

  const activeSection = localSections.find((s) => s.id === selectedSectionId) || localSections[0];

  function updateQuestion(qId: string, patch: Partial<FormQuestion>) {
    setLocalSections((prev) =>
      prev.map((sec) =>
        sec.id !== activeSection.id
          ? sec
          : {
              ...sec,
              questions: sec.questions.map((q) => (q.id === qId ? {...q, ...patch} : q)),
            },
      ),
    );
  }

  function moveQuestion(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= activeSection.questions.length) return;
    setLocalSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== activeSection.id) return sec;
        const copy = [...sec.questions];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item);
        return {...sec, questions: copy};
      }),
    );
  }

  function addCustomQuestion() {
    const newQ: FormQuestion = {
      id: `custom_${Date.now().toString(36)}`,
      type: 'text',
      labelEn: 'New custom question',
      labelBn: 'নতুন প্রশ্ন',
      required: false,
      isCustom: true,
    };
    setLocalSections((prev) =>
      prev.map((sec) =>
        sec.id === activeSection.id ? {...sec, questions: [...sec.questions, newQ]} : sec,
      ),
    );
  }

  function deleteCustomQuestion(qId: string) {
    setLocalSections((prev) =>
      prev.map((sec) =>
        sec.id === activeSection.id
          ? {...sec, questions: sec.questions.filter((q) => q.id !== qId)}
          : sec,
      ),
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
      <div className="mb-5">
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)]">
          Settings &amp; Customization
        </h1>
        <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
          Manage CC BMS PRO appearance, document defaults, master form builder, Google Drive accounts, backup/restore, and deployment setup.
        </p>
      </div>

      {err && (
        <div className="mb-4 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          {err}
        </div>
      )}
      {msg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--cc-success)]/40 bg-[var(--cc-success)]/10 px-4 py-3 text-sm text-[var(--cc-success)]">
          <Check className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="mb-5 flex flex-nowrap lg:flex-wrap gap-1 rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 w-full lg:w-fit max-w-full overflow-x-auto">
        {(
          [
            ['profile', 'Profile & Account'],
            ['document', 'Appearance & Document Defaults'],
            ['form', 'Form Builder (81 Questions)'],
            ['notifications', 'Notifications'],
            ['integrations', 'Google Drive & Email'],
            ['backup', 'Backup & Restore'],
            ...(isAdmin ? [['access', 'Access Control & Users'] as const] : []),
            ['cloudflare', 'Cloudflare Setup'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[40px] sm:min-h-[38px] ${
              subTab === id
                ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {!isAdmin && (
        <div className="mb-4 rounded-xl border border-[var(--cc-amber)]/40 bg-[var(--cc-amber)]/10 px-4 py-2.5 text-xs text-[var(--cc-text-2)]">
          Signed in as <strong className="uppercase">{currentUserRole}</strong>. Saving workspace
          defaults, backups, restores, and user roles requires an Administrator account.
        </div>
      )}

      {/* DOCUMENT CUSTOMIZATION & APPEARANCE */}
      {subTab === 'document' && (
        <div className="space-y-5">
          {/* Appearance & Theme Mode */}
          <section className="cc-card p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)]">
                  Appearance &amp; Theme Mode
                </h2>
                <p className="text-xs text-[var(--cc-text-2)] mt-0.5">
                  Switch cleanly between Premium Light, Vibrant Aurora Dark, or System Default.
                </p>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2">
                <img
                  src="/assets/aistudio/colourcat_logo1_f1175d71.png"
                  alt="COLOUR CAT Emblem"
                  className="h-7 w-7 rounded bg-white p-0.5 object-contain"
                  referrerPolicy="no-referrer"
                />
                <div className="text-xs">
                  <div className="font-bold text-[var(--cc-text)]">CC BMS PRO</div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">
                    One Platform. Complete Business Control.
                  </div>
                </div>
              </div>
            </div>
            <ThemeSwitcher variant="cards" />
          </section>

          <section className="cc-card p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Defaults, Signatory &amp; Company Details
              </h2>
              <button
                type="button"
                onClick={resetDocSettings}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[38px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to Default
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Language
                </label>
                <select
                  value={localSettings.defaultLanguage}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultLanguage: e.target.value as DocumentLanguage,
                    }))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="English">English</option>
                  <option value="Bangla">Bangla</option>
                  <option value="Both">Both</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Length
                </label>
                <select
                  value={localSettings.defaultLengthMode}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultLengthMode: e.target.value as QuotationLengthMode,
                    }))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="Full">Full Quotation</option>
                  <option value="Short">Short Quotation</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Format
                </label>
                <select
                  value={localSettings.defaultFormatPref}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultFormatPref: e.target.value as DocumentFormatPref,
                    }))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="DOCX">Word (DOCX)</option>
                  <option value="PDF">PDF</option>
                  <option value="Both">Both</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Agreement Setup
                </label>
                <select
                  value={localSettings.defaultAgreementPageSetup}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultAgreementPageSetup: e.target.value as AgreementPageSetup,
                    }))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="stamp_paper">Stamp Paper (210×337mm + A4)</option>
                  <option value="letterhead_a4">COLOUR CAT Letterhead (A4)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Signatory Name
                </label>
                <input
                  type="text"
                  value={localSettings.signatoryName}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, signatoryName: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Signatory Title
                </label>
                <input
                  type="text"
                  value={localSettings.signatoryTitle}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, signatoryTitle: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Area Code
                </label>
                <input
                  type="text"
                  value={localSettings.defaultAreaCode}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, defaultAreaCode: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Office Address
                </label>
                <input
                  type="text"
                  value={localSettings.officeAddress}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, officeAddress: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Contact Number
                </label>
                <input
                  type="text"
                  value={localSettings.mobileBody}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, mobileBody: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>

            {/* Business Profile & Official Digital Links */}
            <div className="cc-card-2 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src="/assets/aistudio/colourcat_logo_cc2d5666.png"
                    alt="COLOUR CAT Official Logo"
                    className="h-12 w-auto object-contain rounded-lg bg-white px-2 py-1 border border-[var(--cc-border)] shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[var(--cc-text)] break-words">
                      {localSettings.companyName || 'COLOUR CAT'} — Business Profile
                    </div>
                    <div className="text-xs text-[var(--cc-text-muted)] break-words">
                      {localSettings.officeAddress} · {localSettings.mobileBody}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isValidExternalHttpUrl(localSettings.websiteUrl || '') &&
                    localSettings.websiteUrl && (
                      <a
                        href={localSettings.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors"
                      >
                        <Globe className="w-3.5 h-3.5 text-[var(--cc-amber)]" />
                        <span>Open Website</span>
                        <ExternalLink className="w-3 h-3 text-[var(--cc-text-muted)]" />
                      </a>
                    )}
                  {isValidExternalHttpUrl(localSettings.facebookUrl || '') &&
                    localSettings.facebookUrl && (
                      <a
                        href={localSettings.facebookUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors"
                      >
                        <svg
                          className="w-3.5 h-3.5 text-[#1877F2]"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.52 1.49-3.91 3.78-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.44 2.91h-2.34V22c4.78-.76 8.44-4.92 8.44-9.94Z" />
                        </svg>
                        <span>Open Facebook</span>
                        <ExternalLink className="w-3 h-3 text-[var(--cc-text-muted)]" />
                      </a>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Official Website URL
                  </label>
                  <input
                    type="url"
                    value={localSettings.websiteUrl || ''}
                    onChange={(e) =>
                      setLocalSettings((s) => ({...s, websiteUrl: e.target.value}))
                    }
                    placeholder="https://colourcat.pages.dev/"
                    className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Official Facebook Page URL
                  </label>
                  <input
                    type="url"
                    value={localSettings.facebookUrl || ''}
                    onChange={(e) =>
                      setLocalSettings((s) => ({...s, facebookUrl: e.target.value}))
                    }
                    placeholder="https://web.facebook.com/colourcat.bd"
                    className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold text-[var(--cc-text)] mb-2">
                Quotation Section Visibility (Optional sections can be toggled safely)
              </h3>
              <div className="flex flex-wrap gap-2">
                {Object.entries(QUOTATION_SECTION_LABELS).map(([secKey, lbl]) => {
                  const isHidden = localSettings.hiddenQuotationSections.includes(secKey);
                  return (
                    <button
                      key={secKey}
                      type="button"
                      onClick={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          hiddenQuotationSections: isHidden
                            ? s.hiddenQuotationSections.filter((k) => k !== secKey)
                            : [...s.hiddenQuotationSections, secKey],
                        }))
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
                        !isHidden
                          ? 'cc-grad-blue border-transparent text-white shadow-xs'
                          : 'bg-[var(--cc-surface-2)] border-[var(--cc-border)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]'
                      }`}
                    >
                      {!isHidden ? 'Visible: ' : 'Hidden: '}
                      {lbl.en}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Commercial Terms (English — one per line)
                </label>
                <textarea
                  rows={5}
                  value={localSettings.defaultTermsEn.join('\n')}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultTermsEn: e.target.value.split('\n').filter(Boolean),
                    }))
                  }
                  className="cc-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Commercial Terms (Bangla — one per line)
                </label>
                <textarea
                  rows={5}
                  value={localSettings.defaultTermsBn.join('\n')}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultTermsBn: e.target.value.split('\n').filter(Boolean),
                    }))
                  }
                  className="cc-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={saveDocSettings}
                className="cc-grad-amber w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                Save Document Customization
              </button>
            </div>
          </section>
        </div>
      )}

      {/* FORM BUILDER */}
      {subTab === 'form' && (
        <div className="cc-card p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Controlled Form Builder
              </h2>
              <p className="text-xs text-[var(--cc-text-muted)]">
                Edit labels, types, options, order, or add custom questions without breaking the 81-question master form.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={restoreDefaultFormSchema}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[40px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default (81 Questions)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={saveFormSchema}
                className="flex-1 sm:flex-initial cc-grad-amber inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity min-h-[40px]"
              >
                <Save className="w-3.5 h-3.5" />
                Save Form Changes
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
              {localSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSectionId(sec.id)}
                  className={`shrink-0 lg:shrink lg:w-full whitespace-nowrap lg:whitespace-normal text-left rounded-xl px-3 py-2 text-xs font-semibold transition-all min-h-[40px] lg:min-h-0 ${
                    sec.id === activeSection.id
                      ? 'cc-grad-blue text-white shadow-xs'
                      : 'bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] border border-[var(--cc-border-subtle)]'
                  }`}
                >
                  {sec.titleEn} ({sec.questions.length})
                </button>
              ))}
            </div>

            <div className="lg:col-span-3 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--cc-border-subtle)]">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--cc-text)] cursor-pointer min-h-[38px]">
                  <input
                    type="checkbox"
                    checked={!activeSection.disabled}
                    onChange={(e) =>
                      setLocalSections((prev) =>
                        prev.map((s) =>
                          s.id === activeSection.id ? {...s, disabled: !e.target.checked} : s,
                        ),
                      )
                    }
                    className="h-4 w-4 accent-[var(--cc-blue)]"
                  />
                  <span>Section Enabled: {activeSection.titleEn}</span>
                </label>
                <button
                  type="button"
                  onClick={addCustomQuestion}
                  className="cc-grad-blue inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95 min-h-[38px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Custom Question
                </button>
              </div>

              {activeSection.questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="cc-card-2 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-xs text-[var(--cc-text-2)]">
                      <span className="font-mono text-[var(--cc-text-muted)] tabular-nums">#{idx + 1}</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!q.disabled}
                          onChange={(e) => updateQuestion(q.id, {disabled: !e.target.checked})}
                          className="accent-[var(--cc-blue)]"
                        />
                        <span>Enabled</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!q.required}
                          onChange={(e) => updateQuestion(q.id, {required: e.target.checked})}
                          className="accent-[var(--cc-blue)]"
                        />
                        <span>Required</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move ${q.labelEn || q.id} up`}
                        onClick={() => moveQuestion(idx, -1)}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${q.labelEn || q.id} down`}
                        onClick={() => moveQuestion(idx, 1)}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {q.isCustom && (
                        <button
                          type="button"
                          aria-label={`Delete custom question ${q.labelEn || q.id}`}
                          onClick={() => deleteCustomQuestion(q.id)}
                          className="rounded-lg border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[var(--cc-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-[var(--cc-text-muted)] mb-1">
                        English Label
                      </label>
                      <input
                        type="text"
                        value={q.labelEn}
                        onChange={(e) => updateQuestion(q.id, {labelEn: e.target.value})}
                        placeholder="English label"
                        className="cc-input w-full px-2.5 py-2 text-xs min-h-[40px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-[var(--cc-text-muted)] mb-1">
                        Bengali Label
                      </label>
                      <input
                        type="text"
                        value={q.labelBn}
                        onChange={(e) => updateQuestion(q.id, {labelBn: e.target.value})}
                        placeholder="Bengali label"
                        className="cc-input w-full px-2.5 py-2 text-xs min-h-[40px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-[var(--cc-text-muted)] mb-1">
                        Field Type
                      </label>
                      <select
                        value={q.type}
                        onChange={(e) =>
                          updateQuestion(q.id, {type: e.target.value as QuestionFieldType})
                        }
                        className="cc-input w-full px-2.5 py-2 text-xs min-h-[40px]"
                      >
                        <option value="text">Text</option>
                        <option value="textarea">Long Text</option>
                        <option value="number">Number</option>
                        <option value="date">Date</option>
                        <option value="chips1">Single Select Chips</option>
                        <option value="chipsN">Multi Select Chips</option>
                        <option value="dropdown">Dropdown</option>
                      </select>
                    </div>
                  </div>

                  {(q.type === 'chips1' || q.type === 'chipsN' || q.type === 'dropdown') && (
                    <div>
                      <label className="block text-[10px] font-semibold text-[var(--cc-text-muted)] mb-1">
                        Selectable Options (separated by |)
                      </label>
                      <input
                        type="text"
                        value={(q.options || []).join(' | ')}
                        onChange={(e) =>
                          updateQuestion(q.id, {
                            options: e.target.value
                              .split('|')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Options separated by | (e.g. Option A/বিকল্প ক | Option B/বিকল্প খ)"
                        className="cc-input w-full px-2.5 py-2 text-xs min-h-[40px]"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* BACKUP & RESTORE */}
      {subTab === 'backup' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="cc-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Download Full Backup
            </h2>
            <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">
              Exports all saved customers, quotations, version histories, agreements, reference counters, and customization settings as a single portable JSON archive.
            </p>
            <button
              type="button"
              onClick={handleExportBackup}
              className="cc-grad-blue w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity min-h-[44px]"
            >
              <Download className="w-4 h-4" />
              Download Backup JSON
            </button>
          </section>

          <section className="cc-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Restore From Backup
            </h2>
            <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">
              Choose a backup JSON file. Existing records are never overwritten without explicit confirmation.
            </p>
            <label className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2.5 text-sm font-semibold text-[var(--cc-text)] cursor-pointer hover:border-[var(--cc-blue)] transition-colors min-h-[44px]">
              <Upload className="w-4 h-4 text-[var(--cc-cyan)]" />
              Select Backup File
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleBackupFileSelect}
                className="sr-only"
              />
            </label>

            {pendingBackup && (
              <div className="mt-3 rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 p-3 space-y-2.5 text-xs text-[var(--cc-text)]">
                <div className="font-semibold text-[var(--cc-warning)]">
                  Backup ready to restore:
                  {' '}{(pendingBackup.customers as unknown[])?.length || 0} customers,
                  {' '}{(pendingBackup.quotations as unknown[])?.length ?? (pendingBackup.issued as unknown[])?.length ?? 0} quotations,
                  {' '}{(pendingBackup.agreements as unknown[])?.length || 0} agreements
                  {pendingBackup.app === 'colourcat-quotation' ? ' (V3 HTML format — will convert automatically)' : ''}
                </div>
                <div className="space-y-1 text-[var(--cc-text-2)]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'merge'}
                      onChange={() => setRestoreMode('merge')}
                      className="accent-[var(--cc-blue)]"
                    />
                    <span>Merge / Update matching IDs (keeps existing records)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'overwrite'}
                      onChange={() => setRestoreMode('overwrite')}
                      className="accent-[var(--cc-blue)]"
                    />
                    <span>Overwrite entire database with backup</span>
                  </label>
                </div>

                {restoreMode === 'overwrite' && (
                  <label className="flex items-center gap-2 font-semibold text-[var(--cc-danger)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmOverwrite}
                      onChange={(e) => setConfirmOverwrite(e.target.checked)}
                      className="accent-[var(--cc-danger)]"
                    />
                    <span>I confirm this will delete current records and replace them with the backup.</span>
                  </label>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmRestore}
                    className="cc-grad-amber rounded-xl px-3.5 py-2 font-semibold text-white hover:opacity-95 min-h-[40px]"
                  >
                    {saving ? 'Restoring...' : 'Confirm Restore'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingBackup(null)}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3.5 py-2 font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[40px]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          {isAdmin && (
            <section className="md:col-span-2 cc-card p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[var(--cc-text)]">
                    Document Storage Consistency Check
                  </h2>
                  <p className="text-xs text-[var(--cc-text-2)] mt-0.5">
                    Verify that all uploaded document records match stored objects in disk/R2 storage and optionally remove orphaned files.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleReconcileDocuments(false)}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px]"
                  >
                    Check Storage Integrity
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleReconcileDocuments(true)}
                    className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--cc-danger)] min-h-[40px]"
                  >
                    Reconcile &amp; Clean Orphans
                  </button>
                </div>
              </div>
              {reconcileResult && (
                <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 text-xs text-[var(--cc-text-2)]">
                  Missing records: <strong>{reconcileResult.missingIds.length}</strong> · Orphan
                  files found: <strong>{reconcileResult.orphanFiles.length}</strong> · Cleaned:{' '}
                  <strong>{reconcileResult.deletedOrphans.length}</strong>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ACCESS CONTROL & USERS (ADMIN ONLY) */}
      {subTab === 'access' && isAdmin && (
        <div className="space-y-5">
          <section className="cc-card p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Add Authorized Workspace User
              </h2>
              <p className="text-xs text-[var(--cc-text-2)] mt-0.5">
                Assign explicit server-enforced roles: Admin (full access), Staff (create/edit operations), or Viewer (read-only).
              </p>
            </div>
            <form onSubmit={handleCreateAuthUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                  User Email *
                </label>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="name@colourcat.com"
                  className="cc-input w-full px-3 py-2 min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="Display name"
                  className="cc-input w-full px-3 py-2 min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                  Workspace Role
                </label>
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as AppUserRole)}
                  className="cc-input w-full px-3 py-2 min-h-[42px]"
                >
                  <option value="staff">Staff</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                  Sign-In Method
                </label>
                <select
                  value={newUserProvider}
                  onChange={(e) => setNewUserProvider(e.target.value as 'password' | 'firebase')}
                  className="cc-input w-full px-3 py-2 min-h-[42px]"
                >
                  <option value="password">Password Login</option>
                  <option value="firebase">Google Sign-In</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                  {newUserProvider === 'password' ? 'Initial Password *' : 'Authentication'}
                </label>
                {newUserProvider === 'password' ? (
                  <input
                    type="password"
                    required
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder="Min 10 chars password"
                    className="cc-input w-full px-3 py-2 min-h-[42px]"
                  />
                ) : (
                  <div className="flex items-center text-[11px] text-[var(--cc-text-muted)] px-2 min-h-[42px]">
                    Uses Google Sign-In
                  </div>
                )}
              </div>
              {newUserProvider === 'password' && (
                <div className="sm:col-span-2 lg:col-span-5 text-[11px] text-[var(--cc-text-muted)]">
                  Password policy: at least 10 characters with uppercase, lowercase, and a number or symbol.
                </div>
              )}
              <div className="sm:col-span-2 lg:col-span-5 flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="cc-grad-blue w-full sm:w-auto rounded-xl px-4 py-2 text-xs font-semibold text-white min-h-[42px] disabled:opacity-60"
                >
                  {saving ? 'Adding...' : 'Add User'}
                </button>
              </div>
            </form>
          </section>

          <section className="cc-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">Registered Workspace Users</h2>
            <div className="divide-y divide-[var(--cc-border-subtle)] text-xs">
              {users.map((u) => (
                <div key={u.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--cc-text)] break-words">
                      {u.display_name} ({u.email})
                      {u.id === currentUserId ? ' · You' : ''}
                    </div>
                    <div className="text-[11px] text-[var(--cc-text-muted)]">
                      Provider: {u.auth_provider} · Last login:{' '}
                      {u.last_login_at ? u.last_login_at.slice(0, 10) : 'Never'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={u.role}
                      onChange={(e) =>
                        handleUpdateUserRoleOrStatus(u.id, {role: e.target.value as AppUserRole})
                      }
                      className="cc-input px-2.5 py-1.5 text-xs min-h-[38px]"
                    >
                      <option value="admin">Admin</option>
                      <option value="staff">Staff</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateUserRoleOrStatus(u.id, {
                          status: u.status === 'active' ? 'disabled' : 'active',
                        })
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-semibold min-h-[38px] ${
                        u.status === 'active'
                          ? 'border-[var(--cc-success)]/40 text-[var(--cc-success)]'
                          : 'border-[var(--cc-danger)]/40 text-[var(--cc-danger)]'
                      }`}
                    >
                      {u.status === 'active' ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* GOOGLE DRIVE & EMAIL INTEGRATIONS */}
      {subTab === 'integrations' && (
        <div className="space-y-5">
          <section className="cc-card p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)] flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[var(--cc-amber)]" />
                  Google Drive Account &amp; Design Folder Structure
                </h2>
                <p className="text-xs text-[var(--cc-text-2)] mt-1 max-w-2xl leading-relaxed">
                  Each user connects their own Google Account independently to access{' '}
                  <code className="font-mono font-semibold text-[var(--cc-cyan)]">{DRIVE_ROOT_FOLDER_NAME}</code> and its
                  10 design folders inside their own Drive. Disconnecting never deletes any files
                  from Google Drive.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!driveSession.isSignedIn ? (
                  <button
                    type="button"
                    disabled={driveBusy}
                    onClick={handleConnectDriveAccount}
                    className="inline-flex items-center gap-2.5 rounded-lg border border-[#747775] bg-white px-4 py-2 text-xs font-medium text-[#1F1F1F] shadow-2xs hover:bg-slate-50 disabled:opacity-60 min-h-[40px]"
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
                    <span>{driveBusy ? 'Connecting...' : 'Connect Google Drive'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={() => handleReconnectDriveAccount(false)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] ${
                        driveSession.hasToken
                          ? 'border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] hover:border-[var(--cc-blue)]'
                          : 'cc-grad-amber text-white hover:opacity-95'
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${driveBusy ? 'animate-spin' : ''}`} />
                      Reconnect
                    </button>

                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={handleChangeDriveAccount}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[40px]"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Change Google Account
                    </button>

                    {driveSession.hasToken && (
                      <button
                        type="button"
                        disabled={driveBusy}
                        onClick={handleSyncDriveFoldersOnly}
                        className="cc-grad-blue inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 min-h-[40px]"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${driveBusy ? 'animate-spin' : ''}`} />
                        Sync 10 Folders
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={handleSignOutDrive}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:border-[var(--cc-danger)]/50 hover:text-[var(--cc-danger)] min-h-[40px]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  </>
                )}
              </div>
            </div>

            {driveError && (
              <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-xs text-[var(--cc-danger)] flex flex-wrap items-center justify-between gap-2">
                <span>{driveError.message}</span>
                <div className="flex flex-wrap gap-2">
                  {driveError.code === 'insufficient_permissions' && (
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={() => handleReconnectDriveAccount(true)}
                      className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 font-semibold text-white hover:opacity-90"
                    >
                      Reconnect &amp; Grant Permissions
                    </button>
                  )}
                  {(driveError.code === 'token_expired' || driveError.code === 'access_revoked') && (
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={() => handleReconnectDriveAccount(false)}
                      className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 font-semibold text-white hover:opacity-90"
                    >
                      Reconnect Account
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 cc-card-2 p-3 text-xs">
              <div className="min-w-0">
                <div className="text-[var(--cc-text-muted)]">Connected Google Account</div>
                <div className="mt-0.5 font-semibold text-[var(--cc-text)] break-words">
                  {driveSession.isSignedIn
                    ? driveSession.email || driveSession.displayName || 'Connected'
                    : 'Not connected'}
                </div>
              </div>
              <div>
                <div className="text-[var(--cc-text-muted)]">Authorization Status</div>
                <div className="mt-0.5 font-semibold text-[var(--cc-text)]">
                  {driveSession.hasToken
                    ? 'Active (in-memory only)'
                    : driveSession.isSignedIn
                      ? 'Reconnection required'
                      : 'Sign in required'}
                </div>
              </div>
              <div>
                <div className="text-[var(--cc-text-muted)]">{DRIVE_ROOT_FOLDER_NAME} Folders</div>
                <div className="mt-0.5 font-semibold text-[var(--cc-text-2)]">
                  {driveSession.hasToken && driveSession.folders
                    ? `10 folders ready · Synced ${driveSession.folders.syncedAt.slice(0, 10)}`
                    : 'Not yet synced for current session'}
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-[var(--cc-text)] mb-2">
                10 Category Folders under {DRIVE_ROOT_FOLDER_NAME}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
                {EXACT_DESIGN_CATEGORIES.map((cat) => {
                  const verified = Boolean(
                    driveSession.hasToken && driveSession.folders?.categories?.[cat],
                  );
                  return (
                    <div
                      key={cat}
                      className="cc-card-2 px-3 py-2"
                    >
                      <div className="font-semibold text-[var(--cc-text)] truncate">
                        {cat}
                      </div>
                      <div
                        className={`mt-0.5 text-[10px] font-medium ${
                          verified
                            ? 'text-[var(--cc-success)]'
                            : 'text-[var(--cc-text-muted)]'
                        }`}
                      >
                        {verified ? 'Verified in Drive' : 'Pending connection'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="cc-card p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[var(--cc-text)]">
                Email &amp; Communication Defaults
              </h2>
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                Configure company reply-to and notification contact settings used in documents and exports.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Reply-To Email
                </label>
                <input
                  type="email"
                  value={localIntConfig.replyToEmail}
                  onChange={(e) =>
                    setLocalIntConfig((c) => ({...c, replyToEmail: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Notification Copy Email
                </label>
                <input
                  type="email"
                  value={localIntConfig.notificationEmail}
                  onChange={(e) =>
                    setLocalIntConfig((c) => ({...c, notificationEmail: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Email / Sharing Signature Note
                </label>
                <input
                  type="text"
                  value={localIntConfig.companyFooterNote}
                  onChange={(e) =>
                    setLocalIntConfig((c) => ({...c, companyFooterNote: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveIntegrationsConfig}
                className="cc-grad-amber w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 min-h-[42px] transition-opacity"
              >
                <Save className="w-4 h-4" />
                Save Integration Settings
              </button>
            </div>
          </section>
        </div>
      )}

      {/* CLOUDFLARE DEPLOYMENT GUIDE */}
      {subTab === 'cloudflare' && (
        <div className="cc-card p-4 sm:p-5 space-y-4 text-sm text-[var(--cc-text-2)]">
          <h2 className="text-base font-bold text-[var(--cc-text)]">
            Cloudflare Workers + D1 + R2 Setup Guide
          </h2>
          <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">
            The workspace includes starter Cloudflare configuration (<code className="font-mono text-[var(--cc-cyan)] break-all sm:break-normal">cloudflare/wrangler.toml</code>, <code className="font-mono text-[var(--cc-cyan)] break-all sm:break-normal">cloudflare/worker.ts</code>, and <code className="font-mono text-[var(--cc-cyan)] break-all sm:break-normal">migrations/0001_initial.sql</code>). Before deploying, set a real <code className="font-mono">database_id</code> in <code className="font-mono break-all sm:break-normal">cloudflare/wrangler.toml</code> (currently <code className="font-mono break-all sm:break-normal">REPLACE_WITH_YOUR_D1_DATABASE_ID</code>) and sync any newer endpoints from <code className="font-mono">server.ts</code> if deploying the full Worker runtime.
          </p>
          <ol className="list-decimal pl-5 space-y-2 text-xs leading-relaxed">
            <li>
              <strong>Install Wrangler CLI:</strong> Run <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npm install -g wrangler</code> and sign in with <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npx wrangler login</code>.
            </li>
            <li>
              <strong>Create Cloudflare D1 Database:</strong> Run <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npx wrangler d1 create colourcat-db</code> and paste the returned <code className="font-mono">database_id</code> into <code className="font-mono break-all sm:break-normal">cloudflare/wrangler.toml</code>.
            </li>
            <li>
              <strong>Apply Database Migration:</strong> Run <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npx wrangler d1 migrations apply colourcat-db --remote</code>.
            </li>
            <li>
              <strong>Create R2 Bucket (Optional Template &amp; Archive Storage):</strong> Run <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npx wrangler r2 bucket create colourcat-docs</code>.
            </li>
            <li>
              <strong>Build &amp; Deploy:</strong> Run <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npm run build</code> and <code className="font-mono bg-[var(--cc-surface-2)] px-1.5 py-0.5 rounded break-all sm:break-normal">npx wrangler deploy -c cloudflare/wrangler.toml</code>.
            </li>
          </ol>
          <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 text-xs text-[var(--cc-text-2)]">
            <strong>DOCX &amp; PDF Note:</strong> Editable DOCX files are generated directly from the official <code className="font-mono break-all sm:break-normal">blank-quotation.docx</code> template in-browser via JSZip. Print-ready PDFs use the browser&apos;s native HarfBuzz Bengali shaping and official letterhead sheet so Cloudflare Workers never requires an external paid DOCX-to-PDF service.
          </div>
        </div>
      )}
      {/* PROFILE & ACCOUNT */}
      {subTab === 'profile' && (
        <div className="space-y-5">
          <section className="cc-card p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-xl cc-grad-blue text-white font-display font-bold text-base flex items-center justify-center shrink-0">
                  {(currentUserName || currentUserEmail || 'U')
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0])
                    .join('')
                    .toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[var(--cc-text)] truncate flex items-center gap-2">
                    <User className="w-4 h-4 text-[var(--cc-blue)] shrink-0" />
                    <span className="truncate">{currentUserName || 'Signed-in User'}</span>
                  </h2>
                  <div className="text-xs text-[var(--cc-text-muted)] truncate">
                    {currentUserEmail || 'No email on session'}
                  </div>
                </div>
              </div>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-2 text-xs font-semibold text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/15 transition-colors min-h-[40px]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[var(--cc-border)] pt-4">
              <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 p-3">
                <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Role</div>
                <div className="text-sm font-semibold text-[var(--cc-text)] uppercase mt-0.5">
                  {currentUserRole}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 p-3">
                <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Sign-in Method</div>
                <div className="text-sm font-semibold text-[var(--cc-text)] capitalize mt-0.5">
                  {currentUserProvider || 'Session'}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 p-3">
                <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">Account ID</div>
                <div className="text-xs font-mono text-[var(--cc-text-2)] truncate mt-1">
                  {currentUserId || '—'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cc-border)] pt-4">
              <div>
                <div className="text-xs font-semibold text-[var(--cc-text)]">Display Theme</div>
                <div className="text-[11px] text-[var(--cc-text-muted)]">
                  Switch between Light, Dark, and System appearance.
                </div>
              </div>
              <ThemeSwitcher variant="cards" />
            </div>
          </section>
        </div>
      )}

      {/* NOTIFICATIONS PREFERENCES */}
      {subTab === 'notifications' && (
        <div className="space-y-5">
          <section className="cc-card p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <Bell className="w-4 h-4 text-[var(--cc-amber)] mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)]">
                  Workspace Notification Preferences
                </h2>
                <p className="text-xs text-[var(--cc-text-2)] mt-0.5">
                  Control how due follow-ups and reminders appear inside this browser. Preferences save automatically on this device.
                </p>
              </div>
            </div>

            <div className="divide-y divide-[var(--cc-border)] border-t border-[var(--cc-border)]">
              {(
                [
                  [
                    'dueFollowupBadge',
                    'Show due follow-up count in header bell',
                    'Displays the live pending follow-up count due today or overdue in the top navigation bar.',
                  ],
                  [
                    'overdueAlertBanner',
                    'Highlight overdue follow-ups in notifications panel',
                    'Marks overdue items clearly so priority client callbacks are easy to spot.',
                  ],
                  [
                    'dailySummaryHint',
                    'Show quick follow-up count on sidebar',
                    'Displays pending due follow-up counts alongside the Follow-ups navigation item.',
                  ],
                ] as const
              ).map(([key, title, desc]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-4 py-3.5 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--cc-text)]">{title}</div>
                    <div className="text-[11px] text-[var(--cc-text-muted)] mt-0.5">{desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={notifPrefs[key]}
                    onChange={(e) => {
                      const next = {...notifPrefs, [key]: e.target.checked};
                      setNotifPrefs(next);
                      try {
                        localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(next));
                      } catch {
                        // ignore storage errors
                      }
                      setMsg('Notification preferences updated.');
                    }}
                    className="h-4 w-4 accent-[var(--cc-blue)] shrink-0"
                  />
                </label>
              ))}
            </div>

            <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 p-3 text-xs text-[var(--cc-text-2)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-[var(--cc-text)]">Notification Copy Email:</span>{' '}
                <span>{localIntConfig.notificationEmail || 'Not configured'}</span>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('integrations')}
                className="text-xs font-semibold text-[var(--cc-blue)] hover:underline whitespace-nowrap"
              >
                Edit in Google Drive &amp; Email
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
