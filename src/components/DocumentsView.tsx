import React, {useMemo, useRef, useState} from 'react';
import {
  Archive,
  BookOpen,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderOpen,
  Plus,
  Search,
  ShieldAlert,
  Stethoscope,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  isAllowedUpload,
  MAX_UPLOAD_BYTES,
  resolveUploadMimeType,
} from '../../shared/businessCore';
import {api} from '../lib/api';
import {
  filterRecordsByCustomer,
  hasSnapshotChanged,
  reconcileLinkedChildId,
} from '../lib/formValidation';
import {useBeforeUnloadGuard} from '../lib/useUnsavedGuard';
import {AuthDownloadButton, AuthIframe, AuthImage} from './AuthDocumentMedia';
import type {
  AgreementSummary,
  CentralDocumentRecord,
  CustomerRecord,
  ProjectRecord,
  QuotationSummary,
  SiteVisitRecord,
  WorkerRecord,
} from '../types';

interface Props {
  documents: CentralDocumentRecord[];
  customers: CustomerRecord[];
  projects: ProjectRecord[];
  siteVisits: SiteVisitRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  workers?: WorkerRecord[];
  onRefresh: () => void;
  onOpenKnowledgeLibrary?: () => void;
  onOpenAiDoctor?: () => void;
}

const DOC_CATEGORIES = [
  'Site Visit Photo',
  'Measurement Sheet',
  'Signed Quotation',
  'Signed Agreement',
  'ID / KYC',
  'Reference Image',
  'General',
];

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

