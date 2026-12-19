import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Archive,
  BookUser,
  CalendarClock,
  ClipboardCheck,
  Edit3,
  ExternalLink,
  FileText,
  FolderKanban,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {api} from '../lib/api';
import {
  hasSnapshotChanged,
  sanitizeAreaCodeInput,
  validatePhoneOptional,
} from '../lib/formValidation';
import {useBeforeUnloadGuard} from '../lib/useUnsavedGuard';
import {AuthDownloadButton} from './AuthDocumentMedia';
import type {
  AgreementSummary,
  CentralDocumentRecord,
  CustomerPriority,
  CustomerRecord,
  CustomerStatus,
  CustomerType,
  FollowupRecord,
  ProjectRecord,
  QuotationSummary,
  SiteVisitRecord,
} from '../types';

interface Props {
  customers: CustomerRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  projects: ProjectRecord[];
  siteVisits: SiteVisitRecord[];
  followups: FollowupRecord[];
  onRefresh: () => void;
  onStartQuotationForCustomer?: (customerId: string, projectId?: string | null) => void;
  onEditQuotation?: (id: string) => void;
  onEditAgreement?: (id: string) => void;
  onOpenSiteVisitsForCustomer?: (customerId: string) => void;
  onOpenFollowupsForCustomer?: (customerId: string) => void;
}

interface ProfileBundle {
  customer: CustomerRecord;
  projects: ProjectRecord[];
  site_visits: SiteVisitRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  followups: FollowupRecord[];
  documents: CentralDocumentRecord[];
}

interface ContactPickerNavigator extends Navigator {
  contacts?: {
    select: (
      properties: string[],
      options?: {multiple?: boolean},
    ) => Promise<Array<{name?: string[]; tel?: string[]; address?: Array<{addressLine?: string[]}>}>>;
  };
}

