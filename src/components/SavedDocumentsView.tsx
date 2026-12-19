import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useReactToPrint} from 'react-to-print';
import {Edit3, Eye, FileDown, History, Printer, Search} from 'lucide-react';
import {api} from '../lib/api';
import {buildAgreementDocument, buildQuotationDocument} from '../lib/docModel';
import {
  generateAgreementDocxBlob,
  generateQuotationDocxBlob,
  triggerBlobDownload,
} from '../lib/docxBuilder';
import type {
  AgreementSummary,
  AgreementVersion,
  DocumentCustomizationSettings,
  DocumentStatus,
  QuotationSummary,
  QuotationVersion,
} from '../types';
import {DocumentPreviewSheet} from './DocumentPreviewSheet';

interface HistoryFilterPreset {
  docType?: 'all' | 'quotation' | 'customer_agreement' | 'painter_agreement';
  status?: 'All' | DocumentStatus;
  month?: string;
}

interface Props {
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  settings: DocumentCustomizationSettings;
  initialFilterPreset?: HistoryFilterPreset | null;
  onEditQuotation: (id: string) => void;
  onPreviewQuotation?: (id: string) => void;
  onEditAgreement: (id: string) => void;
  onRefresh: () => void;
}

function presetMonthBounds(ym?: string): {from: string; to: string} {
  if (!ym) return {from: '', to: ''};
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return {from: '', to: ''};
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return {
    from: `${y}-${mm}-01`,
    to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export const SavedDocumentsView: React.FC<Props> = ({
  quotations,
  agreements,
  settings,
  initialFilterPreset,
  onEditQuotation,
  onPreviewQuotation,
  onEditAgreement,
  onRefresh,
}) => {
  const [docTypeFilter, setDocTypeFilter] = useState<
    'all' | 'quotation' | 'customer_agreement' | 'painter_agreement'
  >(initialFilterPreset?.docType || 'all');
  const [statusFilter, setStatusFilter] = useState<'All' | DocumentStatus>(
    initialFilterPreset?.status || 'All',
  );
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(() => presetMonthBounds(initialFilterPreset?.month).from);
  const [dateTo, setDateTo] = useState(() => presetMonthBounds(initialFilterPreset?.month).to);

  useEffect(() => {
    if (!initialFilterPreset) return;
    setDocTypeFilter(initialFilterPreset.docType || 'all');
    setStatusFilter(initialFilterPreset.status || 'All');
    const bounds = presetMonthBounds(initialFilterPreset.month);
    setDateFrom(bounds.from);
    setDateTo(bounds.to);
  }, [initialFilterPreset]);

  const [errorMsg, setErrorMsg] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [qtVersionsMap, setQtVersionsMap] = useState<Record<string, QuotationVersion[]>>({});
  const [agrVersionsMap, setAgrVersionsMap] = useState<Record<string, AgreementVersion[]>>({});
  const [printPreview, setPrintPreview] = useState<{
    kind: 'quotation' | 'agreement';
    title: string;
    qt?: ReturnType<typeof buildQuotationDocument>;
    agr?: ReturnType<typeof buildAgreementDocument>;
  } | null>(null);
  const printSheetRef = useRef<HTMLDivElement | null>(null);

  const runReactPrint = useReactToPrint({
    contentRef: printSheetRef,
    documentTitle: printPreview?.title || 'COLOUR_CAT_Document',
    pageStyle: `@page { size: A4 portrait; margin: 0; }`,
    onBeforePrint: async () => {
      if ('fonts' in document) await document.fonts.ready;
    },
    onAfterPrint: () => {
      setPrintPreview(null);
    },
  });

  useEffect(() => {
    if (!printPreview) return;
    const t = setTimeout(() => {
      runReactPrint();
    }, 120);
    return () => clearTimeout(t);
  }, [printPreview, runReactPrint]);

  type CombinedItem =
    | {kind: 'quotation'; item: QuotationSummary; date: string}
    | {kind: 'agreement'; item: AgreementSummary; date: string};

  const combinedList = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    const list: CombinedItem[] = [];

    if (docTypeFilter === 'all' || docTypeFilter === 'quotation') {
      for (const q of quotations) {
        if (statusFilter !== 'All' && q.status !== statusFilter) continue;
        if (dateFrom && q.quote_date < dateFrom) continue;
        if (dateTo && q.quote_date > dateTo) continue;
        if (qLower) {
          const hay = [q.ref_number, q.quotation_no, q.client_name, q.phone, q.project_name]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(qLower)) continue;
        }
        list.push({kind: 'quotation', item: q, date: q.updated_at});
      }
    }

    if (docTypeFilter !== 'quotation') {
      for (const a of agreements) {
        const cat = a.agreement_category || 'customer';
        if (docTypeFilter === 'customer_agreement' && cat !== 'customer') continue;
        if (docTypeFilter === 'painter_agreement' && cat !== 'painter') continue;
        if (statusFilter !== 'All' && a.status !== statusFilter) continue;
        if (dateFrom && a.agreement_date < dateFrom) continue;
        if (dateTo && a.agreement_date > dateTo) continue;
        if (qLower) {
          const hay = [
            a.ref_number,
            a.quotation_ref,
            a.client_name,
            a.phone,
            a.project_name,
            a.painter_name || '',
            a.painter_phone || '',
            a.work_type || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(qLower)) continue;
        }
        list.push({kind: 'agreement', item: a, date: a.updated_at});
      }
    }

    list.sort((a, b) => b.date.localeCompare(a.date));
    return list;
  }, [quotations, agreements, docTypeFilter, statusFilter, search, dateFrom, dateTo]);

  async function toggleVersions(kind: 'quotation' | 'agreement', id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    setErrorMsg('');
    try {
      if (kind === 'quotation' && !qtVersionsMap[id]) {
        const res = await api.getQuotation(id);
        setQtVersionsMap((prev) => ({...prev, [id]: res.versions}));
      }
      if (kind === 'agreement' && !agrVersionsMap[id]) {
        const res = await api.getAgreement(id);
        setAgrVersionsMap((prev) => ({...prev, [id]: res.versions}));
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load versions.');
    }
  }

  async function handleStatusChange(
    kind: 'quotation' | 'agreement',
    id: string,
    newStatus: DocumentStatus,
  ) {
    setErrorMsg('');
    try {
      if (kind === 'quotation') {
        await api.updateQuotationStatus(id, newStatus);
        setQtVersionsMap((prev) => {
          if (!(id in prev)) return prev;
          const next = {...prev};
          delete next[id];
          return next;
        });
      } else {
        await api.updateAgreementStatus(id, newStatus);
        setAgrVersionsMap((prev) => {
          if (!(id in prev)) return prev;
          const next = {...prev};
          delete next[id];
          return next;
        });
      }
      onRefresh();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not update status.');
    }
  }

  async function downloadVersionDocx(
    kind: 'quotation' | 'agreement',
    id: string,
    versionNumber?: number,
  ) {
    setErrorMsg('');
    try {
      if (kind === 'quotation') {
        const res = await api.getQuotation(id);
        const ver = versionNumber
          ? res.versions.find((v) => v.version_number === versionNumber)
          : res.versions[0];
        if (!ver) return;
        const effectiveSettings = ver.settings_snapshot
          ? {...settings, ...ver.settings_snapshot}
          : settings;
        const built = buildQuotationDocument({
          refNumber: ver.ref_number,
          quotationNo: ver.quotation_no,
          quoteDate: ver.quote_date,
          language: ver.language,
          lengthMode: ver.length_mode,
          answers: ver.answers,
          boqRows: ver.boq_rows,
          extraConfig: ver.extra_config,
          settings: effectiveSettings,
        });
        const blob = await generateQuotationDocxBlob(built);
        triggerBlobDownload(blob, `${ver.ref_number}_v${ver.version_number}.docx`);
      } else {
        const res = await api.getAgreement(id);
        const ver = versionNumber
          ? res.versions.find((v) => v.version_number === versionNumber)
          : res.versions[0];
        if (!ver) return;
        const effectiveSettings = ver.settings_snapshot
          ? {...settings, ...ver.settings_snapshot}
          : settings;
        const built = buildAgreementDocument({
          refNumber: ver.ref_number,
          language: ver.language,
          pageSetup: ver.page_setup,
          data: ver.data,
          clauses: ver.clauses,
          settings: effectiveSettings,
        });
        const blob = await generateAgreementDocxBlob(built);
        triggerBlobDownload(blob, `${ver.ref_number}_v${ver.version_number}.docx`);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'DOCX export failed.');
    }
  }

  async function printVersionPdf(
    kind: 'quotation' | 'agreement',
    id: string,
    versionNumber?: number,
  ) {
    setErrorMsg('');
    try {
      if (kind === 'quotation') {
        const res = await api.getQuotation(id);
        const ver = versionNumber
          ? res.versions.find((v) => v.version_number === versionNumber)
          : res.versions[0];
        if (!ver) return;
        const effectiveSettings = ver.settings_snapshot
          ? {...settings, ...ver.settings_snapshot}
          : settings;
        const built = buildQuotationDocument({
          refNumber: ver.ref_number,
          quotationNo: ver.quotation_no,
          quoteDate: ver.quote_date,
          language: ver.language,
          lengthMode: ver.length_mode,
          answers: ver.answers,
          boqRows: ver.boq_rows,
          extraConfig: ver.extra_config,
          settings: effectiveSettings,
        });
        setPrintPreview({
          kind: 'quotation',
          title: `${ver.ref_number}_v${ver.version_number}`,
          qt: built,
        });
      } else {
        const res = await api.getAgreement(id);
        const ver = versionNumber
          ? res.versions.find((v) => v.version_number === versionNumber)
          : res.versions[0];
        if (!ver) return;
        const effectiveSettings = ver.settings_snapshot
          ? {...settings, ...ver.settings_snapshot}
          : settings;
        const built = buildAgreementDocument({
          refNumber: ver.ref_number,
          language: ver.language,
          pageSetup: ver.page_setup,
          data: ver.data,
          clauses: ver.clauses,
          settings: effectiveSettings,
        });
        setPrintPreview({
          kind: 'agreement',
          title: `${ver.ref_number}_v${ver.version_number}`,
          agr: built,
        });
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'PDF preparation failed.');
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
      <div className="no-print mb-5">
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)]">
          Saved Documents &amp; Version History
        </h1>
        <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
          Search, filter, update status, edit new versions, or download any prior version as DOCX or PDF.
        </p>
      </div>

      {errorMsg && (
        <div className="no-print mb-4 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          {errorMsg}
        </div>
      )}

      {/* Search & Filters */}
      <div className="no-print mb-5 cc-card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, phone, project, or Ref / Quotation No..."
              className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[42px]"
            />
          </div>
          <div>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Date from"
              className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
            />
          </div>
          <div>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Date to"
              className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] p-1 max-w-full">
            {(
              [
                ['all', 'All Documents'],
                ['quotation', 'Quotations'],
                ['customer_agreement', 'Customer Agreements'],
                ['painter_agreement', 'Painter Agreements'],
              ] as const
            ).map(([t, lbl]) => (
              <button
                key={t}
                type="button"
                onClick={() => setDocTypeFilter(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[38px] sm:min-h-[34px] ${
                  docTypeFilter === t
                    ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                    : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] p-1 max-w-full">
            {(['All', 'Draft', 'Final', 'Approved', 'Rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors min-h-[38px] sm:min-h-[34px] ${
                  statusFilter === st
                    ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                    : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Document List */}
      <div className="no-print space-y-3">
        {combinedList.length === 0 ? (
          <div className="cc-card p-10 text-center text-sm text-[var(--cc-text-muted)]">
            No saved documents match your current search or filters.
          </div>
        ) : (
          combinedList.map(({kind, item}) => {
            const isQt = kind === 'quotation';
            const docDate = isQt ? item.quote_date : item.agreement_date;
            const docCode = isQt ? `${item.quotation_no} · ${item.ref_number}` : item.ref_number;
            const versions = isQt ? qtVersionsMap[item.id] : agrVersionsMap[item.id];
            const isExpanded = expandedId === item.id;

            return (
              <div key={`${kind}_${item.id}`} className="cc-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[var(--cc-text-muted)] tabular-nums">
                      <span
                        className={`font-semibold ${
                          isQt ? 'text-[var(--cc-blue)]' : 'text-[var(--cc-magenta)]'
                        }`}
                      >
                        {isQt
                          ? 'Quotation'
                          : (item as AgreementSummary).agreement_category === 'painter'
                            ? 'Painter Agreement'
                            : 'Customer Agreement'}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono">{docCode}</span>
                      <span className="mx-1.5">·</span>
                      <span>{docDate}</span>
                      <span className="mx-1.5">·</span>
                      <span>v{item.current_version}</span>
                      <span className="mx-1.5">·</span>
                      <span>{item.language}</span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-[var(--cc-text)] truncate">
                      {!isQt && (item as AgreementSummary).agreement_category === 'painter'
                        ? (item as AgreementSummary).painter_name || item.client_name || 'Unnamed Painter'
                        : item.client_name || 'Unnamed Client'}
                      {item.project_name ? ` — ${item.project_name}` : ''}
                    </h3>
                    {(item.phone ||
                      (!isQt && (item as AgreementSummary).painter_phone) ||
                      (!isQt && (item as AgreementSummary).work_type)) && (
                      <div className="text-xs text-[var(--cc-text-2)] mt-0.5 tabular-nums">
                        {!isQt && (item as AgreementSummary).painter_phone
                          ? `Painter Phone: ${(item as AgreementSummary).painter_phone}`
                          : item.phone
                            ? `Phone: ${item.phone}`
                            : ''}
                        {!isQt && (item as AgreementSummary).work_type
                          ? ` · Work: ${(item as AgreementSummary).work_type}`
                          : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={item.status}
                      onChange={(e) =>
                        handleStatusChange(kind, item.id, e.target.value as DocumentStatus)
                      }
                      aria-label="Document status"
                      className="cc-input px-2.5 py-2 text-xs font-semibold min-h-[38px]"
                    >
                      <option value="Draft">Draft</option>
                      <option value="Final">Final</option>
                      <option value="Approved">Approved</option>
                      <option value="Rejected">Rejected</option>
                    </select>

                    {isQt && onPreviewQuotation && (
                      <button
                        type="button"
                        onClick={() => onPreviewQuotation(item.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px]"
                      >
                        <Eye className="w-3.5 h-3.5 text-[var(--cc-cyan)]" />
                        Preview
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        isQt ? onEditQuotation(item.id) : onEditAgreement(item.id)
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Open / Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadVersionDocx(kind, item.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      DOCX
                    </button>

                    <button
                      type="button"
                      onClick={() => printVersionPdf(kind, item.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      PDF
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleVersions(kind, item.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[var(--cc-elevated)] border border-[var(--cc-border)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
                    >
                      <History className="w-3.5 h-3.5" />
                      Versions
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-[var(--cc-border-subtle)]">
                    <div className="text-xs font-semibold text-[var(--cc-text-muted)] mb-2">
                      Version History
                    </div>
                    {!versions ? (
                      <p className="text-xs text-[var(--cc-text-muted)]">Loading versions...</p>
                    ) : (
                      <div className="divide-y divide-[var(--cc-border-subtle)]">
                        {versions.map((v) => (
                          <div
                            key={v.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[var(--cc-text)]">
                                Version {v.version_number}
                              </span>
                              <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                              <span className="text-[var(--cc-text-2)]">{v.status}</span>
                              <span className="mx-1.5 text-[var(--cc-text-muted)]">·</span>
                              <span className="text-[var(--cc-text-muted)]">
                                {new Date(v.created_at).toLocaleString()}
                              </span>
                              {v.version_note && (
                                <span className="ml-2 text-[var(--cc-text-2)]">
                                  ({v.version_note})
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  downloadVersionDocx(kind, item.id, v.version_number)
                                }
                                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 font-medium text-[var(--cc-text)] min-h-[36px] sm:min-h-0"
                              >
                                Download DOCX
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  printVersionPdf(kind, item.id, v.version_number)
                                }
                                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 font-medium text-[var(--cc-text)] min-h-[36px] sm:min-h-0"
                              >
                                Print PDF
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Offscreen print target for react-to-print */}
      {printPreview && (
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
        >
          <div ref={printSheetRef}>
            <DocumentPreviewSheet
              type={printPreview.kind}
              quotationDoc={printPreview.qt}
              agreementDoc={printPreview.agr}
              scale={1}
            />
          </div>
        </div>
      )}
    </div>
  );
};
