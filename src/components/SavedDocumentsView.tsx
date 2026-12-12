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

interface Props {
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  settings: DocumentCustomizationSettings;
  onEditQuotation: (id: string) => void;
  onPreviewQuotation?: (id: string) => void;
  onEditAgreement: (id: string) => void;
  onRefresh: () => void;
}

export const SavedDocumentsView: React.FC<Props> = ({
  quotations,
  agreements,
  settings,
  onEditQuotation,
  onPreviewQuotation,
  onEditAgreement,
  onRefresh,
}) => {
  const [docTypeFilter, setDocTypeFilter] = useState<'all' | 'quotation' | 'agreement'>('all');
  const [statusFilter, setStatusFilter] = useState<'All' | DocumentStatus>('All');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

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

    if (docTypeFilter !== 'agreement') {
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
        if (statusFilter !== 'All' && a.status !== statusFilter) continue;
        if (dateFrom && a.agreement_date < dateFrom) continue;
        if (dateTo && a.agreement_date > dateTo) continue;
        if (qLower) {
          const hay = [a.ref_number, a.quotation_ref, a.client_name, a.phone, a.project_name]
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
      } else {
        await api.updateAgreementStatus(id, newStatus);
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
        const built = buildQuotationDocument({
          refNumber: ver.ref_number,
          quotationNo: ver.quotation_no,
          quoteDate: ver.quote_date,
          language: ver.language,
          lengthMode: ver.length_mode,
          answers: ver.answers,
          boqRows: ver.boq_rows,
          extraConfig: ver.extra_config,
          settings,
        });
        const blob = await generateQuotationDocxBlob(built);
        triggerBlobDownload(blob, `${ver.ref_number}_v${ver.version_number}.docx`);
      } else {
        const res = await api.getAgreement(id);
        const ver = versionNumber
          ? res.versions.find((v) => v.version_number === versionNumber)
          : res.versions[0];
        if (!ver) return;
        const built = buildAgreementDocument({
          refNumber: ver.ref_number,
          language: ver.language,
          pageSetup: ver.page_setup,
          data: ver.data,
          clauses: ver.clauses,
          settings,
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
        const built = buildQuotationDocument({
          refNumber: ver.ref_number,
          quotationNo: ver.quotation_no,
          quoteDate: ver.quote_date,
          language: ver.language,
          lengthMode: ver.length_mode,
          answers: ver.answers,
          boqRows: ver.boq_rows,
          extraConfig: ver.extra_config,
          settings,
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
        const built = buildAgreementDocument({
          refNumber: ver.ref_number,
          language: ver.language,
          pageSetup: ver.page_setup,
          data: ver.data,
          clauses: ver.clauses,
          settings,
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
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-12">
      <div className="no-print mb-5">
        <h1 className="text-xl font-bold text-[#0F3557] dark:text-white">
          Saved Documents & Version History
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Search, filter, update status, edit new versions, or download any prior version as DOCX or PDF.
        </p>
      </div>

      {errorMsg && (
        <div className="no-print mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Search & Filters */}
      <div className="no-print mb-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, phone, project, or Ref / Quotation No..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-2 text-sm min-h-[42px]"
            />
          </div>
          <div>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Date from"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
            />
          </div>
          <div>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Date to"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(['all', 'quotation', 'agreement'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setDocTypeFilter(t)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                  docTypeFilter === t
                    ? 'bg-white dark:bg-slate-900 text-[#0F3557] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t === 'all' ? 'All Documents' : t === 'quotation' ? 'Quotations' : 'Agreements'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(['All', 'Draft', 'Final', 'Approved', 'Rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-900 text-[#0F3557] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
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
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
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
              <div
                key={`${kind}_${item.id}`}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-semibold text-[#0F3557] dark:text-slate-200">
                        {isQt ? 'Quotation' : 'Agreement'}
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
                    <h3 className="mt-1 text-base font-bold text-[#14202E] dark:text-white truncate">
                      {item.client_name || 'Unnamed Client'}
                      {item.project_name ? ` — ${item.project_name}` : ''}
                    </h3>
                    {item.phone && (
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        Phone: {item.phone}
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
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold min-h-[38px]"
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
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0F3557]/30 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-[#0F3557] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 min-h-[38px]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        isQt ? onEditQuotation(item.id) : onEditAgreement(item.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-[#0F3557] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[38px]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Open / Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadVersionDocx(kind, item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[38px]"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      DOCX
                    </button>

                    <button
                      type="button"
                      onClick={() => printVersionPdf(kind, item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[38px]"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      PDF
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleVersions(kind, item.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 min-h-[38px]"
                    >
                      <History className="w-3.5 h-3.5" />
                      Versions
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-500 mb-2">
                      Version History
                    </div>
                    {!versions ? (
                      <p className="text-xs text-slate-400">Loading versions...</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {versions.map((v) => (
                          <div
                            key={v.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[#0F3557] dark:text-white">
                                Version {v.version_number}
                              </span>
                              <span className="mx-1.5 text-slate-400">·</span>
                              <span>{v.status}</span>
                              <span className="mx-1.5 text-slate-400">·</span>
                              <span className="text-slate-500">
                                {new Date(v.created_at).toLocaleString()}
                              </span>
                              {v.version_note && (
                                <span className="ml-2 text-slate-500">({v.version_note})</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  downloadVersionDocx(kind, item.id, v.version_number)
                                }
                                className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                Download DOCX
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  printVersionPdf(kind, item.id, v.version_number)
                                }
                                className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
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
