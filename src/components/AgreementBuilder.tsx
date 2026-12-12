import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Eye,
  FileDown,
  FileEdit,
  History,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {DEFAULT_AGREEMENT_CLAUSES} from '../data/defaultSettings';
import {api} from '../lib/api';
import {arrVal, buildAgreementDocument, localizeList, localizeOption, strVal} from '../lib/docModel';
import {generateAgreementDocxBlob, triggerBlobDownload} from '../lib/docxBuilder';
import {convertBuiltAgreementToEditable} from '../lib/editableDocModel';
import {exportEditedSnapshotToDocx} from '../lib/editedDocxExporter';
import type {
  AgreementClause,
  AgreementData,
  AgreementPageSetup,
  AgreementSummary,
  AgreementVersion,
  CustomerRecord,
  DocumentCustomizationSettings,
  DocumentLanguage,
  DocumentStatus,
  EditableDocumentSnapshot,
  QuotationSummary,
  QuotationVersion,
} from '../types';
import {DocumentPreviewSheet} from './DocumentPreviewSheet';
import {WordDocumentEditor} from './WordDocumentEditor';

interface Props {
  editingId: string | null;
  quotations: QuotationSummary[];
  customers: CustomerRecord[];
  settings: DocumentCustomizationSettings;
  onSaved: (agr: AgreementSummary) => void;
  onBack: () => void;
}

function makeEmptyAgreementData(settings: DocumentCustomizationSettings): AgreementData {
  return {
    quotationId: null,
    quotationRef: '',
    quotationNo: '',
    quotationDate: '',
    quotationVersion: null,
    agreementDate: new Date().toISOString().slice(0, 10),
    placeOfAgreement: 'Chattogram',
    firstPartyName: '',
    firstPartyDesignation: '',
    firstPartyFatherName: '',
    firstPartyNid: '',
    firstPartyPhone: '',
    firstPartyAddress: '',
    secondPartyCompany: settings.companyName,
    secondPartyRep: settings.signatoryName,
    secondPartyDesignation: settings.signatoryTitle,
    secondPartyAddress: settings.officeAddress,
    projectName: '',
    projectAddress: '',
    scopeSummary: '',
    specificationsSummary: '',
    boqRows: [],
    subtotal: '',
    discount: '',
    vatTreatment: '',
    vatNote: '',
    grandTotal: '',
    amountInWords: '',
    startDate: '',
    workDuration: '',
    bookingAdvanceAmount: '',
    paymentConditions: '',
    materialsAndResponsibilities: '',
    warrantyConditions: '',
    additionalTerms: '',
    annexureReferences: '',
    witness1: {name: '', address: '', nid: ''},
    witness2: {name: '', address: '', nid: ''},
    stampTopMarginMm: 70,
    isDraftReviewedByUser: false,
  };
}

