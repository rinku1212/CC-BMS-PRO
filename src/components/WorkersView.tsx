import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Archive,
  BookUser,
  Briefcase,
  Camera,
  Check,
  Download,
  Edit3,
  FileSignature,
  FileText,
  FolderPlus,
  HardHat,
  MessageCircle,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Star,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  isAllowedUpload,
  MAX_UPLOAD_BYTES,
  resolveUploadMimeType,
} from '../../shared/businessCore';
import {ApiError, api} from '../lib/api';
import {AuthDownloadButton} from './AuthDocumentMedia';
import {getDhakaDateStr} from '../lib/dhakaTime';
import {
  hasSnapshotChanged,
  validatePhoneOptional,
  validatePhoneRequired,
} from '../lib/formValidation';
import {
  formatTelHref,
  formatWhatsAppHref,
  isContactPickerSupported,
  normalizeBdMobile,
  parseVCardFileContent,
  pickPhoneContactsFromDevice,
  triggerSaveWorkerToPhone,
  type ParsedPhoneContact,
} from '../lib/phoneContacts';
import type {
  AgreementSummary,
  CustomerRecord,
  ProjectRecord,
  SiteVisitRecord,
  WorkerAvailabilityStatus,
  WorkerCategoryRecord,
  WorkerDuplicateMatch,
  WorkerNoteRecord,
  WorkerProfileBundle,
  WorkerProjectAssignmentRecord,
  WorkerRecord,
} from '../types';

interface Props {
  workers: WorkerRecord[];
  categories: WorkerCategoryRecord[];
  customers: CustomerRecord[];
  projects: ProjectRecord[];
  siteVisits: SiteVisitRecord[];
  agreements: AgreementSummary[];
  initialCategoryId?: string | null;
  onRefresh: () => void;
  onEditAgreement?: (id: string) => void;
  onOpenDocuments?: () => void;
}

interface ImportPreviewItem extends ParsedPhoneContact {
  selected: boolean;
  primaryCategoryId: string;
  workingArea: string;
  duplicateMatch: WorkerDuplicateMatch | null;
  action: 'create' | 'update' | 'skip';
}

