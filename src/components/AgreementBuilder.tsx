import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useReactToPrint} from 'react-to-print';
import {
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
import {getDhakaDateStr} from '../lib/dhakaTime';
import {arrVal, buildAgreementDocument, localizeList, localizeOption, strVal} from '../lib/docModel';
import {generateAgreementDocxBlob, triggerBlobDownload} from '../lib/docxBuilder';
import {convertBuiltAgreementToEditable} from '../lib/editableDocModel';
import {exportEditedSnapshotToDocx} from '../lib/editedDocxExporter';
import {
  clampIntRange,
  hasSnapshotChanged,
  reconcileLinkedChildId,
  validatePhoneOptional,
} from '../lib/formValidation';
import {useBeforeUnloadGuard} from '../lib/useUnsavedGuard';
import type {
  AgreementCategory,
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
  ProjectRecord,
  QuotationSummary,
  QuotationVersion,
  WorkerRecord,
} from '../types';
import {A4_WIDTH_PX, DocumentPreviewSheet} from './DocumentPreviewSheet';
import {WordDocumentEditor} from './WordDocumentEditor';

const DEFAULT_PAINTER_AGREEMENT_CLAUSES: AgreementClause[] = [
  {
    id: 'pcl_1',
    headingEn: '1. Scope of Workforce Assignment',
    headingBn: '১. কাজের পরিধি ও দায়িত্ব',
    bodyEn:
      'The Head Painter / Workforce Partner agrees to execute the assigned painting, surface preparation, waterproofing, or decorative application strictly in accordance with COLOUR CAT site instructions and supervision.',
    bodyBn:
      'হেড পেইন্টার / কর্মী টিম COLOUR CAT-এর সাইট নির্দেশনা ও তদারকি অনুযায়ী পেইন্টিং, সারফেস প্রস্তুতি, ওয়াটারপ্রুফিং বা ডেকোরেশন কাজ যথাযথভাবে সম্পন্ন করবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'pcl_2',
    headingEn: '2. Labour Rate & Running Bill Settlement',
    headingBn: '২. মজুরি হার ও বিল পরিশোধের শর্ত',
    bodyEn:
      'Workforce rates and running payments shall follow the manually agreed rate schedule and completed measurement verified on site by COLOUR CAT supervisor.',
    bodyBn:
      'সাইট সুপারভাইজারের যৌথ পরিমাপ ও অনুমোদনের ভিত্তিতে নির্ধারিত চুক্তিমূল্য/মজুরি হার অনুযায়ী রানিং ও চূড়ান্ত বিল পরিশোধ করা হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'pcl_3',
    headingEn: '3. Material Handling, Safety & House Rules',
    headingBn: '৩. মালামাল সংরক্ষণ, নিরাপত্তা ও সাইট শৃঙ্খলা',
    bodyEn:
      'The workforce team shall prevent material wastage, keep client premises clean, wear required safety gear on scaffolding/ladders, and maintain courteous conduct at the client property.',
    bodyBn:
      'মালামালের অপচয় রোধ, ক্লায়েন্টের বাসা/ভবন পরিচ্ছন্ন রাখা, স্ক্যাফোল্ডিং ও উঁচু কাজে নিরাপত্তা সরঞ্জাম ব্যবহার এবং পেশাদার আচরণ বজায় রাখা বাধ্যতামূলক।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'pcl_4',
    headingEn: '4. Rectification & Handover',
    headingBn: '৪. ত্রুটি সংশোধন ও হস্তান্তর',
    bodyEn:
      'Any defects in workmanship, finish, or cleanup pointed out during handover inspection shall be rectified promptly before final bill release.',
    bodyBn:
      'কাজ হস্তান্তর পরিদর্শনে কোনো ত্রুটি বা অসম্পূর্ণতা ধরা পড়লে চূড়ান্ত বিল ছাড়ের পূর্বে তা সংশোধন করে দিতে হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
];

interface Props {
  editingId: string | null;
  initialCategory?: AgreementCategory;
  initialCustomerId?: string | null;
  initialProjectId?: string | null;
  quotations: QuotationSummary[];
  customers: CustomerRecord[];
  projects?: ProjectRecord[];
  workers?: WorkerRecord[];
  settings: DocumentCustomizationSettings;
  onSaved: (agr: AgreementSummary) => void;
  onBack: () => void;
}

function makeEmptyAgreementData(
  settings: DocumentCustomizationSettings,
  category: AgreementCategory = 'customer',
): AgreementData {
  return {
    quotationId: null,
    quotationRef: '',
    quotationNo: '',
    quotationDate: '',
    quotationVersion: null,
    agreementCategory: category,
    workerId: null,
    painterName: '',
    painterPhone: '',
    painterNid: '',
    painterAddress: '',
    painterWorkType: '',
    painterTeamSize: '',
    painterRateTerms: '',
    agreementDate: getDhakaDateStr(),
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
  initialCategory = 'customer',
  initialCustomerId = null,
  initialProjectId = null,
  quotations,
  customers,
  projects = [],
  workers = [],
  settings,
  onSaved,
  onBack,
}) => {
  const todayIso = getDhakaDateStr();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [agreementId, setAgreementId] = useState<string | null>(editingId);
  const [agreementCategory, setAgreementCategory] = useState<AgreementCategory>(initialCategory);
  const [versions, setVersions] = useState<AgreementVersion[]>([]);
  const [viewingVersion, setViewingVersion] = useState<number | null>(null);
  const [loadedVersionSnapshot, setLoadedVersionSnapshot] =
    useState<Partial<DocumentCustomizationSettings> | null>(null);

  const [refNumber, setRefNumber] = useState('');
  const [status, setStatus] = useState<DocumentStatus>('Draft');
  const [language, setLanguage] = useState<DocumentLanguage>('Bangla');
  const [pageSetup, setPageSetup] = useState<AgreementPageSetup>(
    settings.defaultAgreementPageSetup || 'stamp_paper',
  );
  const [customerId, setCustomerId] = useState<string | null>(initialCustomerId);
  const [projectId, setProjectId] = useState<string | null>(initialProjectId);
  const [versionNote, setVersionNote] = useState('');

  const [data, setData] = useState<AgreementData>(() =>
    makeEmptyAgreementData(settings, initialCategory),
  );
  const [clauses, setClauses] = useState<AgreementClause[]>(() =>
    (initialCategory === 'painter' ? DEFAULT_PAINTER_AGREEMENT_CLAUSES : DEFAULT_AGREEMENT_CLAUSES).map(
      (c) => ({...c}),
    ),
  );

  const [activeTab, setActiveTab] = useState<'form' | 'preview'>('form');
  const [showVersionDrawer, setShowVersionDrawer] = useState(false);
  const [isWordEditing, setIsWordEditing] = useState(false);
  const [confirmDiscardBack, setConfirmDiscardBack] = useState(false);
  const [stampMarginDraft, setStampMarginDraft] = useState<string>('70');
  const [dirtyBaseline, setDirtyBaseline] = useState<string>('');
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const printSheetRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState<number | undefined>(undefined);

  const currentSnapshotKey = useMemo(
    () =>
      JSON.stringify({
        refNumber,
        status,
        language,
        pageSetup,
        customerId,
        projectId,
        data,
        clauses,
      }),
    [refNumber, status, language, pageSetup, customerId, projectId, data, clauses],
  );
  const isDirty = Boolean(dirtyBaseline && !loading && hasSnapshotChanged(dirtyBaseline, currentSnapshotKey));
  useBeforeUnloadGuard(isDirty);

  function requestBack() {
    if (isDirty && !confirmDiscardBack) {
      setConfirmDiscardBack(true);
      return;
    }
    setConfirmDiscardBack(false);
    onBack();
  }

  useEffect(() => {
    if (activeTab !== 'preview') return;
    const updateScale = () => {
      const container = previewContainerRef.current;
      const availW = container ? container.clientWidth : window.innerWidth - 24;
      if (availW < A4_WIDTH_PX + 16) {
        const s = Math.max(0.3, Math.min(1, Number(((availW - 8) / A4_WIDTH_PX).toFixed(3))));
        setPreviewScale(s);
      } else {
        setPreviewScale(undefined);
      }
    };
    updateScale();
    const el = previewContainerRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(updateScale) : null;
    if (el) ro?.observe(el);
    window.addEventListener('resize', updateScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, [activeTab]);

  useEffect(() => {
    let active = true;
    setErrorMsg('');
    setSuccessMsg('');
    setIsWordEditing(false);
    async function init() {
      if (editingId) {
        setLoading(true);
        try {
          const res = await api.getAgreement(editingId);
          if (!active) return;
          setAgreementId(res.agreement.id);
          const resolvedCat: AgreementCategory =
            res.agreement.agreement_category ||
            res.versions[0]?.data?.agreementCategory ||
            'customer';
          setAgreementCategory(resolvedCat);
          const latest = res.versions[0];
          const resolvedProjId = res.agreement.project_id || null;
          setProjectId(resolvedProjId);
          if (latest) {
            loadVersionIntoState(latest, res.agreement.customer_id, resolvedCat, resolvedProjId);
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
        setLoadedVersionSnapshot(null);
        setStatus('Draft');
        setVersionNote('');
        setAgreementCategory(initialCategory);
        setCustomerId(initialCustomerId);
        setProjectId(initialProjectId);
        const initCust = initialCustomerId
          ? customers.find((c) => c.id === initialCustomerId)
          : undefined;
        const initProj = initialProjectId
          ? projects.find((p) => p.id === initialProjectId)
          : undefined;
        const initData: AgreementData = {
          ...makeEmptyAgreementData(settings, initialCategory),
          firstPartyName: initCust?.name || '',
          firstPartyDesignation: initCust?.designation || '',
          firstPartyFatherName: initCust?.father_name || '',
          firstPartyNid: initCust?.nid || '',
          firstPartyPhone: initCust?.phone || '',
          firstPartyAddress: initCust?.address || initProj?.address || '',
          projectName: initProj?.name || initCust?.project_name || '',
          projectAddress: initProj?.address || initCust?.address || '',
        };
        const initClauses = (
          initialCategory === 'painter'
            ? DEFAULT_PAINTER_AGREEMENT_CLAUSES
            : DEFAULT_AGREEMENT_CLAUSES
        ).map((c) => ({...c}));
        setData(initData);
        setClauses(initClauses);
        setStampMarginDraft(String(initData.stampTopMarginMm || 70));
        let nextRef = '';
        try {
          const refKind = initialCategory === 'painter' ? 'painter_agreement' : 'agreement';
          const res = await api.getNextRef(refKind, settings.defaultAreaCode || 'cc', todayIso);
          if (!active) return;
          nextRef = res.ref_number;
          setRefNumber(nextRef);
        } catch {
          // Offline fallback
        }
        if (active) {
          setConfirmDiscardBack(false);
          setDirtyBaseline(
            JSON.stringify({
              refNumber: nextRef,
              status: 'Draft',
              language,
              pageSetup,
              customerId: initialCustomerId,
              projectId: initialProjectId,
              data: initData,
              clauses: initClauses,
            }),
          );
        }
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [editingId, initialCategory, initialCustomerId, initialProjectId]);

  function loadVersionIntoState(
    v: AgreementVersion,
    custId: string | null,
    catOverride?: AgreementCategory,
    projIdOverride?: string | null,
  ) {
    const resolvedCat = catOverride || v.data?.agreementCategory || agreementCategory || 'customer';
    const mergedData: AgreementData = {
      ...makeEmptyAgreementData(settings, resolvedCat),
      ...v.data,
      agreementCategory: resolvedCat,
    };
    const resolvedClauses =
      Array.isArray(v.clauses) && v.clauses.length > 0
        ? v.clauses
        : resolvedCat === 'painter'
          ? DEFAULT_PAINTER_AGREEMENT_CLAUSES
          : DEFAULT_AGREEMENT_CLAUSES;
    const nextProjId = projIdOverride !== undefined ? projIdOverride : projectId;
    setViewingVersion(v.version_number);
    setLoadedVersionSnapshot(v.settings_snapshot || null);
    setCustomerId(custId);
    setAgreementCategory(resolvedCat);
    setRefNumber(v.ref_number);
    setStatus(v.status);
    setLanguage(v.language);
    setPageSetup(v.page_setup);
    setData(mergedData);
    setClauses(resolvedClauses);
    setStampMarginDraft(String(mergedData.stampTopMarginMm || 70));
    setVersionNote('');
    setConfirmDiscardBack(false);
    setDirtyBaseline(
      JSON.stringify({
        refNumber: v.ref_number,
        status: v.status,
        language: v.language,
        pageSetup: v.page_setup,
        customerId: custId,
        projectId: nextProjId,
        data: mergedData,
        clauses: resolvedClauses,
      }),
    );
  }

  async function handleSwitchCategory(nextCat: AgreementCategory) {
    if (agreementId || nextCat === agreementCategory) return;
    const wasClean = !isDirty;
    const nextData: AgreementData = {...data, agreementCategory: nextCat};
    const nextClauses = (
      nextCat === 'painter' ? DEFAULT_PAINTER_AGREEMENT_CLAUSES : DEFAULT_AGREEMENT_CLAUSES
    ).map((c) => ({...c}));
    setAgreementCategory(nextCat);
    setData(nextData);
    setClauses(nextClauses);
    let nextRef = refNumber;
    try {
      const res = await api.getNextRef(
        nextCat === 'painter' ? 'painter_agreement' : 'agreement',
        settings.defaultAreaCode || 'cc',
        todayIso,
      );
      nextRef = res.ref_number;
      setRefNumber(nextRef);
    } catch {
      // keep current ref
    }
    if (wasClean) {
      setDirtyBaseline(
        JSON.stringify({
          refNumber: nextRef,
          status,
          language,
          pageSetup,
          customerId,
          projectId,
          data: nextData,
          clauses: nextClauses,
        }),
      );
    }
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

  const effectiveSettings = useMemo<DocumentCustomizationSettings>(
    () =>
      loadedVersionSnapshot
        ? {...settings, ...loadedVersionSnapshot}
        : settings,
    [settings, loadedVersionSnapshot],
  );

  const builtDoc = useMemo(
    () =>
      buildAgreementDocument({
        refNumber:
          refNumber ||
          (agreementCategory === 'painter' ? 'CC/PNT/DRAFT' : 'CC/AGR/DRAFT'),
        language,
        pageSetup,
        data: {...data, agreementCategory},
        clauses,
        settings: effectiveSettings,
      }),
    [refNumber, agreementCategory, language, pageSetup, data, clauses, effectiveSettings],
  );

  async function handleSave(
    targetStatus?: DocumentStatus,
    noteOverride?: string,
    dataOverride?: AgreementData,
  ): Promise<boolean> {
    setErrorMsg('');
    setSuccessMsg('');
    const effectiveStatus = targetStatus || status;
    const effectiveData: AgreementData = {
      ...(dataOverride ?? data),
      agreementCategory,
    };

    if (effectiveStatus === 'Final') {
      if (!effectiveData.isDraftReviewedByUser) {
        setErrorMsg(
          'Please review the editable agreement clauses and check "I have reviewed all agreement terms and clauses" before marking Final.',
        );
        return false;
      }
      if (agreementCategory === 'painter' && !effectiveData.painterName?.trim()) {
        setErrorMsg('Painter / Head Craftsman name is required before marking Final.');
        return false;
      }
      if (agreementCategory === 'customer' && !effectiveData.firstPartyName.trim()) {
        setErrorMsg('First Party (Client / Owner) name is required before marking Final.');
        return false;
      }
    }

    if (!refNumber.trim()) {
      setErrorMsg('Agreement reference number is required.');
      return false;
    }
    const firstPhoneErr = validatePhoneOptional(effectiveData.firstPartyPhone, 'First Party Phone');
    if (firstPhoneErr) {
      setErrorMsg(firstPhoneErr);
      return false;
    }
    const painterPhoneErr = validatePhoneOptional(effectiveData.painterPhone, 'Painter Phone');
    if (painterPhoneErr) {
      setErrorMsg(painterPhoneErr);
      return false;
    }

    setSaving(true);
    setConfirmDiscardBack(false);
    try {
      const res = await api.saveAgreement({
        id: agreementId || undefined,
        ref_number: refNumber.trim(),
        agreement_category: agreementCategory,
        quotation_id: effectiveData.quotationId,
        quotation_ref: effectiveData.quotationRef,
        quotation_version: effectiveData.quotationVersion,
        customer_id: customerId,
        project_id: projectId,
        worker_id: agreementCategory === 'painter' ? effectiveData.workerId || null : null,
        client_name:
          effectiveData.firstPartyName.trim() || effectiveData.painterName?.trim() || '',
        phone:
          effectiveData.firstPartyPhone.trim() || effectiveData.painterPhone?.trim() || '',
        project_name: effectiveData.projectName.trim(),
        painter_name: effectiveData.painterName?.trim() || '',
        painter_phone: effectiveData.painterPhone?.trim() || '',
        work_type: effectiveData.painterWorkType?.trim() || '',
        agreement_date: effectiveData.agreementDate || todayIso,
        status: effectiveStatus,
        language,
        page_setup: pageSetup,
        data: effectiveData,
        clauses,
        settings_snapshot: settings,
        version_note:
          noteOverride?.trim() ||
          versionNote.trim() ||
          (agreementId ? 'Updated agreement' : 'Initial version'),
      });
      setAgreementId(res.agreement.id);
      setStatus(effectiveStatus);
      setLoadedVersionSnapshot(settings);
      if (dataOverride) setData({...dataOverride, agreementCategory});
      setVersionNote('');
      const detail = await api.getAgreement(res.agreement.id);
      setVersions(detail.versions);
      setViewingVersion(res.version_number);
      setDirtyBaseline(
        JSON.stringify({
          refNumber: res.agreement.ref_number,
          status: effectiveStatus,
          language,
          pageSetup,
          customerId,
          projectId,
          data: effectiveData,
          clauses,
        }),
      );
      onSaved(res.agreement);
      setSuccessMsg(`Saved ${agreementCategory === 'painter' ? 'Painter' : 'Customer'} Agreement ${res.agreement.ref_number} (Version ${res.version_number}).`);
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

  const safeAgreementPrintTitle = useMemo(() => {
    const base = (data.projectName || data.firstPartyName || refNumber || 'COLOUR_CAT_Agreement')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 48);
    return `${base}_Agreement_${refNumber || 'DRAFT'}_v${viewingVersion || 1}`;
  }, [data.projectName, data.firstPartyName, refNumber, viewingVersion]);

  const triggerReactToPrint = useReactToPrint({
    contentRef: printSheetRef,
    documentTitle: safeAgreementPrintTitle,
    pageStyle: `
      @page {
        size: ${pageSetup === 'stamp_paper' ? '210mm 337mm' : 'A4 portrait'};
        margin: 0;
      }
      @media print {
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
      }
    `,
    onBeforePrint: async () => {
      if ('fonts' in document) {
        await document.fonts.ready;
      }
      const root = printSheetRef.current;
      if (root) {
        const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img'));
        await Promise.all(
          imgs.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), {once: true});
              img.addEventListener('error', () => resolve(), {once: true});
              setTimeout(resolve, 1500);
            });
          }),
        );
      }
    },
  });

  function handlePrintPdf() {
    setActiveTab('preview');
    setTimeout(() => {
      triggerReactToPrint();
    }, 120);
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
      <div className="mx-auto max-w-5xl px-4 py-12 text-center text-sm text-[var(--cc-text-2)]">
        Loading agreement...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 md:pb-12 overflow-x-hidden cc-fade-in">
      {/* Top Action Bar */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cc-border)] pb-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={requestBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-sm font-medium text-[var(--cc-text)] hover:border-[#C52C9B] dark:hover:border-[#E044C8] min-h-[42px] shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg md:text-xl font-bold font-display text-[var(--cc-text)] break-words">
              {agreementId
                ? `Edit ${agreementCategory === 'painter' ? 'Painter' : 'Customer'} Agreement · ${refNumber}`
                : agreementCategory === 'painter'
                  ? 'New Painter & Workforce Agreement'
                  : 'New Customer Agreement'}
            </h1>
            <p className="text-xs text-[var(--cc-text-2)]">
              {viewingVersion
                ? `Version ${viewingVersion} of ${versions.length}`
                : agreementCategory === 'painter'
                  ? 'Separate painter / workforce contract workflow (CC/PNT/...)'
                  : 'Separate customer contract workflow from saved quotations (CC/AGR/...)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] ${
                activeTab === 'form'
                  ? 'bg-[var(--cc-surface)] text-[#C52C9B] dark:text-[#F38CE3] shadow-xs'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              Agreement Details
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] ${
                activeTab === 'preview'
                  ? 'bg-[var(--cc-surface)] text-[#C52C9B] dark:text-[#F38CE3] shadow-xs'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#C52C9B] dark:hover:border-[#E044C8] min-h-[40px]"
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C52C9B]/35 dark:border-[#E044C8]/40 bg-[#C52C9B]/10 dark:bg-[#E044C8]/15 px-3 py-2 text-xs font-bold text-[#C52C9B] dark:text-[#F38CE3] hover:opacity-90 min-h-[40px]"
          >
            <FileEdit className="w-4 h-4" />
            Edit Document
          </button>

          <button
            type="button"
            onClick={() => handleDownloadDocx()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#C52C9B] dark:hover:border-[#E044C8] min-h-[40px]"
          >
            <FileDown className="w-4 h-4" />
            DOCX
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[#C52C9B] dark:hover:border-[#E044C8] min-h-[40px]"
          >
            <Printer className="w-4 h-4" />
            PDF / Print
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 min-h-[40px]"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : agreementId ? 'Save New Version' : 'Save Agreement'}
          </button>
        </div>
      </div>

      {confirmDiscardBack && (
        <div className="no-print mb-4 rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
            You have unsaved agreement edits. Leave without saving?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDiscardBack(false)}
              className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
            >
              Stay Here
            </button>
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-3 py-1.5 font-semibold text-white min-h-[36px]"
            >
              Leave &amp; Discard
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="no-print mb-4 rounded-xl border border-[#D83B50]/35 bg-[#D83B50]/10 px-4 py-3 text-sm text-[#D83B50] dark:text-[#FF5C70]">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="no-print mb-4 flex items-center gap-2 rounded-xl border border-[#168653]/35 bg-[#168653]/10 px-4 py-3 text-sm text-[#168653] dark:text-[#27C98A]">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Version Drawer */}
      {showVersionDrawer && versions.length > 0 && (
        <div className="no-print mb-5 cc-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Agreement Version History
            </h2>
            <button
              type="button"
              onClick={() => setShowVersionDrawer(false)}
              className="rounded-lg px-3 py-1.5 text-xs text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] min-h-[40px]"
            >
              Close
            </button>
          </div>
          <div className="divide-y divide-[var(--cc-border-subtle)]">
            {versions.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <div>
                  <span className="font-semibold text-[var(--cc-text)]">
                    Version {v.version_number}
                  </span>
                  <span className="mx-2 text-[var(--cc-text-muted)]">·</span>
                  <span className="text-[var(--cc-text-2)]">{v.status}</span>
                  <span className="mx-2 text-[var(--cc-text-muted)]">·</span>
                  <span className="text-[var(--cc-text-muted)]">{new Date(v.created_at).toLocaleString()}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    loadVersionIntoState(v, customerId);
                    setShowVersionDrawer(false);
                  }}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 font-medium text-[var(--cc-text)] hover:border-[#C52C9B] dark:hover:border-[#E044C8] min-h-[40px]"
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
          {/* Step 1: Agreement Type, Quotation & Setup */}
          <section className="cc-card p-4 md:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)]">
                  1. Agreement Type, Quotation &amp; Page Setup
                </h2>
                <p className="text-xs text-[var(--cc-text-2)]">
                  Customer agreements and Painter/Workforce agreements are stored separately with distinct reference series.
                </p>
              </div>
              {!agreementId && (
                <div className="flex flex-wrap sm:inline-flex max-w-full rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => handleSwitchCategory('customer')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] ${
                      agreementCategory === 'customer'
                        ? 'bg-[var(--cc-surface)] text-[#C52C9B] dark:text-[#F38CE3] shadow-xs'
                        : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                    }`}
                  >
                    Customer Agreement (CC/AGR)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchCategory('painter')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] ${
                      agreementCategory === 'painter'
                        ? 'bg-[var(--cc-surface)] text-[#C52C9B] dark:text-[#F38CE3] shadow-xs'
                        : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                    }`}
                  >
                    Painter &amp; Workforce (CC/PNT)
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Import Saved Quotation (Optional)
                </label>
                <select
                  value={data.quotationId || ''}
                  onChange={(e) => handleImportQuotation(e.target.value)}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  <option value="">-- Select quotation --</option>
                  {quotations.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.quotation_no} · {q.client_name || 'Unnamed'} ({q.project_name || q.ref_number}) [v{q.current_version}]
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Link Customer (Optional)
                </label>
                <select
                  value={customerId || ''}
                  onChange={(e) => {
                    const nextCid = e.target.value || null;
                    setCustomerId(nextCid);
                    setProjectId((prevPid) => reconcileLinkedChildId(prevPid, projects, nextCid));
                    const c = customers.find((item) => item.id === nextCid);
                    if (c && agreementCategory === 'customer' && !data.firstPartyName.trim()) {
                      setData((prev) => ({
                        ...prev,
                        firstPartyName: c.name || prev.firstPartyName,
                        firstPartyPhone: c.phone || prev.firstPartyPhone,
                        firstPartyAddress: c.address || prev.firstPartyAddress,
                        firstPartyNid: c.nid || prev.firstPartyNid,
                        firstPartyFatherName: c.father_name || prev.firstPartyFatherName,
                        firstPartyDesignation: c.designation || prev.firstPartyDesignation,
                        projectName: c.project_name || prev.projectName,
                      }));
                    }
                  }}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  <option value="">-- Select customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Link Project (Optional)
                </label>
                <select
                  value={projectId || ''}
                  onChange={(e) => {
                    const nextPid = e.target.value || null;
                    setProjectId(nextPid);
                    const p = projects.find((item) => item.id === nextPid);
                    if (p?.customer_id && !customerId) {
                      setCustomerId(p.customer_id);
                    }
                    if (p && !data.projectName.trim()) {
                      setData((prev) => ({
                        ...prev,
                        projectName: p.name,
                        projectAddress: p.address || prev.projectAddress,
                      }));
                    }
                  }}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  <option value="">-- Select project --</option>
                  {projects
                    .filter((p) => !customerId || !p.customer_id || p.customer_id === customerId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Agreement Ref
                  </label>
                  <input
                    type="text"
                    value={refNumber}
                    onChange={(e) => setRefNumber(e.target.value)}
                    className="cc-input w-full px-2.5 py-2 text-xs font-mono tabular-nums min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DocumentStatus)}
                    className="cc-input w-full px-2 py-2 text-xs min-h-[44px]"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Final">Final</option>
                    <option value="Approved">Approved</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as DocumentLanguage)}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  <option value="Bangla">Bangla / বাংলা</option>
                  <option value="English">English</option>
                  <option value="Both">Both / দুটোই</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Page Setup
                </label>
                <select
                  value={pageSetup}
                  onChange={(e) => setPageSetup(e.target.value as AgreementPageSetup)}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                >
                  <option value="stamp_paper">Stamp Paper (210×337mm + A4)</option>
                  <option value="letterhead_a4">COLOUR CAT Letterhead (A4)</option>
                </select>
              </div>
              {pageSetup === 'stamp_paper' && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Page 1 Stamp Top Margin (mm)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={stampMarginDraft}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^\d]/g, '');
                      setStampMarginDraft(raw);
                      if (raw) {
                        setData((d) => ({
                          ...d,
                          stampTopMarginMm: clampIntRange(raw, 20, 140, 70),
                        }));
                      }
                    }}
                    onBlur={() => {
                      const clamped = clampIntRange(stampMarginDraft, 20, 140, data.stampTopMarginMm || 70);
                      setStampMarginDraft(String(clamped));
                      setData((d) => ({...d, stampTopMarginMm: clamped}));
                    }}
                    className="cc-input w-full px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Agreement Date
                </label>
                <input
                  type="date"
                  value={data.agreementDate}
                  onChange={(e) => setData((d) => ({...d, agreementDate: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
            </div>
          </section>

          {agreementCategory === 'painter' && (
            <section className="cc-card border-[#C52C9B]/40 dark:border-[#E044C8]/40 p-4 md:p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[var(--cc-text)]">
                    Painter / Head Craftsman &amp; Workforce Terms
                  </h2>
                  <p className="text-xs text-[var(--cc-text-2)]">
                    In Painter Agreements, COLOUR CAT acts as First Party (Contractor) and the Head Painter / Team Lead is Second Party.
                  </p>
                </div>
                {workers.length > 0 && (
                  <div className="w-full sm:w-auto sm:min-w-[230px]">
                    <select
                      value={data.workerId || ''}
                      onChange={(e) => {
                        const wid = e.target.value || null;
                        const w = workers.find((x) => x.id === wid);
                        if (!w) {
                          setData((d) => ({...d, workerId: null}));
                          return;
                        }
                        setData((d) => ({
                          ...d,
                          workerId: w.id,
                          painterName: w.full_name,
                          painterPhone: w.primary_phone,
                          painterAddress: w.address || d.painterAddress,
                          painterWorkType:
                            w.specialization || w.primary_category_name || d.painterWorkType,
                          painterRateTerms:
                            w.contract_rate || w.daily_rate || d.painterRateTerms,
                        }));
                      }}
                      className="cc-input w-full px-3 py-2 text-xs font-semibold min-h-[42px]"
                    >
                      <option value="">Pick from Worker Contact Book...</option>
                      {workers
                        .filter((w) => Number(w.archived) !== 1)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.full_name} ({w.primary_category_name} · {w.primary_phone})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Head Painter / Contractor Name *
                  </label>
                  <input
                    type="text"
                    value={data.painterName || ''}
                    onChange={(e) => setData((d) => ({...d, painterName: e.target.value}))}
                    placeholder="Full name"
                    className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Painter Phone
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    placeholder="e.g. 017XXXXXXXX"
                    value={data.painterPhone || ''}
                    onChange={(e) => setData((d) => ({...d, painterPhone: e.target.value}))}
                    className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Painter NID Number
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={data.painterNid || ''}
                    onChange={(e) => setData((d) => ({...d, painterNid: e.target.value}))}
                    className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Work Type / Specialty
                  </label>
                  <input
                    type="text"
                    value={data.painterWorkType || ''}
                    onChange={(e) => setData((d) => ({...d, painterWorkType: e.target.value}))}
                    placeholder="e.g. Interior/Exterior Painting, Waterproofing"
                    className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Team Size
                  </label>
                  <input
                    type="text"
                    value={data.painterTeamSize || ''}
                    onChange={(e) => setData((d) => ({...d, painterTeamSize: e.target.value}))}
                    placeholder="e.g. 6 Painters + 2 Helpers"
                    className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Painter Address
                  </label>
                  <input
                    type="text"
                    value={data.painterAddress || ''}
                    onChange={(e) => setData((d) => ({...d, painterAddress: e.target.value}))}
                    className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Labour Rate Schedule / Settlement Terms (Manual — No Auto Calculations)
                  </label>
                  <textarea
                    rows={2}
                    value={data.painterRateTerms || ''}
                    onChange={(e) => setData((d) => ({...d, painterRateTerms: e.target.value}))}
                    placeholder="Enter agreed sqft/unit/daily rates and running bill terms..."
                    className="cc-input w-full px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Step 2: Parties & Agreement-Specific Information */}
          <section className="cc-card p-4 md:p-5">
            <h2 className="text-sm font-bold text-[var(--cc-text)] mb-3">
              {agreementCategory === 'painter'
                ? '2. Site / Client Reference & COLOUR CAT Representative'
                : '2. Parties, Place & Identification Details (Leave blank if unknown — never invented)'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Place of Agreement
                </label>
                <input
                  type="text"
                  value={data.placeOfAgreement}
                  onChange={(e) => setData((d) => ({...d, placeOfAgreement: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  First Party Name (Owner / Client)
                </label>
                <input
                  type="text"
                  value={data.firstPartyName}
                  onChange={(e) => setData((d) => ({...d, firstPartyName: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  First Party Designation
                </label>
                <input
                  type="text"
                  value={data.firstPartyDesignation}
                  onChange={(e) => setData((d) => ({...d, firstPartyDesignation: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Father&apos;s Name (if applicable)
                </label>
                <input
                  type="text"
                  value={data.firstPartyFatherName}
                  onChange={(e) => setData((d) => ({...d, firstPartyFatherName: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  NID Number (if applicable)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={data.firstPartyNid}
                  onChange={(e) => setData((d) => ({...d, firstPartyNid: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  First Party Phone
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  placeholder="e.g. 017XXXXXXXX"
                  value={data.firstPartyPhone}
                  onChange={(e) => setData((d) => ({...d, firstPartyPhone: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm font-mono min-h-[44px]"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  First Party Address
                </label>
                <input
                  type="text"
                  value={data.firstPartyAddress}
                  onChange={(e) => setData((d) => ({...d, firstPartyAddress: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Second Party Representative
                </label>
                <input
                  type="text"
                  value={data.secondPartyRep}
                  onChange={(e) => setData((d) => ({...d, secondPartyRep: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  value={data.projectName}
                  onChange={(e) => setData((d) => ({...d, projectName: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Annexure References
                </label>
                <input
                  type="text"
                  value={data.annexureReferences}
                  onChange={(e) => setData((d) => ({...d, annexureReferences: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
            </div>
          </section>

          {/* Step 3: Scope, Schedule & Manually Entered Financials */}
          <section className="cc-card p-4 md:p-5">
            <h2 className="text-sm font-bold text-[var(--cc-text)] mb-1">
              3. Work Scope, Financials &amp; Payment Conditions (Verbatim — No Calculations)
            </h2>
            <p className="text-xs text-[var(--cc-text-2)] mb-3">
              Transferred from quotation when linked. You may edit any field manually.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Scope Summary
                </label>
                <textarea
                  rows={3}
                  value={data.scopeSummary}
                  onChange={(e) => setData((d) => ({...d, scopeSummary: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Specifications Summary
                </label>
                <textarea
                  rows={3}
                  value={data.specificationsSummary}
                  onChange={(e) => setData((d) => ({...d, specificationsSummary: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={data.startDate}
                  onChange={(e) => setData((d) => ({...d, startDate: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Work Duration
                </label>
                <input
                  type="text"
                  value={data.workDuration}
                  onChange={(e) => setData((d) => ({...d, workDuration: e.target.value}))}
                  placeholder="e.g. 30 days"
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Contract Grand Total (BDT — manual)
                </label>
                <input
                  type="text"
                  value={data.grandTotal}
                  onChange={(e) => setData((d) => ({...d, grandTotal: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Amount in Words (manual)
                </label>
                <input
                  type="text"
                  value={data.amountInWords}
                  onChange={(e) => setData((d) => ({...d, amountInWords: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Booking / Advance Amount (manual)
                </label>
                <input
                  type="text"
                  value={data.bookingAdvanceAmount}
                  onChange={(e) => setData((d) => ({...d, bookingAdvanceAmount: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  VAT / Tax Note
                </label>
                <input
                  type="text"
                  value={data.vatTreatment}
                  onChange={(e) => setData((d) => ({...d, vatTreatment: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Payment Conditions &amp; Installment Schedule
                </label>
                <textarea
                  rows={2}
                  value={data.paymentConditions}
                  onChange={(e) => setData((d) => ({...d, paymentConditions: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Materials &amp; Responsibilities
                </label>
                <textarea
                  rows={2}
                  value={data.materialsAndResponsibilities}
                  onChange={(e) =>
                    setData((d) => ({...d, materialsAndResponsibilities: e.target.value}))
                  }
                  className="cc-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Warranty Conditions
                </label>
                <textarea
                  rows={2}
                  value={data.warrantyConditions}
                  onChange={(e) => setData((d) => ({...d, warrantyConditions: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Additional Terms
                </label>
                <textarea
                  rows={2}
                  value={data.additionalTerms}
                  onChange={(e) => setData((d) => ({...d, additionalTerms: e.target.value}))}
                  className="cc-input w-full px-3 py-2 text-sm"
                />
              </div>
            </div>
          </section>

          {/* Step 4: Witnesses */}
          <section className="cc-card p-4 md:p-5">
            <h2 className="text-sm font-bold text-[var(--cc-text)] mb-3">
              4. Witness Details
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(['witness1', 'witness2'] as const).map((wk, idx) => (
                <div key={wk} className="space-y-2.5 cc-card-2 p-3.5">
                  <div className="text-xs font-bold text-[var(--cc-text)]">
                    Witness {idx + 1}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                      Witness {idx + 1} Full Name
                    </label>
                    <input
                      type="text"
                      placeholder="Full name"
                      value={data[wk].name}
                      onChange={(e) =>
                        setData((d) => ({...d, [wk]: {...d[wk], name: e.target.value}}))
                      }
                      className="cc-input w-full px-3 py-2 text-xs min-h-[40px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                      Witness {idx + 1} Address
                    </label>
                    <input
                      type="text"
                      placeholder="Address"
                      value={data[wk].address}
                      onChange={(e) =>
                        setData((d) => ({...d, [wk]: {...d[wk], address: e.target.value}}))
                      }
                      className="cc-input w-full px-3 py-2 text-xs min-h-[40px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                      Witness {idx + 1} NID Number
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="NID number"
                      value={data[wk].nid}
                      onChange={(e) =>
                        setData((d) => ({...d, [wk]: {...d[wk], nid: e.target.value}}))
                      }
                      className="cc-input w-full px-3 py-2 text-xs font-mono min-h-[40px]"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Step 5: Editable Agreement Clauses */}
          <section className="cc-card p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--cc-text)]">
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
                className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 min-h-[40px]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Clause
              </button>
            </div>

            <div className="space-y-3">
              {clauses.map((cl, idx) => (
                <div
                  key={cl.id}
                  className="cc-card-2 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--cc-text)] cursor-pointer min-h-[36px]">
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
                        aria-label={`Move clause ${idx + 1} up`}
                        onClick={() => moveClause(idx, -1)}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move clause ${idx + 1} down`}
                        onClick={() => moveClause(idx, 1)}
                        className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove clause ${idx + 1}`}
                        onClick={() => setClauses((prev) => prev.filter((c) => c.id !== cl.id))}
                        className="rounded-lg border border-[#D83B50]/30 bg-[#D83B50]/8 p-2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#D83B50] dark:text-[#FF5C70] hover:bg-[#D83B50]/15"
                        title="Remove Clause"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-[var(--cc-text-2)]">
                        English Clause Heading &amp; Body
                      </label>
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
                        className="cc-input w-full px-2.5 py-2 text-xs font-semibold min-h-[38px]"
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
                        className="cc-input w-full px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-[var(--cc-text-2)]">
                        বাংলা ধারার শিরোনাম ও বিবরণ
                      </label>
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
                        className="cc-input w-full px-2.5 py-2 text-xs font-semibold min-h-[38px]"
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
                        className="cc-input w-full px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Agreement Review Note (Neutral styling; detailed review status visible in Admin UI only) */}
          <section
            aria-label="Agreement Review Note"
            className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-3.5 space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[var(--cc-text)]">
                Agreement Review Note
              </h2>
              <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                {data.isDraftReviewedByUser
                  ? 'Internal Status: User Reviewed · Legal Verification Pending'
                  : 'Internal Status: Working Draft · Unverified Template Clauses'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--cc-text-2)]">
              This agreement is a working document prepared for review and mutual acceptance. Please verify all details and terms before signing. Legal review is recommended where necessary.
            </p>
          </section>

          {/* Review Confirmation & Save Footer */}
          <div className="cc-card p-4 md:p-5 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-[var(--cc-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={data.isDraftReviewedByUser}
                onChange={(e) =>
                  setData((d) => ({...d, isDraftReviewedByUser: e.target.checked}))
                }
                className="mt-0.5 rounded border-[var(--cc-border)]"
              />
              <span>
                I have reviewed all agreement clauses, party details, financial amounts, and stamp-paper settings before finalizing or downloading.
              </span>
            </label>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-[var(--cc-border-subtle)]">
              <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
                <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                  Version Note (Optional)
                </label>
                <input
                  type="text"
                  value={versionNote}
                  onChange={(e) => setVersionNote(e.target.value)}
                  placeholder="Describe edits made..."
                  className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className="w-full min-[420px]:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2.5 text-sm font-semibold text-[var(--cc-text)] min-h-[44px]"
                >
                  <Eye className="w-4 h-4" />
                  Review Agreement
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave('Final')}
                  className="flex-1 min-[420px]:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl cc-grad-emerald px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 min-h-[44px]"
                >
                  Save as Final
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave()}
                  className="flex-1 min-[420px]:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl cc-grad-purple px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 min-h-[44px]"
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
          <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 cc-card p-4">
            <div className="text-xs text-[var(--cc-text-2)]">
              Previewing Agreement ({language} ·{' '}
              {pageSetup === 'stamp_paper'
                ? `Stamp Paper 210×337mm Page 1 (${data.stampTopMarginMm}mm top margin) + A4`
                : 'COLOUR CAT Letterhead A4'}
              ).
              {data.editedDocument && (
                <span className="ml-2 font-semibold text-[#B77910] dark:text-[#FFB547]">
                  · Custom Word-Editor Edits Active
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {data.editedDocument && (
                <button
                  type="button"
                  onClick={() => setData((d) => ({...d, editedDocument: undefined}))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 px-3 py-2 text-xs font-semibold text-[#B77910] dark:text-[#FFB547] min-h-[40px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset to Generated
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsWordEditing(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#C52C9B]/40 bg-[#C52C9B]/10 dark:bg-[#E044C8]/15 px-3.5 py-2 text-xs font-bold text-[#C52C9B] dark:text-[#F38CE3] min-h-[40px]"
              >
                <FileEdit className="w-4 h-4" />
                Edit Document
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDocx()}
                className="inline-flex items-center gap-1.5 rounded-xl cc-grad-blue px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 min-h-[40px]"
              >
                <FileDown className="w-4 h-4" />
                Download Editable DOCX
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                className="inline-flex items-center gap-1.5 rounded-xl cc-grad-purple px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 min-h-[40px]"
              >
                <Printer className="w-4 h-4" />
                Save Print-Ready PDF
              </button>
            </div>
          </div>

          <div ref={previewContainerRef} className="overflow-x-auto pb-6">
            <DocumentPreviewSheet
              type="agreement"
              agreementDoc={builtDoc}
              editedSnapshot={data.editedDocument}
              scale={previewScale}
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
            setTimeout(() => triggerReactToPrint(), 180);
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

      {/* Off-screen unscaled print container for crisp A4 / Stamp Paper PDF output */}
      <div className="hidden print:block" aria-hidden="true">
        <div ref={printSheetRef}>
          <DocumentPreviewSheet
            type="agreement"
            agreementDoc={builtDoc}
            editedSnapshot={data.editedDocument}
            pageGapPx={0}
          />
        </div>
      </div>
    </div>
  );
};