export const AgreementBuilder: React.FC<Props> = ({
  editingId,
  quotations,
  customers,
  settings,
  onSaved,
  onBack,
}) => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [agreementId, setAgreementId] = useState<string | null>(editingId);
  const [versions, setVersions] = useState<AgreementVersion[]>([]);
  const [viewingVersion, setViewingVersion] = useState<number | null>(null);

  const [refNumber, setRefNumber] = useState('');
  const [status, setStatus] = useState<DocumentStatus>('Draft');
  const [language, setLanguage] = useState<DocumentLanguage>('Bangla');
  const [pageSetup, setPageSetup] = useState<AgreementPageSetup>(
    settings.defaultAgreementPageSetup || 'stamp_paper',
  );
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [versionNote, setVersionNote] = useState('');

  const [data, setData] = useState<AgreementData>(() => makeEmptyAgreementData(settings));
  const [clauses, setClauses] = useState<AgreementClause[]>(() =>
    DEFAULT_AGREEMENT_CLAUSES.map((c) => ({...c})),
  );

  const [activeTab, setActiveTab] = useState<'form' | 'preview'>('form');
  const [showVersionDrawer, setShowVersionDrawer] = useState(false);
  const [isWordEditing, setIsWordEditing] = useState(false);

  useEffect(() => {
    let active = true;
    async function init() {
      if (editingId) {
        setLoading(true);
        try {
          const res = await api.getAgreement(editingId);
          if (!active) return;
          setAgreementId(res.agreement.id);
          setVersions(res.versions);
          const latest = res.versions[0];
          if (latest) {
            loadVersionIntoState(latest, res.agreement.customer_id);
          }
        } catch (e) {
          if (active) setErrorMsg(e instanceof Error ? e.message : 'Failed to load agreement.');
        } finally {
          if (active) setLoading(false);
        }
      } else {
        setAgreementId(null);
        setVersions([]);
        setViewingVersion(null);
        try {
          const res = await api.getNextRef('agreement', settings.defaultAreaCode || 'cc', todayIso);
          if (!active) return;
          setRefNumber(res.ref_number);
        } catch {
          // Offline fallback
        }
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [editingId]);

  function loadVersionIntoState(v: AgreementVersion, custId: string | null) {
    setViewingVersion(v.version_number);
    setCustomerId(custId);
    setRefNumber(v.ref_number);
    setStatus(v.status);
    setLanguage(v.language);
    setPageSetup(v.page_setup);
    setData({...makeEmptyAgreementData(settings), ...v.data});
    setClauses(Array.isArray(v.clauses) && v.clauses.length > 0 ? v.clauses : DEFAULT_AGREEMENT_CLAUSES);
    setVersionNote('');
  }

  async function handleImportQuotation(qId: string) {
    if (!qId) return;
    setErrorMsg('');
    try {
      const res = await api.getQuotation(qId);
      const q = res.quotation;
      const v: QuotationVersion | undefined = res.versions[0];
      if (!v) return;

      const ans = v.answers || {};
      const linkedCustomer = q.customer_id
        ? customers.find((c) => c.id === q.customer_id)
        : undefined;

      const works = arrVal(ans.works);
      const scopeParts: string[] = [];
      if (works.length > 0) scopeParts.push(`Works: ${localizeList(works, language)}`);
      if (strVal(ans.included)) scopeParts.push(`Included: ${strVal(ans.included)}`);
      if (strVal(ans.excl)) scopeParts.push(`Excluded: ${strVal(ans.excl)}`);

      const specParts: string[] = [];
      if (strVal(ans.opts)) specParts.push(`Options/Coats: ${strVal(ans.opts)}`);
      if (strVal(ans.coat_schedule)) specParts.push(`Coat Schedule: ${strVal(ans.coat_schedule)}`);
      if (strVal(ans.paint_brand)) specParts.push(`Brand/Products: ${strVal(ans.paint_brand)}`);
      if (strVal(ans.wp_system)) specParts.push(`Waterproofing System: ${strVal(ans.wp_system)}`);
      if (strVal(ans.wp_layers)) specParts.push(`Waterproofing Layers: ${strVal(ans.wp_layers)}`);

      const matParts: string[] = [];
      if (strVal(ans.mat)) matParts.push(`Materials: ${strVal(ans.mat)}`);
      if (strVal(ans.labour)) matParts.push(`Labour: ${localizeOption(strVal(ans.labour), language)}`);
      if (strVal(ans.scaf)) matParts.push(`Scaffolding: ${localizeOption(strVal(ans.scaf), language)}`);
      if (strVal(ans.util)) matParts.push(`Utilities/Storage: ${localizeOption(strVal(ans.util), language)}`);

      const payParts: string[] = [];
      if (strVal(ans.pay)) payParts.push(localizeOption(strVal(ans.pay), language));
      if (strVal(ans.paynote)) payParts.push(strVal(ans.paynote));

      const warrParts: string[] = [];
      if (strVal(ans.warr)) warrParts.push(localizeOption(strVal(ans.warr), language));
      if (strVal(ans.warrnote)) warrParts.push(strVal(ans.warrnote));
      if (strVal(ans.warr_excl)) warrParts.push(`Exclusions: ${strVal(ans.warr_excl)}`);

      setCustomerId(q.customer_id);
      setData((prev) => ({
        ...prev,
        quotationId: q.id,
        quotationRef: v.ref_number,
        quotationNo: v.quotation_no,
        quotationDate: v.quote_date,
        quotationVersion: v.version_number,
        firstPartyName: strVal(ans.client) || q.client_name || linkedCustomer?.name || '',
        firstPartyDesignation: linkedCustomer?.designation || '',
        firstPartyFatherName: linkedCustomer?.father_name || '',
        firstPartyNid: linkedCustomer?.nid || '',
        firstPartyPhone: strVal(ans.phone) || q.phone || linkedCustomer?.phone || '',
        firstPartyAddress: strVal(ans.address) || linkedCustomer?.address || '',
        projectName: strVal(ans.project) || q.project_name || '',
        projectAddress: strVal(ans.address) || '',
        scopeSummary: scopeParts.join('\n'),
        specificationsSummary: specParts.join('\n'),
        boqRows: Array.isArray(v.boq_rows) ? v.boq_rows : [],
        subtotal: strVal(ans.subtotal),
        discount: strVal(ans.discount),
        vatTreatment: strVal(ans.vat) ? localizeOption(strVal(ans.vat), language) : '',
        vatNote: strVal(ans.taxnote),
        grandTotal: strVal(ans.grand),
        amountInWords: strVal(ans.words),
        startDate: strVal(ans.start),
        workDuration: strVal(ans.dur),
        paymentConditions: payParts.join(' — '),
        materialsAndResponsibilities: matParts.join('\n'),
        warrantyConditions: warrParts.join('\n'),
        additionalTerms: strVal(ans.terms),
        annexureReferences: `Annexure A: Quotation ${v.quotation_no} (Ref: ${v.ref_number}, v${v.version_number})`,
      }));
      setSuccessMsg(`Transferred details verbatim from Quotation ${v.quotation_no} (v${v.version_number}).`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load quotation data.');
    }
  }

  const builtDoc = useMemo(
    () =>
      buildAgreementDocument({
        refNumber: refNumber || 'CC/AGR/DRAFT',
        language,
        pageSetup,
        data,
        clauses,
        settings,
      }),
    [refNumber, language, pageSetup, data, clauses, settings],
  );

  async function handleSave(
    targetStatus?: DocumentStatus,
    noteOverride?: string,
    dataOverride?: AgreementData,
  ): Promise<boolean> {
    setErrorMsg('');
    setSuccessMsg('');
    const effectiveStatus = targetStatus || status;
    const effectiveData = dataOverride ?? data;

    if (effectiveStatus === 'Final') {
      if (!effectiveData.isDraftReviewedByUser) {
        setErrorMsg(
          'Please review the editable agreement clauses and check "I have reviewed all agreement terms and clauses" before marking Final.',
        );
        return false;
      }
      if (!effectiveData.firstPartyName.trim()) {
        setErrorMsg('First Party (Client / Owner) name is required before marking Final.');
        return false;
      }
    }

    if (!refNumber.trim()) {
      setErrorMsg('Agreement reference number is required.');
      return false;
    }

    setSaving(true);
    try {
      const res = await api.saveAgreement({
        id: agreementId || undefined,
        ref_number: refNumber.trim(),
        quotation_id: effectiveData.quotationId,
        quotation_ref: effectiveData.quotationRef,
        quotation_version: effectiveData.quotationVersion,
        customer_id: customerId,
        client_name: effectiveData.firstPartyName.trim(),
        phone: effectiveData.firstPartyPhone.trim(),
        project_name: effectiveData.projectName.trim(),
        agreement_date: effectiveData.agreementDate || todayIso,
        status: effectiveStatus,
        language,
        page_setup: pageSetup,
        data: effectiveData,
        clauses,
        version_note:
          noteOverride?.trim() ||
          versionNote.trim() ||
          (agreementId ? 'Updated agreement' : 'Initial version'),
      });
      setAgreementId(res.agreement.id);
      setStatus(effectiveStatus);
      if (dataOverride) setData(dataOverride);
      setVersionNote('');
      const detail = await api.getAgreement(res.agreement.id);
      setVersions(detail.versions);
      setViewingVersion(res.version_number);
      onSaved(res.agreement);
      setSuccessMsg(`Saved Agreement ${res.agreement.ref_number} (Version ${res.version_number}).`);
      return true;
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to save agreement.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadDocx(snapshotOverride?: EditableDocumentSnapshot) {
    setErrorMsg('');
    try {
      const activeEdited = snapshotOverride ?? data.editedDocument;
      const blob = activeEdited
        ? await exportEditedSnapshotToDocx(activeEdited)
        : await generateAgreementDocxBlob(builtDoc);
      const safeName = (data.projectName || data.firstPartyName || refNumber || 'Agreement')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 40);
      triggerBlobDownload(blob, `${safeName}_Agreement_${refNumber}_v${viewingVersion || 1}.docx`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to generate agreement DOCX.');
    }
  }

  function handlePrintPdf() {
    setActiveTab('preview');
    setTimeout(() => {
      window.print();
    }, 200);
  }

  function moveClause(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= clauses.length) return;
    setClauses((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 text-center text-sm text-slate-500">
        Loading agreement...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-4 md:pb-12">
      {/* Top Action Bar */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div>
            <h1 className="text-lg md:text-xl font-bold text-[#0F3557] dark:text-white">
              {agreementId ? `Edit Agreement · ${refNumber}` : 'New Agreement'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {viewingVersion ? `Version ${viewingVersion} of ${versions.length}` : 'Separate contract workflow from saved quotations'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] ${
                activeTab === 'form'
                  ? 'bg-white dark:bg-slate-900 text-[#0F3557] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Agreement Details
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] ${
                activeTab === 'preview'
                  ? 'bg-white dark:bg-slate-900 text-[#0F3557] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Document Preview
            </button>
          </div>

          {versions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowVersionDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 min-h-[40px]"
            >
              <History className="w-4 h-4" />
              Versions ({versions.length})
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setActiveTab('preview');
              setIsWordEditing(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3557] bg-[#0F3557]/8 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-[#0F3557] dark:text-orange-400 hover:bg-[#0F3557]/15 min-h-[40px]"
          >
            <FileEdit className="w-4 h-4" />
            Edit Document
          </button>

          <button
            type="button"
            onClick={() => handleDownloadDocx()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3557] dark:border-slate-600 px-3.5 py-2 text-xs font-semibold text-[#0F3557] dark:text-slate-100 hover:bg-slate-50 min-h-[40px]"
          >
            <FileDown className="w-4 h-4" />
            DOCX
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 min-h-[40px]"
          >
            <Printer className="w-4 h-4" />
            PDF / Print
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26A10] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d95b09] disabled:opacity-60 min-h-[40px]"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : agreementId ? 'Save New Version' : 'Save Agreement'}
          </button>
        </div>
      </div>

      {/* Legal Draft Warning Notice (Mandatory) */}
      <div className="no-print mb-4 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-1.5 font-semibold mb-1">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Editable Draft Agreement Notice — Legal Review Required
        </div>
        <p>
          These agreement clauses are editable working drafts and are not an independently verified legal master contract. Review all clauses, personal details, and stamp-paper settings carefully (and consult a Bangladeshi lawyer where needed) before final use.
        </p>
      </div>

      {errorMsg && (
        <div className="no-print mb-4 rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-sm text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="no-print mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-900 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Version Drawer */}
      {showVersionDrawer && versions.length > 0 && (
        <div className="no-print mb-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
              Agreement Version History
            </h2>
            <button
              type="button"
              onClick={() => setShowVersionDrawer(false)}
              className="text-xs text-slate-500"
            >
              Close
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {versions.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <div>
                  <span className="font-semibold text-[#0F3557] dark:text-white">
                    Version {v.version_number}
                  </span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span>{v.status}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span className="text-slate-500">{new Date(v.created_at).toLocaleString()}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    loadVersionIntoState(v, customerId);
                    setShowVersionDrawer(false);
                  }}
                  className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {viewingVersion === v.version_number ? 'Currently Loaded' : 'Load Version'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'form' && (
        <div className="no-print space-y-5">
          {/* Step 1: Load from Saved Quotation */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white mb-1">
              1. Load From Saved Quotation
            </h2>
            <p className="text-xs text-slate-500 mb-3">
              Select a saved quotation to transfer customer, project, scope, specifications, and manually entered financial values verbatim.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Saved Quotation
                </label>
                <select
                  value={data.quotationId || ''}
                  onChange={(e) => handleImportQuotation(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="">-- Select a saved quotation --</option>
                  {quotations.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.quotation_no} · {q.client_name || 'Unnamed'} ({q.project_name || q.ref_number}) [v{q.current_version}]
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Agreement Ref
                  </label>
                  <input
                    type="text"
                    value={refNumber}
                    onChange={(e) => setRefNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm font-mono tabular-nums min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DocumentStatus)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Final">Final</option>
                    <option value="Approved">Approved</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as DocumentLanguage)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="Bangla">Bangla / বাংলা</option>
                  <option value="English">English</option>
                  <option value="Both">Both / দুটোই</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Page Setup
                </label>
                <select
                  value={pageSetup}
                  onChange={(e) => setPageSetup(e.target.value as AgreementPageSetup)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="stamp_paper">Stamp Paper (210×337mm + A4)</option>
                  <option value="letterhead_a4">COLOUR CAT Letterhead (A4)</option>
                </select>
              </div>
              {pageSetup === 'stamp_paper' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Page 1 Stamp Top Margin (mm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={140}
                    value={data.stampTopMarginMm}
                    onChange={(e) =>
                      setData((d) => ({...d, stampTopMarginMm: Number(e.target.value) || 70}))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums min-h-[42px]"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Agreement Date
                </label>
                <input
                  type="date"
                  value={data.agreementDate}
                  onChange={(e) => setData((d) => ({...d, agreementDate: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
          </section>

          {/* Step 2: Parties & Agreement-Specific Information */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white mb-3">
              2. Parties, Place & Identification Details (Leave blank if unknown — never invented)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Place of Agreement
                </label>
                <input
                  type="text"
                  value={data.placeOfAgreement}
                  onChange={(e) => setData((d) => ({...d, placeOfAgreement: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  First Party Name (Owner / Client)
                </label>
                <input
                  type="text"
                  value={data.firstPartyName}
                  onChange={(e) => setData((d) => ({...d, firstPartyName: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  First Party Designation
                </label>
                <input
                  type="text"
                  value={data.firstPartyDesignation}
                  onChange={(e) => setData((d) => ({...d, firstPartyDesignation: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Father&apos;s Name (if applicable)
                </label>
                <input
                  type="text"
                  value={data.firstPartyFatherName}
                  onChange={(e) => setData((d) => ({...d, firstPartyFatherName: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  NID Number (if applicable)
                </label>
                <input
                  type="text"
                  value={data.firstPartyNid}
                  onChange={(e) => setData((d) => ({...d, firstPartyNid: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  First Party Phone
                </label>
                <input
                  type="text"
                  value={data.firstPartyPhone}
                  onChange={(e) => setData((d) => ({...d, firstPartyPhone: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  First Party Address
                </label>
                <input
                  type="text"
                  value={data.firstPartyAddress}
                  onChange={(e) => setData((d) => ({...d, firstPartyAddress: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Second Party Representative
                </label>
                <input
                  type="text"
                  value={data.secondPartyRep}
                  onChange={(e) => setData((d) => ({...d, secondPartyRep: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  value={data.projectName}
                  onChange={(e) => setData((d) => ({...d, projectName: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Annexure References
                </label>
                <input
                  type="text"
                  value={data.annexureReferences}
                  onChange={(e) => setData((d) => ({...d, annexureReferences: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
          </section>

          {/* Step 3: Scope, Schedule & Manually Entered Financials */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white mb-1">
              3. Work Scope, Financials & Payment Conditions (Verbatim — No Calculations)
            </h2>
            <p className="text-xs text-slate-500 mb-3">
              Transferred from quotation when linked. You may edit any field manually.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Scope Summary
                </label>
                <textarea
                  rows={3}
                  value={data.scopeSummary}
                  onChange={(e) => setData((d) => ({...d, scopeSummary: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Specifications Summary
                </label>
                <textarea
                  rows={3}
                  value={data.specificationsSummary}
                  onChange={(e) => setData((d) => ({...d, specificationsSummary: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={data.startDate}
                  onChange={(e) => setData((d) => ({...d, startDate: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Work Duration
                </label>
                <input
                  type="text"
                  value={data.workDuration}
                  onChange={(e) => setData((d) => ({...d, workDuration: e.target.value}))}
                  placeholder="e.g. 30 days"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Contract Grand Total (BDT — manual)
                </label>
                <input
                  type="text"
                  value={data.grandTotal}
                  onChange={(e) => setData((d) => ({...d, grandTotal: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Amount in Words (manual)
                </label>
                <input
                  type="text"
                  value={data.amountInWords}
                  onChange={(e) => setData((d) => ({...d, amountInWords: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Booking / Advance Amount (manual)
                </label>
                <input
                  type="text"
                  value={data.bookingAdvanceAmount}
                  onChange={(e) => setData((d) => ({...d, bookingAdvanceAmount: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  VAT / Tax Note
                </label>
                <input
                  type="text"
                  value={data.vatTreatment}
                  onChange={(e) => setData((d) => ({...d, vatTreatment: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Payment Conditions & Installment Schedule
                </label>
                <textarea
                  rows={2}
                  value={data.paymentConditions}
                  onChange={(e) => setData((d) => ({...d, paymentConditions: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Materials & Responsibilities
                </label>
                <textarea
                  rows={2}
                  value={data.materialsAndResponsibilities}
                  onChange={(e) =>
                    setData((d) => ({...d, materialsAndResponsibilities: e.target.value}))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Warranty Conditions
                </label>
                <textarea
                  rows={2}
                  value={data.warrantyConditions}
                  onChange={(e) => setData((d) => ({...d, warrantyConditions: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Additional Terms
                </label>
                <textarea
                  rows={2}
                  value={data.additionalTerms}
                  onChange={(e) => setData((d) => ({...d, additionalTerms: e.target.value}))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </section>

          {/* Step 4: Witnesses */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white mb-3">
              4. Witness Details
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(['witness1', 'witness2'] as const).map((wk, idx) => (
                <div key={wk} className="space-y-2 rounded-lg border border-slate-100 dark:border-slate-800 p-3">
                  <div className="text-xs font-bold text-[#0F3557] dark:text-slate-200">
                    Witness {idx + 1}
                  </div>
                  <input
                    type="text"
                    placeholder="Full name"
                    value={data[wk].name}
                    onChange={(e) =>
                      setData((d) => ({...d, [wk]: {...d[wk], name: e.target.value}}))
                    }
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Address"
                    value={data[wk].address}
                    onChange={(e) =>
                      setData((d) => ({...d, [wk]: {...d[wk], address: e.target.value}}))
                    }
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="NID number"
                    value={data[wk].nid}
                    onChange={(e) =>
                      setData((d) => ({...d, [wk]: {...d[wk], nid: e.target.value}}))
                    }
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Step 5: Editable Agreement Clauses */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
                  5. Editable Agreement Clauses (Draft — Review Before Final Use)
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  setClauses((prev) => [
                    ...prev,
                    {
                      id: `cl_${Date.now().toString(36)}`,
                      headingEn: `${prev.length + 1}. Additional Clause`,
                      headingBn: `${prev.length + 1}. অতিরিক্ত শর্ত`,
                      bodyEn: '',
                      bodyBn: '',
                      enabled: true,
                      isDraftUnverified: true,
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3557] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0a2742]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Clause
              </button>
            </div>

            <div className="space-y-3">
              {clauses.map((cl, idx) => (
                <div
                  key={cl.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 bg-slate-50/50 dark:bg-slate-800/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cl.enabled}
                        onChange={(e) =>
                          setClauses((prev) =>
                            prev.map((c) =>
                              c.id === cl.id ? {...c, enabled: e.target.checked} : c,
                            ),
                          )
                        }
                      />
                      <span>Include Clause</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => moveClause(idx, -1)}
                        className="rounded border border-slate-200 dark:border-slate-700 p-1.5 hover:bg-white dark:hover:bg-slate-900"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveClause(idx, 1)}
                        className="rounded border border-slate-200 dark:border-slate-700 p-1.5 hover:bg-white dark:hover:bg-slate-900"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setClauses((prev) => prev.filter((c) => c.id !== cl.id))}
                        className="rounded border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                        title="Remove Clause"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div>
                      <input
                        type="text"
                        value={cl.headingEn}
                        onChange={(e) =>
                          setClauses((prev) =>
                            prev.map((c) =>
                              c.id === cl.id ? {...c, headingEn: e.target.value} : c,
                            ),
                          )
                        }
                        placeholder="English heading"
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold mb-1.5"
                      />
                      <textarea
                        rows={2}
                        value={cl.bodyEn}
                        onChange={(e) =>
                          setClauses((prev) =>
                            prev.map((c) => (c.id === cl.id ? {...c, bodyEn: e.target.value} : c)),
                          )
                        }
                        placeholder="English clause text"
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        value={cl.headingBn}
                        onChange={(e) =>
                          setClauses((prev) =>
                            prev.map((c) =>
                              c.id === cl.id ? {...c, headingBn: e.target.value} : c,
                            ),
                          )
                        }
                        placeholder="বাংলা শিরোনাম"
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold mb-1.5"
                      />
                      <textarea
                        rows={2}
                        value={cl.bodyBn}
                        onChange={(e) =>
                          setClauses((prev) =>
                            prev.map((c) => (c.id === cl.id ? {...c, bodyBn: e.target.value} : c)),
                          )
                        }
                        placeholder="বাংলা ধারার বিবরণ"
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Review Confirmation & Save Footer */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={data.isDraftReviewedByUser}
                onChange={(e) =>
                  setData((d) => ({...d, isDraftReviewedByUser: e.target.checked}))
                }
                className="mt-0.5 rounded border-slate-300 text-[#0F3557]"
              />
              <span>
                I have reviewed all agreement clauses, party details, financial amounts, and stamp-paper settings before finalizing or downloading.
              </span>
            </label>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Version Note (Optional)
                </label>
                <input
                  type="text"
                  value={versionNote}
                  onChange={(e) => setVersionNote(e.target.value)}
                  placeholder="Describe edits made..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 min-h-[44px]"
                >
                  <Eye className="w-4 h-4" />
                  Review Agreement
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave('Final')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3557] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0a2742] min-h-[44px]"
                >
                  Save as Final
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26A10] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#d95b09] min-h-[44px]"
                >
                  <Save className="w-4 h-4" />
                  {agreementId ? 'Save New Version' : 'Save Agreement'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'preview' && (
        <div>
          <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Previewing Agreement ({language} ·{' '}
              {pageSetup === 'stamp_paper'
                ? `Stamp Paper 210×337mm Page 1 (${data.stampTopMarginMm}mm top margin) + A4`
                : 'COLOUR CAT Letterhead A4'}
              ).
              {data.editedDocument && (
                <span className="ml-2 font-semibold text-amber-700 dark:text-amber-300">
                  · Custom Word-Editor Edits Active
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {data.editedDocument && (
                <button
                  type="button"
                  onClick={() => setData((d) => ({...d, editedDocument: undefined}))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset to Generated
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsWordEditing(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3557] bg-[#0F3557]/8 px-3.5 py-2 text-xs font-bold text-[#0F3557] dark:text-orange-400 hover:bg-[#0F3557]/15"
              >
                <FileEdit className="w-4 h-4" />
                Edit Document
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDocx()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3557] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0a2742]"
              >
                <FileDown className="w-4 h-4" />
                Download Editable DOCX
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26A10] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#d95b09]"
              >
                <Printer className="w-4 h-4" />
                Save Print-Ready PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto pb-6">
            <DocumentPreviewSheet
              type="agreement"
              agreementDoc={builtDoc}
              editedSnapshot={data.editedDocument}
            />
          </div>
        </div>
      )}

      {isWordEditing && (
        <WordDocumentEditor
          sourceType="agreement"
          docId={agreementId}
          documentTitle={`${refNumber || 'Agreement'} · Document Editor`}
          initialSnapshot={data.editedDocument || convertBuiltAgreementToEditable(builtDoc)}
          canRecoverOriginal
          onRecoverOriginal={() => convertBuiltAgreementToEditable(builtDoc)}
          onSaveDraft={async (snap, note) =>
            handleSave(status, note, {...data, editedDocument: snap})
          }
          onFinalize={async (snap, note) =>
            handleSave('Final', note, {...data, isDraftReviewedByUser: true, editedDocument: snap})
          }
          onExportDocx={async (snap) => {
            await handleDownloadDocx(snap);
          }}
          onPrintPdf={(snap) => {
            setData((d) => ({...d, editedDocument: snap}));
            setIsWordEditing(false);
            setActiveTab('preview');
            setTimeout(() => window.print(), 240);
          }}
          onPreviewSnapshot={(snap) => {
            setData((d) => ({...d, editedDocument: snap}));
            setIsWordEditing(false);
            setActiveTab('preview');
          }}
          onClose={() => setIsWordEditing(false)}
          saving={saving}
        />
      )}
    </div>
  );
};
