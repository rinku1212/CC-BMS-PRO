import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {api} from '../lib/api';
import type {
  KnowledgeDocStatus,
  KnowledgeDocumentRecord,
  KnowledgePageRecord,
  KnowledgeSearchHit,
} from '../types';
import {AuthDownloadButton, AuthIframe} from './AuthDocumentMedia';

interface Props {
  userRole: 'admin' | 'staff' | 'viewer';
  initialDocId?: string | null;
  initialPageNumber?: number | null;
  onClearDeepLink?: () => void;
  onOpenAiDoctor: (docId?: string) => void;
}

const KNOWLEDGE_CATEGORIES = [
  'All',
  'Surface Preparation & Wall Finishing',
  'Waterproofing & Damp Repair',
  'Paint & Coating Systems',
  'Tile & Floor Finishes',
  'Safety & Site Inspection',
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Failed to read selected PDF file.'));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusLabel(status: KnowledgeDocStatus): {text: string; colorClass: string} {
  switch (status) {
    case 'published':
      return {text: 'Published', colorClass: 'text-[#008C72] dark:text-[#27C98A]'};
    case 'indexed':
      return {text: 'Indexed', colorClass: 'text-[#1769E8] dark:text-[#66A8FF]'};
    case 'archived':
      return {text: 'Archived', colorClass: 'text-[var(--cc-text-muted)]'};
    default:
      return {text: 'Draft', colorClass: 'text-[#D97706] dark:text-[#FFB547]'};
  }
}

