import React, {useMemo, useState} from 'react';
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
import {api} from '../lib/api';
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

  const [editingDoc, setEditingDoc] = useState<CentralDocumentRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<CentralDocumentRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CentralDocumentRecord | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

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

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      setErrMsg('Please select a file to upload.');
      return;
    }
    setUploading(true);
    setErrMsg('');
    setOkMsg('');
    try {
      const content_base64 = await fileToBase64(uploadFile);
      await api.uploadDocument({
        customer_id: uploadCustomerId || null,
        project_id: uploadProjectId || null,
        site_visit_id: uploadVisitId || null,
        quotation_id: uploadQuotationId || null,
        agreement_id: uploadAgreementId || null,
        worker_id: uploadWorkerId || null,
        category: uploadCategory,
        title: uploadTitle.trim() || uploadFile.name,
        file_name: uploadFile.name,
        mime_type: uploadFile.type || 'application/octet-stream',
        content_base64,
        caption: uploadCaption.trim(),
      });
      setShowUpload(false);
      setUploadTitle('');
      setUploadCaption('');
      setUploadWorkerId('');
      setUploadFile(null);
      setOkMsg(`Uploaded "${uploadFile.name}" to Central Documents.`);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDoc) return;
    setErrMsg('');
    try {
      await api.updateDocument(editingDoc.id, {
        title: editingDoc.title,
        category: editingDoc.category,
        customer_id: editingDoc.customer_id || null,
        project_id: editingDoc.project_id || null,
        worker_id: editingDoc.worker_id || null,
        caption: editingDoc.caption,
        notes: editingDoc.notes,
      });
      setEditingDoc(null);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update document.');
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setErrMsg('');
    try {
      await api.deleteDocument(confirmDelete.id);
      setConfirmDelete(null);
      onRefresh();
    } catch (err) {
      setConfirmDelete(null);
      setErrMsg(err instanceof Error ? err.message : 'Delete blocked or failed.');
    }
  }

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
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Upload New File (Max 12 MB · PNG, JPG, PDF, DOCX, XLSX, TXT, JSON)
            </h2>
            <button type="button" onClick={() => setShowUpload(false)}>
              <X className="w-4 h-4 text-[var(--cc-text-muted)]" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Document Title (defaults to filename)"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            />
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              {DOC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  Category: {c}
                </option>
              ))}
            </select>
            <select
              value={uploadCustomerId}
              onChange={(e) => setUploadCustomerId(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="">Link Customer (Optional)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={uploadProjectId}
              onChange={(e) => setUploadProjectId(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="">Link Project (Optional)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={uploadVisitId}
              onChange={(e) => setUploadVisitId(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="">Link Site Visit (Optional)</option>
              {siteVisits.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.ref_number} · {v.visit_date}
                </option>
              ))}
            </select>
            <select
              value={uploadQuotationId}
              onChange={(e) => setUploadQuotationId(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="">Link Quotation (Optional)</option>
              {quotations.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.quotation_no} · {q.client_name}
                </option>
              ))}
            </select>
            <select
              value={uploadAgreementId}
              onChange={(e) => setUploadAgreementId(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="">Link Agreement (Optional)</option>
              {agreements.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ref_number} · {a.client_name}
                </option>
              ))}
            </select>
            <select
              value={uploadWorkerId}
              onChange={(e) => setUploadWorkerId(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="">Link Worker (Optional)</option>
              {workers
                .filter((w) => Number(w.archived) !== 1)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.full_name} ({w.primary_category_name})
                  </option>
                ))}
            </select>
            <input
              type="text"
              placeholder="Caption / Note"
              value={uploadCaption}
              onChange={(e) => setUploadCaption(e.target.value)}
              className="cc-input px-3 py-2 text-sm min-h-[42px]"
            />
            <label className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-medium text-[var(--cc-text)] cursor-pointer hover:border-[var(--cc-purple)] min-h-[42px]">
              <Upload className="w-4 h-4 text-[var(--cc-purple)] shrink-0" />
              <span className="truncate">{uploadFile ? uploadFile.name : 'Choose File...'}</span>
              <input
                type="file"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowUpload(false)}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-xl cc-grad-purple px-4 py-2 text-xs font-semibold text-white"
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
                    onClick={() => setEditingDoc(doc)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] min-h-[40px] sm:min-h-[36px]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Rename / Move
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.updateDocument(doc.id, {archived: Number(doc.archived) !== 1});
                      onRefresh();
                    }}
                    title={Number(doc.archived) === 1 ? 'Restore' : 'Archive'}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2.5 sm:p-2 text-[var(--cc-text-2)] min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(doc)}
                    className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 p-2.5 sm:p-2 text-[var(--cc-danger)] min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center"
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
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md cc-card p-5 space-y-3 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-[var(--cc-text)]">
              Rename / Reassign Document
            </h3>
            <input
              type="text"
              required
              value={editingDoc.title}
              onChange={(e) => setEditingDoc({...editingDoc, title: e.target.value})}
              placeholder="Title"
              className="cc-input w-full px-3 py-2 text-sm"
            />
            <select
              value={editingDoc.category}
              onChange={(e) => setEditingDoc({...editingDoc, category: e.target.value})}
              className="cc-input w-full px-3 py-2 text-sm"
            >
              {DOC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={editingDoc.customer_id || ''}
              onChange={(e) =>
                setEditingDoc({...editingDoc, customer_id: e.target.value || null})
              }
              className="cc-input w-full px-3 py-2 text-sm"
            >
              <option value="">No Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={editingDoc.worker_id || ''}
              onChange={(e) =>
                setEditingDoc({...editingDoc, worker_id: e.target.value || null})
              }
              className="cc-input w-full px-3 py-2 text-sm"
            >
              <option value="">No Worker Linked</option>
              {workers
                .filter((w) => Number(w.archived) !== 1)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.full_name} ({w.primary_category_name})
                  </option>
                ))}
            </select>
            <input
              type="text"
              value={editingDoc.caption || ''}
              onChange={(e) => setEditingDoc({...editingDoc, caption: e.target.value})}
              placeholder="Caption / Notes"
              className="cc-input w-full px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl cc-grad-purple px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Save Changes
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
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-xl bg-[var(--cc-danger)] px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Delete Permanently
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