export const CustomersView: React.FC<Props> = ({
  customers,
  quotations,
  agreements,
  projects,
  siteVisits,
  followups,
  onRefresh,
  onStartQuotationForCustomer,
  onEditQuotation,
  onEditAgreement,
  onOpenSiteVisitsForCustomer,
  onOpenFollowupsForCustomer,
}) => {
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | CustomerStatus>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | CustomerPriority>('All');
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');
  const [showArchived, setShowArchived] = useState(false);

  const [editing, setEditing] = useState<Partial<CustomerRecord> | null>(null);
  const [editingBaseline, setEditingBaseline] = useState<Partial<CustomerRecord> | null>(null);
  const [confirmDiscardEdit, setConfirmDiscardEdit] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<
    Array<{customer: CustomerRecord; reason: string}>
  >([]);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<CustomerRecord | null>(null);

  // Full Customer Profile modal
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProfileBundle | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<
    'timeline' | 'projects' | 'visits' | 'docs' | 'followups'
  >('timeline');
  const [newProjectDraft, setNewProjectDraft] = useState<{
    name: string;
    address: string;
    area_name: string;
    property_type: string;
  } | null>(null);
  const [confirmDiscardProfileProject, setConfirmDiscardProfileProject] = useState(false);

  const isEditingDirty = Boolean(
    editing && editingBaseline && hasSnapshotChanged(editingBaseline, editing),
  );
  const isProfileDraftDirty = Boolean(newProjectDraft && newProjectDraft.name.trim());
  useBeforeUnloadGuard(isEditingDirty || isProfileDraftDirty);

  function openCustomerEditor(draft: Partial<CustomerRecord>) {
    setDuplicateMatches([]);
    setConfirmDiscardEdit(false);
    setErrorMsg('');
    setEditing(draft);
    setEditingBaseline(draft);
  }

  function requestCloseCustomerEditor() {
    if (isEditingDirty && !confirmDiscardEdit) {
      setConfirmDiscardEdit(true);
      return;
    }
    setConfirmDiscardEdit(false);
    setEditing(null);
    setEditingBaseline(null);
    setDuplicateMatches([]);
  }

  function requestCloseProfileModal() {
    if (isProfileDraftDirty && !confirmDiscardProfileProject) {
      setConfirmDiscardProfileProject(true);
      return;
    }
    setConfirmDiscardProfileProject(false);
    setNewProjectDraft(null);
    setProfileId(null);
  }

  useEffect(() => {
    if (!profileId) {
      setProfile(null);
      return;
    }
    let active = true;
    setProfileLoading(true);
    api
      .getCustomerProfile(profileId)
      .then((res) => {
        if (active) setProfile(res);
      })
      .catch((e) => {
        if (active) setErrorMsg(e instanceof Error ? e.message : 'Failed to load profile.');
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profileId]);

  const distinctAreas = useMemo(() => {
    const set = new Set<string>();
    for (const c of customers) {
      if (c.area_name?.trim()) set.add(c.area_name.trim());
    }
    return ['All', ...Array.from(set).sort()];
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (!showArchived && Number(c.archived) === 1) return false;
      if (showArchived && Number(c.archived) !== 1) return false;
      if (areaFilter !== 'All' && (c.area_name || '').trim() !== areaFilter) return false;
      if (statusFilter !== 'All' && (c.status || 'Lead') !== statusFilter) return false;
      if (priorityFilter !== 'All' && (c.priority || 'Normal') !== priorityFilter) return false;
      if (q) {
        const hay = [
          c.name,
          c.phone,
          c.alt_phone,
          c.project_name,
          c.address,
          c.area_name,
          c.area_code,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      const ta = a.last_activity_at || a.updated_at || '';
      const tb = b.last_activity_at || b.updated_at || '';
      return tb.localeCompare(ta);
    });
    return list;
  }, [customers, search, areaFilter, statusFilter, priorityFilter, sortBy, showArchived]);

  async function handlePickFromPhone() {
    setErrorMsg('');
    setNoticeMsg('');
    const nav = navigator as ContactPickerNavigator;
    if (!nav.contacts || typeof nav.contacts.select !== 'function') {
      setNoticeMsg(
        'Phone Contact Picker is supported on Android Chrome/Edge over HTTPS. Enter details manually on this browser.',
      );
      return;
    }
    try {
      const picked = await nav.contacts.select(['name', 'tel', 'address'], {multiple: false});
      if (picked && picked[0]) {
        const c = picked[0];
        const addrLine = c.address?.[0]?.addressLine?.join(', ') || '';
        setEditing((prev) => ({
          ...(prev || {
            status: 'Lead',
            priority: 'Normal',
            customer_type: 'Individual',
          }),
          name: c.name?.[0] || prev?.name || '',
          phone: c.tel?.[0] || prev?.phone || '',
          address: addrLine || prev?.address || '',
        }));
      }
    } catch (e) {
      setNoticeMsg(e instanceof Error ? e.message : 'Contact selection was cancelled.');
    }
  }

  async function handleSave(e: React.FormEvent, forceCreate = false) {
    e.preventDefault();
    if (!editing?.name?.trim()) {
      setErrorMsg('Customer name is required.');
      return;
    }
    const phoneErr = validatePhoneOptional(editing.phone, 'Mobile Number');
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }
    const altPhoneErr = validatePhoneOptional(editing.alt_phone, 'Alternate Phone');
    if (altPhoneErr) {
      setErrorMsg(altPhoneErr);
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setNoticeMsg('');
    setConfirmDiscardEdit(false);
    try {
      const cleanedEditing = {
        ...editing,
        name: editing.name.trim(),
        phone: editing.phone?.trim() || '',
        alt_phone: editing.alt_phone?.trim() || '',
        area_code: editing.area_code ? sanitizeAreaCodeInput(editing.area_code) : '',
      };
      if (!cleanedEditing.id && !forceCreate) {
        const dup = await api.checkDuplicateCustomer({
          name: cleanedEditing.name,
          phone: cleanedEditing.phone,
          alt_phone: cleanedEditing.alt_phone,
          address: cleanedEditing.address,
        });
        if (dup.matches.length > 0) {
          setDuplicateMatches(dup.matches);
          setSaving(false);
          return;
        }
      }
      const res = await api.saveCustomer({...cleanedEditing, forceCreate});
      setEditing(null);
      setEditingBaseline(null);
      setDuplicateMatches([]);
      onRefresh();
      setNoticeMsg(`Saved customer "${res.customer.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleArchive(c: CustomerRecord) {
    if (mutatingId) return;
    setMutatingId(c.id);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const nextArchived = Number(c.archived) === 1 ? 0 : 1;
      await api.saveCustomer({...c, archived: nextArchived});
      setNoticeMsg(
        nextArchived === 1
          ? `Archived customer "${c.name}".`
          : `Restored customer "${c.name}".`,
      );
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update archive status.');
    } finally {
      setMutatingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const deletedName = confirmDelete.name;
      await api.deleteCustomer(confirmDelete.id);
      if (profileId === confirmDelete.id) setProfileId(null);
      setConfirmDelete(null);
      setNoticeMsg(`Deleted customer "${deletedName}".`);
      onRefresh();
    } catch (err) {
      setConfirmDelete(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete customer.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || savingProject) return;
    if (!newProjectDraft?.name.trim()) {
      setErrorMsg('Project / Building name is required.');
      return;
    }
    setSavingProject(true);
    setErrorMsg('');
    setConfirmDiscardProfileProject(false);
    try {
      await api.saveProject({
        customer_id: profile.customer.id,
        name: newProjectDraft.name.trim(),
        address: newProjectDraft.address.trim() || profile.customer.address,
        area_name: newProjectDraft.area_name.trim() || profile.customer.area_name,
        property_type: newProjectDraft.property_type,
        status: 'Active',
      });
      setNewProjectDraft(null);
      const refreshed = await api.getCustomerProfile(profile.customer.id);
      setProfile(refreshed);
      setNoticeMsg('Project added to customer profile.');
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save project.');
    } finally {
      setSavingProject(false);
    }
  }

  const timelineItems = useMemo(() => {
    if (!profile) return [];
    const items: Array<{id: string; date: string; kind: string; title: string; detail: string}> = [];
    for (const q of profile.quotations) {
      items.push({
        id: `qt_${q.id}`,
        date: q.updated_at || q.quote_date,
        kind: 'Quotation',
        title: `${q.quotation_no} · ${q.status}`,
        detail: q.project_name || q.ref_number,
      });
    }
    for (const a of profile.agreements) {
      items.push({
        id: `agr_${a.id}`,
        date: a.updated_at || a.agreement_date,
        kind: a.agreement_category === 'painter' ? 'Painter Agreement' : 'Customer Agreement',
        title: `${a.ref_number} · ${a.status}`,
        detail: a.project_name || '',
      });
    }
    for (const sv of profile.site_visits) {
      items.push({
        id: `sv_${sv.id}`,
        date: sv.updated_at || sv.visit_date,
        kind: 'Site Visit',
        title: `${sv.ref_number} · ${sv.status}`,
        detail: sv.observations || sv.site_address || sv.purpose,
      });
    }
    for (const fu of profile.followups) {
      items.push({
        id: `fu_${fu.id}`,
        date: fu.due_date || fu.created_at,
        kind: 'Follow-up',
        title: `${fu.title} · ${fu.status}`,
        detail: fu.next_action || fu.notes,
      });
    }
    for (const doc of profile.documents) {
      items.push({
        id: `doc_${doc.id}`,
        date: doc.created_at,
        kind: 'Document',
        title: `${doc.title} (${doc.category})`,
        detail: doc.file_name,
      });
    }
    items.sort((a, b) => b.date.localeCompare(a.date));
    return items;
  }, [profile]);

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 md:pb-12 cc-fade-in">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[#008FAE]/10 dark:bg-[#00CFFF]/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#008FAE] dark:text-[#00CFFF] mb-1.5">
            Client Directory
          </span>
          <h1 className="text-xl md:text-2xl font-bold font-display text-[var(--cc-text)]">
            Central Customer Database
          </h1>
          <p className="text-sm text-[var(--cc-text-2)]">
            Unified profiles linking projects, site visits, quotations, agreements, follow-ups, and site photos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              openCustomerEditor({
                name: '',
                designation: '',
                attention: '',
                phone: '',
                alt_phone: '',
                nid: '',
                father_name: '',
                address: '',
                area_name: '',
                area_code: '',
                project_name: '',
                customer_type: 'Individual',
                status: 'Lead',
                priority: 'Normal',
                notes: '',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl cc-grad-blue px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mb-4 rounded-xl border border-[#D83B50]/30 bg-[#D83B50]/10 px-4 py-3 text-sm text-[#D83B50] dark:text-[#FF5C70]">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div className="mb-4 rounded-xl border border-[#168653]/30 bg-[#168653]/10 px-4 py-3 text-sm text-[#168653] dark:text-[#27C98A]">
          {noticeMsg}
        </div>
      )}

      {/* Search & Filters */}
      <div className="mb-4 cc-card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, area, project, or address..."
              className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[44px]"
            />
          </div>
          <select
            aria-label="Filter by Area"
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="cc-input px-3 py-2 text-sm min-h-[44px]"
          >
            {distinctAreas.map((a) => (
              <option key={a} value={a}>
                Area: {a}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'All' | CustomerStatus)}
            className="cc-input px-3 py-2 text-sm min-h-[44px]"
          >
            {(['All', 'Lead', 'Active', 'Repeat', 'Inactive'] as const).map((s) => (
              <option key={s} value={s}>
                Status: {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'All' | CustomerPriority)}
            className="cc-input px-3 py-2 text-sm min-h-[44px]"
          >
            {(['All', 'Low', 'Normal', 'High', 'VIP'] as const).map((p) => (
              <option key={p} value={p}>
                Priority: {p}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3 text-[var(--cc-text-2)] tabular-nums">
            <span>{filtered.length} customer(s) shown</span>
            <span>·</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              <span>Show Archived</span>
            </label>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setSortBy('recent')}
              className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] sm:min-h-0 ${
                sortBy === 'recent'
                  ? 'bg-[var(--cc-surface)] text-[#008FAE] dark:text-[#00CFFF] shadow-xs'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              Recent Activity
            </button>
            <button
              type="button"
              onClick={() => setSortBy('name')}
              className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] sm:min-h-0 ${
                sortBy === 'name'
                  ? 'bg-[var(--cc-surface)] text-[#008FAE] dark:text-[#00CFFF] shadow-xs'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              Name A–Z
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Customer Form */}
      {editing && (
        <form
          onSubmit={(e) => handleSave(e, false)}
          className="mb-5 cc-card p-4 md:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              {editing.id ? 'Edit Customer' : 'New Customer'}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePickFromPhone}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[#008FAE] dark:hover:border-[#00CFFF] min-h-[38px]"
              >
                <BookUser className="w-3.5 h-3.5 text-[#008FAE] dark:text-[#00CFFF]" />
                Pick from Phone Contacts
              </button>
              <button
                type="button"
                aria-label="Close customer form"
                onClick={requestCloseCustomerEditor}
                className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {confirmDiscardEdit && (
            <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
                You have unsaved customer details. Discard changes?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscardEdit(false)}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardEdit(false);
                    setEditing(null);
                    setEditingBaseline(null);
                    setDuplicateMatches([]);
                  }}
                  className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                >
                  Discard Changes
                </button>
              </div>
            </div>
          )}

          {duplicateMatches.length > 0 && (
            <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 p-3 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-[#B77910] dark:text-[#FFB547]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Possible Duplicate Customer Detected
              </div>
              {duplicateMatches.map((m) => (
                <div
                  key={m.customer.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-[#B77910]/20 pt-2"
                >
                  <div className="text-[var(--cc-text)]">
                    <span className="font-semibold">{m.customer.name}</span>
                    {m.customer.phone && <span className="ml-2 font-mono">{m.customer.phone}</span>}
                    <span className="ml-2 text-[#B77910] dark:text-[#FFB547]">({m.reason})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDiscardEdit(false);
                      setEditing(null);
                      setEditingBaseline(null);
                      setDuplicateMatches([]);
                      setProfileId(m.customer.id);
                    }}
                    className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                  >
                    Open Existing Profile
                  </button>
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => handleSave(e, true)}
                  className="rounded-lg cc-grad-blue px-3 py-1.5 font-semibold text-white min-h-[38px]"
                >
                  Create Separate Customer Anyway
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Customer Name <span className="text-[#D83B50]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Md. Karim Uddin / ABC Builders"
                value={editing.name || ''}
                onChange={(e) => setEditing({...editing, name: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Mobile Number
              </label>
              <input
                type="tel"
                inputMode="tel"
                placeholder="e.g. 017XXXXXXXX"
                value={editing.phone || ''}
                onChange={(e) => setEditing({...editing, phone: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Alternate Phone
              </label>
              <input
                type="tel"
                inputMode="tel"
                placeholder="Optional backup number"
                value={editing.alt_phone || ''}
                onChange={(e) => setEditing({...editing, alt_phone: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Designation / Company Role
              </label>
              <input
                type="text"
                placeholder="e.g. Managing Director, Owner"
                value={editing.designation || ''}
                onChange={(e) => setEditing({...editing, designation: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Project / Building Name
              </label>
              <input
                type="text"
                placeholder="e.g. Greenview Residency"
                value={editing.project_name || ''}
                onChange={(e) => setEditing({...editing, project_name: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Attention Person
              </label>
              <input
                type="text"
                placeholder="Primary contact person"
                value={editing.attention || ''}
                onChange={(e) => setEditing({...editing, attention: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Area / Location
              </label>
              <input
                type="text"
                placeholder="e.g. Khulshi, Agrabad"
                value={editing.area_name || ''}
                onChange={(e) => setEditing({...editing, area_name: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Area Ref Code
              </label>
              <input
                type="text"
                maxLength={6}
                placeholder="e.g. khu, bak"
                value={editing.area_code || ''}
                onChange={(e) =>
                  setEditing({...editing, area_code: sanitizeAreaCodeInput(e.target.value)})
                }
                className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Full Address
              </label>
              <input
                type="text"
                placeholder="House, road, block, city"
                value={editing.address || ''}
                onChange={(e) => setEditing({...editing, address: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Customer Type
              </label>
              <select
                value={editing.customer_type || 'Individual'}
                onChange={(e) =>
                  setEditing({...editing, customer_type: e.target.value as CustomerType})
                }
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Individual">Individual</option>
                <option value="Corporate">Corporate</option>
                <option value="Developer">Developer</option>
                <option value="Contractor">Contractor</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Customer Status
              </label>
              <select
                value={editing.status || 'Lead'}
                onChange={(e) => setEditing({...editing, status: e.target.value as CustomerStatus})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Lead">Lead</option>
                <option value="Active">Active</option>
                <option value="Repeat">Repeat</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Priority Level
              </label>
              <select
                value={editing.priority || 'Normal'}
                onChange={(e) =>
                  setEditing({...editing, priority: e.target.value as CustomerPriority})
                }
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="VIP">VIP</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Father&apos;s Name (Agreements)
              </label>
              <input
                type="text"
                placeholder="Optional for formal contracts"
                value={editing.father_name || ''}
                onChange={(e) => setEditing({...editing, father_name: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                NID Number (Agreements)
              </label>
              <input
                type="text"
                inputMode="numeric"
                placeholder="National ID digits"
                value={editing.nid || ''}
                onChange={(e) => setEditing({...editing, nid: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Internal Notes
              </label>
              <input
                type="text"
                placeholder="Preferences or team notes"
                value={editing.notes || ''}
                onChange={(e) => setEditing({...editing, notes: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={requestCloseCustomerEditor}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[42px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl cc-grad-blue px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 min-h-[42px]"
            >
              {saving ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      )}

      {/* Customer List */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="cc-card p-10 text-center text-sm text-[var(--cc-text-2)]">
            No customers match your current filters.
          </div>
        ) : (
          filtered.map((c) => {
            const qtCount = quotations.filter((q) => q.customer_id === c.id).length;
            const agrCount = agreements.filter((a) => a.customer_id === c.id).length;
            const projCount = projects.filter((p) => p.customer_id === c.id).length;
            const svCount = siteVisits.filter((v) => v.customer_id === c.id).length;
            const fuPending = followups.filter(
              (f) => f.customer_id === c.id && f.status === 'Pending',
            ).length;

            return (
              <div
                key={c.id}
                className="cc-card p-4 flex flex-wrap items-center justify-between gap-3 hover:border-[#008FAE]/45 dark:hover:border-[#00CFFF]/45 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTab('timeline');
                        setProfileId(c.id);
                      }}
                      className="text-sm font-bold text-[var(--cc-text)] hover:text-[#008FAE] dark:hover:text-[#00CFFF] text-left"
                    >
                      {c.name}
                    </button>
                    {c.phone && (
                      <span className="text-xs font-mono tabular-nums text-[var(--cc-text-2)]">
                        · {c.phone}
                      </span>
                    )}
                    {c.area_name && (
                      <span className="text-xs text-[var(--cc-text-muted)]">· {c.area_name}</span>
                    )}
                    <span className="text-xs text-[var(--cc-text-muted)]">·</span>
                    <span className="text-xs font-semibold text-[#008FAE] dark:text-[#00CFFF]">
                      {c.status || 'Lead'}
                    </span>
                    {c.priority && c.priority !== 'Normal' && (
                      <>
                        <span className="text-xs text-[var(--cc-text-muted)]">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            c.priority === 'VIP'
                              ? 'text-[#C52C9B] dark:text-[#E044C8]'
                              : c.priority === 'High'
                                ? 'text-[#D97706] dark:text-[#FFB547]'
                                : 'text-[var(--cc-text-muted)]'
                          }`}
                        >
                          {c.priority} Priority
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-[var(--cc-text-2)] truncate">
                    {[c.project_name, c.address].filter(Boolean).join(' — ') ||
                      'No project/address recorded'}
                  </div>
                  <div className="mt-1 text-xs text-[var(--cc-text-muted)] tabular-nums">
                    {projCount} project{projCount !== 1 ? 's' : ''} · {svCount} visit
                    {svCount !== 1 ? 's' : ''} · {qtCount} quotation{qtCount !== 1 ? 's' : ''} ·{' '}
                    {agrCount} agreement{agrCount !== 1 ? 's' : ''}
                    {fuPending > 0 ? ` · ${fuPending} pending follow-up` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileTab('timeline');
                      setProfileId(c.id);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#008FAE]/12 dark:bg-[#00CFFF]/15 border border-[#008FAE]/25 dark:border-[#00CFFF]/30 px-3 py-2 text-xs font-semibold text-[#008FAE] dark:text-[#00CFFF] hover:opacity-90 whitespace-nowrap min-h-[38px]"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => openCustomerEditor(c)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#008FAE] dark:hover:border-[#00CFFF] whitespace-nowrap min-h-[40px]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={mutatingId === c.id}
                    onClick={() => handleToggleArchive(c)}
                    aria-label={Number(c.archived) === 1 ? `Unarchive ${c.name}` : `Archive ${c.name}`}
                    title={Number(c.archived) === 1 ? 'Unarchive' : 'Archive'}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] disabled:opacity-50 whitespace-nowrap min-h-[40px] min-w-[40px] justify-center"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={mutatingId === c.id}
                    onClick={() => setConfirmDelete(c)}
                    aria-label={`Delete ${c.name}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D83B50]/30 bg-[#D83B50]/8 px-2.5 py-2 text-xs font-semibold text-[#D83B50] dark:text-[#FF5C70] hover:bg-[#D83B50]/15 disabled:opacity-50 whitespace-nowrap min-h-[40px] min-w-[40px] justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md cc-card p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-bold text-[var(--cc-text)]">
              Delete Customer Record?
            </h3>
            <p className="text-xs text-[var(--cc-text-2)]">
              Are you sure you want to delete <strong>{confirmDelete.name}</strong>? Customers linked
              to quotations, agreements, or site visits cannot be deleted—archive them instead.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-[#D83B50] dark:bg-[#FF5C70] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 min-h-[40px]"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Customer Profile Drawer / Modal */}
      {profileId && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-6"
          onClick={requestCloseProfileModal}
        >
          <div
            className="w-full max-w-4xl max-h-[90dvh] overflow-y-auto cc-card p-4 sm:p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {profileLoading || !profile ? (
              <div className="py-12 text-center text-sm text-[var(--cc-text-2)]">
                Loading customer profile...
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cc-border-subtle)] pb-4">
                  <div>
                    <div className="text-xs text-[var(--cc-text-muted)] tabular-nums">
                      <span>{profile.customer.customer_type || 'Individual'}</span>
                      <span> · </span>
                      <span className="text-[#008FAE] dark:text-[#00CFFF] font-semibold">
                        {profile.customer.status || 'Lead'}
                      </span>
                      <span> · </span>
                      <span>{profile.customer.priority || 'Normal'} Priority</span>
                      {profile.customer.area_name && (
                        <>
                          <span> · </span>
                          <span>{profile.customer.area_name}</span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-[var(--cc-text)]">
                      {profile.customer.name}
                    </h2>
                    <div className="mt-1 text-xs text-[var(--cc-text-2)] space-y-0.5">
                      <div>
                        {[profile.customer.phone, profile.customer.alt_phone]
                          .filter(Boolean)
                          .join(' / ') || 'No phone'}
                        {profile.customer.address ? ` — ${profile.customer.address}` : ''}
                      </div>
                      {profile.customer.notes && (
                        <div className="text-[var(--cc-text-muted)]">Notes: {profile.customer.notes}</div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onStartQuotationForCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileId(null);
                          onStartQuotationForCustomer(
                            profile.customer.id,
                            profile.projects[0]?.id || null,
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-xl cc-grad-blue px-3 py-2 text-xs font-semibold text-white hover:opacity-95 min-h-[40px]"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        New Quotation
                      </button>
                    )}
                    {onOpenSiteVisitsForCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileId(null);
                          onOpenSiteVisitsForCustomer(profile.customer.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5 text-[#7139D6] dark:text-[#C49BFF]" />
                        Site Visits
                      </button>
                    )}
                    {onOpenFollowupsForCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileId(null);
                          onOpenFollowupsForCustomer(profile.customer.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
                      >
                        <CalendarClock className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FFB547]" />
                        Follow-ups
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close customer profile"
                      onClick={requestCloseProfileModal}
                      className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2 text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[40px] min-w-[40px] inline-flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {confirmDiscardProfileProject && (
                  <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
                      Discard unsaved project draft in profile?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDiscardProfileProject(false)}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                      >
                        Keep Editing
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDiscardProfileProject(false);
                          setNewProjectDraft(null);
                          setProfileId(null);
                        }}
                        className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                      >
                        Discard &amp; Close
                      </button>
                    </div>
                  </div>
                )}

                {/* Profile Tabs */}
                <div className="flex flex-nowrap sm:flex-wrap items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 w-full sm:w-fit max-w-full overflow-x-auto">
                  {(
                    [
                      ['timeline', `Timeline (${timelineItems.length})`],
                      ['projects', `Projects (${profile.projects.length})`],
                      ['visits', `Site Visits (${profile.site_visits.length})`],
                      ['followups', `Follow-ups (${profile.followups.length})`],
                      ['docs', `Documents (${profile.documents.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setProfileTab(id)}
                      className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] sm:min-h-0 ${
                        profileTab === id
                          ? 'bg-[var(--cc-surface)] text-[#008FAE] dark:text-[#00CFFF] shadow-xs'
                          : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {profileTab === 'timeline' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <h3 className="text-xs font-bold text-[var(--cc-text)] mb-2">
                          Quotations ({profile.quotations.length})
                        </h3>
                        {profile.quotations.length === 0 ? (
                          <p className="text-xs text-[var(--cc-text-muted)]">No quotations yet.</p>
                        ) : (
                          <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl">
                            {profile.quotations.map((q) => (
                              <div
                                key={q.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0 truncate">
                                  <span className="font-mono font-semibold text-[var(--cc-text)]">{q.quotation_no}</span>
                                  <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                                  <span className="text-[var(--cc-text-2)]">{q.status}</span>
                                  <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                                  <span className="text-[var(--cc-text-muted)]">{q.quote_date}</span>
                                </div>
                                {onEditQuotation && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setProfileId(null);
                                      onEditQuotation(q.id);
                                    }}
                                    className="inline-flex items-center gap-1 text-[#1769E8] dark:text-[#00CFFF] font-semibold shrink-0 min-h-[36px] sm:min-h-0"
                                  >
                                    Open <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <h3 className="text-xs font-bold text-[var(--cc-text)] mb-2">
                          Agreements ({profile.agreements.length})
                        </h3>
                        {profile.agreements.length === 0 ? (
                          <p className="text-xs text-[var(--cc-text-muted)]">No agreements yet.</p>
                        ) : (
                          <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl">
                            {profile.agreements.map((a) => (
                              <div
                                key={a.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0 truncate">
                                  <span className="font-mono font-semibold text-[var(--cc-text)]">{a.ref_number}</span>
                                  <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                                  <span className="text-[var(--cc-text-2)]">{a.status}</span>
                                  <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                                  <span className="text-[var(--cc-text-muted)]">{a.agreement_date}</span>
                                </div>
                                {onEditAgreement && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setProfileId(null);
                                      onEditAgreement(a.id);
                                    }}
                                    className="inline-flex items-center gap-1 text-[#C52C9B] dark:text-[#F38CE3] font-semibold shrink-0 min-h-[36px] sm:min-h-0"
                                  >
                                    Open <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--cc-border-subtle)]">
                      <h3 className="text-xs font-bold text-[var(--cc-text)] mb-2">
                        Chronological Activity Log
                      </h3>
                      {timelineItems.length === 0 ? (
                        <p className="text-xs text-[var(--cc-text-muted)]">No activity logged yet.</p>
                      ) : (
                        <div className="divide-y divide-[var(--cc-border-subtle)]">
                          {timelineItems.map((it) => (
                            <div
                              key={it.id}
                              className="py-2 flex flex-wrap items-baseline justify-between gap-2 text-xs"
                            >
                              <div>
                                <span className="font-semibold text-[#008FAE] dark:text-[#00CFFF]">
                                  {it.kind}
                                </span>
                                <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                                <span className="font-medium text-[var(--cc-text)]">{it.title}</span>
                                {it.detail && (
                                  <span className="text-[var(--cc-text-2)] ml-2">— {it.detail}</span>
                                )}
                              </div>
                              <span className="text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)]">
                                {it.date.slice(0, 10)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {profileTab === 'projects' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-[var(--cc-text)]">
                        Customer Projects / Sites
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setNewProjectDraft({
                            name: '',
                            address: profile.customer.address || '',
                            area_name: profile.customer.area_name || '',
                            property_type: 'Residential',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl cc-grad-emerald px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <FolderKanban className="w-3.5 h-3.5" />
                        Add Project
                      </button>
                    </div>

                    {newProjectDraft && (
                      <form
                        onSubmit={handleCreateProject}
                        className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
                      >
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                            Project / Building Name <span className="text-[#D83B50]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Tower B Exterior"
                            value={newProjectDraft.name}
                            onChange={(e) =>
                              setNewProjectDraft({...newProjectDraft, name: e.target.value})
                            }
                            className="cc-input w-full px-3 py-2 text-xs min-h-[40px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                            Area
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. Nasirabad"
                            value={newProjectDraft.area_name}
                            onChange={(e) =>
                              setNewProjectDraft({...newProjectDraft, area_name: e.target.value})
                            }
                            className="cc-input w-full px-3 py-2 text-xs min-h-[40px]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                            Site Address
                          </label>
                          <input
                            type="text"
                            placeholder="Project address"
                            value={newProjectDraft.address}
                            onChange={(e) =>
                              setNewProjectDraft({...newProjectDraft, address: e.target.value})
                            }
                            className="cc-input w-full px-3 py-2 text-xs min-h-[40px]"
                          />
                        </div>
                        <div className="sm:col-span-2 flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={savingProject}
                            onClick={() => {
                              setConfirmDiscardProfileProject(false);
                              setNewProjectDraft(null);
                            }}
                            className="rounded-lg border border-[var(--cc-border)] px-3 py-2 text-[var(--cc-text-2)] min-h-[38px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingProject}
                            className="rounded-lg cc-grad-emerald px-3.5 py-2 font-semibold text-white disabled:opacity-60 min-h-[38px]"
                          >
                            {savingProject ? 'Saving...' : 'Save Project'}
                          </button>
                        </div>
                      </form>
                    )}

                    {profile.projects.length === 0 ? (
                      <p className="text-xs text-[var(--cc-text-muted)]">No projects created for this customer yet.</p>
                    ) : (
                      <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl">
                        {profile.projects.map((p) => (
                          <div
                            key={p.id}
                            className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-bold text-[var(--cc-text)]">
                                {p.name}
                              </div>
                              <div className="text-[var(--cc-text-2)]">
                                {[p.property_type, p.area_name, p.address].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                            {onStartQuotationForCustomer && (
                              <button
                                type="button"
                                onClick={() => {
                                  setProfileId(null);
                                  onStartQuotationForCustomer(profile.customer.id, p.id);
                                }}
                                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 font-semibold text-[var(--cc-text)] hover:border-[#1769E8] dark:hover:border-[#00CFFF] min-h-[36px] sm:min-h-0"
                              >
                                Quote This Project
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {profileTab === 'visits' && (
                  <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl">
                    {profile.site_visits.length === 0 ? (
                      <p className="p-4 text-xs text-[var(--cc-text-muted)]">No site visits recorded.</p>
                    ) : (
                      profile.site_visits.map((sv) => (
                        <div key={sv.id} className="p-3 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[#7139D6] dark:text-[#C49BFF]">
                              {sv.ref_number} · {sv.visit_date}
                            </span>
                            <span className="text-[var(--cc-text-muted)]">{sv.status}</span>
                          </div>
                          <div className="text-[var(--cc-text-2)] break-words">
                            {sv.observations || sv.summary_report || sv.purpose}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {profileTab === 'followups' && (
                  <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl">
                    {profile.followups.length === 0 ? (
                      <p className="p-4 text-xs text-[var(--cc-text-muted)]">No follow-ups recorded.</p>
                    ) : (
                      profile.followups.map((fu) => (
                        <div
                          key={fu.id}
                          className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--cc-text)]">
                              {fu.title}
                            </div>
                            <div className="text-[var(--cc-text-muted)] tabular-nums">
                              Due: {fu.due_date || '—'} · {fu.status} · {fu.priority}
                            </div>
                          </div>
                          {fu.status !== 'Completed' && (
                            <button
                              type="button"
                              disabled={mutatingId === fu.id}
                              onClick={async () => {
                                if (mutatingId) return;
                                setMutatingId(fu.id);
                                setErrorMsg('');
                                try {
                                  await api.updateFollowupStatus(fu.id, 'Completed');
                                  const refreshed = await api.getCustomerProfile(profile.customer.id);
                                  setProfile(refreshed);
                                  onRefresh();
                                } catch (err) {
                                  setErrorMsg(
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not mark follow-up done.',
                                  );
                                } finally {
                                  setMutatingId(null);
                                }
                              }}
                              className="rounded-lg cc-grad-emerald px-3 py-2 sm:py-1.5 font-semibold text-white disabled:opacity-60 min-h-[38px] shrink-0"
                            >
                              {mutatingId === fu.id ? 'Updating...' : 'Mark Done'}
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {profileTab === 'docs' && (
                  <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl">
                    {profile.documents.length === 0 ? (
                      <p className="p-4 text-xs text-[var(--cc-text-muted)]">No uploaded documents or photos.</p>
                    ) : (
                      profile.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1 truncate">
                            <span className="font-semibold text-[var(--cc-text)]">{doc.title}</span>
                            <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                            <span className="text-[var(--cc-text-2)]">{doc.category}</span>
                            <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                            <span className="font-mono text-[var(--cc-text-muted)]">{doc.file_name}</span>
                          </div>
                          <AuthDownloadButton
                            docId={doc.id}
                            fileName={doc.file_name}
                            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 font-semibold text-[var(--cc-text)] hover:border-[#008FAE] shrink-0 min-h-[36px] sm:min-h-0"
                          >
                            View / Download
                          </AuthDownloadButton>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