export const KnowledgeLibraryView: React.FC<Props> = ({
  userRole,
  initialDocId,
  initialPageNumber,
  onClearDeepLink,
  onOpenAiDoctor,
}) => {
  const canEdit = userRole === 'admin' || userRole === 'staff';
  const isAdmin = userRole === 'admin';

  const [documents, setDocuments] = useState<KnowledgeDocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [languageFilter, setLanguageFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState(canEdit ? 'all' : 'published');

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<KnowledgeSearchHit[] | null>(null);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(initialDocId || null);
  const [detailDoc, setDetailDoc] = useState<KnowledgeDocumentRecord | null>(null);
  const [detailPages, setDetailPages] = useState<KnowledgePageRecord[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activePage, setActivePage] = useState<number>(initialPageNumber || 1);
  const [readerTab, setReaderTab] = useState<'pages' | 'pdf' | 'log'>('pages');
  const docListRef = useRef<HTMLDivElement | null>(null);
  const detailPanelRef = useRef<HTMLDivElement | null>(null);

  const [showUpload, setShowUpload] = useState(false);
  const [upTitleBn, setUpTitleBn] = useState('');
  const [upTitleEn, setUpTitleEn] = useState('');
  const [upCategory, setUpCategory] = useState('Surface Preparation & Wall Finishing');
  const [upDocType, setUpDocType] = useState('Technical Guide');
  const [upLanguage, setUpLanguage] = useState('Bengali / English');
  const [upTags, setUpTags] = useState('');
  const [upWorkflow, setUpWorkflow] = useState<'indexed' | 'published' | 'draft'>('indexed');
  const [upFile, setUpFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirmDiscardUpload, setConfirmDiscardUpload] = useState(false);

  const isUploadDirty = Boolean(
    upTitleBn.trim() || upTitleEn.trim() || upTags.trim() || upFile,
  );
  function requestCloseUpload() {
    if (isUploadDirty && !confirmDiscardUpload) {
      setConfirmDiscardUpload(true);
      return;
    }
    setConfirmDiscardUpload(false);
    setShowUpload(false);
  }

  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<KnowledgeDocumentRecord | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listKnowledgeDocuments({
        status: canEdit ? statusFilter : 'published',
        category: categoryFilter !== 'All' ? categoryFilter : undefined,
        language: languageFilter !== 'All' ? languageFilter : undefined,
      });
      setDocuments(res.documents);
      if (!selectedDocId && res.documents.length > 0) {
        setSelectedDocId(res.documents[0].id);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to load Knowledge Library.');
    } finally {
      setLoading(false);
    }
  }, [canEdit, statusFilter, categoryFilter, languageFilter, selectedDocId]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const openDocument = useCallback(
    async (docId: string, pageNum = 1, scrollOnMobile = false) => {
      setSelectedDocId(docId);
      setDetailLoading(true);
      setErrMsg('');
      if (scrollOnMobile && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setTimeout(() => {
          detailPanelRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
        }, 60);
      }
      try {
        const res = await api.getKnowledgeDocument(docId);
        setDetailDoc(res.document);
        setDetailPages(res.pages);
        const clamped = Math.max(1, Math.min(pageNum, Math.max(1, res.pages.length)));
        setActivePage(clamped);
        setReaderTab('pages');
      } catch (err) {
        setErrMsg(err instanceof Error ? err.message : 'Unable to open knowledge document.');
      } finally {
        setDetailLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (initialDocId) {
      void openDocument(initialDocId, initialPageNumber || 1);
      onClearDeepLink?.();
    }
  }, [initialDocId, initialPageNumber, openDocument, onClearDeepLink]);

  useEffect(() => {
    if (selectedDocId && (!detailDoc || detailDoc.id !== selectedDocId)) {
      void openDocument(selectedDocId, initialPageNumber || 1);
    }
  }, [selectedDocId, detailDoc, initialPageNumber, openDocument]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    setSearching(true);
    setErrMsg('');
    try {
      const res = await api.searchKnowledge({
        q,
        status: canEdit ? statusFilter : 'published',
        category: categoryFilter !== 'All' ? categoryFilter : undefined,
        language: languageFilter !== 'All' ? languageFilter : undefined,
        limit: 16,
      });
      setSearchHits(res.hits);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Knowledge search failed.');
    } finally {
      setSearching(false);
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!upFile) {
      setErrMsg('Please select a PDF file.');
      return;
    }
    if (!upTitleBn.trim() && !upTitleEn.trim()) {
      setErrMsg('Please enter at least a Bengali or English document title.');
      return;
    }
    setUploading(true);
    setErrMsg('');
    setOkMsg('');
    try {
      const content_base64 = await fileToBase64(upFile);
      const res = await api.uploadKnowledgeDocument({
        title_bn: upTitleBn.trim(),
        title_en: upTitleEn.trim(),
        category: upCategory,
        document_type: upDocType,
        language: upLanguage,
        file_name: upFile.name,
        content_base64,
        tags: upTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        status: upWorkflow === 'draft' ? 'draft' : upWorkflow,
        skip_index: upWorkflow === 'draft',
      });
      setShowUpload(false);
      setUpTitleBn('');
      setUpTitleEn('');
      setUpTags('');
      setUpFile(null);
      setOkMsg(
        res.warning ||
          `Registered "${res.document.title_bn || res.document.title_en}" (${res.document.extracted_pages_count}/${res.document.page_count} pages indexed).`,
      );
      await loadDocuments();
      await openDocument(res.document.id, 1);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'PDF upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleReindex(docId: string) {
    setBusyDocId(docId);
    setErrMsg('');
    setOkMsg('');
    try {
      const res = await api.reindexKnowledgeDocument(docId);
      setOkMsg(
        `Re-indexed "${res.document.title_bn || res.document.title_en}": ${res.document.extracted_pages_count}/${res.document.page_count} pages extracted.`,
      );
      await loadDocuments();
      if (detailDoc?.id === docId) {
        await openDocument(docId, activePage);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Re-index failed.');
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleStatusChange(docId: string, nextStatus: KnowledgeDocStatus) {
    setBusyDocId(docId);
    setErrMsg('');
    setOkMsg('');
    try {
      const res = await api.updateKnowledgeDocumentStatus(docId, nextStatus);
      setOkMsg(`Updated document status to ${res.document.status}.`);
      await loadDocuments();
      if (detailDoc?.id === docId) {
        setDetailDoc(res.document);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    setBusyDocId(confirmDelete.id);
    setErrMsg('');
    try {
      await api.deleteKnowledgeDocument(confirmDelete.id);
      setOkMsg(`Deleted "${confirmDelete.title_bn || confirmDelete.title_en}".`);
      if (selectedDocId === confirmDelete.id) {
        setSelectedDocId(null);
        setDetailDoc(null);
        setDetailPages([]);
      }
      setConfirmDelete(null);
      await loadDocuments();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyDocId(null);
    }
  }

  const currentPageRecord = useMemo(
    () => detailPages.find((p) => p.page_number === activePage) || detailPages[0] || null,
    [detailPages, activePage],
  );

  return (
    <div className="space-y-4">
      {/* Header & Search Panel */}
      <div className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-[var(--cc-text)] flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#008C72] dark:text-[#27C98A]" />
              <span>Technical Knowledge Library</span>
            </h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Indexed Bengali &amp; English wall-finishing guides, page-level verification, and PDF reference library.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenAiDoctor(detailDoc?.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#008FAE]/35 bg-[#008FAE]/10 px-3 py-2 text-xs font-semibold text-[#008FAE] dark:text-[#00CFFF] hover:bg-[#008FAE]/20 transition min-h-[42px] sm:min-h-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask AI Building Doctor</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowUpload(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--cc-emerald)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition min-h-[42px] sm:min-h-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Upload Technical PDF</span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Filters */}
        <form onSubmit={handleSearch} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search বাংলা or English (e.g. পাউডার, burnished, ASTM, 180 grit)..."
              className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] pl-9 pr-10 py-2 text-xs text-[var(--cc-text)] focus:outline-none focus:border-[var(--cc-emerald)] min-h-[42px] sm:min-h-0"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchHits(null);
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="md:col-span-3 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs text-[var(--cc-text)] min-h-[42px] sm:min-h-0"
          >
            {KNOWLEDGE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value)}
            aria-label="Filter by language"
            className="md:col-span-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs text-[var(--cc-text)] min-h-[42px] sm:min-h-0"
          >
            <option value="All">All Languages</option>
            <option value="Bengali">Bengali</option>
            <option value="English">English</option>
          </select>

          <div className="md:col-span-2 flex gap-1.5">
            {canEdit && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by workflow status"
                className="flex-1 min-w-0 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-2 text-xs text-[var(--cc-text)] min-h-[42px] sm:min-h-0"
              >
                <option value="all">All Status</option>
                <option value="published">Published</option>
                <option value="indexed">Indexed</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            )}
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-[var(--cc-blue)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 min-h-[42px] sm:min-h-0 shrink-0"
            >
              {searching ? '...' : 'Search'}
            </button>
          </div>
        </form>

        {errMsg && (
          <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-xs text-[var(--cc-danger)] flex items-center justify-between gap-2">
            <span>{errMsg}</span>
            <button type="button" onClick={() => setErrMsg('')} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {okMsg && (
          <div className="rounded-xl border border-[#008C72]/35 bg-[#008C72]/10 px-3 py-2 text-xs text-[#008C72] dark:text-[#27C98A] flex items-center justify-between gap-2">
            <span>{okMsg}</span>
            <button type="button" onClick={() => setOkMsg('')} aria-label="Dismiss message">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Bilingual Search Hits Panel */}
      {searchHits !== null && (
        <div className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[var(--cc-text)] flex items-center gap-1.5">
              <FileSearch className="w-4 h-4 text-[var(--cc-blue)]" />
              <span>
                Search Results for &ldquo;{searchQuery.trim()}&rdquo; ({searchHits.length} matched pages)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSearchHits(null)}
              className="text-xs text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
            >
              Close Results
            </button>
          </div>
          {searchHits.length === 0 ? (
            <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-4 text-xs text-[var(--cc-text-muted)]">
              No indexed pages matched this query. Try simpler keywords in Bengali or English.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {searchHits.map((hit) => (
                <div
                  key={hit.chunkId}
                  className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 flex flex-col justify-between gap-2"
                >
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[var(--cc-text)]">
                      {hit.titleBn || hit.titleEn}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--cc-text-muted)] tabular-nums">
                      Page {hit.pageNumber} of {hit.pageCount} · {hit.sectionHeading}
                    </div>
                    <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">{hit.snippet}</p>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-[var(--cc-border)]/60">
                    <span className="text-[10px] text-[var(--cc-text-muted)] tabular-nums">
                      Score {hit.score} · {hit.matchedTerms.slice(0, 4).join(', ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void openDocument(hit.knowledgeDocId, hit.pageNumber, true)}
                      className="text-xs font-semibold text-[var(--cc-blue)] hover:underline min-h-[36px] inline-flex items-center"
                    >
                      Open Page {hit.pageNumber} →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Master-Detail Knowledge Library Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Document List */}
        <div ref={docListRef} className="lg:col-span-4 space-y-2.5 scroll-mt-16">
          {loading ? (
            <div className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-6 text-center text-xs text-[var(--cc-text-muted)]">
              Loading indexed technical guides...
            </div>
          ) : documents.length === 0 ? (
            <div className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-6 text-center text-xs text-[var(--cc-text-muted)]">
              No technical knowledge documents found for the current filters.
            </div>
          ) : (
            documents.map((doc) => {
              const active = selectedDocId === doc.id;
              const st = statusLabel(doc.status);
              return (
                <div
                  key={doc.id}
                  className={`rounded-2xl border p-3.5 transition cursor-pointer space-y-2 ${
                    active
                      ? 'border-[#008C72]/60 dark:border-[#27C98A]/60 bg-[var(--cc-surface)]'
                      : 'border-[var(--cc-border)] bg-[var(--cc-surface)] hover:border-[var(--cc-text-muted)]/40'
                  }`}
                  onClick={() => void openDocument(doc.id, 1, true)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--cc-text)] leading-snug">
                        {doc.title_bn || doc.title_en}
                      </div>
                      {doc.title_bn && doc.title_en && (
                        <div className="text-xs text-[var(--cc-text-2)] mt-0.5">{doc.title_en}</div>
                      )}
                    </div>
                    <span className={`text-[11px] font-semibold shrink-0 ${st.colorClass}`}>
                      {st.text}
                    </span>
                  </div>

                  <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
                    {doc.category} · {doc.document_type} · {doc.extracted_pages_count}/{doc.page_count} pages ·{' '}
                    {formatBytes(doc.file_size)}
                  </div>

                  {doc.failed_pages_count > 0 && (
                    <div className="text-[11px] text-[#D97706] dark:text-[#FFB547] flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{doc.failed_pages_count} page(s) logged extraction errors</span>
                    </div>
                  )}

                  {canEdit && (
                    <div
                      className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--cc-border)]/70"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busyDocId === doc.id}
                        onClick={() => void handleReindex(doc.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-[11px] font-medium text-[var(--cc-text-2)] hover:text-[var(--cc-text)] disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${busyDocId === doc.id ? 'animate-spin' : ''}`} />
                        <span>Re-index</span>
                      </button>

                      {doc.status !== 'published' && doc.extracted_pages_count > 0 && (
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => void handleStatusChange(doc.id, 'published')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#008C72]/35 bg-[#008C72]/10 px-2 py-1 text-[11px] font-semibold text-[#008C72] dark:text-[#27C98A]"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Publish</span>
                        </button>
                      )}

                      {doc.status === 'published' && (
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => void handleStatusChange(doc.id, 'archived')}
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
                        >
                          Archive
                        </button>
                      )}

                      {isAdmin && doc.is_protected !== 1 && (
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => setConfirmDelete(doc)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-danger)]/35 px-2 py-1 text-[11px] font-medium text-[var(--cc-danger)]"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Page-by-Page Reader & Original PDF Preview */}
        <div
          ref={detailPanelRef}
          className="lg:col-span-8 rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-3.5 sm:p-4 flex flex-col min-h-[360px] lg:min-h-[540px] scroll-mt-16 min-w-0"
        >
          {detailLoading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[var(--cc-text-muted)]">
              Loading indexed pages...
            </div>
          ) : !detailDoc ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-xs text-[var(--cc-text-muted)]">
              <FileText className="w-8 h-8 mb-2 opacity-40" />
              <span>Select a technical document to inspect its indexed pages or original PDF.</span>
            </div>
          ) : (
            <div className="space-y-3 flex-1 flex flex-col min-w-0">
              {/* Mobile Jump Back to Document List */}
              <div className="lg:hidden">
                <button
                  type="button"
                  onClick={() =>
                    docListRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'})
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[36px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Document List</span>
                </button>
              </div>

              {/* Document Header */}
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--cc-border)]">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-[var(--cc-text)] break-words">
                    {detailDoc.title_bn || detailDoc.title_en}
                  </h2>
                  {detailDoc.title_bn && detailDoc.title_en && (
                    <div className="text-xs text-[var(--cc-text-2)] break-words">{detailDoc.title_en}</div>
                  )}
                  <div className="text-[11px] text-[var(--cc-text-muted)] mt-1 tabular-nums">
                    {detailDoc.language} · {detailDoc.page_count} Pages · {detailDoc.extracted_pages_count}{' '}
                    Extracted · Status: {statusLabel(detailDoc.status).text}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAiDoctor(detailDoc.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#008FAE]/35 bg-[#008FAE]/10 px-3 py-1.5 text-xs font-semibold text-[#008FAE] dark:text-[#00CFFF] min-h-[38px]"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Ask Doctor About This Guide</span>
                  </button>
                  {detailDoc.document_id && (
                    <AuthDownloadButton
                      docId={detailDoc.document_id}
                      fileName={detailDoc.source_file_name || 'technical-guide.pdf'}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </AuthDownloadButton>
                  )}
                </div>
              </div>

              {/* Reader Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 border-b border-[var(--cc-border)] pb-2 text-xs">
                <button
                  type="button"
                  onClick={() => setReaderTab('pages')}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition min-h-[38px] sm:min-h-0 ${
                    readerTab === 'pages'
                      ? 'bg-[var(--cc-emerald)]/15 text-[#008C72] dark:text-[#27C98A]'
                      : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                  }`}
                >
                  Indexed Pages ({detailPages.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReaderTab('pdf')}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition min-h-[38px] sm:min-h-0 ${
                    readerTab === 'pdf'
                      ? 'bg-[var(--cc-blue)]/15 text-[#1769E8] dark:text-[#66A8FF]'
                      : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                  }`}
                >
                  Original PDF View
                </button>
                <button
                  type="button"
                  onClick={() => setReaderTab('log')}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition min-h-[38px] sm:min-h-0 ${
                    readerTab === 'log'
                      ? 'bg-[var(--cc-surface-2)] text-[var(--cc-text)]'
                      : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                  }`}
                >
                  Extraction Log &amp; Metadata
                </button>
              </div>

              {readerTab === 'pages' && (
                <div className="space-y-3 flex-1 flex flex-col">
                  {detailPages.length === 0 ? (
                    <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-6 text-center text-xs text-[var(--cc-text-muted)]">
                      No pages have been indexed for this document yet. Click &ldquo;Re-index&rdquo; to extract pages.
                    </div>
                  ) : (
                    <>
                      {/* Page Navigator */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 sm:px-3 py-2">
                        <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
                          <button
                            type="button"
                            disabled={activePage <= 1}
                            onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                            aria-label="Previous page"
                            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-1.5 min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 flex items-center justify-center shrink-0 text-[var(--cc-text)] disabled:opacity-40"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                          <select
                            value={activePage}
                            onChange={(e) => setActivePage(Number(e.target.value))}
                            aria-label="Select page number"
                            className="min-w-0 flex-1 w-full sm:w-auto rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--cc-text)] tabular-nums min-h-[38px] sm:min-h-0"
                          >
                            {detailPages.map((p) => (
                              <option key={p.id} value={p.page_number}>
                                Page {p.page_number} of {detailDoc.page_count} — {p.section_heading.slice(0, 48)}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={activePage >= detailPages.length}
                            onClick={() => setActivePage((p) => Math.min(detailPages.length, p + 1))}
                            aria-label="Next page"
                            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-1.5 min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 flex items-center justify-center shrink-0 text-[var(--cc-text)] disabled:opacity-40"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-[11px] text-[var(--cc-text-muted)] tabular-nums">
                          {currentPageRecord?.char_count || 0} characters · {currentPageRecord?.extraction_status}
                        </div>
                      </div>

                      {/* Page Content */}
                      {currentPageRecord && (
                        <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 sm:p-4 space-y-2.5 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--cc-border)]/70">
                            <div className="text-xs font-bold text-[var(--cc-text)] break-words">
                              Page {currentPageRecord.page_number} of {detailDoc.page_count} —{' '}
                              {currentPageRecord.section_heading}
                            </div>
                            {currentPageRecord.extraction_status === 'failed' && (
                              <span className="text-[11px] font-semibold text-[var(--cc-danger)]">
                                Failed: {currentPageRecord.error_message || 'Unreadable stream'}
                              </span>
                            )}
                          </div>
                          <div className="text-sm text-[var(--cc-text)] whitespace-pre-wrap break-words leading-relaxed font-sans max-h-[55dvh] sm:max-h-[420px] overflow-y-auto pr-1">
                            {currentPageRecord.raw_text || 'No extractable text on this page.'}
                          </div>
                          {currentPageRecord.keywords_text && (
                            <div className="pt-2 border-t border-[var(--cc-border)]/60 text-[11px] text-[var(--cc-text-muted)] break-words">
                              <span className="font-semibold text-[var(--cc-text-2)]">Indexed Terms: </span>
                              {currentPageRecord.keywords_text}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {readerTab === 'pdf' && (
                <div className="flex-1 min-h-[360px] sm:min-h-[480px] rounded-xl border border-[var(--cc-border)] overflow-hidden bg-[var(--cc-surface-2)]">
                  {detailDoc.document_id ? (
                    <AuthIframe
                      docId={detailDoc.document_id}
                      title={detailDoc.title_en || detailDoc.title_bn}
                      className="w-full h-[65dvh] sm:h-[520px]"
                    />
                  ) : (
                    <div className="p-6 text-center text-xs text-[var(--cc-text-muted)]">
                      Original PDF binary is unavailable.
                    </div>
                  )}
                </div>
              )}

              {readerTab === 'log' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3">
                    <div>
                      <div className="text-[11px] text-[var(--cc-text-muted)]">Source File Name</div>
                      <div className="font-semibold text-[var(--cc-text)] break-all">
                        {detailDoc.source_file_name}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--cc-text-muted)]">SHA-256 Checksum</div>
                      <div className="font-mono text-[11px] text-[var(--cc-text-2)] break-all">
                        {detailDoc.source_sha256 || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--cc-text-muted)]">Source Integrity</div>
                      <div className="font-semibold text-[var(--cc-text)]">
                        {detailDoc.is_protected === 1
                          ? 'Protected Original Technical Reference'
                          : 'Uploaded Technical PDF'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--cc-text-muted)]">Tags</div>
                      <div className="text-[var(--cc-text-2)]">
                        {detailDoc.tags.length ? detailDoc.tags.join(', ') : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 space-y-2">
                    <div className="font-semibold text-[var(--cc-text)] flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[var(--cc-blue)]" />
                      <span>Extraction &amp; Workflow History ({detailDoc.extraction_log.length})</span>
                    </div>
                    <div className="space-y-1.5 max-h-[280px] overflow-y-auto">
                      {detailDoc.extraction_log.map((entry, idx) => (
                        <div
                          key={`${entry.at}-${idx}`}
                          className="rounded-lg border border-[var(--cc-border)]/70 bg-[var(--cc-surface)] px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2 text-[var(--cc-text-muted)] tabular-nums">
                            <span className="font-semibold text-[var(--cc-text-2)]">
                              {entry.event}
                              {entry.pageNumber ? ` (Page ${entry.pageNumber})` : ''}
                            </span>
                            <span>{entry.at}</span>
                          </div>
                          <div className="text-[var(--cc-text)] mt-0.5">{entry.message}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Upload Technical PDF Modal */}
      {showUpload && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={requestCloseUpload}
        >
          <form
            onSubmit={handleUpload}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[var(--cc-text)] flex items-center gap-2">
                <Upload className="w-4 h-4 text-[var(--cc-emerald)]" />
                <span>Register &amp; Index Technical PDF</span>
              </h3>
              <button
                type="button"
                onClick={requestCloseUpload}
                aria-label="Close modal"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmDiscardUpload && (
              <div className="rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--cc-warning)]">
                  Discard unsaved PDF upload details?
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
                    onClick={() => {
                      setConfirmDiscardUpload(false);
                      setShowUpload(false);
                    }}
                    className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                  Bengali Title (বাংলা শিরোনাম)
                </label>
                <input
                  type="text"
                  value={upTitleBn}
                  onChange={(e) => setUpTitleBn(e.target.value)}
                  placeholder="e.g. দেয়ালে ড্যাম্প প্রতিরোধ নির্দেশিকা"
                  className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                  English Title
                </label>
                <input
                  type="text"
                  value={upTitleEn}
                  onChange={(e) => setUpTitleEn(e.target.value)}
                  placeholder="e.g. Wall Dampness Prevention Guide"
                  className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[var(--cc-text-2)] mb-1">Category</label>
                  <select
                    value={upCategory}
                    onChange={(e) => setUpCategory(e.target.value)}
                    className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                  >
                    {KNOWLEDGE_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                    Document Type
                  </label>
                  <input
                    type="text"
                    value={upDocType}
                    onChange={(e) => setUpDocType(e.target.value)}
                    className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[var(--cc-text-2)] mb-1">Language</label>
                  <select
                    value={upLanguage}
                    onChange={(e) => setUpLanguage(e.target.value)}
                    className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                  >
                    <option value="Bengali / English">Bengali / English</option>
                    <option value="Bengali">Bengali</option>
                    <option value="English">English</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                    Approval Workflow
                  </label>
                  <select
                    value={upWorkflow}
                    onChange={(e) =>
                      setUpWorkflow(e.target.value as 'indexed' | 'published' | 'draft')
                    }
                    className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                  >
                    <option value="indexed">Index Now (Review before Publish)</option>
                    <option value="published">Index &amp; Publish to AI Doctor</option>
                    <option value="draft">Save as Draft Only</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={upTags}
                  onChange={(e) => setUpTags(e.target.value)}
                  placeholder="surface-prep, primer, putty, inspection"
                  className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                  PDF File (max 25 MB)
                </label>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-[var(--cc-text)] min-h-[42px]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={requestCloseUpload}
                className="rounded-xl border border-[var(--cc-border)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="rounded-xl bg-[var(--cc-emerald)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 min-h-[42px]"
              >
                {uploading ? 'Processing PDF...' : 'Upload & Process'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-5 space-y-3 shadow-2xl"
          >
            <h3 className="font-display text-base font-bold text-[var(--cc-text)]">
              Delete Technical Knowledge Document?
            </h3>
            <p className="text-xs text-[var(--cc-text-2)]">
              This will permanently remove &ldquo;{confirmDelete.title_bn || confirmDelete.title_en}&rdquo; and
              all {confirmDelete.page_count} indexed pages from the library.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--cc-border)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConfirmed()}
                className="rounded-xl bg-[var(--cc-danger)] px-3.5 py-2 text-xs font-semibold text-white"
              >
                Permanently Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