function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DocumentsView: React.FC<Props> = ({
  documents,
  customers,
  projects,
  siteVisits,
  quotations,
  agreements,
  workers = [],
  onRefresh,
  onOpenKnowledgeLibrary,
  onOpenAiDoctor,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [customerFilter, setCustomerFilter] = useState('All');
  const [showArchived, setShowArchived] = useState(false);

  const [showUpload, setShowUpload] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('General');
  const [uploadCustomerId, setUploadCustomerId] = useState('');
  const [uploadProjectId, setUploadProjectId] = useState('');
  const [uploadVisitId, setUploadVisitId] = useState('');
  const [uploadQuotationId, setUploadQuotationId] = useState('');
  const [uploadAgreementId, setUploadAgreementId] = useState('');
  const [uploadWorkerId, setUploadWorkerId] = useState('');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirmDiscardUpload, setConfirmDiscardUpload] = useState(false);
  const [uploadFormErr, setUploadFormErr] = useState('');
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [editingDoc, setEditingDoc] = useState<CentralDocumentRecord | null>(null);
  const [editingBaseline, setEditingBaseline] = useState<CentralDocumentRecord | null>(null);
  const [confirmDiscardEdit, setConfirmDiscardEdit] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<CentralDocumentRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CentralDocumentRecord | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const isUploadDirty = Boolean(
    showUpload && (uploadFile || uploadTitle.trim() || uploadCaption.trim()),
  );
  const isEditDirty = Boolean(
    editingDoc && editingBaseline && hasSnapshotChanged(editingBaseline, editingDoc),
  );
  useBeforeUnloadGuard(isUploadDirty || isEditDirty);

  function resetUploadForm() {
    setConfirmDiscardUpload(false);
    setShowUpload(false);
    setUploadTitle('');
    setUploadCaption('');
    setUploadCustomerId('');
    setUploadProjectId('');
    setUploadVisitId('');
    setUploadQuotationId('');
    setUploadAgreementId('');
    setUploadWorkerId('');
    setUploadFile(null);
    setUploadFormErr('');
    if (uploadInputRef.current) uploadInputRef.current.value = '';
  }

  function requestCloseUpload() {
    if (isUploadDirty && !confirmDiscardUpload) {
      setConfirmDiscardUpload(true);
      return;
    }
    resetUploadForm();
  }

  function openEditModal(doc: CentralDocumentRecord) {
    setConfirmDiscardEdit(false);
    setErrMsg('');
    setEditingDoc(doc);
    setEditingBaseline(doc);
  }

  function requestCloseEditModal() {
    if (isEditDirty && !confirmDiscardEdit) {
      setConfirmDiscardEdit(true);
      return;
    }
    setConfirmDiscardEdit(false);
    setEditingDoc(null);
    setEditingBaseline(null);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (!showArchived && Number(d.archived) === 1) return false;
      if (showArchived && Number(d.archived) !== 1) return false;
      if (categoryFilter !== 'All' && d.category !== categoryFilter) return false;
      if (customerFilter !== 'All' && (d.customer_id || '') !== customerFilter) return false;
      if (q) {
        const hay = [
          d.title,
          d.file_name,
          d.category,
          d.caption,
          d.customer_name,
          d.project_name,
          d.worker_name,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, search, categoryFilter, customerFilter, showArchived]);

  function handleSelectUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    setUploadFormErr('');
    setErrMsg('');
    if (!file) {
      setUploadFile(null);
      return;
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      const msg = `File "${file.name}" (${formatBytes(file.size)}) must be between 1 byte and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`;
      setUploadFile(null);
      setUploadFormErr(msg);
      setErrMsg(msg);
      return;
    }
    const resolvedMime = resolveUploadMimeType(file.name, file.type);
    if (!isAllowedUpload(file.name, resolvedMime)) {
      const msg = `Unsupported file "${file.name}". Allowed: PNG, JPG, WEBP, GIF, PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, JSON.`;
      setUploadFile(null);
      setUploadFormErr(msg);
      setErrMsg(msg);
      return;
    }
    setUploadFile(file);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (uploading) return;
    if (!uploadFile) {
      const msg = 'Please select a valid file to upload.';
      setUploadFormErr(msg);
      setErrMsg(msg);
      return;
    }
    if (uploadFile.size <= 0 || uploadFile.size > MAX_UPLOAD_BYTES) {
      const msg = `File size must be between 1 byte and ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`;
      setUploadFormErr(msg);
      setErrMsg(msg);
      return;
    }
    const resolvedMime = resolveUploadMimeType(uploadFile.name, uploadFile.type);
    if (!isAllowedUpload(uploadFile.name, resolvedMime)) {
      const msg = 'Unsupported or restricted file type. Allowed: Images, PDF, Word, Excel, CSV, Text, JSON.';
      setUploadFormErr(msg);
      setErrMsg(msg);
      return;
    }
    setUploading(true);
    setUploadFormErr('');
    setErrMsg('');
    setOkMsg('');
    try {
      const uploadedName = uploadFile.name;
      const content_base64 = await fileToBase64(uploadFile);
      await api.uploadDocument({
        customer_id: uploadCustomerId || null,
        project_id: uploadProjectId || null,
        site_visit_id: uploadVisitId || null,
        quotation_id: uploadQuotationId || null,
        agreement_id: uploadAgreementId || null,
        worker_id: uploadWorkerId || null,
        category: uploadCategory,
        title: uploadTitle.trim() || uploadedName,
        file_name: uploadedName,
        mime_type: resolvedMime,
        content_base64,
        caption: uploadCaption.trim(),
      });
      resetUploadForm();
      setOkMsg(`Uploaded "${uploadedName}" to Central Documents.`);
      onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setUploadFormErr(msg);
      setErrMsg(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDoc || savingEdit) return;
    if (!editingDoc.title?.trim()) {
      setErrMsg('Document title is required.');
      return;
    }
    setSavingEdit(true);
    setErrMsg('');
    setOkMsg('');
    setConfirmDiscardEdit(false);
    try {
      const cleanedTitle = editingDoc.title.trim();
      await api.updateDocument(editingDoc.id, {
        title: cleanedTitle,
        category: editingDoc.category,
        customer_id: editingDoc.customer_id || null,
        project_id: editingDoc.project_id || null,
        worker_id: editingDoc.worker_id || null,
        caption: editingDoc.caption,
        notes: editingDoc.notes,
      });
      setEditingDoc(null);
      setEditingBaseline(null);
      setOkMsg(`Updated document "${cleanedTitle}".`);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update document.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    setErrMsg('');
    setOkMsg('');
    try {
      const deletedTitle = confirmDelete.title;
      await api.deleteDocument(confirmDelete.id);
      setConfirmDelete(null);
      setOkMsg(`Deleted document "${deletedTitle}".`);
      onRefresh();
    } catch (err) {
      setConfirmDelete(null);
      setErrMsg(err instanceof Error ? err.message : 'Delete blocked or failed.');
    } finally {
      setDeleting(false);
    }
  }

  const scopedUploadProjects = useMemo(
    () => filterRecordsByCustomer(projects, uploadCustomerId),
    [projects, uploadCustomerId],
  );
  const scopedUploadVisits = useMemo(
    () => filterRecordsByCustomer(siteVisits, uploadCustomerId),
    [siteVisits, uploadCustomerId],
  );
  const scopedUploadQuotations = useMemo(
    () => filterRecordsByCustomer(quotations, uploadCustomerId),
    [quotations, uploadCustomerId],
  );
  const scopedUploadAgreements = useMemo(
    () => filterRecordsByCustomer(agreements, uploadCustomerId),
    [agreements, uploadCustomerId],
  );
  const scopedEditProjects = useMemo(
    () => filterRecordsByCustomer(projects, editingDoc?.customer_id),
    [projects, editingDoc?.customer_id],
  );

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)]">
            Central Document Management
          </h1>
          <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
            Unified storage for site visit photos, KYC files, measurement sheets, signed PDFs, and project attachments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenKnowledgeLibrary && (
            <button
              type="button"
              onClick={onOpenKnowledgeLibrary}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-emerald)] min-h-[42px]"
            >
              <BookOpen className="w-4 h-4 text-[#008C72] dark:text-[#27C98A]" />
              <span>Knowledge Library</span>
            </button>
          )}
          {onOpenAiDoctor && (
            <button
              type="button"
              onClick={onOpenAiDoctor}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-cyan)] min-h-[42px]"
            >
              <Stethoscope className="w-4 h-4 text-[#008FAE] dark:text-[#00CFFF]" />
              <span>AI Doctor</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowUpload((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-4 py-2 text-sm font-semibold text-white shadow-md hover:opacity-95 whitespace-nowrap shrink-0 min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            Upload Document
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}
      {okMsg && (
        <div className="mb-4 rounded-xl border border-[var(--cc-success)]/40 bg-[var(--cc-success)]/10 px-4 py-3 text-sm text-[var(--cc-success)]">
          {okMsg}
        </div>
      )}

      {/* Upload Form */}
      {showUpload && (
        <form onSubmit={handleUpload} className="mb-5 cc-card p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-2.5">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Upload New File (Max 12 MB · PNG, JPG, PDF, DOCX, XLSX, TXT, JSON)
            </h2>
            <button
              type="button"
              aria-label="Close upload form"
              onClick={requestCloseUpload}
              className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {confirmDiscardUpload && (
            <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
                Discard pending file upload details?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscardUpload(false)}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={resetUploadForm}
                  className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Document Title
              </label>
              <input
                type="text"
                placeholder="Defaults to selected file name"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Category
              </label>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                {DOC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Customer (Optional)
              </label>
              <select
                value={uploadCustomerId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setUploadCustomerId(cid);
                  setUploadProjectId(reconcileLinkedChildId(uploadProjectId, projects, cid) || '');
                  setUploadVisitId(reconcileLinkedChildId(uploadVisitId, siteVisits, cid) || '');
                  setUploadQuotationId(reconcileLinkedChildId(uploadQuotationId, quotations, cid) || '');
                  setUploadAgreementId(reconcileLinkedChildId(uploadAgreementId, agreements, cid) || '');
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No customer linked --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Project (Optional)
              </label>
              <select
                value={uploadProjectId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setUploadProjectId(pid);
                  if (!uploadCustomerId && pid) {
                    const proj = projects.find((p) => p.id === pid);
                    if (proj?.customer_id) setUploadCustomerId(proj.customer_id);
                  }
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No project linked --</option>
                {scopedUploadProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Site Visit (Optional)
              </label>
              <select
                value={uploadVisitId}
                onChange={(e) => {
                  const svid = e.target.value;
                  setUploadVisitId(svid);
                  if (!uploadCustomerId && svid) {
                    const sv = siteVisits.find((v) => v.id === svid);
                    if (sv?.customer_id) setUploadCustomerId(sv.customer_id);
                  }
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No site visit linked --</option>
                {scopedUploadVisits.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.ref_number} · {v.visit_date}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Quotation (Optional)
              </label>
              <select
                value={uploadQuotationId}
                onChange={(e) => {
                  const qid = e.target.value;
                  setUploadQuotationId(qid);
                  if (!uploadCustomerId && qid) {
                    const qtn = quotations.find((q) => q.id === qid);
                    if (qtn?.customer_id) setUploadCustomerId(qtn.customer_id);
                  }
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No quotation linked --</option>
                {scopedUploadQuotations.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.quotation_no} · {q.client_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Agreement (Optional)
              </label>
              <select
                value={uploadAgreementId}
                onChange={(e) => {
                  const aid = e.target.value;
                  setUploadAgreementId(aid);
                  if (!uploadCustomerId && aid) {
                    const agr = agreements.find((a) => a.id === aid);
                    if (agr?.customer_id) setUploadCustomerId(agr.customer_id);
                  }
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No agreement linked --</option>
                {scopedUploadAgreements.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.ref_number} · {a.client_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Worker / Engineer (Optional)
              </label>
              <select
                value={uploadWorkerId}
                onChange={(e) => setUploadWorkerId(e.target.value)}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No worker linked --</option>
                {workers
                  .filter((w) => Number(w.archived) !== 1)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.primary_category_name})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Caption / Note
              </label>
              <input
                type="text"
                placeholder="Optional description or location"
                value={uploadCaption}
                onChange={(e) => setUploadCaption(e.target.value)}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Attachment File <span className="text-[#D83B50]">*</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-medium text-[var(--cc-text)] cursor-pointer hover:border-[var(--cc-purple)] min-h-[44px]">
                <Upload className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
                <span className="truncate flex-1">
                  {uploadFile
                    ? `${uploadFile.name} (${formatBytes(uploadFile.size)})`
                    : 'Choose File (PDF, Image, Word, Excel)...'}
                </span>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.json,image/*,application/pdf"
                  onChange={handleSelectUploadFile}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
          {uploadFormErr && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-xs text-[var(--cc-danger)]">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{uploadFormErr}</span>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={uploading}
              onClick={requestCloseUpload}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[42px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-xl cc-grad-purple px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 min-h-[42px]"
            >
              {uploading ? 'Uploading...' : 'Save File'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="mb-4 cc-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search documents by title, filename, customer, or caption..."
            className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[42px]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="cc-input w-full sm:w-auto px-3 py-2 text-sm min-h-[42px]"
        >
          <option value="All">Category: All</option>
          {DOC_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={customerFilter}
          onChange={(e) => setCustomerFilter(e.target.value)}
          className="cc-input w-full sm:w-auto px-3 py-2 text-sm min-h-[42px]"
        >
          <option value="All">Customer: All</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--cc-text-2)] cursor-pointer min-h-[36px] sm:min-h-0">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          <span>Archived</span>
        </label>
      </div>

      {/* Document Grid / List */}
      {filtered.length === 0 ? (
        <div className="cc-card p-10 text-center text-sm text-[var(--cc-text-muted)]">
          No documents found matching your filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((doc) => {
            const isImg = doc.mime_type.startsWith('image/');
            const isPdf = doc.mime_type === 'application/pdf' || doc.file_name.toLowerCase().endsWith('.pdf');
            return (
              <div
                key={doc.id}
                className="cc-card p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="h-12 w-12 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] flex items-center justify-center overflow-hidden shrink-0">
                    {isImg ? (
                      <AuthImage
                        docId={doc.id}
                        alt={doc.title}
                        className="h-full w-full object-cover"
                      />
                    ) : isPdf ? (
                      <FileText className="w-5 h-5 text-[var(--cc-magenta)]" />
                    ) : (
                      <FolderOpen className="w-5 h-5 text-[var(--cc-purple)]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[var(--cc-text-muted)] tabular-nums">
                      <span className="font-semibold text-[var(--cc-purple)]">{doc.category}</span>
                      <span className="mx-1.5">·</span>
                      <span>{formatBytes(doc.file_size)}</span>
                      <span className="mx-1.5">·</span>
                      <span>{doc.created_at.slice(0, 10)}</span>
                      {doc.is_protected === 1 && (
                        <>
                          <span className="mx-1.5">·</span>
                          <span className="text-[var(--cc-warning)] font-semibold">Protected</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-bold text-[var(--cc-text)] truncate">
                      {doc.title}
                    </div>
                    <div className="text-xs text-[var(--cc-text-2)] truncate">
                      {[
                        doc.file_name,
                        doc.customer_name,
                        doc.project_name,
                        doc.worker_name ? `Worker: ${doc.worker_name}` : '',
                        doc.caption,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(isImg || isPdf) && (
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-purple)] min-h-[40px] sm:min-h-[36px]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview
                    </button>
                  )}
                  <AuthDownloadButton
                    docId={doc.id}
                    fileName={doc.file_name}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[40px] sm:min-h-[36px]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </AuthDownloadButton>
                  <button
                    type="button"
                    onClick={() => openEditModal(doc)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Rename / Move
                  </button>
                  <button
                    type="button"
                    disabled={archivingId === doc.id}
                    aria-label={Number(doc.archived) === 1 ? `Restore ${doc.title}` : `Archive ${doc.title}`}
                    onClick={async () => {
                      if (archivingId) return;
                      setArchivingId(doc.id);
                      setErrMsg('');
                      setOkMsg('');
                      try {
                        const willArchive = Number(doc.archived) !== 1;
                        await api.updateDocument(doc.id, {archived: willArchive});
                        setOkMsg(
                          willArchive
                            ? `Archived "${doc.title}".`
                            : `Restored "${doc.title}".`,
                        );
                        onRefresh();
                      } catch (err) {
                        setErrMsg(
                          err instanceof Error ? err.message : 'Failed to update archive status.',
                        );
                      } finally {
                        setArchivingId(null);
                      }
                    }}
                    title={Number(doc.archived) === 1 ? 'Restore' : 'Archive'}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2.5 text-[var(--cc-text-2)] min-h-[40px] min-w-[40px] inline-flex items-center justify-center disabled:opacity-50"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${doc.title}`}
                    onClick={() => setConfirmDelete(doc)}
                    className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 p-2.5 text-[var(--cc-danger)] min-h-[40px] min-w-[40px] inline-flex items-center justify-center"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Rename / Move Modal */}
      {editingDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={requestCloseEditModal}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cc-card p-5 space-y-3 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-2.5">
              <h3 className="text-sm font-bold text-[var(--cc-text)]">
                Rename / Reassign Document
              </h3>
              <button
                type="button"
                aria-label="Close document edit modal"
                onClick={requestCloseEditModal}
                className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmDiscardEdit && (
              <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
                  Discard unsaved document changes?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDiscardEdit(false)}
                    className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1 font-semibold text-[var(--cc-text)] min-h-[34px]"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDiscardEdit(false);
                      setEditingDoc(null);
                      setEditingBaseline(null);
                    }}
                    className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-2.5 py-1 font-semibold text-white min-h-[34px]"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Document Title <span className="text-[#D83B50]">*</span>
              </label>
              <input
                type="text"
                required
                value={editingDoc.title}
                onChange={(e) => setEditingDoc({...editingDoc, title: e.target.value})}
                placeholder="Document title"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Category
              </label>
              <select
                value={editingDoc.category}
                onChange={(e) => setEditingDoc({...editingDoc, category: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              >
                {DOC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Customer
              </label>
              <select
                value={editingDoc.customer_id || ''}
                onChange={(e) => {
                  const cid = e.target.value || null;
                  setEditingDoc({
                    ...editingDoc,
                    customer_id: cid,
                    project_id: reconcileLinkedChildId(editingDoc.project_id, projects, cid),
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              >
                <option value="">-- No customer --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Project
              </label>
              <select
                value={editingDoc.project_id || ''}
                onChange={(e) => {
                  const pid = e.target.value || null;
                  const proj = projects.find((p) => p.id === pid);
                  setEditingDoc({
                    ...editingDoc,
                    project_id: pid,
                    customer_id: editingDoc.customer_id || proj?.customer_id || null,
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              >
                <option value="">-- No project --</option>
                {scopedEditProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Worker / Engineer
              </label>
              <select
                value={editingDoc.worker_id || ''}
                onChange={(e) =>
                  setEditingDoc({...editingDoc, worker_id: e.target.value || null})
                }
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              >
                <option value="">-- No worker linked --</option>
                {workers
                  .filter((w) => Number(w.archived) !== 1)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.primary_category_name})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Caption / Notes
              </label>
              <input
                type="text"
                value={editingDoc.caption || ''}
                onChange={(e) => setEditingDoc({...editingDoc, caption: e.target.value})}
                placeholder="Caption / Notes"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={requestCloseEditModal}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-xl cc-grad-purple px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 min-h-[40px]"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md cc-card p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-bold text-[var(--cc-text)]">
              Delete Document File?
            </h3>
            <p className="text-xs text-[var(--cc-text-2)]">
              Delete <strong>{confirmDelete.title}</strong> ({confirmDelete.file_name})? Protected
              or Final/Approved quotation/agreement files cannot be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-[var(--cc-danger)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 min-h-[40px]"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90dvh] flex flex-col cc-card overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--cc-border)]">
              <div className="text-sm font-bold text-[var(--cc-text)] truncate">
                {previewDoc.title} · {previewDoc.file_name}
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="p-2 sm:p-1 text-[var(--cc-text-2)] min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[var(--cc-bg-2)] p-3 sm:p-4 flex items-center justify-center">
              {previewDoc.mime_type.startsWith('image/') ? (
                <AuthImage
                  docId={previewDoc.id}
                  alt={previewDoc.title}
                  className="max-h-[65dvh] sm:max-h-[75vh] w-auto object-contain rounded"
                />
              ) : (
                <AuthIframe
                  title={previewDoc.title}
                  fileName={previewDoc.file_name}
                  docId={previewDoc.id}
                  className="w-full h-[65dvh] sm:h-[75vh] rounded border border-[var(--cc-border)] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