const AVAILABILITY_OPTIONS: WorkerAvailabilityStatus[] = [
  'Available',
  'Busy',
  'On Leave',
  'Inactive',
];

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'W';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function fileToSafeImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type.toLowerCase())) {
      reject(new Error('Photo must be PNG, JPEG, WEBP, or GIF.'));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      reject(new Error('Profile photo must be under 2 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function availabilityTone(status: string): string {
  if (status === 'Available') return 'text-[var(--cc-success)]';
  if (status === 'Busy') return 'text-[var(--cc-amber)]';
  if (status === 'On Leave') return 'text-[var(--cc-warning)]';
  return 'text-[var(--cc-text-muted)]';
}

export const WorkersView: React.FC<Props> = ({
  workers,
  categories,
  customers,
  projects,
  siteVisits,
  agreements,
  initialCategoryId,
  onRefresh,
  onEditAgreement,
}) => {
  // Search, Filters & Sorting
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(initialCategoryId || 'ALL');

  useEffect(() => {
    if (initialCategoryId) {
      setSelectedCategoryId(initialCategoryId);
    }
  }, [initialCategoryId]);
  const [availabilityFilter, setAvailabilityFilter] = useState<string>('All');
  const [areaFilter, setAreaFilter] = useState<string>('All');
  const [expFilter, setExpFilter] = useState<string>('All');
  const [quickFilter, setQuickFilter] = useState<
    'all' | 'favorites' | 'recent_added' | 'recent_contacted' | 'recent_viewed'
  >('all');
  const [sortBy, setSortBy] = useState<'recent' | 'alpha' | 'category'>('recent');
  const [showArchived, setShowArchived] = useState(false);

  const [errMsg, setErrMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  // Add/Edit Worker Modal
  const [editing, setEditing] = useState<Partial<WorkerRecord> | null>(null);
  const [editingBaseline, setEditingBaseline] = useState('');
  const [confirmDiscardWorker, setConfirmDiscardWorker] = useState(false);
  const [skillInput, setSkillInput] = useState('');
  const [duplicateMatches, setDuplicateMatches] = useState<WorkerDuplicateMatch[]>([]);
  const [saving, setSaving] = useState(false);

  // Category Management Modal
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [renamingCatId, setRenamingCatId] = useState<string | null>(null);
  const [renamingCatName, setRenamingCatName] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);

  // Quick Change Category Modal
  const [quickCatWorker, setQuickCatWorker] = useState<WorkerRecord | null>(null);
  const [quickCatPrimaryId, setQuickCatPrimaryId] = useState('');
  const [quickCatIds, setQuickCatIds] = useState<string[]>([]);
  const [savingQuickCat, setSavingQuickCat] = useState(false);

  // Direct Call Number Chooser
  const [callTarget, setCallTarget] = useState<WorkerRecord | null>(null);

  // Import from Phone Contacts Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importBatchCatId, setImportBatchCatId] = useState<string>(
    categories[0]?.id || 'wcat_painter',
  );
  const [importItems, setImportItems] = useState<ImportPreviewItem[]>([]);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');

  // Worker Contact Profile Modal
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profile, setProfile] = useState<WorkerProfileBundle | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<
    'overview' | 'assignments' | 'visits' | 'agreements' | 'documents' | 'notes'
  >('overview');
  const [confirmDelete, setConfirmDelete] = useState<WorkerRecord | null>(null);
  const [deletingWorker, setDeletingWorker] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [favoritingId, setFavoritingId] = useState<string | null>(null);

  // Assignment Form inside Profile
  const [assignmentDraft, setAssignmentDraft] =
    useState<Partial<WorkerProjectAssignmentRecord> | null>(null);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [confirmRemoveAssignmentId, setConfirmRemoveAssignmentId] = useState<string | null>(null);
  const [removingAssignmentId, setRemovingAssignmentId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteType, setNoteType] = useState<WorkerNoteRecord['note_type']>('General');
  const [savingNote, setSavingNote] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docTitleDraft, setDocTitleDraft] = useState('');
  const [docCatDraft, setDocCatDraft] = useState('ID / KYC');

  const pickerSupported = useMemo(() => isContactPickerSupported(), []);

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === importBatchCatId)) {
      setImportBatchCatId(categories[0].id);
    }
  }, [categories, importBatchCatId]);

  const loadProfile = useCallback(async (id: string, trackView = false) => {
    setProfileLoading(true);
    try {
      const bundle = await api.getWorkerProfile(id, trackView);
      setProfile(bundle);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load worker profile.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!profileId) {
      setProfile(null);
      return;
    }
    loadProfile(profileId, true);
  }, [profileId, loadProfile]);

  const distinctAreas = useMemo(() => {
    const set = new Set<string>();
    for (const w of workers) {
      if (w.working_area?.trim()) set.add(w.working_area.trim());
    }
    return ['All', ...Array.from(set).sort()];
  }, [workers]);

  const activeWorkerCountsByCat = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const w of workers) {
      if (Number(w.archived) === 1) continue;
      const ids = new Set<string>(
        w.category_ids && w.category_ids.length > 0
          ? w.category_ids
          : w.primary_category_id
            ? [w.primary_category_id]
            : [],
      );
      for (const cid of ids) {
        counts[cid] = (counts[cid] || 0) + 1;
      }
    }
    return counts;
  }, [workers]);

  const activeTotalCount = useMemo(
    () => workers.filter((w) => Number(w.archived) !== 1).length,
    [workers],
  );

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const normQ = normalizeBdMobile(search);
    const list = workers.filter((w) => {
      if (!showArchived && Number(w.archived) === 1) return false;
      if (showArchived && Number(w.archived) !== 1) return false;

      if (selectedCategoryId !== 'ALL') {
        const hasCat =
          w.primary_category_id === selectedCategoryId ||
          (w.category_ids || []).includes(selectedCategoryId);
        if (!hasCat) return false;
      }
      if (availabilityFilter !== 'All' && w.availability_status !== availabilityFilter) return false;
      if (areaFilter !== 'All' && (w.working_area || '').trim() !== areaFilter) return false;

      if (expFilter !== 'All') {
        const exp = w.years_experience;
        if (exp === null || exp === undefined) return false;
        if (expFilter === '0-2' && !(exp >= 0 && exp <= 2)) return false;
        if (expFilter === '3-5' && !(exp >= 3 && exp <= 5)) return false;
        if (expFilter === '6-10' && !(exp >= 6 && exp <= 10)) return false;
        if (expFilter === '10+' && !(exp > 10)) return false;
      }

      if (quickFilter === 'favorites' && Number(w.is_favorite) !== 1) return false;
      if (quickFilter === 'recent_contacted' && !w.last_contacted_at) return false;
      if (quickFilter === 'recent_viewed' && !w.last_viewed_at) return false;

      if (q) {
        const hay = [
          w.full_name,
          w.primary_phone,
          w.normalized_primary_phone,
          w.alt_phone,
          w.normalized_alt_phone,
          w.whatsapp_number,
          w.primary_category_name,
          ...(w.category_names || []),
          ...(w.skills || []),
          w.working_area,
          w.specialization,
          w.address,
        ]
          .join(' ')
          .toLowerCase();
        const phoneHit =
          normQ &&
          normQ.length >= 4 &&
          (w.normalized_primary_phone.includes(normQ) || w.normalized_alt_phone.includes(normQ));
        if (!hay.includes(q) && !phoneHit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (quickFilter === 'recent_contacted') {
        return (b.last_contacted_at || '').localeCompare(a.last_contacted_at || '');
      }
      if (quickFilter === 'recent_viewed') {
        return (b.last_viewed_at || '').localeCompare(a.last_viewed_at || '');
      }
      if (sortBy === 'alpha') {
        return a.full_name.localeCompare(b.full_name);
      }
      if (sortBy === 'category') {
        const cmp = (a.primary_category_name || '').localeCompare(b.primary_category_name || '');
        return cmp !== 0 ? cmp : a.full_name.localeCompare(b.full_name);
      }
      return (b.created_at || '').localeCompare(a.created_at || '');
    });

    return list;
  }, [
    workers,
    search,
    selectedCategoryId,
    availabilityFilter,
    areaFilter,
    expFilter,
    quickFilter,
    sortBy,
    showArchived,
  ]);

  function openAddWorkerForm() {
    setErrMsg('');
    setNoticeMsg('');
    setDuplicateMatches([]);
    setSkillInput('');
    setConfirmDiscardWorker(false);
    const defaultCat =
      selectedCategoryId !== 'ALL'
        ? categories.find((c) => c.id === selectedCategoryId) || categories[0]
        : categories[0];
    const initial: Partial<WorkerRecord> = {
      full_name: '',
      primary_phone: '',
      alt_phone: '',
      whatsapp_number: '',
      primary_category_id: defaultCat?.id || 'wcat_painter',
      primary_category_name: defaultCat?.name || 'Painter',
      category_ids: defaultCat ? [defaultCat.id] : ['wcat_painter'],
      skills: [],
      photo_data_url: '',
      address: '',
      working_area: '',
      years_experience: null,
      specialization: '',
      daily_rate: '',
      contract_rate: '',
      availability_status: 'Available',
      personal_notes: '',
      emergency_contact: '',
      linked_customer_id: null,
      import_source: 'manual',
    };
    setEditingBaseline(JSON.stringify(initial));
    setEditing(initial);
  }

  function openEditWorkerForm(w: WorkerRecord) {
    setErrMsg('');
    setNoticeMsg('');
    setDuplicateMatches([]);
    setSkillInput('');
    setConfirmDiscardWorker(false);
    const initial: Partial<WorkerRecord> = {
      ...w,
      category_ids:
        w.category_ids && w.category_ids.length > 0
          ? w.category_ids
          : w.primary_category_id
            ? [w.primary_category_id]
            : [],
      skills: [...(w.skills || [])],
    };
    setEditingBaseline(JSON.stringify(initial));
    setEditing(initial);
  }

  function requestCloseWorkerModal() {
    if (
      editing &&
      hasSnapshotChanged(editingBaseline, JSON.stringify(editing)) &&
      !confirmDiscardWorker
    ) {
      setConfirmDiscardWorker(true);
      return;
    }
    setConfirmDiscardWorker(false);
    setEditing(null);
  }

  function addSkillTag(raw: string) {
    const cleaned = raw.trim();
    if (!cleaned || !editing) return;
    const current = editing.skills || [];
    if (current.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setSkillInput('');
      return;
    }
    setEditing({...editing, skills: [...current, cleaned]});
    setSkillInput('');
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    setErrMsg('');
    try {
      const dataUrl = await fileToSafeImageDataUrl(file);
      setEditing({...editing, photo_data_url: dataUrl});
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Invalid profile image.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleSaveWorker(
    e: React.FormEvent,
    opts?: {forceCreate?: boolean; forceSave?: boolean},
  ) {
    e.preventDefault();
    if (!editing) return;
    const name = (editing.full_name || '').trim();
    const primaryPhone = (editing.primary_phone || '').trim();
    if (!name) {
      setErrMsg('Worker full name is required.');
      return;
    }
    const primaryErr = validatePhoneRequired(primaryPhone, 'Primary mobile number');
    if (primaryErr) {
      setErrMsg(primaryErr);
      return;
    }
    const altErr = validatePhoneOptional(editing.alt_phone, 'Alternative mobile');
    if (altErr) {
      setErrMsg(altErr);
      return;
    }
    const waErr = validatePhoneOptional(editing.whatsapp_number, 'WhatsApp number');
    if (waErr) {
      setErrMsg(waErr);
      return;
    }
    if (!editing.primary_category_id) {
      setErrMsg('Please select a worker category.');
      return;
    }

    setSaving(true);
    setErrMsg('');
    setNoticeMsg('');
    try {
      const bypassDup = Boolean(opts?.forceCreate || opts?.forceSave);
      if (!bypassDup) {
        const dupRes = await api.checkWorkerDuplicates({
          primary_phone: primaryPhone,
          alt_phone: editing.alt_phone || '',
          excludeId: editing.id || undefined,
        });
        if (dupRes.matches.length > 0) {
          setDuplicateMatches(dupRes.matches);
          setSaving(false);
          return;
        }
      }

      const selectedCats = Array.from(
        new Set([
          editing.primary_category_id,
          ...((editing.category_ids || []).filter(Boolean) as string[]),
        ]),
      );

      const res = await api.saveWorker({
        ...editing,
        full_name: name,
        primary_phone: primaryPhone,
        category_ids: selectedCats,
        skills: skillInput.trim()
          ? [...(editing.skills || []), skillInput.trim()]
          : editing.skills || [],
        forceCreate: opts?.forceCreate,
        forceSave: opts?.forceSave,
      });

      setEditing(null);
      setDuplicateMatches([]);
      setSkillInput('');
      setNoticeMsg(`Saved worker contact "${res.worker.full_name}".`);
      onRefresh();
      if (profileId === res.worker.id) {
        loadProfile(res.worker.id, false);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && Array.isArray(err.data.matches)) {
        setDuplicateMatches(err.data.matches as WorkerDuplicateMatch[]);
      } else {
        setErrMsg(err instanceof Error ? err.message : 'Failed to save worker contact.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateDuplicateWorker(target: WorkerRecord) {
    if (!editing) return;
    setSaving(true);
    setErrMsg('');
    try {
      const selectedCats = Array.from(
        new Set([
          editing.primary_category_id || target.primary_category_id || 'wcat_other',
          ...((editing.category_ids || []).filter(Boolean) as string[]),
        ]),
      );
      const res = await api.saveWorker({
        ...target,
        ...editing,
        id: target.id,
        category_ids: selectedCats,
        forceSave: true,
      });
      setEditing(null);
      setDuplicateMatches([]);
      setNoticeMsg(`Updated existing worker "${res.worker.full_name}".`);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update existing worker.');
    } finally {
      setSaving(false);
    }
  }

  // Direct Phone Call (always opens native dialer cleanly via tel:, never silent)
  function getCallableNumbers(w: WorkerRecord): Array<{label: string; phone: string}> {
    const nums: Array<{label: string; phone: string}> = [];
    const seen = new Set<string>();
    const add = (label: string, raw: string) => {
      const clean = (raw || '').trim();
      if (!clean || !formatTelHref(clean)) return;
      const norm = normalizeBdMobile(clean) || clean;
      if (seen.has(norm)) return;
      seen.add(norm);
      nums.push({label, phone: clean});
    };
    add('Primary Mobile', w.primary_phone);
    add('Alternative Mobile', w.alt_phone);
    add('WhatsApp Number', w.whatsapp_number);
    return nums;
  }

  async function handleCallNumber(worker: WorkerRecord, phone: string) {
    const href = formatTelHref(phone);
    if (!href) {
      setErrMsg('Selected phone number is not valid for dialing.');
      return;
    }
    setCallTarget(null);
    // Log call locally (fire-and-wait briefly, never blocking dialer on failure)
    try {
      await api.logWorkerCall(worker.id, phone);
      onRefresh();
      if (profileId === worker.id) {
        loadProfile(worker.id, false);
      }
    } catch {
      // Dialer launch still proceeds
    }
    window.location.href = href;
  }

  function handleCallTap(worker: WorkerRecord) {
    const nums = getCallableNumbers(worker);
    if (nums.length === 0) {
      setErrMsg(`No valid phone number saved for ${worker.full_name}.`);
      return;
    }
    if (nums.length === 1) {
      handleCallNumber(worker, nums[0].phone);
      return;
    }
    setCallTarget(worker);
  }

  // Save to Phone Contacts (vCard export + share/download confirmation)
  async function handleSaveToPhone(worker: WorkerRecord) {
    setErrMsg('');
    setNoticeMsg('');
    try {
      const result = await triggerSaveWorkerToPhone(worker);
      await api.markWorkerSavedToPhone(worker.id);
      onRefresh();
      if (profileId === worker.id) {
        loadProfile(worker.id, false);
      }
      setNoticeMsg(
        result.method === 'share'
          ? `Opened device share/contacts flow for "${worker.full_name}". Confirm saving inside your phone's Contacts app.`
          : `Downloaded "${result.fileName}". Tap the file on your phone or desktop to review and save it to Phone Contacts (not auto-synced).`,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setNoticeMsg('Save to Phone Contacts was cancelled.');
      } else {
        setErrMsg(err instanceof Error ? err.message : 'Failed to prepare vCard contact.');
      }
    }
  }

  // Import from Phone Contacts helpers
  async function enrichPreviewItemsWithDuplicates(
    contacts: ParsedPhoneContact[],
  ): Promise<ImportPreviewItem[]> {
    const defaultCat = importBatchCatId || categories[0]?.id || 'wcat_painter';
    const enriched: ImportPreviewItem[] = [];
    for (const c of contacts) {
      let dupMatch: WorkerDuplicateMatch | null = null;
      if (c.primaryPhone || c.altPhone) {
        try {
          const res = await api.checkWorkerDuplicates({
            primary_phone: c.primaryPhone,
            alt_phone: c.altPhone,
          });
          if (res.matches.length > 0) dupMatch = res.matches[0];
        } catch {
          // continue without blocking preview
        }
      }
      enriched.push({
        ...c,
        selected: !dupMatch,
        primaryCategoryId: defaultCat,
        workingArea: '',
        duplicateMatch: dupMatch,
        action: dupMatch ? 'skip' : 'create',
      });
    }
    return enriched;
  }

  async function handlePickDeviceContacts() {
    setImportError('');
    setImportBusy(true);
    try {
      const picked = await pickPhoneContactsFromDevice();
      if (picked.length === 0) {
        setImportError('No contacts with name or phone number were selected.');
        return;
      }
      const enriched = await enrichPreviewItemsWithDuplicates(picked);
      setImportItems(enriched);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not open phone contact picker.',
      );
    } finally {
      setImportBusy(false);
    }
  }

  async function handleVcfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setImportBusy(true);
    try {
      const text = await file.text();
      const parsed = parseVCardFileContent(text);
      if (parsed.length === 0) {
        setImportError('No valid contacts found in the selected .vcf file.');
        return;
      }
      const enriched = await enrichPreviewItemsWithDuplicates(parsed);
      setImportItems(enriched);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse .vcf file.');
    } finally {
      setImportBusy(false);
      e.target.value = '';
    }
  }

  async function handleConfirmImport() {
    const activeRows = importItems.filter((item) => item.selected && item.action !== 'skip');
    if (activeRows.length === 0) {
      setImportError('Select at least one contact to import or update.');
      return;
    }
    setImportBusy(true);
    setImportError('');
    try {
      const payload = activeRows.map((row) => ({
        full_name: row.fullName.trim() || row.primaryPhone,
        primary_phone: row.primaryPhone.trim(),
        alt_phone: row.altPhone.trim(),
        address: row.address.trim(),
        working_area: row.workingArea.trim(),
        personal_notes: row.notes.trim(),
        primary_category_id: row.primaryCategoryId || importBatchCatId,
        category_ids: [row.primaryCategoryId || importBatchCatId],
        import_source: row.source,
        action: row.action,
        targetWorkerId: row.action === 'update' ? row.duplicateMatch?.worker.id : undefined,
      }));
      const res = await api.importWorkers(payload);
      setShowImportModal(false);
      setImportItems([]);
      onRefresh();
      setNoticeMsg(
        `Import complete: ${res.createdCount} added, ${res.updatedCount} updated, ${res.skippedCount} skipped.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import contacts.');
    } finally {
      setImportBusy(false);
    }
  }

  // Categories management
  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setCategoryBusy(true);
    setErrMsg('');
    try {
      await api.createWorkerCategory(newCategoryName.trim());
      setNewCategoryName('');
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not add category.');
    } finally {
      setCategoryBusy(false);
    }
  }

  async function handleRenameCategory(catId: string) {
    if (!renamingCatName.trim()) return;
    setCategoryBusy(true);
    setErrMsg('');
    try {
      await api.renameWorkerCategory(catId, renamingCatName.trim());
      setRenamingCatId(null);
      setRenamingCatName('');
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not rename category.');
    } finally {
      setCategoryBusy(false);
    }
  }

  async function handleSaveQuickCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!quickCatWorker || !quickCatPrimaryId || savingQuickCat) return;
    setSavingQuickCat(true);
    setErrMsg('');
    try {
      const merged = Array.from(new Set([quickCatPrimaryId, ...quickCatIds]));
      await api.updateWorkerCategory(quickCatWorker.id, {
        primary_category_id: quickCatPrimaryId,
        category_ids: merged,
      });
      setQuickCatWorker(null);
      onRefresh();
      if (profileId === quickCatWorker.id) {
        loadProfile(quickCatWorker.id, false);
      }
      setNoticeMsg(`Updated categories for ${quickCatWorker.full_name}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not update category.');
    } finally {
      setSavingQuickCat(false);
    }
  }

  async function handleAddProfileNote(e: React.FormEvent) {
    e.preventDefault();
    if (!profileId || !noteDraft.trim() || savingNote) return;
    setSavingNote(true);
    setErrMsg('');
    try {
      await api.addWorkerNote(profileId, noteDraft.trim(), noteType);
      setNoteDraft('');
      setNoticeMsg('Note added to worker log.');
      loadProfile(profileId, false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleSaveAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!profileId || !assignmentDraft || savingAssignment) return;
    setSavingAssignment(true);
    setErrMsg('');
    try {
      await api.saveWorkerAssignment(profileId, assignmentDraft);
      setAssignmentDraft(null);
      loadProfile(profileId, false);
      setNoticeMsg('Work assignment & payment status updated.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save assignment.');
    } finally {
      setSavingAssignment(false);
    }
  }

  async function handleRemoveAssignment(workerId: string, assignmentId: string) {
    if (removingAssignmentId) return;
    setRemovingAssignmentId(assignmentId);
    setErrMsg('');
    try {
      await api.deleteWorkerAssignment(workerId, assignmentId);
      setConfirmRemoveAssignmentId(null);
      setNoticeMsg('Work assignment removed.');
      loadProfile(workerId, false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to remove assignment.');
    } finally {
      setRemovingAssignmentId(null);
    }
  }

  async function handleUploadWorkerDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profileId) return;
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      setErrMsg(
        `File "${file.name}" must be between 1 byte and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
      );
      return;
    }
    const resolvedMime = resolveUploadMimeType(file.name, file.type);
    if (!isAllowedUpload(file.name, resolvedMime)) {
      setErrMsg(
        `Unsupported file "${file.name}". Allowed: PNG, JPG, WEBP, GIF, PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, JSON.`,
      );
      return;
    }
    setUploadingDoc(true);
    setErrMsg('');
    setNoticeMsg('');
    try {
      const content_base64 = await fileToBase64(file);
      await api.uploadDocument({
        worker_id: profileId,
        category: docCatDraft,
        title: docTitleDraft.trim() || file.name,
        file_name: file.name,
        mime_type: resolvedMime,
        content_base64,
      });
      setDocTitleDraft('');
      setNoticeMsg(`Uploaded "${file.name}" to worker documents.`);
      loadProfile(profileId, false);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to upload worker document.');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleConfirmDeleteWorker() {
    if (!confirmDelete || deletingWorker) return;
    setDeletingWorker(true);
    setErrMsg('');
    try {
      await api.deleteWorker(confirmDelete.id);
      if (profileId === confirmDelete.id) setProfileId(null);
      const deletedName = confirmDelete.full_name;
      setConfirmDelete(null);
      onRefresh();
      setNoticeMsg(
        `Deleted "${deletedName}" from COLOUR CAT Worker Contact Book. Phone contacts were not altered.`,
      );
    } catch (err) {
      setConfirmDelete(null);
      setErrMsg(err instanceof Error ? err.message : 'Failed to delete worker.');
    } finally {
      setDeletingWorker(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 md:pb-12 cc-fade-in">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)] flex items-center gap-2">
            <HardHat className="w-5 h-5 text-[var(--cc-amber)]" />
            Worker Contact Book
          </h1>
          <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
            Central workforce directory for painters, engineers, gypsum &amp; waterproofing teams, technicians, and tradespeople.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowCategoryModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[42px] transition-colors"
          >
            <Tag className="w-4 h-4 text-[var(--cc-cyan)]" />
            Categories ({categories.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setImportError('');
              setImportItems([]);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-blue)]/40 bg-[var(--cc-blue)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--cc-blue)] hover:bg-[var(--cc-blue)]/15 min-h-[42px] transition-colors"
          >
            <BookUser className="w-4 h-4 text-[var(--cc-amber)]" />
            Import from Phone Contacts
          </button>
          <button
            type="button"
            onClick={openAddWorkerForm}
            className="cc-grad-amber inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 min-h-[42px] transition-opacity"
          >
            <UserPlus className="w-4 h-4" />
            Add Contact
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg('')} className="text-[var(--cc-danger)] p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {noticeMsg && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[var(--cc-success)]/40 bg-[var(--cc-success)]/10 px-4 py-3 text-sm text-[var(--cc-success)]">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{noticeMsg}</span>
          </div>
          <button type="button" onClick={() => setNoticeMsg('')} className="text-[var(--cc-success)] p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Horizontal Category Filter Strip */}
      <div className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategoryId('ALL')}
          className={`whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] border transition-all ${
            selectedCategoryId === 'ALL'
              ? 'cc-grad-blue border-transparent text-white shadow-sm'
              : 'bg-[var(--cc-surface)] border-[var(--cc-border)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]'
          }`}
        >
          All Workers ({activeTotalCount})
        </button>
        {categories.map((cat) => {
          const count = activeWorkerCountsByCat[cat.id] || 0;
          const active = selectedCategoryId === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategoryId(cat.id)}
              className={`whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] border transition-all tabular-nums ${
                active
                  ? 'cc-grad-amber border-transparent text-white shadow-sm'
                  : 'bg-[var(--cc-surface)] border-[var(--cc-border)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]'
              }`}
            >
              {cat.name} ({count})
            </button>
          );
        })}
      </div>

      {/* Search, Quick Views & Filters */}
      <div className="cc-card mb-5 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-5">
            <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, mobile, category, skill, or area..."
              className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[44px]"
            />
          </div>

          <select
            value={availabilityFilter}
            onChange={(e) => setAvailabilityFilter(e.target.value)}
            className="cc-input md:col-span-2 px-3 py-2 text-sm min-h-[44px]"
          >
            <option value="All">Status: All</option>
            {AVAILABILITY_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="cc-input md:col-span-2 px-3 py-2 text-sm min-h-[44px]"
          >
            {distinctAreas.map((a) => (
              <option key={a} value={a}>
                Area: {a}
              </option>
            ))}
          </select>

          <select
            value={expFilter}
            onChange={(e) => setExpFilter(e.target.value)}
            className="cc-input md:col-span-1 px-2.5 py-2 text-sm min-h-[44px]"
          >
            <option value="All">Exp: All</option>
            <option value="0-2">0–2y</option>
            <option value="3-5">3–5y</option>
            <option value="6-10">6–10y</option>
            <option value="10+">10+y</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'alpha' | 'category')}
            className="cc-input md:col-span-2 px-3 py-2 text-sm min-h-[44px]"
          >
            <option value="recent">Sort: Recently Added</option>
            <option value="alpha">Sort: Name (A–Z)</option>
            <option value="category">Sort: Category-wise</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
          <div className="flex flex-wrap items-center gap-3">
            {(
              [
                ['all', 'All'],
                ['favorites', 'Favorites'],
                ['recent_contacted', 'Recently Contacted'],
                ['recent_viewed', 'Recently Viewed'],
              ] as const
            ).map(([qfId, label]) => (
              <button
                key={qfId}
                type="button"
                onClick={() => setQuickFilter(qfId)}
                className={`py-1 font-semibold border-b-2 transition-colors ${
                  quickFilter === qfId
                    ? 'border-[var(--cc-amber)] text-[var(--cc-text)]'
                    : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[var(--cc-text-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-[var(--cc-blue)]"
            />
            <span>Show Archived</span>
          </label>
        </div>
      </div>

      {/* Worker Directory List */}
      {filteredWorkers.length === 0 ? (
        <div className="cc-card p-10 text-center space-y-3">
          <p className="text-sm text-[var(--cc-text-muted)]">
            No worker contacts found matching your current filter.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={openAddWorkerForm}
              className="cc-grad-amber inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95"
            >
              <Plus className="w-4 h-4" />
              Add First Worker
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
            >
              <BookUser className="w-4 h-4 text-[var(--cc-cyan)]" />
              Import from Phone
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredWorkers.map((w) => {
            const extraCats = (w.category_names || []).filter(
              (n) => n !== w.primary_category_name,
            );
            return (
              <div
                key={w.id}
                className="cc-card p-4 flex flex-col justify-between gap-3 hover:border-[var(--cc-blue)]/50 transition-colors"
              >
                <div className="flex items-start gap-3">
                  {/* Avatar */}
                  <button
                    type="button"
                    onClick={() => {
                      setProfileTab('overview');
                      setProfileId(w.id);
                    }}
                    className="cc-grad-blue h-12 w-12 rounded-full text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0 shadow-xs"
                    title="Open worker profile"
                  >
                    {w.photo_data_url ? (
                      <img
                        src={w.photo_data_url}
                        alt={w.full_name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      getInitials(w.full_name)
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileTab('overview');
                          setProfileId(w.id);
                        }}
                        className="text-left min-w-0"
                      >
                        <h3 className="text-base font-bold text-[var(--cc-text)] truncate hover:text-[var(--cc-blue)] transition-colors">
                          {w.full_name}
                        </h3>
                      </button>

                      <button
                        type="button"
                        disabled={favoritingId === w.id}
                        onClick={async () => {
                          if (favoritingId) return;
                          setFavoritingId(w.id);
                          setErrMsg('');
                          try {
                            await api.toggleWorkerFavorite(w.id, Number(w.is_favorite) !== 1);
                            onRefresh();
                          } catch (err) {
                            setErrMsg(err instanceof Error ? err.message : 'Failed to update favorite status.');
                          } finally {
                            setFavoritingId(null);
                          }
                        }}
                        aria-label="Toggle favorite"
                        className={`inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg shrink-0 disabled:opacity-50 ${
                          Number(w.is_favorite) === 1
                            ? 'text-[var(--cc-amber)]'
                            : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-amber)]'
                        }`}
                      >
                        <Star
                          className="w-4 h-4"
                          fill={Number(w.is_favorite) === 1 ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>

                    {/* Zero-pill plain dot-separated metadata */}
                    <div className="mt-0.5 text-xs text-[var(--cc-text-2)]">
                      <span className="font-semibold text-[var(--cc-text)]">
                        {w.primary_category_name}
                      </span>
                      {extraCats.length > 0 && (
                        <span className="text-[var(--cc-text-muted)]"> (+{extraCats.join(', ')})</span>
                      )}
                      {w.working_area && <span> · {w.working_area}</span>}
                      <span> · </span>
                      <span className={`font-semibold ${availabilityTone(w.availability_status)}`}>
                        {w.availability_status}
                      </span>
                    </div>

                    <div className="mt-1 text-xs font-mono tabular-nums text-[var(--cc-cyan)]">
                      {w.primary_phone}
                      {w.alt_phone ? ` · Alt: ${w.alt_phone}` : ''}
                    </div>

                    {(w.specialization || (w.skills && w.skills.length > 0) || w.daily_rate) && (
                      <div className="mt-1 text-xs text-[var(--cc-text-muted)] truncate">
                        {[
                          w.specialization,
                          w.skills && w.skills.length > 0 ? w.skills.join(', ') : '',
                          w.years_experience !== null ? `${w.years_experience} yrs exp` : '',
                          w.daily_rate ? `Daily: ${w.daily_rate}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                {/* Touch-friendly Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--cc-border-subtle)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCallTap(w)}
                      className="cc-grad-blue inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95 min-h-[42px]"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      Call
                    </button>
                    {w.whatsapp_number && formatWhatsAppHref(w.whatsapp_number) && (
                      <a
                        href={formatWhatsAppHref(w.whatsapp_number)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-emerald)]/40 bg-[var(--cc-emerald)]/10 px-3 py-2 text-xs font-semibold text-[var(--cc-emerald)] hover:bg-[var(--cc-emerald)]/15 min-h-[42px]"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTab('overview');
                        setProfileId(w.id);
                      }}
                      className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[42px]"
                    >
                      Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditWorkerForm(w)}
                      className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2.5 text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[42px]"
                      title="Edit contact"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CALL NUMBER CHOOSER MODAL */}
      {callTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setCallTarget(null)}
        >
          <div
            className="cc-card w-full max-w-sm p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--cc-text)]">
                Call {callTarget.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setCallTarget(null)}
                aria-label="Close dialer chooser"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Choose a number to open your device&apos;s phone dialer:
            </p>
            <div className="space-y-2">
              {getCallableNumbers(callTarget).map((num) => (
                <button
                  key={num.phone}
                  type="button"
                  onClick={() => handleCallNumber(callTarget, num.phone)}
                  className="cc-card-2 w-full flex items-center justify-between px-3.5 py-3 text-left hover:border-[var(--cc-blue)] min-h-[48px] transition-colors"
                >
                  <div>
                    <div className="text-[11px] text-[var(--cc-text-muted)]">{num.label}</div>
                    <div className="text-sm font-mono font-bold text-[var(--cc-text)] tabular-nums">
                      {num.phone}
                    </div>
                  </div>
                  <PhoneCall className="w-4 h-4 text-[var(--cc-amber)]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT WORKER MODAL */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-4 overflow-y-auto"
          onClick={requestCloseWorkerModal}
        >
          <form
            onSubmit={(e) => handleSaveWorker(e)}
            onClick={(e) => e.stopPropagation()}
            className="cc-card w-full max-w-3xl max-h-[92dvh] overflow-y-auto p-4 md:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-3">
              <h2 className="text-base font-display font-bold text-[var(--cc-text)]">
                {editing.id ? `Edit Worker · ${editing.full_name}` : 'Add New Worker Contact'}
              </h2>
              <button
                type="button"
                onClick={requestCloseWorkerModal}
                aria-label="Close worker form"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmDiscardWorker && (
              <div className="rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--cc-warning)]">
                  Discard unsaved worker contact changes?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDiscardWorker(false)}
                    className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                  >
                    Keep Editing
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDiscardWorker(false);
                      setEditing(null);
                    }}
                    className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            {duplicateMatches.length > 0 && (
              <div className="rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 p-3.5 space-y-2 text-xs text-[var(--cc-text)]">
                <div className="flex items-center gap-2 font-bold text-[var(--cc-warning)]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Possible Duplicate Worker Contact Found</span>
                </div>
                {duplicateMatches.map((m) => (
                  <div
                    key={m.worker.id}
                    className="cc-card-2 flex flex-wrap items-center justify-between gap-2 p-2.5"
                  >
                    <div>
                      <strong>{m.worker.full_name}</strong> ·{' '}
                      <span className="font-mono tabular-nums">{m.worker.primary_phone}</span> ·{' '}
                      {m.worker.primary_category_name} ({m.reason})
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleUpdateDuplicateWorker(m.worker)}
                      className="cc-grad-blue rounded-lg px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shadow-xs"
                    >
                      Update Existing
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={(e) =>
                      handleSaveWorker(e, {
                        forceCreate: !editing.id,
                        forceSave: Boolean(editing.id),
                      })
                    }
                    className="cc-grad-amber rounded-lg px-3 py-1.5 font-semibold text-white whitespace-nowrap shadow-xs"
                  >
                    Save as Separate Contact
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicateMatches([])}
                    className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text-2)] hover:bg-[var(--cc-surface-2)] whitespace-nowrap"
                  >
                    Skip / Edit Number
                  </button>
                </div>
              </div>
            )}

            {/* Profile Photo + Core Required Fields */}
            <div className="flex flex-wrap items-center gap-4">
              <div className="h-16 w-16 rounded-full cc-grad-blue text-white font-bold text-lg flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                {editing.photo_data_url ? (
                  <img
                    src={editing.photo_data_url}
                    alt={editing.full_name || 'Worker'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  getInitials(editing.full_name || 'W')
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 font-semibold text-[var(--cc-text)] cursor-pointer hover:border-[var(--cc-blue)] transition-colors">
                  <Camera className="w-3.5 h-3.5 text-[var(--cc-blue)]" />
                  <span>{editing.photo_data_url ? 'Change Photo' : 'Upload Photo (Optional)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>
                {editing.photo_data_url && (
                  <button
                    type="button"
                    onClick={() => setEditing({...editing, photo_data_url: ''})}
                    className="rounded-lg border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-[var(--cc-danger)] font-semibold hover:bg-[var(--cc-danger)]/15"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={editing.full_name || ''}
                  onChange={(e) => setEditing({...editing, full_name: e.target.value})}
                  placeholder="e.g. Md. Kamal Uddin"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Primary Mobile Number *
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={editing.primary_phone || ''}
                  onChange={(e) => setEditing({...editing, primary_phone: e.target.value})}
                  placeholder="017XXXXXXXX"
                  className="cc-input w-full px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Primary Worker Category *
                </label>
                <select
                  required
                  value={editing.primary_category_id || ''}
                  onChange={(e) => {
                    const cat = categories.find((c) => c.id === e.target.value);
                    const nextIds = Array.from(
                      new Set([e.target.value, ...(editing.category_ids || [])]),
                    );
                    setEditing({
                      ...editing,
                      primary_category_id: e.target.value,
                      primary_category_name: cat?.name || '',
                      category_ids: nextIds,
                    });
                  }}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Alternative Mobile (Optional)
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={editing.alt_phone || ''}
                  onChange={(e) => setEditing({...editing, alt_phone: e.target.value})}
                  placeholder="Optional second number"
                  className="cc-input w-full px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  WhatsApp Number (Optional)
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={editing.whatsapp_number || ''}
                  onChange={(e) => setEditing({...editing, whatsapp_number: e.target.value})}
                  placeholder="Same or separate WhatsApp"
                  className="cc-input w-full px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Availability Status
                </label>
                <select
                  value={editing.availability_status || 'Available'}
                  onChange={(e) => setEditing({...editing, availability_status: e.target.value})}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  {AVAILABILITY_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Working Area / Location
                </label>
                <input
                  type="text"
                  value={editing.working_area || ''}
                  onChange={(e) => setEditing({...editing, working_area: e.target.value})}
                  placeholder="e.g. Chattogram, Nasirabad, Halishahar"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Years of Experience
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  value={editing.years_experience ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      years_experience: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                  placeholder="e.g. 6"
                  className="cc-input w-full px-3 py-2 text-sm tabular-nums min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Specialization
                </label>
                <input
                  type="text"
                  value={editing.specialization || ''}
                  onChange={(e) => setEditing({...editing, specialization: e.target.value})}
                  placeholder="e.g. Royal Play, PU Roof Coat"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Daily Labour Rate
                </label>
                <input
                  type="text"
                  value={editing.daily_rate || ''}
                  onChange={(e) => setEditing({...editing, daily_rate: e.target.value})}
                  placeholder="e.g. 900 BDT / day"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Contract Rate
                </label>
                <input
                  type="text"
                  value={editing.contract_rate || ''}
                  onChange={(e) => setEditing({...editing, contract_rate: e.target.value})}
                  placeholder="e.g. 12 BDT / sft"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Emergency Contact
                </label>
                <input
                  type="text"
                  value={editing.emergency_contact || ''}
                  onChange={(e) => setEditing({...editing, emergency_contact: e.target.value})}
                  placeholder="Name & mobile"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
            </div>

            {/* Multiple Categories */}
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1.5">
                Additional Skill Categories (Worker can belong to multiple categories)
              </label>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => {
                  const checked =
                    c.id === editing.primary_category_id ||
                    (editing.category_ids || []).includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[var(--cc-blue)] bg-[var(--cc-blue)]/10 font-semibold text-[var(--cc-blue)]'
                          : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:border-[var(--cc-blue)]/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={c.id === editing.primary_category_id}
                        onChange={(e) => {
                          const curr = editing.category_ids || [];
                          const next = e.target.checked
                            ? Array.from(new Set([...curr, c.id]))
                            : curr.filter((id) => id !== c.id);
                          setEditing({...editing, category_ids: next});
                        }}
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Additional Skills */}
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Additional Skills
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addSkillTag(skillInput);
                    }
                  }}
                  placeholder="Type a skill (e.g. Damp Treatment, Texture) and press Add"
                  className="cc-input flex-1 px-3 py-2 text-sm min-h-[42px]"
                />
                <button
                  type="button"
                  onClick={() => addSkillTag(skillInput)}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap"
                >
                  Add
                </button>
              </div>
              {(editing.skills || []).length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {(editing.skills || []).map((sk) => (
                    <span
                      key={sk}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1 text-[var(--cc-text)]"
                    >
                      {sk}
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            skills: (editing.skills || []).filter((x) => x !== sk),
                          })
                        }
                        className="text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={editing.address || ''}
                  onChange={(e) => setEditing({...editing, address: e.target.value})}
                  placeholder="Home or workshop address"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Link Existing Customer Profile (Optional Dual Role)
                </label>
                <select
                  value={editing.linked_customer_id || ''}
                  onChange={(e) =>
                    setEditing({...editing, linked_customer_id: e.target.value || null})
                  }
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  <option value="">Not linked to customer database</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Personal Notes
              </label>
              <textarea
                rows={2}
                value={editing.personal_notes || ''}
                onChange={(e) => setEditing({...editing, personal_notes: e.target.value})}
                placeholder="Work quality notes, tools owned, reliability..."
                className="cc-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--cc-border-subtle)]">
              <button
                type="button"
                onClick={requestCloseWorkerModal}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[42px] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="cc-grad-amber rounded-lg px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 min-h-[42px] whitespace-nowrap disabled:opacity-60"
              >
                {saving ? 'Saving...' : editing.id ? 'Save Changes' : 'Save Worker Contact'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* IMPORT FROM PHONE CONTACTS MODAL */}
      {showImportModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-4 overflow-y-auto"
          onClick={() => setShowImportModal(false)}
        >
          <div
            className="cc-card w-full max-w-4xl max-h-[92dvh] overflow-y-auto p-4 md:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-3">
              <div>
                <h2 className="text-base font-display font-bold text-[var(--cc-text)] flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[var(--cc-amber)]" />
                  Import from Phone Contacts
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  Manual one-time import with category assignment &amp; duplicate preview. No automatic background sync is performed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close import modal"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {importError && (
              <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-xs text-[var(--cc-danger)]">
                {importError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Default Category for Imported Contacts
                </label>
                <select
                  value={importBatchCatId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setImportBatchCatId(nextId);
                    setImportItems((prev) =>
                      prev.map((row) => ({...row, primaryCategoryId: nextId})),
                    );
                  }}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <button
                  type="button"
                  disabled={!pickerSupported || importBusy}
                  onClick={handlePickDeviceContacts}
                  className={`w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[44px] whitespace-nowrap transition-opacity ${
                    pickerSupported
                      ? 'cc-grad-blue text-white shadow-sm hover:opacity-95'
                      : 'border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-muted)] cursor-not-allowed'
                  }`}
                >
                  <BookUser className="w-4 h-4 shrink-0" />
                  {pickerSupported
                    ? importBusy
                      ? 'Opening Phone Contacts...'
                      : 'Select from Phone Contacts'
                    : 'Phone Picker Unavailable Here'}
                </button>
              </div>

              <div>
                <label className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--cc-amber)]/60 bg-[var(--cc-amber)]/10 text-[var(--cc-amber)] px-4 py-2.5 text-xs font-semibold cursor-pointer hover:bg-[var(--cc-amber)]/15 min-h-[44px] whitespace-nowrap transition-colors">
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>Import .vcf (vCard) File</span>
                  <input
                    type="file"
                    accept=".vcf,text/vcard,text/x-vcard"
                    disabled={importBusy}
                    onChange={handleVcfUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="cc-card-2 px-3.5 py-2.5 text-xs text-[var(--cc-text-2)] leading-relaxed">
              {pickerSupported ? (
                <span>
                  This browser supports the Web Contacts Picker API. Tap{' '}
                  <strong className="text-[var(--cc-text)]">Select from Phone Contacts</strong> to choose specific contacts (single or
                  multiple), or upload a <code>.vcf</code> vCard file exported from your phone.
                </span>
              ) : (
                <span>
                  Direct phone contact picker is only supported on Android Chrome/Edge over HTTPS.
                  On this browser or iOS/Desktop, export contacts as a <code>.vcf</code> file from
                  your phone&apos;s Contacts app and upload it using{' '}
                  <strong className="text-[var(--cc-text)]">Import .vcf (vCard) File</strong>.
                </span>
              )}
            </div>

            {importItems.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--cc-text)]">
                    Preview Contacts ({importItems.length})
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setImportItems((prev) => prev.map((r) => ({...r, selected: true})))
                      }
                      className="text-[var(--cc-blue)] font-semibold hover:underline"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setImportItems((prev) => prev.map((r) => ({...r, selected: false})))
                      }
                      className="text-[var(--cc-text-muted)] font-semibold hover:underline"
                    >
                      Deselect All
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--cc-border-subtle)] border border-[var(--cc-border)] rounded-xl max-h-[340px] overflow-y-auto bg-[var(--cc-surface)]">
                  {importItems.map((item, idx) => (
                    <div key={item.id} className="p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 font-semibold text-[var(--cc-text)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              setImportItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        selected: e.target.checked,
                                        action:
                                          e.target.checked && r.action === 'skip'
                                            ? r.duplicateMatch
                                              ? 'update'
                                              : 'create'
                                            : r.action,
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                          <span>{item.fullName}</span>
                        </label>
                        <span className="font-mono tabular-nums text-[var(--cc-text-2)]">
                          {item.primaryPhone || 'No number'}
                          {item.altPhone ? ` · ${item.altPhone}` : ''}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={item.fullName}
                          onChange={(e) =>
                            setImportItems((prev) =>
                              prev.map((r, i) =>
                                i === idx ? {...r, fullName: e.target.value} : r,
                              ),
                            )
                          }
                          placeholder="Full name"
                          className="cc-input px-2.5 py-1.5 text-xs"
                        />
                        <select
                          value={item.primaryCategoryId}
                          onChange={(e) =>
                            setImportItems((prev) =>
                              prev.map((r, i) =>
                                i === idx ? {...r, primaryCategoryId: e.target.value} : r,
                              ),
                            )
                          }
                          className="cc-input px-2.5 py-1.5 text-xs"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={item.workingArea}
                          onChange={(e) =>
                            setImportItems((prev) =>
                              prev.map((r, i) =>
                                i === idx ? {...r, workingArea: e.target.value} : r,
                              ),
                            )
                          }
                          placeholder="Working area (optional)"
                          className="cc-input px-2.5 py-1.5 text-xs"
                        />
                      </div>

                      {item.duplicateMatch && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-2.5 py-1.5 text-[var(--cc-text)]">
                          <span>
                            Duplicate matches <strong>{item.duplicateMatch.worker.full_name}</strong>{' '}
                            (<span className="font-mono tabular-nums">{item.duplicateMatch.worker.primary_phone}</span>)
                          </span>
                          <select
                            value={item.action}
                            onChange={(e) =>
                              setImportItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        action: e.target.value as 'skip' | 'update' | 'create',
                                        selected: e.target.value !== 'skip',
                                      }
                                    : r,
                                ),
                              )
                            }
                            className="cc-input px-2 py-1 text-xs font-semibold"
                          >
                            <option value="skip">Skip Duplicate</option>
                            <option value="update">Update Existing Worker</option>
                            <option value="create">Import as Separate Contact</option>
                          </select>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(false)}
                    className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[42px] whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={importBusy}
                    onClick={handleConfirmImport}
                    className="cc-grad-amber rounded-lg px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 min-h-[42px] whitespace-nowrap"
                  >
                    {importBusy ? 'Importing...' : 'Confirm Import Selected'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MANAGE CATEGORIES MODAL */}
      {showCategoryModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCategoryModal(false)}
        >
          <div
            className="cc-card w-full max-w-lg max-h-[85dvh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-3">
              <h3 className="text-sm font-display font-bold text-[var(--cc-text)]">
                Worker Skill Categories ({categories.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                aria-label="Close categories modal"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCategory} className="flex flex-col min-[380px]:flex-row gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category name (e.g. Steel & Grill Worker)"
                className="cc-input flex-1 min-w-0 px-3 py-2 text-sm min-h-[42px]"
              />
              <button
                type="submit"
                disabled={categoryBusy || !newCategoryName.trim()}
                className="cc-grad-amber rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95 min-h-[42px] whitespace-nowrap"
              >
                Add Category
              </button>
            </form>

            <div className="divide-y divide-[var(--cc-border-subtle)]">
              {categories.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  {renamingCatId === c.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={renamingCatName}
                        onChange={(e) => setRenamingCatName(e.target.value)}
                        className="cc-input flex-1 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={categoryBusy}
                        onClick={() => handleRenameCategory(c.id)}
                        className="cc-grad-blue rounded-lg px-2.5 py-1.5 text-white font-semibold whitespace-nowrap"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingCatId(null)}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-[var(--cc-text-2)] whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="font-semibold text-[var(--cc-text)]">
                          {c.name}
                        </span>
                        <span className="ml-2 text-[var(--cc-text-muted)] tabular-nums">
                          ({activeWorkerCountsByCat[c.id] || 0} workers)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingCatId(c.id);
                          setRenamingCatName(c.name);
                        }}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap"
                      >
                        Rename
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* QUICK CHANGE CATEGORY MODAL */}
      {quickCatWorker && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setQuickCatWorker(null)}
        >
          <form
            onSubmit={handleSaveQuickCategory}
            onClick={(e) => e.stopPropagation()}
            className="cc-card w-full max-w-md p-5 space-y-3 shadow-2xl"
          >
            <h3 className="text-sm font-display font-bold text-[var(--cc-text)]">
              Change Category · {quickCatWorker.full_name}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Primary Category
              </label>
              <select
                value={quickCatPrimaryId}
                onChange={(e) => setQuickCatPrimaryId(e.target.value)}
                className="cc-input w-full px-3 py-2 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Additional Categories
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                {categories.map((c) => (
                  <label
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1 text-xs text-[var(--cc-text)] cursor-pointer hover:border-[var(--cc-blue)]"
                  >
                    <input
                      type="checkbox"
                      checked={c.id === quickCatPrimaryId || quickCatIds.includes(c.id)}
                      disabled={c.id === quickCatPrimaryId}
                      onChange={(e) =>
                        setQuickCatIds((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, c.id]))
                            : prev.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickCatWorker(null)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text-2)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingQuickCat}
                className="cc-grad-blue rounded-lg px-4 py-1.5 text-xs font-semibold text-white shadow-xs whitespace-nowrap min-h-[40px] disabled:opacity-60"
              >
                {savingQuickCat ? 'Updating...' : 'Update Category'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WORKER CONTACT PROFILE MODAL */}
      {profileId && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 md:p-4 overflow-y-auto"
          onClick={() => setProfileId(null)}
        >
          <div
            className="cc-card w-full max-w-4xl max-h-[92dvh] overflow-y-auto p-4 md:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {profileLoading || !profile ? (
              <div className="py-12 text-center text-sm text-[var(--cc-text-muted)]">
                Loading worker profile...
              </div>
            ) : (
              <>
                {/* Profile Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--cc-border-subtle)] pb-4">
                  <div className="flex items-start gap-3.5">
                    <div className="h-16 w-16 rounded-full cc-grad-blue text-white font-bold text-lg flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                      {profile.worker.photo_data_url ? (
                        <img
                          src={profile.worker.photo_data_url}
                          alt={profile.worker.full_name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        getInitials(profile.worker.full_name)
                      )}
                    </div>
                    <div>
                      <div className="text-xs text-[var(--cc-text-muted)]">
                        <span className="font-semibold text-[var(--cc-blue)]">
                          {profile.worker.primary_category_name}
                        </span>
                        {profile.worker.category_names.filter(
                          (n) => n !== profile.worker.primary_category_name,
                        ).length > 0 && (
                          <span>
                            {' '}
                            ·{' '}
                            {profile.worker.category_names
                              .filter((n) => n !== profile.worker.primary_category_name)
                              .join(', ')}
                          </span>
                        )}
                        <span> · </span>
                        <span
                          className={`font-semibold ${availabilityTone(
                            profile.worker.availability_status,
                          )}`}
                        >
                          {profile.worker.availability_status}
                        </span>
                      </div>
                      <h2 className="text-xl font-display font-bold text-[var(--cc-text)] mt-0.5">
                        {profile.worker.full_name}
                      </h2>
                      <div className="mt-1 text-xs font-mono tabular-nums text-[var(--cc-text-2)]">
                        {profile.worker.primary_phone}
                        {profile.worker.alt_phone ? ` · Alt: ${profile.worker.alt_phone}` : ''}
                        {profile.worker.whatsapp_number
                          ? ` · WhatsApp: ${profile.worker.whatsapp_number}`
                          : ''}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setProfileId(null)}
                    aria-label="Close worker profile"
                    className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Profile Action Bar */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCallTap(profile.worker)}
                    className="cc-grad-blue inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 min-h-[42px] whitespace-nowrap"
                  >
                    <PhoneCall className="w-4 h-4 shrink-0" />
                    Call
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveToPhone(profile.worker)}
                    className="cc-grad-amber inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 min-h-[42px] whitespace-nowrap"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    Save to Phone Contacts
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditWorkerForm(profile.worker)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[42px] whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 shrink-0" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCatWorker(profile.worker);
                      setQuickCatPrimaryId(
                        profile.worker.primary_category_id || categories[0]?.id || '',
                      );
                      setQuickCatIds(profile.worker.category_ids || []);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[42px] whitespace-nowrap"
                  >
                    <Tag className="w-3.5 h-3.5 shrink-0" />
                    Change Category
                  </button>
                  <button
                    type="button"
                    disabled={archivingId === profile.worker.id}
                    onClick={async () => {
                      if (archivingId) return;
                      const nextArchived = Number(profile.worker.archived) !== 1;
                      setArchivingId(profile.worker.id);
                      setErrMsg('');
                      try {
                        await api.archiveWorker(profile.worker.id, nextArchived);
                        setNoticeMsg(
                          nextArchived
                            ? `Archived "${profile.worker.full_name}".`
                            : `Restored "${profile.worker.full_name}" from archive.`,
                        );
                        onRefresh();
                        loadProfile(profile.worker.id, false);
                      } catch (err) {
                        setErrMsg(err instanceof Error ? err.message : 'Failed to update archive status.');
                      } finally {
                        setArchivingId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[42px] whitespace-nowrap disabled:opacity-60"
                  >
                    <Archive className="w-3.5 h-3.5 shrink-0" />
                    {Number(profile.worker.archived) === 1 ? 'Restore' : 'Archive'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(profile.worker)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-xs font-semibold text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/15 min-h-[42px] whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    Delete
                  </button>
                </div>

                {profile.worker.saved_to_phone_at && (
                  <div className="cc-card-2 px-3 py-2 text-xs text-[var(--cc-text-2)]">
                    Previously exported to Phone Contacts on{' '}
                    <span className="font-mono tabular-nums">{profile.worker.saved_to_phone_at.slice(0, 10)}</span>.
                    Exporting again creates a fresh `.vcf` contact review prompt (no auto-sync).
                  </div>
                )}

                {errMsg && (
                  <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-xs text-[var(--cc-danger)] flex items-center justify-between gap-2">
                    <span>{errMsg}</span>
                    <button type="button" onClick={() => setErrMsg('')} aria-label="Dismiss error">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {noticeMsg && (
                  <div className="rounded-xl border border-[var(--cc-success)]/40 bg-[var(--cc-success)]/10 px-3 py-2 text-xs text-[var(--cc-success)] flex items-center justify-between gap-2">
                    <span>{noticeMsg}</span>
                    <button type="button" onClick={() => setNoticeMsg('')} aria-label="Dismiss notice">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Profile Tabs */}
                <div className="flex flex-nowrap sm:flex-wrap gap-1 overflow-x-auto border-b border-[var(--cc-border)] text-xs">
                  {(
                    [
                      ['overview', 'Contact Details'],
                      ['assignments', `Work History (${profile.assignments.length})`],
                      ['visits', `Site Visits (${profile.site_visits.length})`],
                      ['agreements', `Agreements (${profile.agreements.length})`],
                      ['documents', `Documents (${profile.documents.length})`],
                      ['notes', `Notes & Calls (${profile.notes.length})`],
                    ] as const
                  ).map(([tId, lbl]) => (
                    <button
                      key={tId}
                      type="button"
                      onClick={() => setProfileTab(tId)}
                      className={`shrink-0 px-3 py-2.5 sm:py-2 font-semibold border-b-2 transition-colors whitespace-nowrap min-h-[42px] sm:min-h-0 ${
                        profileTab === tId
                          ? 'border-[var(--cc-blue)] text-[var(--cc-blue)]'
                          : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {/* OVERVIEW TAB */}
                {profileTab === 'overview' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="cc-card-2 p-3.5 space-y-1.5">
                      <div className="text-[var(--cc-text-muted)] font-semibold uppercase tracking-wide text-[10px]">
                        Work &amp; Rates
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Working Area:</span>{' '}
                        <strong className="text-[var(--cc-text)]">{profile.worker.working_area || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Experience:</span>{' '}
                        <strong className="text-[var(--cc-text)] tabular-nums">
                          {profile.worker.years_experience !== null
                            ? `${profile.worker.years_experience} years`
                            : '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Specialization:</span>{' '}
                        <strong className="text-[var(--cc-text)]">{profile.worker.specialization || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Skills:</span>{' '}
                        <strong className="text-[var(--cc-text)]">
                          {profile.worker.skills.length > 0
                            ? profile.worker.skills.join(', ')
                            : '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Daily Labour Rate:</span>{' '}
                        <strong className="text-[var(--cc-text)] tabular-nums">{profile.worker.daily_rate || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Contract Rate:</span>{' '}
                        <strong className="text-[var(--cc-text)] tabular-nums">{profile.worker.contract_rate || '—'}</strong>
                      </div>
                    </div>

                    <div className="cc-card-2 p-3.5 space-y-1.5">
                      <div className="text-[var(--cc-text-muted)] font-semibold uppercase tracking-wide text-[10px]">
                        Personal &amp; Emergency
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Address:</span>{' '}
                        <strong className="text-[var(--cc-text)]">{profile.worker.address || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Emergency Contact:</span>{' '}
                        <strong className="text-[var(--cc-text)]">{profile.worker.emergency_contact || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Linked Customer:</span>{' '}
                        <strong className="text-[var(--cc-text)]">{profile.worker.linked_customer_name || 'None'}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Last Contacted:</span>{' '}
                        <strong className="font-mono tabular-nums text-[var(--cc-text)]">
                          {profile.worker.last_contacted_at
                            ? profile.worker.last_contacted_at.slice(0, 16).replace('T', ' ')
                            : 'Not logged yet'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Source:</span>{' '}
                        <strong className="text-[var(--cc-text)]">{profile.worker.import_source}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--cc-text-muted)]">Personal Notes:</span>{' '}
                        <p className="mt-1 text-[var(--cc-text-2)] whitespace-pre-wrap">
                          {profile.worker.personal_notes || 'No personal notes.'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* WORK ASSIGNMENTS / HISTORY TAB */}
                {profileTab === 'assignments' && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-[var(--cc-text)]">
                        Project Assignments, Attendance &amp; Payments
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAssignmentDraft({
                            role_title: profile.worker.primary_category_name,
                            work_status: 'Assigned',
                            start_date: getDhakaDateStr(),
                            daily_rate_agreed: profile.worker.daily_rate || '',
                            attendance_days: 0,
                            total_paid: '',
                            payment_status: 'Pending',
                            notes: '',
                          })
                        }
                        className="cc-grad-blue inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold text-white whitespace-nowrap shadow-xs"
                      >
                        <Briefcase className="w-3.5 h-3.5 shrink-0" />
                        Assign to Project
                      </button>
                    </div>

                    {assignmentDraft && (
                      <form
                        onSubmit={handleSaveAssignment}
                        className="cc-card-2 p-3.5 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Project (Optional)
                            </label>
                            <select
                              value={assignmentDraft.project_id || ''}
                              onChange={(e) =>
                                setAssignmentDraft({
                                  ...assignmentDraft,
                                  project_id: e.target.value || null,
                                })
                              }
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            >
                              <option value="">Select Project (Optional)</option>
                              {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Linked Site Visit
                            </label>
                            <select
                              value={assignmentDraft.site_visit_id || ''}
                              onChange={(e) =>
                                setAssignmentDraft({
                                  ...assignmentDraft,
                                  site_visit_id: e.target.value || null,
                                })
                              }
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            >
                              <option value="">Link Site Visit (Optional)</option>
                              {siteVisits.map((sv) => (
                                <option key={sv.id} value={sv.id}>
                                  {sv.ref_number} · {sv.visit_date}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Linked Agreement
                            </label>
                            <select
                              value={assignmentDraft.agreement_id || ''}
                              onChange={(e) =>
                                setAssignmentDraft({
                                  ...assignmentDraft,
                                  agreement_id: e.target.value || null,
                                })
                              }
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            >
                              <option value="">Link Agreement (Optional)</option>
                              {agreements.map((ag) => (
                                <option key={ag.id} value={ag.id}>
                                  {ag.ref_number} · {ag.painter_name || ag.client_name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Role / Work Scope
                            </label>
                            <input
                              type="text"
                              value={assignmentDraft.role_title || ''}
                              onChange={(e) =>
                                setAssignmentDraft({...assignmentDraft, role_title: e.target.value})
                              }
                              placeholder="Role / Work Scope"
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Work Status
                            </label>
                            <select
                              value={assignmentDraft.work_status || 'Assigned'}
                              onChange={(e) =>
                                setAssignmentDraft({...assignmentDraft, work_status: e.target.value})
                              }
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            >
                              <option value="Assigned">Assigned</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Completed">Completed</option>
                              <option value="Cancelled">Cancelled</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Start Date
                            </label>
                            <input
                              type="date"
                              value={assignmentDraft.start_date || ''}
                              onChange={(e) =>
                                setAssignmentDraft({...assignmentDraft, start_date: e.target.value})
                              }
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Agreed Rate
                            </label>
                            <input
                              type="text"
                              value={assignmentDraft.daily_rate_agreed || ''}
                              onChange={(e) =>
                                setAssignmentDraft({
                                  ...assignmentDraft,
                                  daily_rate_agreed: e.target.value,
                                })
                              }
                              placeholder="e.g. 950 BDT"
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Attendance Days
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.5"
                              value={assignmentDraft.attendance_days ?? 0}
                              onChange={(e) =>
                                setAssignmentDraft({
                                  ...assignmentDraft,
                                  attendance_days: Number(e.target.value),
                                })
                              }
                              placeholder="0"
                              className="cc-input w-full px-2.5 py-1.5 text-xs tabular-nums min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Total Paid
                            </label>
                            <input
                              type="text"
                              value={assignmentDraft.total_paid || ''}
                              onChange={(e) =>
                                setAssignmentDraft({...assignmentDraft, total_paid: e.target.value})
                              }
                              placeholder="e.g. 4,500 BDT"
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Payment Status
                            </label>
                            <select
                              value={assignmentDraft.payment_status || 'Pending'}
                              onChange={(e) =>
                                setAssignmentDraft({
                                  ...assignmentDraft,
                                  payment_status: e.target.value,
                                })
                              }
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            >
                              <option value="Pending">Payment: Pending</option>
                              <option value="Partial">Payment: Partial</option>
                              <option value="Paid">Payment: Paid</option>
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                              Assignment Notes
                            </label>
                            <input
                              type="text"
                              value={assignmentDraft.notes || ''}
                              onChange={(e) =>
                                setAssignmentDraft({...assignmentDraft, notes: e.target.value})
                              }
                              placeholder="Notes"
                              className="cc-input w-full px-2.5 py-1.5 text-xs min-h-[40px]"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setAssignmentDraft(null)}
                            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text-2)] whitespace-nowrap min-h-[40px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingAssignment}
                            className="cc-grad-amber rounded-lg px-4 py-1.5 font-semibold text-white whitespace-nowrap shadow-xs min-h-[40px] disabled:opacity-60"
                          >
                            {savingAssignment ? 'Saving...' : 'Save Assignment'}
                          </button>
                        </div>
                      </form>
                    )}

                    {profile.assignments.length === 0 ? (
                      <p className="text-[var(--cc-text-muted)] py-2">No project assignments recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-[var(--cc-border-subtle)]">
                        {profile.assignments.map((a) => (
                          <div
                            key={a.id}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-semibold text-[var(--cc-text)]">
                                {a.project_name || a.role_title || 'Work Assignment'} ·{' '}
                                {a.work_status}
                              </div>
                              <div className="text-[var(--cc-text-muted)] tabular-nums">
                                {[
                                  a.start_date ? `Start: ${a.start_date}` : '',
                                  `Days: ${a.attendance_days}`,
                                  a.daily_rate_agreed ? `Rate: ${a.daily_rate_agreed}` : '',
                                  a.total_paid ? `Paid: ${a.total_paid}` : '',
                                  `Payment: ${a.payment_status}`,
                                  a.site_visit_ref ? `Visit: ${a.site_visit_ref}` : '',
                                  a.agreement_ref ? `Agr: ${a.agreement_ref}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setAssignmentDraft(a)}
                                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap min-h-[38px]"
                              >
                                Edit
                              </button>
                              {confirmRemoveAssignmentId === a.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={removingAssignmentId === a.id}
                                    onClick={() => handleRemoveAssignment(profile.worker.id, a.id)}
                                    className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 text-white font-semibold whitespace-nowrap min-h-[38px] disabled:opacity-60"
                                  >
                                    {removingAssignmentId === a.id ? 'Removing...' : 'Confirm Remove'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveAssignmentId(null)}
                                    className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1.5 text-[var(--cc-text-2)] whitespace-nowrap min-h-[38px]"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveAssignmentId(a.id)}
                                  className="rounded-lg border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-1.5 text-[var(--cc-danger)] font-semibold hover:bg-[var(--cc-danger)]/15 whitespace-nowrap min-h-[38px]"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* SITE VISITS TAB */}
                {profileTab === 'visits' && (
                  <div className="space-y-2 text-xs">
                    {profile.site_visits.length === 0 ? (
                      <p className="text-[var(--cc-text-muted)]">No site visits assigned to this worker yet.</p>
                    ) : (
                      profile.site_visits.map((sv) => (
                        <div
                          key={sv.id}
                          className="cc-card-2 p-3"
                        >
                          <div className="font-semibold text-[var(--cc-text)]">
                            {sv.ref_number} · {sv.visit_date} · {sv.status}
                          </div>
                          <div className="text-[var(--cc-text-muted)]">
                            {sv.customer_name || ''} {sv.site_address ? `· ${sv.site_address}` : ''}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* AGREEMENTS TAB */}
                {profileTab === 'agreements' && (
                  <div className="space-y-2 text-xs">
                    {profile.agreements.length === 0 ? (
                      <p className="text-[var(--cc-text-muted)]">No agreements linked to this worker yet.</p>
                    ) : (
                      profile.agreements.map((ag) => (
                        <div
                          key={ag.id}
                          className="cc-card-2 p-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--cc-text)]">
                              {ag.ref_number} · {ag.project_name || ag.work_type || 'Agreement'}
                            </div>
                            <div className="text-[var(--cc-text-muted)]">
                              {ag.agreement_date} · {ag.status}
                            </div>
                          </div>
                          {onEditAgreement && (
                            <button
                              type="button"
                              onClick={() => {
                                setProfileId(null);
                                onEditAgreement(ag.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap min-h-[38px] sm:min-h-0"
                            >
                              <FileSignature className="w-3.5 h-3.5 shrink-0" />
                              Open Agreement
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* DOCUMENTS TAB */}
                {profileTab === 'documents' && (
                  <div className="space-y-3 text-xs">
                    <div className="cc-card-2 flex flex-wrap items-center gap-2 p-3">
                      <input
                        type="text"
                        value={docTitleDraft}
                        onChange={(e) => setDocTitleDraft(e.target.value)}
                        placeholder="Document title (e.g. NID Front, Agreement Photo)"
                        className="cc-input w-full sm:w-auto sm:flex-1 sm:min-w-[180px] px-2.5 py-1.5 text-xs min-h-[40px] sm:min-h-0"
                      />
                      <select
                        value={docCatDraft}
                        onChange={(e) => setDocCatDraft(e.target.value)}
                        className="cc-input w-full sm:w-auto px-2.5 py-1.5 text-xs min-h-[40px] sm:min-h-0"
                      >
                        <option value="ID / KYC">ID / KYC</option>
                        <option value="Signed Agreement">Signed Agreement</option>
                        <option value="Site Visit Photo">Site Visit Photo</option>
                        <option value="General">General</option>
                      </select>
                      <label className="cc-grad-blue inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold text-white cursor-pointer whitespace-nowrap shadow-xs w-full sm:w-auto min-h-[40px] sm:min-h-0">
                        <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                        <span>{uploadingDoc ? 'Uploading...' : 'Attach File'}</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.json,image/*,application/pdf"
                          disabled={uploadingDoc}
                          onChange={handleUploadWorkerDoc}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {profile.documents.length === 0 ? (
                      <p className="text-[var(--cc-text-muted)]">No documents attached to this worker yet.</p>
                    ) : (
                      <div className="divide-y divide-[var(--cc-border-subtle)]">
                        {profile.documents.map((doc) => (
                          <div key={doc.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-[var(--cc-text)] truncate">
                                {doc.title}
                              </div>
                              <div className="text-[var(--cc-text-muted)] tabular-nums truncate">
                                {doc.category} · {doc.file_name} · {doc.created_at.slice(0, 10)}
                              </div>
                            </div>
                            <AuthDownloadButton
                              docId={doc.id}
                              fileName={doc.file_name}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] shrink-0 whitespace-nowrap min-h-[38px] sm:min-h-0"
                            >
                              <Download className="w-3.5 h-3.5 shrink-0" />
                              Download
                            </AuthDownloadButton>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* NOTES & CALL LOG TAB */}
                {profileTab === 'notes' && (
                  <div className="space-y-3 text-xs">
                    <form onSubmit={handleAddProfileNote} className="flex flex-wrap gap-2">
                      <select
                        value={noteType}
                        onChange={(e) => setNoteType(e.target.value)}
                        className="cc-input w-full sm:w-auto px-2.5 py-2 text-xs min-h-[40px] sm:min-h-0"
                      >
                        <option value="General">General</option>
                        <option value="Site Feedback">Site Feedback</option>
                        <option value="Payment">Payment</option>
                        <option value="Call Log">Call Log</option>
                      </select>
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Add note, payment remark, or site feedback..."
                        className="cc-input w-full sm:w-auto sm:flex-1 sm:min-w-[200px] px-3 py-2 text-xs min-h-[40px] sm:min-h-0"
                      />
                      <button
                        type="submit"
                        disabled={!noteDraft.trim() || savingNote}
                        className="cc-grad-blue rounded-lg px-4 py-2 font-semibold text-white whitespace-nowrap shadow-xs disabled:opacity-50 w-full sm:w-auto min-h-[40px] sm:min-h-0"
                      >
                        {savingNote ? 'Adding...' : 'Add Note'}
                      </button>
                    </form>

                    {profile.notes.length === 0 ? (
                      <p className="text-[var(--cc-text-muted)]">No notes or call logs recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-[var(--cc-border-subtle)]">
                        {profile.notes.map((n) => (
                          <div key={n.id} className="py-2 flex items-start justify-between gap-2">
                            <div>
                              <span className="font-semibold text-[var(--cc-blue)]">
                                {n.note_type}:
                              </span>{' '}
                              <span className="text-[var(--cc-text-2)]">
                                {n.note_text}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-[var(--cc-text-muted)] shrink-0">
                              {n.created_at.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* DELETE WORKER CONFIRMATION MODAL */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="cc-card w-full max-w-md p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-display font-bold text-[var(--cc-danger)]">
              Delete Worker Contact?
            </h3>
            <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">
              Permanently delete <strong className="text-[var(--cc-text)]">{confirmDelete.full_name}</strong> from the COLOUR CAT
              Worker Contact Book? This will NOT delete or modify any contact stored on your
              phone. Existing agreements and site visits remain preserved.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text-2)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingWorker}
                onClick={handleConfirmDeleteWorker}
                className="rounded-lg bg-[var(--cc-danger)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap min-h-[40px] disabled:opacity-60"
              >
                {deletingWorker ? 'Deleting...' : 'Delete from App'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
