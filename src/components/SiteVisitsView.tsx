import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useReactToPrint} from 'react-to-print';
import {
  Camera,
  Check,
  Edit3,
  FileText,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {resolveUploadMimeType} from '../../shared/businessCore';
import {api} from '../lib/api';
import {hasSnapshotChanged, reconcileLinkedChildId} from '../lib/formValidation';
import {useBeforeUnloadGuard} from '../lib/useUnsavedGuard';
import {AuthImage} from './AuthDocumentMedia';
import {getDhakaDateStr} from '../lib/dhakaTime';
import type {
  CentralDocumentRecord,
  CustomerRecord,
  DocumentCustomizationSettings,
  ProjectRecord,
  SiteVisitRecord,
  SiteVisitStatus,
  WorkerRecord,
} from '../types';

interface Props {
  siteVisits: SiteVisitRecord[];
  customers: CustomerRecord[];
  projects: ProjectRecord[];
  workers?: WorkerRecord[];
  settings: DocumentCustomizationSettings;
  preselectedCustomerId?: string | null;
  onRefresh: () => void;
  onCreateQuotationFromVisit: (visit: SiteVisitRecord) => void;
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

function generateAutoReports(v: Partial<SiteVisitRecord>, custName: string): {
  summary: string;
  detailed: string;
} {
  const linesSummary = [
    `COLOUR CAT Site Visit Summary (${v.ref_number || 'Draft'} · ${v.visit_date || ''})`,
    `Client: ${custName || '—'} | Category: ${v.category || 'Inspection'}`,
    `Address: ${v.site_address || '—'}`,
    v.observations ? `Observations: ${v.observations}` : '',
    v.recommendations ? `Recommendation: ${v.recommendations}` : '',
    v.next_action ? `Next Action: ${v.next_action}${v.followup_date ? ` (${v.followup_date})` : ''}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const linesDetailed = [
    `COLOUR CAT — DETAILED SITE INSPECTION REPORT`,
    `Reference: ${v.ref_number || '—'} | Date: ${v.visit_date || '—'} | Inspector: ${v.inspector || '—'}`,
    `Client: ${custName || '—'} | Address: ${v.site_address || '—'}`,
    `Work Category: ${v.category || '—'} | Purpose: ${v.purpose || '—'}`,
    ``,
    `1. Surface Conditions & Moisture / Damage Notes:`,
    v.surface_conditions || 'Not recorded.',
    ``,
    `2. Field Observations:`,
    v.observations || 'Not recorded.',
    ``,
    `3. Site Measurements & Areas:`,
    v.measurements || 'To be finalized during formal BOQ.',
    ``,
    `4. Technical Recommendations & Proposed System:`,
    v.recommendations || 'Not recorded.',
    ``,
    `5. Required Materials & Tools:`,
    v.required_materials || 'Not specified.',
    ``,
    `6. Next Action & Follow-up:`,
    `${v.next_action || 'Prepare quotation'}${v.followup_date ? ` (Due: ${v.followup_date})` : ''}`,
  ].join('\n');

  return {summary: linesSummary, detailed: linesDetailed};
}

export const SiteVisitsView: React.FC<Props> = ({
  siteVisits,
  customers,
  projects,
  workers = [],
  settings,
  preselectedCustomerId,
  onRefresh,
  onCreateQuotationFromVisit,
}) => {
  const todayIso = getDhakaDateStr();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | SiteVisitStatus>('All');
  const [editing, setEditing] = useState<
    (Partial<SiteVisitRecord> & {create_followup?: boolean}) | null
  >(null);
  const [editingBaseline, setEditingBaseline] = useState<
    (Partial<SiteVisitRecord> & {create_followup?: boolean}) | null
  >(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [visitPhotos, setVisitPhotos] = useState<CentralDocumentRecord[]>([]);
  const [photoCaption, setPhotoCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const isDirty = Boolean(editing && editingBaseline && hasSnapshotChanged(editingBaseline, editing));
  useBeforeUnloadGuard(isDirty);

  function openVisitEditor(draft: Partial<SiteVisitRecord> & {create_followup?: boolean}) {
    setConfirmDiscard(false);
    setErrMsg('');
    setOkMsg('');
    setEditing(draft);
    setEditingBaseline(draft);
  }

  function requestCloseVisitEditor() {
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setEditing(null);
    setEditingBaseline(null);
  }

  // Report Modal + Print
  const [reportTarget, setReportTarget] = useState<{
    visit: SiteVisitRecord;
    mode: 'summary' | 'detailed';
  } | null>(null);
  const printRef = useRef<HTMLDivElement | null>(null);
  const runPrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: reportTarget
      ? `${reportTarget.visit.ref_number}_${reportTarget.mode}_report`
      : 'Site_Visit_Report',
    pageStyle: `@page { size: A4 portrait; margin: 16mm; }`,
  });

  useEffect(() => {
    if (preselectedCustomerId) {
      startNewVisit(preselectedCustomerId);
    }
  }, [preselectedCustomerId]);

  useEffect(() => {
    if (!editing?.id) {
      setVisitPhotos([]);
      return;
    }
    api
      .listDocuments({site_visit_id: editing.id})
      .then((res) => setVisitPhotos(res.documents || []))
      .catch(() => setVisitPhotos([]));
  }, [editing?.id]);

  async function startNewVisit(custId?: string) {
    setErrMsg('');
    setOkMsg('');
    let nextRef = `CC/VST/${todayIso.replace(/-/g, '').slice(2)}01`;
    try {
      const r = await api.getNextRef('site_visit', settings.defaultAreaCode || 'cc', todayIso);
      nextRef = r.ref_number;
    } catch {
      // keep fallback
    }
    const cust = custId ? customers.find((c) => c.id === custId) : undefined;
    openVisitEditor({
      customer_id: cust?.id || null,
      project_id: null,
      worker_id: null,
      ref_number: nextRef,
      visit_date: todayIso,
      site_address: cust?.address || '',
      purpose: 'Technical Inspection & Measurement',
      inspector: settings.signatoryName || 'Rinku Barua',
      category: 'Painting & Waterproofing',
      observations: '',
      measurements: '',
      surface_conditions: '',
      recommendations: '',
      required_materials: '',
      next_action: 'Prepare quotation',
      followup_date: '',
      summary_report: '',
      detailed_report: '',
      status: 'Completed',
      create_followup: true,
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    if (!editing.visit_date?.trim()) {
      setErrMsg('Visit Date is required.');
      return;
    }
    if (editing.id && !editing.ref_number?.trim()) {
      setErrMsg('Visit Ref No. is required.');
      return;
    }
    setSaving(true);
    setErrMsg('');
    setOkMsg('');
    setConfirmDiscard(false);
    try {
      const custName =
        customers.find((c) => c.id === editing.customer_id)?.name || editing.customer_name || '';
      const generated = generateAutoReports(editing, custName);
      const payload = {
        ...editing,
        summary_report: editing.summary_report?.trim() || generated.summary,
        detailed_report: editing.detailed_report?.trim() || generated.detailed,
      };
      const res = await api.saveSiteVisit(payload);
      const savedDraft = {...res.site_visit, create_followup: false};
      setEditing(savedDraft);
      setEditingBaseline(savedDraft);
      setOkMsg(`Saved site visit ${res.site_visit.ref_number}.`);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save site visit.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length || !editing?.id) return;
    setUploadingPhoto(true);
    setErrMsg('');
    try {
      for (const f of files) {
        const b64 = await fileToBase64(f);
        await api.uploadDocument({
          customer_id: editing.customer_id || null,
          project_id: editing.project_id || null,
          site_visit_id: editing.id,
          category: 'Site Visit Photo',
          title: photoCaption.trim() || f.name,
          file_name: f.name,
          mime_type: resolveUploadMimeType(f.name, f.type),
          content_base64: b64,
          caption: photoCaption.trim(),
        });
      }
      setPhotoCaption('');
      const refreshed = await api.listDocuments({site_visit_id: editing.id});
      setVisitPhotos(refreshed.documents || []);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to upload photo/file.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return siteVisits.filter((v) => {
      if (statusFilter !== 'All' && v.status !== statusFilter) return false;
      if (q) {
        const hay = [
          v.ref_number,
          v.customer_name,
          v.customer_phone,
          v.project_name,
          v.site_address,
          v.observations,
          v.category,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [siteVisits, search, statusFilter]);

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 md:pb-12 cc-fade-in">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[#7139D6]/10 dark:bg-[#8B35FF]/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#7139D6] dark:text-[#C49BFF] mb-1.5">
            Field Inspections
          </span>
          <h1 className="text-xl md:text-2xl font-bold font-display text-[var(--cc-text)]">
            Site Visits &amp; Inspections
          </h1>
          <p className="text-sm text-[var(--cc-text-2)]">
            Record field observations, measurements, site photos, printable reports, and launch quotations directly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => startNewVisit()}
          className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 whitespace-nowrap shrink-0 min-h-[44px]"
        >
          <Plus className="w-4 h-4" />
          New Site Visit
        </button>
      </div>

      {errMsg && (
        <div className="mb-4 rounded-xl border border-[#D83B50]/30 bg-[#D83B50]/10 px-4 py-3 text-sm text-[#D83B50] dark:text-[#FF5C70]">
          {errMsg}
        </div>
      )}
      {okMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#168653]/30 bg-[#168653]/10 px-4 py-3 text-sm text-[#168653] dark:text-[#27C98A]">
          <Check className="w-4 h-4 shrink-0" />
          <span>{okMsg}</span>
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="mb-4 cc-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
          <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search visits by ref, customer, site address, or observation..."
            className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[44px]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 max-w-full">
          {(['All', 'Scheduled', 'Completed', 'Quoted', 'Closed'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] sm:min-h-0 ${
                statusFilter === st
                  ? 'bg-[var(--cc-surface)] text-[#7139D6] dark:text-[#C49BFF] shadow-xs'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Create / Edit Site Visit Form */}
      {editing && (
        <form
          onSubmit={handleSave}
          className="mb-5 cc-card p-4 md:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-3">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              {editing.id ? `Edit Site Visit · ${editing.ref_number}` : 'Log New Site Visit'}
            </h2>
            <button
              type="button"
              aria-label="Close site visit form"
              onClick={requestCloseVisitEditor}
              className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {confirmDiscard && (
            <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
                You have unsaved inspection details. Discard changes?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(false)}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscard(false);
                    setEditing(null);
                    setEditingBaseline(null);
                  }}
                  className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                >
                  Discard Changes
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Customer
              </label>
              <select
                value={editing.customer_id || ''}
                onChange={(e) => {
                  const cid = e.target.value || null;
                  const prevCust = customers.find((c) => c.id === editing.customer_id);
                  const nextCust = customers.find((c) => c.id === cid);
                  const wasDefaultOrBlank =
                    !editing.site_address?.trim() ||
                    editing.site_address.trim() === (prevCust?.address || '').trim();
                  setEditing({
                    ...editing,
                    customer_id: cid,
                    project_id: reconcileLinkedChildId(editing.project_id, projects, cid),
                    site_address: wasDefaultOrBlank
                      ? nextCust?.address || ''
                      : editing.site_address || '',
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- Unassigned --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Project
              </label>
              <select
                value={editing.project_id || ''}
                onChange={(e) => {
                  const pid = e.target.value || null;
                  const proj = projects.find((p) => p.id === pid);
                  setEditing({
                    ...editing,
                    project_id: pid,
                    customer_id: editing.customer_id || proj?.customer_id || null,
                    site_address:
                      !editing.site_address?.trim() && proj?.address
                        ? proj.address
                        : editing.site_address || '',
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- Optional --</option>
                {projects
                  .filter((p) => !editing.customer_id || p.customer_id === editing.customer_id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Visit Ref No. {editing.id ? <span className="text-[#D83B50]">*</span> : null}
              </label>
              <input
                type="text"
                required={Boolean(editing.id)}
                value={editing.ref_number || ''}
                onChange={(e) => setEditing({...editing, ref_number: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Visit Date <span className="text-[#D83B50]">*</span>
              </label>
              <input
                type="date"
                required
                value={editing.visit_date || ''}
                onChange={(e) => setEditing({...editing, visit_date: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Inspector Name
              </label>
              <input
                type="text"
                value={editing.inspector || ''}
                onChange={(e) => setEditing({...editing, inspector: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Work Category
              </label>
              <input
                type="text"
                value={editing.category || ''}
                onChange={(e) => setEditing({...editing, category: e.target.value})}
                placeholder="e.g. Interior + Waterproofing"
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Status
              </label>
              <select
                value={editing.status || 'Completed'}
                onChange={(e) =>
                  setEditing({...editing, status: e.target.value as SiteVisitStatus})
                }
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Scheduled">Scheduled</option>
                <option value="Completed">Completed</option>
                <option value="Quoted">Quoted</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Follow-up Date
              </label>
              <input
                type="date"
                value={editing.followup_date || ''}
                onChange={(e) => setEditing({...editing, followup_date: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Assigned Worker (Optional)
              </label>
              <select
                value={editing.worker_id || ''}
                onChange={(e) => setEditing({...editing, worker_id: e.target.value || null})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No Worker Linked --</option>
                {workers
                  .filter((w) => Number(w.archived) !== 1)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.primary_category_name})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Site Address
              </label>
              <input
                type="text"
                placeholder="Building / street / area"
                value={editing.site_address || ''}
                onChange={(e) => setEditing({...editing, site_address: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Visit Purpose &amp; Next Action
              </label>
              <input
                type="text"
                placeholder="e.g. Measure roof leakage & send quote"
                value={editing.next_action || ''}
                onChange={(e) => setEditing({...editing, next_action: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Surface Conditions
              </label>
              <textarea
                rows={2}
                placeholder="Cracks, dampness, efflorescence, moisture meter readings..."
                value={editing.surface_conditions || ''}
                onChange={(e) => setEditing({...editing, surface_conditions: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Field Observations &amp; Client Requests
              </label>
              <textarea
                rows={2}
                placeholder="Visual findings, affected rooms/elevations, client priorities..."
                value={editing.observations || ''}
                onChange={(e) => setEditing({...editing, observations: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Rough Measurements &amp; Floor/Area Notes
              </label>
              <textarea
                rows={2}
                placeholder="Approximate sq. ft., floor counts, elevation breakdown..."
                value={editing.measurements || ''}
                onChange={(e) => setEditing({...editing, measurements: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Technical Recommendations &amp; Required Materials
              </label>
              <textarea
                rows={2}
                placeholder="Proposed paint/waterproofing system and materials..."
                value={editing.recommendations || ''}
                onChange={(e) => setEditing({...editing, recommendations: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--cc-border-subtle)]">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--cc-text-2)] cursor-pointer min-h-[38px]">
              <input
                type="checkbox"
                checked={!!editing.create_followup}
                onChange={(e) => setEditing({...editing, create_followup: e.target.checked})}
              />
              <span>Create / sync follow-up reminder when Follow-up Date is set</span>
            </label>

            <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={requestCloseVisitEditor}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const custName =
                    customers.find((c) => c.id === editing.customer_id)?.name || '';
                  const gen = generateAutoReports(editing, custName);
                  setEditing({
                    ...editing,
                    summary_report: gen.summary,
                    detailed_report: gen.detailed,
                  });
                  setOkMsg('Auto-built inspection summary & detailed report.');
                }}
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#7139D6] dark:hover:border-[#C49BFF] min-h-[42px]"
              >
                Auto-Build Reports
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl cc-grad-purple px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 min-h-[42px]"
              >
                {saving ? 'Saving...' : 'Save Site Visit'}
              </button>
            </div>
          </div>

          {/* Site Visit Photo & File Uploader (available once saved) */}
          {editing.id && (
            <div className="pt-4 border-t border-[var(--cc-border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--cc-text)]">
                  Site Photos &amp; Inspection Attachments ({visitPhotos.length})
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    value={photoCaption}
                    onChange={(e) => setPhotoCaption(e.target.value)}
                    placeholder="Optional photo caption..."
                    className="cc-input w-full sm:w-auto px-2.5 py-1.5 text-xs min-h-[40px] sm:min-h-0"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 rounded-xl cc-grad-purple px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:opacity-95 w-full sm:w-auto min-h-[40px] sm:min-h-0">
                    <Camera className="w-3.5 h-3.5" />
                    {uploadingPhoto ? 'Uploading...' : 'Upload Photos / PDFs'}
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf"
                      disabled={uploadingPhoto}
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {visitPhotos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {visitPhotos.map((doc) => {
                    const isImg = doc.mime_type.startsWith('image/');
                    return (
                      <div
                        key={doc.id}
                        className="rounded-xl border border-[var(--cc-border)] overflow-hidden bg-[var(--cc-surface-2)]"
                      >
                        {isImg ? (
                          <AuthImage
                            docId={doc.id}
                            alt={doc.title}
                            className="h-28 w-full object-cover"
                          />
                        ) : (
                          <div className="h-28 flex items-center justify-center text-xs font-mono text-[var(--cc-text-2)] p-2 text-center">
                            {doc.file_name}
                          </div>
                        )}
                        <div className="p-2 flex items-center justify-between gap-1 text-[11px]">
                          <span className="truncate font-medium text-[var(--cc-text)]">
                            {doc.caption || doc.title}
                          </span>
                          <button
                            type="button"
                            disabled={deletingPhotoId === doc.id}
                            aria-label={`Delete attachment ${doc.caption || doc.title}`}
                            onClick={async () => {
                              if (deletingPhotoId) return;
                              setDeletingPhotoId(doc.id);
                              setErrMsg('');
                              try {
                                await api.deleteDocument(doc.id);
                                setVisitPhotos((prev) => prev.filter((p) => p.id !== doc.id));
                                setOkMsg(`Deleted attachment "${doc.caption || doc.title}".`);
                                onRefresh();
                              } catch (err) {
                                setErrMsg(
                                  err instanceof Error ? err.message : 'Failed to delete attachment.',
                                );
                              } finally {
                                setDeletingPhotoId(null);
                              }
                            }}
                            className="text-[#D83B50] dark:text-[#FF5C70] p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg disabled:opacity-50 shrink-0"
                            title="Delete attachment"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </form>
      )}

      {/* Site Visits List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="cc-card p-10 text-center text-sm text-[var(--cc-text-2)]">
            No site visits logged yet. Click &ldquo;New Site Visit&rdquo; to inspect a site and prepare reports.
          </div>
        ) : (
          filtered.map((sv) => (
            <div
              key={sv.id}
              className="cc-card p-4 flex flex-wrap items-start justify-between gap-3 hover:border-[#7139D6]/45 dark:hover:border-[#8B35FF]/45 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs text-[var(--cc-text-muted)] tabular-nums">
                  <span className="font-mono font-semibold text-[#7139D6] dark:text-[#C49BFF]">
                    {sv.ref_number}
                  </span>
                  <span className="mx-1.5">·</span>
                  <span>{sv.visit_date}</span>
                  <span className="mx-1.5">·</span>
                  <span className="text-[var(--cc-text-2)] font-medium">{sv.status}</span>
                  {sv.category && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span>{sv.category}</span>
                    </>
                  )}
                  {sv.worker_name && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span className="font-semibold text-[var(--cc-text)]">
                        Worker: {sv.worker_name}
                      </span>
                    </>
                  )}
                </div>
                <h3 className="mt-1 text-sm font-bold text-[var(--cc-text)]">
                  {sv.customer_name || 'Walk-in / Unassigned'}
                  {sv.project_name ? ` — ${sv.project_name}` : ''}
                </h3>
                <div className="mt-0.5 text-xs text-[var(--cc-text-2)]">
                  {sv.site_address || 'No address'}
                  {sv.observations ? ` · ${sv.observations}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onCreateQuotationFromVisit(sv)}
                  className="inline-flex items-center gap-1 rounded-xl cc-grad-blue px-3 py-2 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap min-h-[38px]"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Create Quotation
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget({visit: sv, mode: 'summary'})}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#7139D6] dark:hover:border-[#C49BFF] whitespace-nowrap min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Reports
                </button>
                <button
                  type="button"
                  onClick={() => setEditing({...sv, create_followup: false})}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#7139D6] dark:hover:border-[#C49BFF] whitespace-nowrap min-h-[38px]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Open / Photos
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Printable Site Visit Report Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setReportTarget(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto cc-card p-4 sm:p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cc-border-subtle)] pb-3">
              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 max-w-full">
                <button
                  type="button"
                  onClick={() => setReportTarget({...reportTarget, mode: 'summary'})}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[38px] sm:min-h-0 ${
                    reportTarget.mode === 'summary'
                      ? 'bg-[var(--cc-surface)] text-[#7139D6] dark:text-[#C49BFF]'
                      : 'text-[var(--cc-text-2)]'
                  }`}
                >
                  Short Visit Summary
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget({...reportTarget, mode: 'detailed'})}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[38px] sm:min-h-0 ${
                    reportTarget.mode === 'detailed'
                      ? 'bg-[var(--cc-surface)] text-[#7139D6] dark:text-[#C49BFF]'
                      : 'text-[var(--cc-text-2)]'
                  }`}
                >
                  Detailed Inspection Report
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => runPrint()}
                  className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white min-h-[40px] sm:min-h-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget(null)}
                  className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2 sm:p-1.5 text-[var(--cc-text-2)] min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              ref={printRef}
              className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 text-slate-900 whitespace-pre-wrap text-xs leading-relaxed font-sans"
            >
              <div className="mb-4 pb-3 border-b border-slate-300 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-base font-bold text-[#0F3557]">{settings.companyName}</div>
                  <div className="text-[11px] text-slate-500 break-words">
                    {settings.officeAddress} · {settings.mobileBody}
                  </div>
                </div>
                <div className="text-right text-[11px] font-mono shrink-0">
                  {reportTarget.visit.ref_number}
                </div>
              </div>
              {reportTarget.mode === 'summary'
                ? reportTarget.visit.summary_report ||
                  generateAutoReports(
                    reportTarget.visit,
                    reportTarget.visit.customer_name || '',
                  ).summary
                : reportTarget.visit.detailed_report ||
                  generateAutoReports(
                    reportTarget.visit,
                    reportTarget.visit.customer_name || '',
                  ).detailed}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
