import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  FileDown,
  History,
  ListChecks,
  Lock,
  Plus,
  Printer,
  Save,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {DEFAULT_EXTRA_CONFIG} from '../data/defaultSettings';
import {api} from '../lib/api';
import {getDhakaDateStr} from '../lib/dhakaTime';
import {hasSnapshotChanged, reconcileLinkedChildId} from '../lib/formValidation';
import {useBeforeUnloadGuard} from '../lib/useUnsavedGuard';
import {
  arrVal,
  buildQuotationDocument,
  getQuotationWarnings,
  strVal,
} from '../lib/docModel';
import {generateQuotationDocxBlob, triggerBlobDownload} from '../lib/docxBuilder';
import {exportEditedSnapshotToDocx} from '../lib/editedDocxExporter';
import {
  calculateAutoQuotation,
  formatBdt,
  isValidBdMobile,
  needsWaterproofingTdsCheck,
  normalizeDigits,
  validateQuotationForIssue,
} from '../lib/quotationMath';
import {
  parseQuickEntryText,
  QUICK_ENTRY_SAMPLE_BN,
  QUICK_ENTRY_SAMPLE_EN,
  type QuickEntryResult,
} from '../lib/quickEntryParser';
import {
  buildWizardSteps,
  computeWorkCategoryFlags,
  isFilledAnswerValue,
  type WizardStepDef,
} from '../lib/quotationWizardSteps';
import type {
  BoqRow,
  CustomerRecord,
  DocumentCustomizationSettings,
  DocumentFormatPref,
  DocumentLanguage,
  DocumentStatus,
  EditableDocumentSnapshot,
  FormQuestion,
  FormSection,
  QuotationAnswers,
  QuotationAutoCalcConfig,
  QuotationAutoPackageConfig,
  QuotationExtraConfig,
  QuotationLengthMode,
  QuotationSummary,
  QuotationTemplatePreset,
  QuotationVersion,
} from '../types';
import {ChecklistQuestionField, splitOpt} from './ChecklistFormControls';
import {QuotationPreview} from './QuotationPreview';
import {QuotationWizardReview} from './QuotationWizardReview';
import {
  patchV2,
  V2ClientBuildingExtras,
  V2FollowupAndPackageTermsPanel,
  V2PackageAllocationPanel,
  V2PaintingExtrasPanel,
  V2WaterproofingMatrixPanel,
} from './V2ChecklistPanels';
import type {ProjectRecord, SiteVisitRecord} from '../types';

interface Props {
  editingId: string | null;
  initialTab?: 'form' | 'preview';
  initialCustomerId?: string | null;
  initialProjectId?: string | null;
  initialSiteVisitId?: string | null;
  formSections: FormSection[];
  settings: DocumentCustomizationSettings;
  customers: CustomerRecord[];
  projects?: ProjectRecord[];
  siteVisits?: SiteVisitRecord[];
  onSaved: (qt: QuotationSummary) => void;
  onCustomersRefresh: () => void;
  onBack: () => void;
}

function emptyBoqRow(partWork = 'General'): BoqRow {
  return {
    id: `boq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    partWork,
    description: '',
    location: '',
    specification: '',
    unit: '',
    qty: '',
    rate: '',
    amount: '',
    notes: '',
  };
}

export const QuotationBuilder: React.FC<Props> = ({
  editingId,
  initialTab = 'form',
  initialCustomerId = null,
  initialProjectId = null,
  initialSiteVisitId = null,
  formSections,
  settings,
  customers,
  projects = [],
  siteVisits = [],
  onSaved,
  onCustomersRefresh,
  onBack,
}) => {
  const todayIso = getDhakaDateStr();
  const stageTopRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [quotationId, setQuotationId] = useState<string | null>(editingId);
  const [versions, setVersions] = useState<QuotationVersion[]>([]);
  const [viewingVersion, setViewingVersion] = useState<number | null>(null);
  const [loadedVersionSnapshot, setLoadedVersionSnapshot] =
    useState<Partial<DocumentCustomizationSettings> | null>(null);

  const [customerId, setCustomerId] = useState<string | null>(initialCustomerId);
  const [projectId, setProjectId] = useState<string | null>(initialProjectId);
  const [siteVisitId, setSiteVisitId] = useState<string | null>(initialSiteVisitId);
  const [duplicateMatches, setDuplicateMatches] = useState<Array<{customer: CustomerRecord; reason: string}>>([]);
  const [dismissedDuplicate, setDismissedDuplicate] = useState(false);
  const [refNumber, setRefNumber] = useState('');
  const [quotationNo, setQuotationNo] = useState('');
  const [quoteDate, setQuoteDate] = useState(todayIso);
  const [status, setStatus] = useState<DocumentStatus>('Draft');
  const [language, setLanguage] = useState<DocumentLanguage>(settings.defaultLanguage);
  const [lengthMode, setLengthMode] = useState<QuotationLengthMode>(settings.defaultLengthMode);
  const [formatPref, setFormatPref] = useState<DocumentFormatPref>(settings.defaultFormatPref);
  const [versionNote, setVersionNote] = useState('');

  const [answers, setAnswers] = useState<QuotationAnswers>({
    signer: settings.signatoryName,
    code: settings.defaultAreaCode,
    qdate: todayIso,
  });
  const [boqRows, setBoqRows] = useState<BoqRow[]>([]);
  const [extraConfig, setExtraConfig] = useState<QuotationExtraConfig>({
    ...DEFAULT_EXTRA_CONFIG,
  });

  // Quick Entry Modal state
  const [showQuickEntry, setShowQuickEntry] = useState(false);
  const [quickEntryText, setQuickEntryText] = useState('');
  const [quickEntryParsed, setQuickEntryParsed] = useState<QuickEntryResult | null>(null);
  const [confirmQuickEntryOverwrite, setConfirmQuickEntryOverwrite] = useState(false);

  // Wizard UI state
  const [currentStepId, setCurrentStepId] = useState<string>('step_setup');
  const [returnToReview, setReturnToReview] = useState(false);
  const [stepValidationIds, setStepValidationIds] = useState<string[]>([]);
  const [stepErrorMsg, setStepErrorMsg] = useState('');
  const [showStepsDrawer, setShowStepsDrawer] = useState(false);

  const [showAllSteps, setShowAllSteps] = useState(false);
  const [activeTab, setActiveTab] = useState<'form' | 'preview'>(initialTab);
  const [showVersionDrawer, setShowVersionDrawer] = useState(false);
  const [showPerFlatToggle, setShowPerFlatToggle] = useState(false);
  const [showTextBoqFallback, setShowTextBoqFallback] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, editingId]);

  useEffect(() => {
    if (!showQuickEntry && !showStepsDrawer && !showVersionDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showQuickEntry) {
          setShowQuickEntry(false);
          setConfirmQuickEntryOverwrite(false);
        } else if (showStepsDrawer) {
          setShowStepsDrawer(false);
        } else if (showVersionDrawer) {
          setShowVersionDrawer(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQuickEntry, showStepsDrawer, showVersionDrawer]);

  const [dirtyBaseline, setDirtyBaseline] = useState('');
  const [confirmDiscardBack, setConfirmDiscardBack] = useState(false);

  const currentSnapshotKey = useMemo(
    () =>
      JSON.stringify({
        refNumber,
        quotationNo,
        quoteDate,
        status,
        language,
        lengthMode,
        formatPref,
        customerId,
        projectId,
        siteVisitId,
        answers,
        boqRows,
        extraConfig,
      }),
    [
      refNumber,
      quotationNo,
      quoteDate,
      status,
      language,
      lengthMode,
      formatPref,
      customerId,
      projectId,
      siteVisitId,
      answers,
      boqRows,
      extraConfig,
    ],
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
    let active = true;
    setErrorMsg('');
    setSuccessMsg('');
    setStepValidationIds([]);
    setStepErrorMsg('');
    async function init() {
      if (editingId) {
        setLoading(true);
        try {
          const res = await api.getQuotation(editingId);
          if (!active) return;
          setQuotationId(res.quotation.id);
          setVersions(res.versions);
          const latest = res.versions[0];
          const nextProjId = res.quotation.project_id || null;
          const nextSvId = res.quotation.site_visit_id || null;
          setProjectId(nextProjId);
          setSiteVisitId(nextSvId);
          if (latest) {
            loadVersionIntoState(latest, res.quotation.customer_id, nextProjId, nextSvId);
          }
        } catch (e) {
          if (active) setErrorMsg(e instanceof Error ? e.message : 'Failed to load quotation.');
        } finally {
          if (active) setLoading(false);
        }
      } else {
        setQuotationId(null);
        setVersions([]);
        setViewingVersion(null);
        setLoadedVersionSnapshot(null);
        setCustomerId(initialCustomerId);
        setProjectId(initialProjectId);
        setSiteVisitId(initialSiteVisitId);
        setDuplicateMatches([]);
        setDismissedDuplicate(false);
        setQuoteDate(todayIso);
        setStatus('Draft');
        setLanguage(settings.defaultLanguage);
        setLengthMode(settings.defaultLengthMode);
        setFormatPref(settings.defaultFormatPref);
        setVersionNote('');
        setBoqRows([]);
        setExtraConfig({...DEFAULT_EXTRA_CONFIG});
        setCurrentStepId('step_setup');
        setReturnToReview(false);

        const baseAnswers: QuotationAnswers = {
          signer: settings.signatoryName,
          code: settings.defaultAreaCode,
          qdate: todayIso,
        };
        let nextExtra: QuotationExtraConfig = {...DEFAULT_EXTRA_CONFIG};

        if (initialCustomerId) {
          const foundCust = customers.find((c) => c.id === initialCustomerId);
          if (foundCust) {
            baseAnswers.client = foundCust.designation
              ? `${foundCust.name}, ${foundCust.designation}`
              : foundCust.name;
            baseAnswers.phone = foundCust.phone || '';
            baseAnswers.project = foundCust.project_name || '';
            baseAnswers.address = foundCust.address || '';
            baseAnswers.code = foundCust.area_code || baseAnswers.code;
            if (foundCust.attention) {
              nextExtra = {...nextExtra, attentionPerson: foundCust.attention};
            }
          }
        }
        if (initialProjectId) {
          const foundProj = projects.find((p) => p.id === initialProjectId);
          if (foundProj) {
            baseAnswers.project = foundProj.name || strVal(baseAnswers.project);
            baseAnswers.address = foundProj.address || strVal(baseAnswers.address);
            if (foundProj.area_code) baseAnswers.code = foundProj.area_code;
          }
        }
        if (initialSiteVisitId) {
          const sv = siteVisits.find((v) => v.id === initialSiteVisitId);
          if (sv) {
            baseAnswers.address = sv.site_address || strVal(baseAnswers.address);
            baseAnswers.visit_date = sv.visit_date || '';
            baseAnswers.site_visit = 'Inspected/পরিদর্শন হয়েছে';
            baseAnswers.diagnosis = sv.observations || '';
          }
        }

        setAnswers(baseAnswers);
        setExtraConfig(nextExtra);

        let nextRef = '';
        let nextQNo = '';
        try {
          const res = await api.getNextRef(
            'quotation',
            strVal(baseAnswers.code) || settings.defaultAreaCode || 'khu',
            todayIso,
          );
          if (!active) return;
          nextRef = res.ref_number;
          nextQNo = res.quotation_no || '';
          setRefNumber(nextRef);
          setQuotationNo(nextQNo);
        } catch {
          // Leave blank if offline
        }
        if (active) {
          setConfirmDiscardBack(false);
          setDirtyBaseline(
            JSON.stringify({
              refNumber: nextRef,
              quotationNo: nextQNo,
              quoteDate: todayIso,
              status: 'Draft',
              language: settings.defaultLanguage,
              lengthMode: settings.defaultLengthMode,
              formatPref: settings.defaultFormatPref,
              customerId: initialCustomerId,
              projectId: initialProjectId,
              siteVisitId: initialSiteVisitId,
              answers: baseAnswers,
              boqRows: [],
              extraConfig: nextExtra,
            }),
          );
        }
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [editingId, initialCustomerId, initialProjectId, initialSiteVisitId]);

  // Real-time duplicate customer detection when creating/entering client info
  useEffect(() => {
    if (customerId || dismissedDuplicate) {
      setDuplicateMatches([]);
      return;
    }
    const name = strVal(answers.client);
    const phone = strVal(answers.phone);
    const address = strVal(answers.address);
    if (!phone.trim() && !name.trim()) {
      setDuplicateMatches([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await api.checkDuplicateCustomer({name, phone, address});
        if (!cancelled) {
          setDuplicateMatches(res.matches || []);
        }
      } catch {
        // Ignore network errors during typing
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [answers.client, answers.phone, answers.address, customerId, dismissedDuplicate]);

  function mergeQuotationExtraConfig(incoming?: Partial<QuotationExtraConfig>): QuotationExtraConfig {
    return {
      ...DEFAULT_EXTRA_CONFIG,
      ...(incoming || {}),
      puDetails: {...DEFAULT_EXTRA_CONFIG.puDetails!, ...(incoming?.puDetails || {})},
      epoxyDetails: {...DEFAULT_EXTRA_CONFIG.epoxyDetails!, ...(incoming?.epoxyDetails || {})},
      qcDetails: {...DEFAULT_EXTRA_CONFIG.qcDetails!, ...(incoming?.qcDetails || {})},
      specializedDetails: {
        ...DEFAULT_EXTRA_CONFIG.specializedDetails!,
        ...(incoming?.specializedDetails || {}),
      },
      perFlatDetails: {...DEFAULT_EXTRA_CONFIG.perFlatDetails!, ...(incoming?.perFlatDetails || {})},
      tileDetails: {...DEFAULT_EXTRA_CONFIG.tileDetails!, ...(incoming?.tileDetails || {})},
      v2Checklist: incoming?.v2Checklist
        ? {...(DEFAULT_EXTRA_CONFIG.v2Checklist || {}), ...incoming.v2Checklist}
        : DEFAULT_EXTRA_CONFIG.v2Checklist,
    };
  }

  function loadVersionIntoState(
    v: QuotationVersion,
    custId: string | null,
    projIdOverride?: string | null,
    svIdOverride?: string | null,
  ) {
    const loadedAnswers = v.answers || {};
    const loadedBoq = Array.isArray(v.boq_rows) ? v.boq_rows : [];
    const loadedExtra = mergeQuotationExtraConfig(v.extra_config);
    const nextProjId = projIdOverride !== undefined ? projIdOverride : projectId;
    const nextSvId = svIdOverride !== undefined ? svIdOverride : siteVisitId;
    setViewingVersion(v.version_number);
    setLoadedVersionSnapshot(v.settings_snapshot || null);
    setCustomerId(custId);
    setRefNumber(v.ref_number);
    setQuotationNo(v.quotation_no);
    setQuoteDate(v.quote_date);
    setStatus(v.status);
    setLanguage(v.language);
    setLengthMode(v.length_mode);
    setFormatPref(v.format_pref);
    setAnswers(loadedAnswers);
    setBoqRows(loadedBoq);
    setExtraConfig(loadedExtra);
    if (strVal(loadedAnswers.qty) || strVal(loadedAnswers.rates) || strVal(loadedAnswers.boq)) {
      setShowTextBoqFallback(true);
    }
    setVersionNote('');
    setDismissedDuplicate(false);
    setStepValidationIds([]);
    setStepErrorMsg('');
    setConfirmDiscardBack(false);
    setDirtyBaseline(
      JSON.stringify({
        refNumber: v.ref_number,
        quotationNo: v.quotation_no,
        quoteDate: v.quote_date,
        status: v.status,
        language: v.language,
        lengthMode: v.length_mode,
        formatPref: v.format_pref,
        customerId: custId,
        projectId: nextProjId,
        siteVisitId: nextSvId,
        answers: loadedAnswers,
        boqRows: loadedBoq,
        extraConfig: loadedExtra,
      }),
    );
  }

  async function regenerateRef() {
    try {
      const code = strVal(answers.code) || settings.defaultAreaCode || 'khu';
      const dt = strVal(answers.qdate) || quoteDate || todayIso;
      const res = await api.getNextRef('quotation', code, dt);
      setRefNumber(res.ref_number);
      setQuotationNo(res.quotation_no || '');
      setSuccessMsg('Updated next available reference number.');
      setTimeout(() => setSuccessMsg(''), 2500);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not generate reference number.');
    }
  }

  function applyCustomer(c: CustomerRecord) {
    setCustomerId(c.id);
    setProjectId((prevProj) => reconcileLinkedChildId(prevProj, projects, c.id));
    setSiteVisitId((prevSv) => reconcileLinkedChildId(prevSv, siteVisits, c.id));
    setAnswers((prev) => ({
      ...prev,
      client: c.designation ? `${c.name}, ${c.designation}` : c.name,
      phone: c.phone || strVal(prev.phone),
      project: c.project_name || strVal(prev.project),
      address: c.address || strVal(prev.address),
      code: c.area_code || strVal(prev.code) || settings.defaultAreaCode,
    }));
    if (c.attention) {
      setExtraConfig((prev) => ({...prev, attentionPerson: c.attention}));
    }
    setShowCustomerPicker(false);
    setSuccessMsg(`Loaded customer: ${c.name}`);
    setTimeout(() => setSuccessMsg(''), 2500);
  }

  function setAnswer(id: string, val: string | string[]) {
    setStepValidationIds((prev) => prev.filter((x) => x !== id));
    if (stepErrorMsg) setStepErrorMsg('');
    setAnswers((prev) => {
      const next = {...prev, [id]: val};
      if (id === 'qdate' && typeof val === 'string' && val) {
        setQuoteDate(val);
      }
      if (id === 'lang' && typeof val === 'string') {
        if (val.startsWith('English')) setLanguage('English');
        else if (val.startsWith('Bangla')) setLanguage('Bangla');
        else if (val.startsWith('Both')) setLanguage('Both');
      }
      if (id === 'size' && typeof val === 'string') {
        if (val.startsWith('Full')) setLengthMode('Full');
        else if (val.startsWith('Short')) setLengthMode('Short');
      }
      if (id === 'fmt' && typeof val === 'string') {
        if (val.startsWith('Word')) setFormatPref('DOCX');
        else if (val.startsWith('PDF')) setFormatPref('PDF');
        else if (val.startsWith('Both')) setFormatPref('Both');
      }
      return next;
    });
  }

  function toggleMultiChip(id: string, option: string) {
    const current = arrVal(answers[id]);
    const exists = current.includes(option);
    const updated = exists ? current.filter((o) => o !== option) : [...current, option];
    setAnswer(id, updated);
  }

  // Build lookup maps from live formSections so custom Settings edits, labels & numbers stay intact
  const {qMap, qNumMap, secMap} = useMemo(() => {
    const qLookup = new Map<string, FormQuestion>();
    const numLookup = new Map<string, number>();
    const sLookup = new Map<string, FormSection>();
    let running = 0;
    for (const sec of formSections) {
      sLookup.set(sec.id, sec);
      for (const q of sec.questions) {
        if (!q.disabled) {
          running += 1;
          numLookup.set(q.id, running);
        }
        qLookup.set(q.id, q);
      }
    }
    return {qMap: qLookup, qNumMap: numLookup, secMap: sLookup};
  }, [formSections]);

  const selectedWorks = useMemo(() => arrVal(answers.works), [answers.works]);

  const workFlags = useMemo(
    () => computeWorkCategoryFlags({selectedWorks, showAllSteps, secMap}),
    [selectedWorks, showAllSteps, secMap],
  );

  const showPerFlatFields = useMemo(() => {
    const pf = extraConfig.perFlatDetails;
    const hasValues = Boolean(
      pf &&
        (pf.totalFlats.trim() ||
          pf.flatSizeSqft.trim() ||
          pf.floorSummary.trim() ||
          pf.floorWisePaymentNote.trim()),
    );
    return showAllSteps || showPerFlatToggle || extraConfig.templatePreset === 'per_flat' || hasValues;
  }, [showAllSteps, showPerFlatToggle, extraConfig.templatePreset, extraConfig.perFlatDetails]);

  const showWarrantyDetails = useMemo(() => {
    const w = strVal(answers.warr);
    const hasSavedWarrantyDetails = Boolean(strVal(answers.warrnote) || strVal(answers.warr_excl));
    if (showAllSteps || hasSavedWarrantyDetails) return true;
    return w.startsWith('Yes') || w.startsWith('Separate');
  }, [answers.warr, answers.warrnote, answers.warr_excl, showAllSteps]);

  const showWpPondingNote = useMemo(() => {
    const t = strVal(answers.wp_test);
    const hasNote = Boolean(strVal(answers.wp_testnote));
    if (showAllSteps || hasNote) return true;
    return t.startsWith('Yes') || t.startsWith('To be confirmed');
  }, [answers.wp_test, answers.wp_testnote, showAllSteps]);

  function isSectionVisibleInSchema(sec: FormSection): boolean {
    if (sec.disabled) return false;
    if (showAllSteps) return true;
    if (!sec.conditionalWorkMatch || sec.conditionalWorkMatch.length === 0) return true;
    if (selectedWorks.length === 0) return false;
    return sec.conditionalWorkMatch.some((kw) =>
      selectedWorks.some((w) => w.toLowerCase().includes(kw.toLowerCase())),
    );
  }

  const wizardSteps = useMemo(
    () =>
      buildWizardSteps({
        formSections,
        qMap,
        secMap,
        selectedWorks,
        workFlags,
        answers,
        extraConfig,
        boqRows,
        refNumber,
        quotationNo,
        showAllSteps,
        showWarrantyDetails,
        showPerFlatFields,
      }),
    [
      formSections,
      qMap,
      secMap,
      selectedWorks,
      workFlags,
      answers,
      extraConfig,
      boqRows,
      refNumber,
      quotationNo,
      showAllSteps,
      showWarrantyDetails,
      showPerFlatFields,
    ],
  );

  const currentIdx = useMemo(() => {
    const idx = wizardSteps.findIndex((s) => s.id === currentStepId);
    return idx >= 0 ? idx : 0;
  }, [wizardSteps, currentStepId]);

  const currentStep: WizardStepDef = wizardSteps[currentIdx] || wizardSteps[0];
  const progressPct = Math.round(((currentIdx + 1) / Math.max(1, wizardSteps.length)) * 100);

  const activeDetailSheetBadges = useMemo(() => {
    const active: string[] = [];
    if (workFlags.painting) active.push('Painting');
    if (workFlags.waterproofing) active.push('Waterproofing');
    if (workFlags.epoxy) active.push('Epoxy');
    if (workFlags.pu) active.push('PU Coating');
    if (workFlags.tile) active.push('Tile');
    if (workFlags.salt) active.push('Salt/Fungus');
    if (workFlags.gypsum) active.push('Gypsum');
    if (workFlags.pvc) active.push('PVC/WPC');
    if (workFlags.other) active.push('Other');
    return active;
  }, [workFlags]);

  const qcChecklistOptions = useMemo(() => {
    const items: Array<{id: string; labelEn: string; labelBn: string; group: string}> = [
      {id: 'Site inspection & photo log', labelEn: 'Visual site inspection completed', labelBn: 'সাইট পরিদর্শন সম্পন্ন', group: 'General'},
      {id: 'Moisture meter assessment', labelEn: 'Moisture meter reading verified', labelBn: 'ময়েশ্চার মিটার পরীক্ষা', group: 'General'},
    ];
    if (workFlags.painting) {
      items.push(
        {id: 'Painting: Surface prep & scraping', labelEn: 'Surface scraping, sanding & prep check', labelBn: 'পেইন্টিং সারফেস প্রস্তুতি যাচাই', group: 'Painting'},
        {id: 'Painting: Putty & primer inspection', labelEn: 'Putty leveling & primer coat check', labelBn: 'পুটি ও প্রাইমার যাচাই', group: 'Painting'},
        {id: 'Painting: Finish coat & shade check', labelEn: 'Each coat & final finish inspection', labelBn: 'ফিনিশ কোট ও রঙ যাচাই', group: 'Painting'},
      );
    }
    if (workFlags.waterproofing) {
      items.push(
        {id: 'Waterproofing: Crack, slope & substrate check', labelEn: 'Crack/joint repair & slope check', labelBn: 'ফাটল ও ঢাল যাচাই', group: 'Waterproofing'},
        {id: 'Waterproofing: Coat thickness & curing check', labelEn: 'Membrane coats, thickness & curing check', labelBn: 'লেয়ার, পুরুত্ব ও কিউরিং যাচাই', group: 'Waterproofing'},
        {id: 'Waterproofing: Ponding / water leakage test', labelEn: 'Ponding / leakage test verification', labelBn: 'পন্ডিং / লিকেজ টেস্ট যাচাই', group: 'Waterproofing'},
      );
    }
    if (workFlags.epoxy || workFlags.pu) {
      items.push(
        {id: 'Epoxy/PU: Grinding profile & dust removal', labelEn: 'Grinding profile & dust/oil removal check', labelBn: 'গ্রাইন্ডিং ও পরিচ্ছন্নতা যাচাই', group: 'Epoxy / PU'},
        {id: 'Epoxy/PU: Mixing ratio & DFT thickness check', labelEn: 'Mixing ratio, DFT thickness & adhesion check', labelBn: 'মিক্সিং অনুপাত ও পুরুত্ব যাচাই', group: 'Epoxy / PU'},
        {id: 'Epoxy/PU: Final curing & traffic readiness', labelEn: 'Final gloss/anti-slip & curing time check', labelBn: 'চূড়ান্ত ফিনিশ ও কিউরিং যাচাই', group: 'Epoxy / PU'},
      );
    }
    if (workFlags.tile) {
      items.push(
        {id: 'Tile: Level, adhesive bed & grout joint check', labelEn: 'Substrate level, adhesive bed & grout alignment', labelBn: 'লেভেল, অ্যাডহেসিভ ও গ্রাউট যাচাই', group: 'Tile'},
      );
    }
    return items;
  }, [workFlags]);

  function toggleQcCheck(checkId: string) {
    setExtraConfig((prev) => {
      const cur = prev.qcDetails?.checks || [];
      const next = cur.includes(checkId) ? cur.filter((x) => x !== checkId) : [...cur, checkId];
      return {
        ...prev,
        qcDetails: {
          checks: next,
          inspectionRemarks: prev.qcDetails?.inspectionRemarks || '',
        },
      };
    });
  }

  function scrollStageIntoView() {
    setTimeout(() => {
      stageTopRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
    }, 20);
  }

  function goToStepId(stepId: string, opts?: {fromReview?: boolean}) {
    setStepValidationIds([]);
    setStepErrorMsg('');
    if (opts?.fromReview) {
      setReturnToReview(true);
    } else if (stepId === 'step_review') {
      setReturnToReview(false);
    }
    setCurrentStepId(stepId);
    setShowStepsDrawer(false);
    scrollStageIntoView();
  }

  function handlePrevStep() {
    if (currentIdx <= 0) return;
    goToStepId(wizardSteps[currentIdx - 1].id);
  }

  function handleNextStep(allowSkipRequired = false) {
    if (!allowSkipRequired) {
      const missingIds = currentStep.questionIds.filter((id) => {
        const q = qMap.get(id);
        return Boolean(q && !q.disabled && q.required && !isFilledAnswerValue(answers[id]));
      });
      if (missingIds.length > 0) {
        setStepValidationIds(missingIds);
        const labels = missingIds.map((id) => qMap.get(id)?.labelEn || id).join(', ');
        setStepErrorMsg(`Required before finalizing: ${labels}.`);
        return;
      }

      const invalidIds: string[] = [];
      const invalidMsgs: string[] = [];
      if (currentStep.questionIds.includes('phone')) {
        const phoneVal = strVal(answers.phone).trim();
        if (phoneVal && !isValidBdMobile(phoneVal)) {
          invalidIds.push('phone');
          invalidMsgs.push('Enter a valid 11-digit BD mobile number (e.g. 017XXXXXXXX).');
        }
      }
      if (currentStep.questionIds.includes('floors')) {
        const floorsRaw = normalizeDigits(strVal(answers.floors)).trim();
        if (
          floorsRaw &&
          (/^-\s*\d/.test(floorsRaw) ||
            (/^\d+(\.\d+)?$/.test(floorsRaw) && !Number.isInteger(Number(floorsRaw))))
        ) {
          invalidIds.push('floors');
          invalidMsgs.push('Number of floors must be a non-negative whole number.');
        }
      }
      if (currentStep.id === 'step_dimensions') {
        const flatsRaw = normalizeDigits(extraConfig.v2Checklist?.flatCount || '').trim();
        if (flatsRaw && !/^\d+$/.test(flatsRaw)) {
          invalidMsgs.push('Number of flats must be a non-negative whole number.');
        }
      }
      if (currentStep.questionIds.includes('valid')) {
        const validRaw = normalizeDigits(strVal(answers.valid)).trim();
        if (validRaw && !/^\d+(\.\d+)?$/.test(validRaw)) {
          invalidIds.push('valid');
          invalidMsgs.push('Quotation validity (days) must be a non-negative number.');
        }
      }
      if (invalidMsgs.length > 0) {
        setStepValidationIds(invalidIds);
        setStepErrorMsg(invalidMsgs.join(' '));
        return;
      }
    }
    if (currentIdx < wizardSteps.length - 1) {
      goToStepId(wizardSteps[currentIdx + 1].id);
    }
  }

  function renderQ(
    id: string,
    opts?: {
      columns?: 1 | 2 | 3;
      responsibilityMode?: boolean;
      compactTextarea?: boolean;
      hideLabel?: boolean;
    },
  ) {
    const q = qMap.get(id);
    if (!q || q.disabled) return null;
    return (
      <ChecklistQuestionField
        key={q.id}
        question={q}
        displayNo={qNumMap.get(q.id)}
        value={answers[q.id]}
        onChange={(val) => setAnswer(q.id, val)}
        onToggleMulti={(opt) => toggleMultiChip(q.id, opt)}
        columns={opts?.columns ?? 2}
        responsibilityMode={opts?.responsibilityMode}
        compactTextarea={opts?.compactTextarea}
        hideLabel={opts?.hideLabel}
        hasError={stepValidationIds.includes(q.id)}
      />
    );
  }

  const effectiveSettings = useMemo<DocumentCustomizationSettings>(
    () =>
      loadedVersionSnapshot
        ? {...settings, ...loadedVersionSnapshot}
        : settings,
    [settings, loadedVersionSnapshot],
  );

  const autoCalcSummary = useMemo(() => {
    if (extraConfig.calcMode !== 'auto' || !extraConfig.autoCalcConfig) return null;
    return calculateAutoQuotation(
      extraConfig.autoCalcConfig,
      extraConfig.v2Checklist?.extraTreatments,
    );
  }, [extraConfig.calcMode, extraConfig.autoCalcConfig, extraConfig.v2Checklist?.extraTreatments]);

  const tdsNeeded = useMemo(
    () => needsWaterproofingTdsCheck(answers, extraConfig.v2Checklist),
    [answers, extraConfig.v2Checklist],
  );

  function buildInitialAutoCalcConfig(): QuotationAutoCalcConfig {
    if (extraConfig.autoCalcConfig && extraConfig.autoCalcConfig.packages.length > 0) {
      return extraConfig.autoCalcConfig;
    }
    const parseNum = (raw: unknown) =>
      Number(normalizeDigits(String(raw ?? '0')).replace(/[^\d.]/g, '')) || 0;
    const parseIntNum = (raw: unknown) =>
      Number(normalizeDigits(String(raw ?? '0')).replace(/[^\d]/g, '')) || 0;

    const existingLines = boqRows.map((r, i) => ({
      id: r.id || `al_${i}_${Date.now().toString(36)}`,
      desc: r.description || r.partWork || `Line ${i + 1}`,
      spec: r.specification || '',
      unit: r.unit || 'SFT',
      qty: parseNum(r.qty),
      rate: parseNum(r.rate),
      isTile: /tile|টাইল/i.test(`${r.partWork} ${r.description}`),
      wastagePct: parseNum(extraConfig.v2Checklist?.tileWastagePct),
      chargeWastage: false,
      notes: r.notes || '',
    }));

    const flatsNum = parseIntNum(
      extraConfig.v2Checklist?.flatCount ||
        extraConfig.perFlatDetails?.totalFlats ||
        '0',
    );

    return {
      packages: [
        {
          id: `pkg_1_${Date.now().toString(36)}`,
          name: selectedWorks[0] ? splitOpt(selectedWorks[0]).en : 'Package 1',
          workKeys: selectedWorks,
          pricingMode: existingLines.length > 0 ? 1 : 3,
          lumpSum: parseNum(answers.subtotal || answers.grand),
          perFlatRate: 0,
          flatsCount: flatsNum,
          lines:
            existingLines.length > 0
              ? existingLines
              : [
                  {
                    id: `al_0_${Date.now().toString(36)}`,
                    desc: selectedWorks[0] ? splitOpt(selectedWorks[0]).en : 'Surface Treatment & Painting',
                    unit: 'SFT',
                    qty: parseNum(answers.area),
                    rate: 0,
                  },
                ],
        },
      ],
      discount: parseNum(answers.discount),
      vatPct: 0,
      overrideTotal: null,
      overrideReason: '',
      wpTdsVerified: false,
      languageMode: language === 'Bangla' ? 'BN' : 'EN',
    };
  }

  function switchCalcMode(nextMode: 'manual' | 'auto') {
    if (nextMode === 'auto') {
      const cfg = buildInitialAutoCalcConfig();
      setExtraConfig((prev) => ({
        ...prev,
        calcMode: 'auto',
        autoCalcConfig: cfg,
      }));
      setSuccessMsg('Switched to V3.1 Auto-Calculate Engine. Edit packages below and sync to BOQ & Totals.');
    } else {
      setExtraConfig((prev) => ({...prev, calcMode: 'manual'}));
      setSuccessMsg('Switched to Manual Verbatim Mode. Figures are preserved verbatim without recalculation.');
    }
  }

  function updateAutoCalcConfig(
    updater: (prev: QuotationAutoCalcConfig) => QuotationAutoCalcConfig,
  ) {
    setExtraConfig((prev) => {
      const base = prev.autoCalcConfig || buildInitialAutoCalcConfig();
      return {
        ...prev,
        calcMode: 'auto',
        autoCalcConfig: updater(base),
      };
    });
  }

  function syncAutoSummaryToDocument(quiet = false) {
    const cfg = extraConfig.autoCalcConfig;
    if (!cfg) return;
    const sum = calculateAutoQuotation(cfg, extraConfig.v2Checklist?.extraTreatments);
    const wordsText =
      language === 'Bangla'
        ? sum.wordsBn
        : language === 'Both'
          ? `${sum.wordsEn} / ${sum.wordsBn}`
          : sum.wordsEn;

    setBoqRows(sum.generatedBoqRows);
    setAnswers((prev) => ({
      ...prev,
      subtotal: formatBdt(sum.subtotal),
      discount: sum.discount > 0 ? formatBdt(sum.discount) : '',
      vat:
        sum.vatPct > 0
          ? 'Excluded/ধরা নেই'
          : strVal(prev.vat) || 'Included/ধরা আছে',
      taxnote:
        sum.vatPct > 0
          ? `VAT ${sum.vatPct}% (BDT ${formatBdt(sum.vatAmount)}) applied on taxable subtotal`
          : strVal(prev.taxnote),
      grand: formatBdt(sum.finalGrandTotal),
      words: wordsText,
    }));
    if (!quiet) {
      setSuccessMsg(
        `Synced BDT ${formatBdt(sum.finalGrandTotal)} and ${sum.generatedBoqRows.length} BOQ row(s) to quotation preview.`,
      );
    }
  }

  function handleApplyQuickEntry(force = false) {
    if (!quickEntryParsed) return;
    const hasExistingData = Boolean(
      strVal(answers.client) || strVal(answers.phone) || arrVal(answers.works).length > 0,
    );
    if (!force && hasExistingData) {
      setConfirmQuickEntryOverwrite(true);
      return;
    }

    const {patchAnswers, patchAttentionPerson, patchV2, patchAutoCalc} = quickEntryParsed;

    setAnswers((prev) => {
      const next: QuotationAnswers = {...prev};
      for (const [k, v] of Object.entries(patchAnswers)) {
        if (v !== undefined) next[k] = v;
      }
      return next;
    });

    setExtraConfig((prev) => {
      const nextV2 = {
        ...(prev.v2Checklist || {}),
        ...patchV2,
      };
      const baseAuto = prev.autoCalcConfig || buildInitialAutoCalcConfig();
      const firstPkg = baseAuto.packages[0] || {
        id: `pkg_1_${Date.now().toString(36)}`,
        name: 'Package 1',
        pricingMode: 3 as const,
        lumpSum: 0,
        perFlatRate: 0,
        flatsCount: Number(normalizeDigits(patchV2.flatCount || '0')) || 0,
        lines: [],
      };
      const updatedFirstPkg: QuotationAutoPackageConfig = {
        ...firstPkg,
        flatsCount: patchV2.flatCount
          ? Number(normalizeDigits(patchV2.flatCount)) || 0
          : firstPkg.flatsCount,
        ...(patchAutoCalc.suggestedLumpSum !== undefined
          ? {pricingMode: 3, lumpSum: patchAutoCalc.suggestedLumpSum}
          : {}),
        ...(patchAutoCalc.suggestedPerFlat !== undefined
          ? {pricingMode: 2, perFlatRate: patchAutoCalc.suggestedPerFlat}
          : {}),
      };

      const shouldSwitchAuto =
        patchAutoCalc.suggestedLumpSum !== undefined ||
        patchAutoCalc.suggestedPerFlat !== undefined ||
        patchAutoCalc.discount !== undefined ||
        patchAutoCalc.vatPct !== undefined;

      return {
        ...prev,
        attentionPerson: patchAttentionPerson ?? prev.attentionPerson,
        v2Checklist: nextV2,
        ...(shouldSwitchAuto
          ? {
              calcMode: 'auto' as const,
              autoCalcConfig: {
                ...baseAuto,
                discount: patchAutoCalc.discount ?? baseAuto.discount,
                vatPct: patchAutoCalc.vatPct ?? baseAuto.vatPct,
                packages: [updatedFirstPkg, ...baseAuto.packages.slice(1)],
              },
            }
          : {}),
      };
    });

    setDismissedDuplicate(false);
    setConfirmQuickEntryOverwrite(false);
    setShowQuickEntry(false);
    setQuickEntryParsed(null);
    setSuccessMsg(`Applied ${quickEntryParsed.understood.length} parsed field(s) into quotation form.`);
  }

  const effectiveDocInputs = useMemo(() => {
    if (extraConfig.calcMode === 'auto' && autoCalcSummary) {
      const wordsText =
        language === 'Bangla'
          ? autoCalcSummary.wordsBn
          : language === 'Both'
            ? `${autoCalcSummary.wordsEn} / ${autoCalcSummary.wordsBn}`
            : autoCalcSummary.wordsEn;
      return {
        boqRows: autoCalcSummary.generatedBoqRows,
        answers: {
          ...answers,
          subtotal: formatBdt(autoCalcSummary.subtotal),
          discount: autoCalcSummary.discount > 0 ? formatBdt(autoCalcSummary.discount) : '',
          vat:
            autoCalcSummary.vatPct > 0
              ? 'Excluded/ধরা নেই'
              : strVal(answers.vat) || 'Included/ধরা আছে',
          taxnote:
            autoCalcSummary.vatPct > 0
              ? `VAT ${autoCalcSummary.vatPct}% (BDT ${formatBdt(autoCalcSummary.vatAmount)}) applied on taxable subtotal`
              : strVal(answers.taxnote),
          grand: formatBdt(autoCalcSummary.finalGrandTotal),
          words: wordsText,
        },
      };
    }
    return {answers, boqRows};
  }, [extraConfig.calcMode, autoCalcSummary, language, answers, boqRows]);

  const warnings = useMemo(
    () => getQuotationWarnings(effectiveDocInputs.answers, effectiveDocInputs.boqRows),
    [effectiveDocInputs],
  );

  const builtDoc = useMemo(
    () =>
      buildQuotationDocument({
        refNumber: refNumber || 'DRAFT-REF',
        quotationNo: quotationNo || 'CC/QTN/DRAFT',
        quoteDate,
        language,
        lengthMode,
        answers: effectiveDocInputs.answers,
        boqRows: effectiveDocInputs.boqRows,
        extraConfig,
        settings: effectiveSettings,
      }),
    [
      refNumber,
      quotationNo,
      quoteDate,
      language,
      lengthMode,
      effectiveDocInputs,
      extraConfig,
      effectiveSettings,
    ],
  );

  async function handleSave(
    targetStatus?: DocumentStatus,
    noteOverride?: string,
    extraConfigOverride?: QuotationExtraConfig,
  ): Promise<boolean> {
    if (saving) return false;
    setErrorMsg('');
    setSuccessMsg('');

    const effectiveStatus = targetStatus || status;
    let effectiveExtraConfig = extraConfigOverride ?? extraConfig;
    let answersToSave = answers;
    let boqToSave = boqRows;

    if (effectiveExtraConfig.calcMode === 'auto' && effectiveExtraConfig.autoCalcConfig) {
      const sum = calculateAutoQuotation(
        effectiveExtraConfig.autoCalcConfig,
        effectiveExtraConfig.v2Checklist?.extraTreatments,
      );
      const wordsText =
        language === 'Bangla'
          ? sum.wordsBn
          : language === 'Both'
            ? `${sum.wordsEn} / ${sum.wordsBn}`
            : sum.wordsEn;
      boqToSave = sum.generatedBoqRows;
      answersToSave = {
        ...answers,
        subtotal: formatBdt(sum.subtotal),
        discount: sum.discount > 0 ? formatBdt(sum.discount) : '',
        vat:
          sum.vatPct > 0
            ? 'Excluded/ধরা নেই'
            : strVal(answers.vat) || 'Included/ধরা আছে',
        taxnote:
          sum.vatPct > 0
            ? `VAT ${sum.vatPct}% (BDT ${formatBdt(sum.vatAmount)}) applied on taxable subtotal`
            : strVal(answers.taxnote),
        grand: formatBdt(sum.finalGrandTotal),
        words: wordsText,
      };
    }

    const v31Validation = validateQuotationForIssue({
      targetStatus: effectiveStatus,
      answers: answersToSave,
      calcMode: effectiveExtraConfig.calcMode === 'auto' ? 'auto' : 'manual',
      autoConfig: effectiveExtraConfig.autoCalcConfig,
      extraTreatments: effectiveExtraConfig.v2Checklist?.extraTreatments,
      v2: effectiveExtraConfig.v2Checklist,
    });

    if (effectiveStatus === 'Final') {
      const missingReq: string[] = [];
      for (const sec of formSections) {
        if (!isSectionVisibleInSchema(sec)) continue;
        for (const q of sec.questions) {
          if (q.disabled || !q.required) continue;
          const v = answersToSave[q.id];
          const empty = Array.isArray(v) ? v.length === 0 : !String(v || '').trim();
          if (empty) missingReq.push(q.labelEn);
        }
      }
      if (missingReq.length > 0 || v31Validation.errors.length > 0) {
        const allErrs = [
          ...(missingReq.length > 0 ? [`Missing required fields: ${missingReq.join(', ')}`] : []),
          ...v31Validation.errors,
        ];
        setErrorMsg(`Cannot mark as Final. ${allErrs.join(' | ')}`);
        return false;
      }
    } else if (v31Validation.errors.length > 0) {
      // Even in Draft mode, block corrupted math / negative values / invalid phone / wastage bounds
      const blockingDraftErrors = v31Validation.errors.filter(
        (e) =>
          /negative|exceed|between 0 and 100|whole number|Mobile number|override reason|cannot replace|wastage/i.test(
            e,
          ),
      );
      if (blockingDraftErrors.length > 0) {
        setErrorMsg(blockingDraftErrors.join(' | '));
        return false;
      }
    }

    if (!refNumber.trim() || !quotationNo.trim()) {
      setErrorMsg('Reference Number and Quotation No. are required.');
      return false;
    }

    setSaving(true);
    try {
      const res = await api.saveQuotation({
        id: quotationId || undefined,
        ref_number: refNumber.trim(),
        quotation_no: quotationNo.trim(),
        customer_id: customerId,
        project_id: projectId,
        site_visit_id: siteVisitId,
        client_name: strVal(answersToSave.client),
        phone: strVal(answersToSave.phone),
        project_name: strVal(answersToSave.project),
        quote_date: quoteDate,
        status: effectiveStatus,
        language,
        length_mode: lengthMode,
        format_pref: formatPref,
        followup_date: effectiveExtraConfig.v2Checklist?.followupDate || '',
        next_action: effectiveExtraConfig.v2Checklist?.nextAction || '',
        answers: answersToSave,
        boq_rows: boqToSave,
        extra_config: effectiveExtraConfig,
        settings_snapshot: settings,
        version_note:
          noteOverride?.trim() ||
          versionNote.trim() ||
          (quotationId ? 'Updated quotation' : 'Initial version'),
      });

      setQuotationId(res.quotation.id);
      setStatus(effectiveStatus);
      setLoadedVersionSnapshot(settings);
      if (effectiveExtraConfig.calcMode === 'auto') {
        setAnswers(answersToSave);
        setBoqRows(boqToSave);
      }
      if (extraConfigOverride) {
        setExtraConfig(extraConfigOverride);
      }
      setVersionNote('');
      setConfirmDiscardBack(false);
      const detail = await api.getQuotation(res.quotation.id);
      setVersions(detail.versions);
      setViewingVersion(res.version_number);
      setDirtyBaseline(
        JSON.stringify({
          refNumber: res.quotation.ref_number,
          quotationNo: res.quotation.quotation_no,
          quoteDate,
          status: effectiveStatus,
          language,
          lengthMode,
          formatPref,
          customerId,
          projectId,
          siteVisitId,
          answers: answersToSave,
          boqRows: boqToSave,
          extraConfig: effectiveExtraConfig,
        }),
      );
      onCustomersRefresh();
      onSaved(res.quotation);
      const freshWarnings = getQuotationWarnings(answersToSave, boqToSave);
      setSuccessMsg(
        `Saved ${res.quotation.quotation_no} (Version ${res.version_number})${
          freshWarnings.length > 0 ? ' — Please review missing field notices.' : '.'
        }`,
      );
      return true;
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to save quotation.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadDocx(snapshotOverride?: EditableDocumentSnapshot) {
    setErrorMsg('');
    try {
      const activeEdited = snapshotOverride ?? extraConfig.editedDocument;
      const blob = activeEdited
        ? await exportEditedSnapshotToDocx(activeEdited)
        : await generateQuotationDocxBlob(builtDoc);
      const safeName = (strVal(answers.project) || strVal(answers.client) || refNumber || 'Quotation')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 40);
      triggerBlobDownload(blob, `${safeName}_${refNumber}_v${viewingVersion || 1}.docx`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to generate DOCX.');
    }
  }

  function handlePrintPdf() {
    setActiveTab('preview');
  }

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.project_name.toLowerCase().includes(q),
    );
  }, [customers, customerSearch]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-[var(--cc-text-muted)]">
        Loading quotation...
      </div>
    );
  }

  function renderWizardStepContent() {
    const k = currentStep.extraKind;

    // 1. Setup Step (Customer Picker & Quotation Reference)
    if (k === 'setup') {
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--cc-border-subtle)]">
            <span className="text-xs text-[var(--cc-text-2)]">
              Load saved client details automatically or enter reference fields below.
            </span>
            <button
              type="button"
              onClick={() => setShowCustomerPicker((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors min-h-[44px]"
            >
              <UserCheck className="w-4 h-4 text-[var(--cc-cyan)]" />
              Select Saved Customer ({customers.length})
            </button>
          </div>

          {customerId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cc-blue)]/35 bg-[var(--cc-blue)]/10 px-3.5 py-2.5 text-xs">
              <div className="min-w-0 text-[var(--cc-text)]">
                <strong>Linked Customer:</strong>{' '}
                {(() => {
                  const linked = customers.find((c) => c.id === customerId);
                  return linked
                    ? `${linked.name}${linked.phone ? ` · ${linked.phone}` : ''}`
                    : customerId;
                })()}
              </div>
              <button
                type="button"
                onClick={() => {
                  setCustomerId(null);
                  setProjectId(null);
                  setSiteVisitId(null);
                  setDismissedDuplicate(false);
                  setSuccessMsg('Customer unlinked. Duplicate matching re-enabled.');
                  setTimeout(() => setSuccessMsg(''), 2500);
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger)]/50 min-h-[32px]"
              >
                Unlink
              </button>
            </div>
          )}

          {showCustomerPicker && (
            <div className="cc-card-2 p-3.5">
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search saved customer by name, phone, or project..."
                className="cc-input w-full px-3 py-2.5 text-sm mb-2 min-h-[44px]"
              />
              <div className="max-h-48 overflow-y-auto divide-y divide-[var(--cc-border-subtle)]">
                {filteredCustomers.length === 0 ? (
                  <p className="py-3 text-center text-xs text-[var(--cc-text-muted)]">No saved customers match.</p>
                ) : (
                  filteredCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => applyCustomer(c)}
                      className="w-full text-left px-2.5 py-2.5 hover:bg-[var(--cc-surface)] rounded-lg transition-colors min-h-[46px]"
                    >
                      <div className="text-sm font-semibold text-[var(--cc-text)]">
                        {c.name} {c.phone ? `· ${c.phone}` : ''}
                      </div>
                      <div className="text-xs text-[var(--cc-text-2)] truncate">
                        {[c.project_name, c.address].filter(Boolean).join(' — ')}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Ref Number
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  placeholder="khu-261212001"
                  className="cc-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums min-h-[46px]"
                />
                <button
                  type="button"
                  onClick={regenerateRef}
                  className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[46px] shrink-0"
                >
                  Auto
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Quotation No.
              </label>
              <input
                type="text"
                value={quotationNo}
                onChange={(e) => setQuotationNo(e.target.value)}
                placeholder="CC/QTN/261212001"
                className="cc-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Attention Person <span className="ml-1 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
              </label>
              <input
                type="text"
                value={extraConfig.attentionPerson}
                onChange={(e) =>
                  setExtraConfig((prev) => ({...prev, attentionPerson: e.target.value}))
                }
                placeholder="e.g. Mohammad Abdul Mannan"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Quotation Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as DocumentStatus)}
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              >
                <option value="Draft">Draft</option>
                <option value="Final">Final</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Linked Project <span className="ml-1 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
              </label>
              <select
                value={projectId || ''}
                onChange={(e) => setProjectId(e.target.value || null)}
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              >
                <option value="">No project linked</option>
                {projects
                  .filter((p) => !customerId || p.customer_id === customerId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Linked Site Visit <span className="ml-1 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
              </label>
              <select
                value={siteVisitId || ''}
                onChange={(e) => {
                  const id = e.target.value || null;
                  setSiteVisitId(id);
                  const sv = siteVisits.find((v) => v.id === id);
                  if (sv) {
                    setAnswers((prev) => ({
                      ...prev,
                      address: sv.site_address || strVal(prev.address),
                      visit_date: sv.visit_date || strVal(prev.visit_date),
                      site_visit: 'Inspected/পরিদর্শন হয়েছে',
                    }));
                  }
                }}
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              >
                <option value="">No site visit linked</option>
                {siteVisits
                  .filter((v) => !customerId || v.customer_id === customerId)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.ref_number} · {v.visit_date}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--cc-border-subtle)]">
            <button
              type="button"
              onClick={() => {
                const payload = {
                  refNumber,
                  quotationNo,
                  quoteDate,
                  language,
                  lengthMode,
                  formatPref,
                  answers,
                  boqRows,
                  extraConfig,
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
                triggerBlobDownload(blob, `${refNumber || 'quotation'}.json`);
              }}
              className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
            >
              Export Form JSON
            </button>
            <label className="cursor-pointer rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)]">
              Import Form JSON
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    try {
                      const parsed = JSON.parse(String(reader.result || ''));
                      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        setErrorMsg('Invalid quotation JSON structure.');
                        return;
                      }
                      if (parsed.answers !== undefined) {
                        if (
                          !parsed.answers ||
                          typeof parsed.answers !== 'object' ||
                          Array.isArray(parsed.answers)
                        ) {
                          setErrorMsg('Invalid quotation JSON: answers must be an object.');
                          return;
                        }
                        setAnswers(parsed.answers);
                      }
                      if (Array.isArray(parsed.boqRows)) setBoqRows(parsed.boqRows);
                      if (parsed.extraConfig && typeof parsed.extraConfig === 'object') {
                        setExtraConfig(mergeQuotationExtraConfig(parsed.extraConfig));
                      }
                      if (typeof parsed.quoteDate === 'string' && parsed.quoteDate.trim()) {
                        setQuoteDate(parsed.quoteDate);
                      }
                      if (
                        parsed.formatPref === 'DOCX' ||
                        parsed.formatPref === 'PDF' ||
                        parsed.formatPref === 'Both'
                      ) {
                        setFormatPref(parsed.formatPref);
                      }
                      if (parsed.language) setLanguage(parsed.language);
                      if (parsed.lengthMode) setLengthMode(parsed.lengthMode);
                      setStepValidationIds([]);
                      setStepErrorMsg('');
                      setConfirmDiscardBack(false);
                      setDismissedDuplicate(false);
                      setErrorMsg('');
                      setSuccessMsg('Imported quotation form JSON.');
                    } catch {
                      setErrorMsg('Invalid quotation JSON file.');
                    }
                  };
                  reader.readAsText(file);
                }}
              />
            </label>
          </div>
        </div>
      );
    }

    // 2. Per-Flat Dimensions Step (+ v2 building details)
    if (k === 'per_flat_toggle') {
      return (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {renderQ('floors')}
            {renderQ('area', {compactTextarea: true})}
          </div>
          <V2ClientBuildingExtras
            v2={extraConfig.v2Checklist || {}}
            onChange={(updater) => patchV2(extraConfig, setExtraConfig, updater)}
          />
          <div className="pt-3 border-t border-[var(--cc-border-subtle)]">
            <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[var(--cc-text)] cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={showPerFlatFields}
                onChange={(e) => setShowPerFlatToggle(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--cc-border)] accent-[var(--cc-blue)]"
              />
              <span>Include Per-Flat / Apartment Building Breakdown (Nil Nirjon style)</span>
            </label>

            {showPerFlatFields && (
              <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Total Flats / মোট ফ্ল্যাট সংখ্যা
                  </label>
                  <input
                    type="text"
                    value={extraConfig.perFlatDetails?.totalFlats || ''}
                    onChange={(e) =>
                      setExtraConfig((p) => ({
                        ...p,
                        perFlatDetails: {
                          ...DEFAULT_EXTRA_CONFIG.perFlatDetails!,
                          ...(p.perFlatDetails || {}),
                          totalFlats: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. 12 Nos. Residential Flats"
                    className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Approx. Flat Area / প্রতিটি ফ্ল্যাটের আয়তন
                  </label>
                  <input
                    type="text"
                    value={extraConfig.perFlatDetails?.flatSizeSqft || ''}
                    onChange={(e) =>
                      setExtraConfig((p) => ({
                        ...p,
                        perFlatDetails: {
                          ...DEFAULT_EXTRA_CONFIG.perFlatDetails!,
                          ...(p.perFlatDetails || {}),
                          flatSizeSqft: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. 1,450 SFT per unit"
                    className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Floor / Unit Breakdown / ফ্লোর ও ইউনিট বিবরণ
                  </label>
                  <input
                    type="text"
                    value={extraConfig.perFlatDetails?.floorSummary || ''}
                    onChange={(e) =>
                      setExtraConfig((p) => ({
                        ...p,
                        perFlatDetails: {
                          ...DEFAULT_EXTRA_CONFIG.perFlatDetails!,
                          ...(p.perFlatDetails || {}),
                          floorSummary: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. 2nd to 7th Floor (Units A & B)"
                    className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                    Floor-wise Payment Arrangement / ফ্লোর-ভিত্তিক পেমেন্ট শর্ত
                  </label>
                  <input
                    type="text"
                    value={extraConfig.perFlatDetails?.floorWisePaymentNote || ''}
                    onChange={(e) =>
                      setExtraConfig((p) => ({
                        ...p,
                        perFlatDetails: {
                          ...DEFAULT_EXTRA_CONFIG.perFlatDetails!,
                          ...(p.perFlatDetails || {}),
                          floorWisePaymentNote: e.target.value,
                        },
                      }))
                    }
                    placeholder="e.g. Floor-wise running bill upon flat completion"
                    className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    // 3. Conditional Waterproofing Ponding Test Step
    if (k === 'wp_ponding') {
      return (
        <div className="space-y-5">
          {renderQ('wp_test', {columns: 2})}
          {showWpPondingNote && renderQ('wp_testnote', {compactTextarea: true})}
        </div>
      );
    }

    // 4. Epoxy Steps (1, 2, 3)
    if (k === 'epoxy_1') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Epoxy Application Area &amp; Quantity
                <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                  কাজের স্থান ও পরিমাণ
                </span>
              </label>
              <input
                type="text"
                value={extraConfig.epoxyDetails?.locations || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    epoxyDetails: {
                      ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                      ...(p.epoxyDetails || {}),
                      locations: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. Basement Parking / Factory Floor (4,500 SFT)"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Existing Floor / Substrate Condition
                <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                  ফ্লোরের বর্তমান অবস্থা
                </span>
              </label>
              <input
                type="text"
                value={extraConfig.epoxyDetails?.substrateCondition || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    epoxyDetails: {
                      ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                      ...(p.epoxyDetails || {}),
                      substrateCondition: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. Old concrete with hairline cracks & minor oil stains"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Surface Preparation (Grinding / Dust &amp; Oil Removal / Crack Filling)
            </label>
            <textarea
              rows={3}
              value={extraConfig.epoxyDetails?.surfacePrep || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  epoxyDetails: {
                    ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                    ...(p.epoxyDetails || {}),
                    surfacePrep: e.target.value,
                  },
                }))
              }
              placeholder="e.g. Diamond grinding, oil degreasing, vacuum cleaning & epoxy putty joint repair"
              className="cc-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
      );
    }

    if (k === 'epoxy_2') {
      return (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Selected Epoxy System &amp; Product
              <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                ইপোক্সি সিস্টেম ও পণ্য
              </span>
            </label>
            <input
              type="text"
              value={extraConfig.epoxyDetails?.epoxySystem || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  epoxyDetails: {
                    ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                    ...(p.epoxyDetails || {}),
                    epoxySystem: e.target.value,
                  },
                }))
              }
              placeholder="e.g. Self-Leveling Epoxy / Industrial Roller Coat"
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Primer, Body &amp; Top Coats
                <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                  প্রাইমার, বডি ও টপ কোট
                </span>
              </label>
              <input
                type="text"
                value={extraConfig.epoxyDetails?.primerBodyTopCoats || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    epoxyDetails: {
                      ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                      ...(p.epoxyDetails || {}),
                      primerBodyTopCoats: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. 1 Epoxy Primer + 1 Body Coat + 2 Self-Leveling Topcoats"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Thickness &amp; Finish
                <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                  পুরুত্ব ও ফিনিশ
                </span>
              </label>
              <input
                type="text"
                value={extraConfig.epoxyDetails?.thicknessFinish || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    epoxyDetails: {
                      ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                      ...(p.epoxyDetails || {}),
                      thicknessFinish: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. 2 mm DFT, Gloss / Anti-slip finish, Grey RAL 7035"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
          </div>
        </div>
      );
    }

    if (k === 'epoxy_3') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Skirting &amp; Sample / Mock-up
              <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                স্কার্টিং ও স্যাম্পল
              </span>
            </label>
            <input
              type="text"
              value={extraConfig.epoxyDetails?.skirtingSample || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  epoxyDetails: {
                    ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                    ...(p.epoxyDetails || {}),
                    skirtingSample: e.target.value,
                  },
                }))
              }
              placeholder="e.g. 100mm coving skirting included; mock-up before work"
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Curing &amp; Traffic Open Time
              <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                কিউরিং ও ব্যবহার শুরুর সময়
              </span>
            </label>
            <input
              type="text"
              value={extraConfig.epoxyDetails?.curingTraffic || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  epoxyDetails: {
                    ...DEFAULT_EXTRA_CONFIG.epoxyDetails!,
                    ...(p.epoxyDetails || {}),
                    curingTraffic: e.target.value,
                  },
                }))
              }
              placeholder="e.g. Foot traffic after 24 hours; heavy load after 7 days"
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
        </div>
      );
    }

    // 5. PU Coating Steps (1, 2)
    if (k === 'pu_1') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                PU Application Locations / প্রয়োগের স্থান
              </label>
              <input
                type="text"
                value={extraConfig.puDetails?.locations || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    puDetails: {
                      ...DEFAULT_EXTRA_CONFIG.puDetails!,
                      ...(p.puDetails || {}),
                      locations: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. Main Rooftop Slab, Parapet Wall & Water Tank Top"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                PU System &amp; Product Name / পিইউ সিস্টেম ও পণ্য
              </label>
              <input
                type="text"
                value={extraConfig.puDetails?.systemProduct || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    puDetails: {
                      ...DEFAULT_EXTRA_CONFIG.puDetails!,
                      ...(p.puDetails || {}),
                      systemProduct: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. UV-Resistant Elastomeric PU Liquid Membrane"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Substrate Preparation &amp; Moisture Check / সারফেস প্রস্তুতি
            </label>
            <input
              type="text"
              value={extraConfig.puDetails?.substratePrep || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  puDetails: {
                    ...DEFAULT_EXTRA_CONFIG.puDetails!,
                    ...(p.puDetails || {}),
                    substratePrep: e.target.value,
                  },
                }))
              }
              placeholder="e.g. Diamond grinding, V-groove crack sealing, vacuum cleaning"
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
        </div>
      );
    }

    if (k === 'pu_2') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Coats / Layers &amp; Reinforcement / স্তর সংখ্যা
              </label>
              <input
                type="text"
                value={extraConfig.puDetails?.layers || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    puDetails: {
                      ...DEFAULT_EXTRA_CONFIG.puDetails!,
                      ...(p.puDetails || {}),
                      layers: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. 1 PU Primer + 2 PU Base Coats with Fiber Mesh + 1 UV Topcoat"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Film Thickness &amp; Coverage / পুরুত্ব ও কভারেজ
              </label>
              <input
                type="text"
                value={extraConfig.puDetails?.thicknessCoverage || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    puDetails: {
                      ...DEFAULT_EXTRA_CONFIG.puDetails!,
                      ...(p.puDetails || {}),
                      thicknessCoverage: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. 1.2 - 1.5 mm DFT"
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Curing &amp; Ponding Test / কিউরিং ও পন্ডিং টেস্ট
            </label>
            <input
              type="text"
              value={extraConfig.puDetails?.curingDetails || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  puDetails: {
                    ...DEFAULT_EXTRA_CONFIG.puDetails!,
                    ...(p.puDetails || {}),
                    curingDetails: e.target.value,
                  },
                }))
              }
              placeholder="e.g. 72 hours curing followed by 48-hour ponding water test"
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
        </div>
      );
    }

    // 6. Tile Work Steps (1, 2)
    if (k === 'tile_1') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Tile Locations (Floor / Wall / Stairs)
              </label>
              <input
                type="text"
                value={extraConfig.tileDetails?.locations || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    tileDetails: {
                      ...DEFAULT_EXTRA_CONFIG.tileDetails!,
                      ...(p.tileDetails || {}),
                      locations: e.target.value,
                    },
                  }))
                }
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Substrate Preparation &amp; Leveling
              </label>
              <input
                type="text"
                value={extraConfig.tileDetails?.substratePrep || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    tileDetails: {
                      ...DEFAULT_EXTRA_CONFIG.tileDetails!,
                      ...(p.tileDetails || {}),
                      substratePrep: e.target.value,
                    },
                  }))
                }
                className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Mortar / Adhesive &amp; Grout
            </label>
            <input
              type="text"
              value={extraConfig.tileDetails?.adhesiveOrMortar || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  tileDetails: {
                    ...DEFAULT_EXTRA_CONFIG.tileDetails!,
                    ...(p.tileDetails || {}),
                    adhesiveOrMortar: e.target.value,
                  },
                }))
              }
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
        </div>
      );
    }

    if (k === 'tile_2') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Spacers / Tile Clips &amp; Cutting Tools
            </label>
            <input
              type="text"
              value={extraConfig.tileDetails?.spacersClips || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  tileDetails: {
                    ...DEFAULT_EXTRA_CONFIG.tileDetails!,
                    ...(p.tileDetails || {}),
                    spacersClips: e.target.value,
                  },
                }))
              }
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Material Delivery &amp; Lifting / Lowering Responsibility
            </label>
            <input
              type="text"
              value={extraConfig.tileDetails?.liftingResponsibility || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  tileDetails: {
                    ...DEFAULT_EXTRA_CONFIG.tileDetails!,
                    ...(p.tileDetails || {}),
                    liftingResponsibility: e.target.value,
                  },
                }))
              }
              className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
        </div>
      );
    }

    // 7. Specialized Single-Field Work Steps
    if (k === 'salt') {
      return (
        <textarea
          rows={4}
          aria-label="Salt, Fungus & Algae Treatment Details"
          value={extraConfig.specializedDetails?.saltTreatment || ''}
          onChange={(e) =>
            setExtraConfig((p) => ({
              ...p,
              specializedDetails: {
                ...DEFAULT_EXTRA_CONFIG.specializedDetails!,
                ...(p.specializedDetails || {}),
                saltTreatment: e.target.value,
              },
            }))
          }
          placeholder="Affected walls, scraping depth, chemical wash / anti-fungal / damp-shield treatment notes..."
          className="cc-input w-full px-3.5 py-3 text-sm sm:text-[15px]"
        />
      );
    }

    if (k === 'gypsum') {
      return (
        <textarea
          rows={4}
          aria-label="Gypsum Work Details"
          value={extraConfig.specializedDetails?.gypsumDetails || ''}
          onChange={(e) =>
            setExtraConfig((p) => ({
              ...p,
              specializedDetails: {
                ...DEFAULT_EXTRA_CONFIG.specializedDetails!,
                ...(p.specializedDetails || {}),
                gypsumDetails: e.target.value,
              },
            }))
          }
          placeholder="Ceiling/partition design, board thickness, framing, jointing & finishing notes..."
          className="cc-input w-full px-3.5 py-3 text-sm sm:text-[15px]"
        />
      );
    }

    if (k === 'pvc') {
      return (
        <textarea
          rows={4}
          aria-label="PVC / WPC Work Details"
          value={extraConfig.specializedDetails?.pvcWpcDetails || ''}
          onChange={(e) =>
            setExtraConfig((p) => ({
              ...p,
              specializedDetails: {
                ...DEFAULT_EXTRA_CONFIG.specializedDetails!,
                ...(p.specializedDetails || {}),
                pvcWpcDetails: e.target.value,
              },
            }))
          }
          placeholder="Panel locations, dimensions, profile thickness, frame fixing & trim specifications..."
          className="cc-input w-full px-3.5 py-3 text-sm sm:text-[15px]"
        />
      );
    }

    if (k === 'other') {
      const selectedSimpleKeys = arrVal(answers.works).filter((w) => {
        const low = w.toLowerCase();
        return low.includes('roof') || low.includes('repair') || low.includes('ceiling') || low.startsWith('other');
      });
      return (
        <div className="space-y-4">
          {selectedSimpleKeys.map((wLabel) => {
            const key = splitOpt(wLabel).en.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
            const cur = extraConfig.v2Checklist?.simpleWorkSpecs?.[key] || {};
            const setSw = (patch: Partial<typeof cur>) =>
              patchV2(extraConfig, setExtraConfig, (prev) => ({
                ...prev,
                simpleWorkSpecs: {
                  ...(prev.simpleWorkSpecs || {}),
                  [key]: {...cur, ...patch},
                },
              }));
            return (
              <div
                key={key}
                className="cc-card-2 p-3.5 space-y-2.5"
              >
                <div className="text-xs font-bold text-[var(--cc-text)]">{wLabel}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {key.startsWith('other') && (
                    <input
                      type="text"
                      placeholder="Custom work name"
                      value={cur.customWorkName || ''}
                      onChange={(e) => setSw({customWorkName: e.target.value})}
                      className="cc-input px-3 py-2 text-xs min-h-[40px]"
                    />
                  )}
                  <input
                    type="text"
                    placeholder="Area / Qty (e.g. 1,200 SFT)"
                    value={cur.area || ''}
                    onChange={(e) => setSw({area: e.target.value})}
                    className="cc-input px-3 py-2 text-xs min-h-[40px]"
                  />
                  <input
                    type="text"
                    placeholder="System / Type"
                    value={cur.systemType || ''}
                    onChange={(e) => setSw({systemType: e.target.value})}
                    className="cc-input px-3 py-2 text-xs min-h-[40px]"
                  />
                  <input
                    type="text"
                    placeholder="Coats / Layers"
                    value={cur.coats || ''}
                    onChange={(e) => setSw({coats: e.target.value})}
                    className="cc-input px-3 py-2 text-xs min-h-[40px]"
                  />
                  <input
                    type="text"
                    placeholder="Brand / Product"
                    value={cur.brand || ''}
                    onChange={(e) => setSw({brand: e.target.value})}
                    className="cc-input px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>
              </div>
            );
          })}
          <textarea
            rows={4}
            aria-label="Other Work Category Details"
            value={extraConfig.specializedDetails?.otherWorkDetails || ''}
            onChange={(e) =>
              setExtraConfig((p) => ({
                ...p,
                specializedDetails: {
                  ...DEFAULT_EXTRA_CONFIG.specializedDetails!,
                  ...(p.specializedDetails || {}),
                  otherWorkDetails: e.target.value,
                },
              }))
            }
            placeholder="Specify scope, materials, preparation and technical instructions for Roof, Repair, Ceiling, or other selected work..."
            className="cc-input w-full px-3.5 py-3 text-sm sm:text-[15px]"
          />
        </div>
      );
    }

    // 8. Tools + Material Step
    if (k === 'tools_mat') {
      return (
        <div className="space-y-5">
          {renderQ('mat', {compactTextarea: true})}
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)]">
              Tools &amp; Equipment Responsibility
              <span className="ml-2 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
              <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                যন্ত্রপাতি ও সরঞ্জামের দায়িত্ব (গ্রাইন্ডিং মেশিন, স্প্রে মেশিন, ব্রাশ/রোলার ইত্যাদি)
              </span>
            </label>
            <input
              type="text"
              value={extraConfig.toolsEquipmentResponsibility || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  toolsEquipmentResponsibility: e.target.value,
                }))
              }
              placeholder="e.g. All application tools, grinders, rollers & safety harnesses supplied by COLOUR CAT"
              className="cc-input mt-1.5 w-full px-3.5 py-2.5 text-sm min-h-[46px]"
            />
          </div>
          {renderQ('labournote', {compactTextarea: true})}
        </div>
      );
    }

    // 9. Moisture + Photos Step
    if (k === 'moisture_note') {
      return (
        <div className="space-y-5">
          {renderQ('moisture', {compactTextarea: true})}
          {renderQ('photos', {compactTextarea: true})}
          <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm text-[var(--cc-text-2)] cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={extraConfig.showMoistureNote}
              onChange={(e) =>
                setExtraConfig((p) => ({...p, showMoistureNote: e.target.checked}))
              }
              className="h-4 w-4 rounded border-[var(--cc-border)] accent-[var(--cc-blue)]"
            />
            <span>Include Moisture Assessment Limitation Note when moisture readings are recorded</span>
          </label>
        </div>
      );
    }

    // 10. QC Checklist Step
    if (k === 'qc_checklist') {
      return (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {qcChecklistOptions.map((item) => {
              const checked = (extraConfig.qcDetails?.checks || []).includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleQcCheck(item.id)}
                  className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left transition-colors min-h-[48px] ${
                    checked
                      ? 'bg-[var(--cc-blue)]/10 border-[var(--cc-blue)] text-[var(--cc-text)]'
                      : 'bg-[var(--cc-surface-2)] border-[var(--cc-border)] text-[var(--cc-text-2)] hover:border-[var(--cc-blue)]/60'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? 'border-[var(--cc-blue)] bg-[var(--cc-blue)] text-white'
                        : 'border-[var(--cc-border)] bg-[var(--cc-surface)]'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span className="min-w-0 leading-snug">
                    <span className="block text-xs sm:text-[13px] font-semibold">
                      {item.labelEn}
                    </span>
                    <span className="block text-[11px] font-normal text-[var(--cc-text-muted)]">
                      {item.group} · {item.labelBn}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
              Inspection Remarks / পরিদর্শন মন্তব্য
              <span className="ml-2 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
            </label>
            <textarea
              rows={3}
              value={extraConfig.qcDetails?.inspectionRemarks || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({
                  ...p,
                  qcDetails: {
                    checks: p.qcDetails?.checks || [],
                    inspectionRemarks: e.target.value,
                  },
                }))
              }
              placeholder="Special site observations, client sample sign-off notes, or testing prerequisites..."
              className="cc-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
      );
    }

    // 11. Structured BOQ Editor Step (Dual-Mode: Manual Verbatim OR V3.1 Auto-Calculate Engine)
    if (k === 'boq_editor') {
      const isAuto = extraConfig.calcMode === 'auto';
      const autoCfg = extraConfig.autoCalcConfig || buildInitialAutoCalcConfig();

      return (
        <div className="space-y-5">
          {/* Mode Switcher */}
          <div className="cc-card-2 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[var(--cc-text)] flex items-center gap-1.5">
                <Calculator className="w-4 h-4 text-[var(--cc-cyan)]" />
                Pricing Calculation Engine Mode
              </div>
              <div className="text-[11px] text-[var(--cc-text-2)] mt-0.5">
                {isAuto
                  ? 'Auto-Calculate Mode active: computes item × rate (incl. tile wastage), per-flat, lump sum, discount, VAT & words.'
                  : 'Manual Verbatim Mode active: enter pre-calculated quantities, rates, and amounts manually (zero auto math).'}
              </div>
            </div>
            <div className="flex w-full sm:w-auto rounded-xl bg-[var(--cc-surface)] border border-[var(--cc-border)] p-1">
              <button
                type="button"
                onClick={() => switchCalcMode('manual')}
                className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[40px] ${
                  !isAuto
                    ? 'bg-[var(--cc-surface-2)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                    : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                }`}
              >
                Manual Mode
              </button>
              <button
                type="button"
                onClick={() => switchCalcMode('auto')}
                className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[40px] ${
                  isAuto
                    ? 'cc-grad-blue text-white shadow-xs'
                    : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
                }`}
              >
                Auto-Calculate (V3.1)
              </button>
            </div>
          </div>

          {isAuto ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--cc-text-2)]">
                  Packages ({autoCfg.packages.length}) — Edit package modes, rates &amp; line items below
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateAutoCalcConfig((prev) => ({
                      ...prev,
                      packages: [
                        ...prev.packages,
                        {
                          id: `pkg_${prev.packages.length + 1}_${Date.now().toString(36)}`,
                          name: `Package ${prev.packages.length + 1}`,
                          pricingMode: 1,
                          lumpSum: 0,
                          perFlatRate: 0,
                          flatsCount: 0,
                          lines: [
                            {
                              id: `al_${Date.now().toString(36)}`,
                              desc: 'Additional Work Scope',
                              unit: 'SFT',
                              qty: 0,
                              rate: 0,
                            },
                          ],
                        },
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Package
                </button>
              </div>

              {autoCfg.packages.map((pkg, pIdx) => (
                <div key={pkg.id} className="cc-card-2 p-4 space-y-3 border border-[var(--cc-border)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={pkg.name}
                      onChange={(e) =>
                        updateAutoCalcConfig((prev) => ({
                          ...prev,
                          packages: prev.packages.map((p) =>
                            p.id === pkg.id ? {...p, name: e.target.value} : p,
                          ),
                        }))
                      }
                      className="cc-input w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-h-[40px] sm:min-h-0 px-3 py-1.5 text-xs font-bold"
                      placeholder={`Package ${pIdx + 1}`}
                    />
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      <select
                        value={pkg.pricingMode}
                        onChange={(e) =>
                          updateAutoCalcConfig((prev) => ({
                            ...prev,
                            packages: prev.packages.map((p) =>
                              p.id === pkg.id
                                ? {...p, pricingMode: Number(e.target.value) as 1 | 2 | 3}
                                : p,
                            ),
                          }))
                        }
                        className="cc-input flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <option value={1}>Item × Rate (BOQ Lines)</option>
                        <option value={2}>Per Flat × Flats</option>
                        <option value={3}>Lump Sum</option>
                      </select>
                      {autoCfg.packages.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateAutoCalcConfig((prev) => ({
                              ...prev,
                              packages: prev.packages.filter((p) => p.id !== pkg.id),
                            }))
                          }
                          className="rounded-lg border border-[var(--cc-danger)]/40 px-2.5 py-1.5 text-xs text-[var(--cc-danger)] min-h-[40px] sm:min-h-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  {pkg.pricingMode === 3 && (
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Package Lump Sum (BDT)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={pkg.lumpSum || ''}
                        onChange={(e) =>
                          updateAutoCalcConfig((prev) => ({
                            ...prev,
                            packages: prev.packages.map((p) =>
                              p.id === pkg.id ? {...p, lumpSum: Number(e.target.value) || 0} : p,
                            ),
                          }))
                        }
                        className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  )}

                  {pkg.pricingMode === 2 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                          Rate Per Flat (BDT)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={pkg.perFlatRate || ''}
                          onChange={(e) =>
                            updateAutoCalcConfig((prev) => ({
                              ...prev,
                              packages: prev.packages.map((p) =>
                                p.id === pkg.id
                                  ? {...p, perFlatRate: Number(e.target.value) || 0}
                                  : p,
                              ),
                            }))
                          }
                          className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                          Number of Flats
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={pkg.flatsCount || ''}
                          onChange={(e) =>
                            updateAutoCalcConfig((prev) => ({
                              ...prev,
                              packages: prev.packages.map((p) =>
                                p.id === pkg.id
                                  ? {...p, flatsCount: Number(e.target.value) || 0}
                                  : p,
                              ),
                            }))
                          }
                          className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {pkg.pricingMode === 1 && (
                    <div className="space-y-2.5">
                      {pkg.lines.map((ln, lIdx) => (
                        <div
                          key={ln.id}
                          className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-3 space-y-2"
                        >
                          <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
                            <input
                              type="text"
                              value={ln.desc}
                              onChange={(e) =>
                                updateAutoCalcConfig((prev) => ({
                                  ...prev,
                                  packages: prev.packages.map((p) =>
                                    p.id === pkg.id
                                      ? {
                                          ...p,
                                          lines: p.lines.map((x) =>
                                            x.id === ln.id ? {...x, desc: e.target.value} : x,
                                          ),
                                        }
                                      : p,
                                  ),
                                }))
                              }
                              placeholder={`Line #${lIdx + 1} Description`}
                              className="cc-input md:col-span-2 min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              value={ln.unit}
                              onChange={(e) =>
                                updateAutoCalcConfig((prev) => ({
                                  ...prev,
                                  packages: prev.packages.map((p) =>
                                    p.id === pkg.id
                                      ? {
                                          ...p,
                                          lines: p.lines.map((x) =>
                                            x.id === ln.id ? {...x, unit: e.target.value} : x,
                                          ),
                                        }
                                      : p,
                                  ),
                                }))
                              }
                              placeholder="Unit (SFT)"
                              className="cc-input min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              value={ln.qty || ''}
                              onChange={(e) =>
                                updateAutoCalcConfig((prev) => ({
                                  ...prev,
                                  packages: prev.packages.map((p) =>
                                    p.id === pkg.id
                                      ? {
                                          ...p,
                                          lines: p.lines.map((x) =>
                                            x.id === ln.id
                                              ? {...x, qty: Number(e.target.value) || 0}
                                              : x,
                                          ),
                                        }
                                      : p,
                                  ),
                                }))
                              }
                              placeholder="Qty"
                              className="cc-input min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs font-mono"
                            />
                            <input
                              type="number"
                              min={0}
                              value={ln.rate || ''}
                              onChange={(e) =>
                                updateAutoCalcConfig((prev) => ({
                                  ...prev,
                                  packages: prev.packages.map((p) =>
                                    p.id === pkg.id
                                      ? {
                                          ...p,
                                          lines: p.lines.map((x) =>
                                            x.id === ln.id
                                              ? {...x, rate: Number(e.target.value) || 0}
                                              : x,
                                          ),
                                        }
                                      : p,
                                  ),
                                }))
                              }
                              placeholder="Rate"
                              className="cc-input min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs font-mono"
                            />
                            <div className="flex items-center justify-between gap-2 text-xs font-mono font-bold text-[var(--cc-text)] px-1">
                              <span>
                                {formatBdt(
                                  autoCalcSummary?.packages[pIdx]?.lineDetails[lIdx]?.amount || 0,
                                )}
                              </span>
                              {pkg.lines.length > 1 && (
                                <button
                                  type="button"
                                  aria-label="Remove line item"
                                  onClick={() =>
                                    updateAutoCalcConfig((prev) => ({
                                      ...prev,
                                      packages: prev.packages.map((p) =>
                                        p.id === pkg.id
                                          ? {...p, lines: p.lines.filter((x) => x.id !== ln.id)}
                                          : p,
                                      ),
                                    }))
                                  }
                                  className="w-9 h-9 sm:w-auto sm:h-auto inline-flex items-center justify-center rounded-lg border border-[var(--cc-danger)]/30 sm:border-transparent text-[var(--cc-danger)] text-sm sm:text-[11px]"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--cc-text-2)]">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(ln.isTile)}
                                onChange={(e) =>
                                  updateAutoCalcConfig((prev) => ({
                                    ...prev,
                                    packages: prev.packages.map((p) =>
                                      p.id === pkg.id
                                        ? {
                                            ...p,
                                            lines: p.lines.map((x) =>
                                              x.id === ln.id ? {...x, isTile: e.target.checked} : x,
                                            ),
                                          }
                                        : p,
                                    ),
                                  }))
                                }
                              />
                              <span>Tile Work (Wastage %)</span>
                            </label>
                            {ln.isTile && (
                              <>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={ln.wastagePct ?? ''}
                                  onChange={(e) =>
                                    updateAutoCalcConfig((prev) => ({
                                      ...prev,
                                      packages: prev.packages.map((p) =>
                                        p.id === pkg.id
                                          ? {
                                              ...p,
                                              lines: p.lines.map((x) =>
                                                x.id === ln.id
                                                  ? {...x, wastagePct: Number(e.target.value) || 0}
                                                  : x,
                                              ),
                                            }
                                          : p,
                                      ),
                                    }))
                                  }
                                  placeholder="Wastage %"
                                  className="cc-input w-24 min-h-[38px] sm:min-h-0 px-2 py-1 text-xs font-mono"
                                />
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(ln.chargeWastage)}
                                    onChange={(e) =>
                                      updateAutoCalcConfig((prev) => ({
                                        ...prev,
                                        packages: prev.packages.map((p) =>
                                          p.id === pkg.id
                                            ? {
                                                ...p,
                                                lines: p.lines.map((x) =>
                                                  x.id === ln.id
                                                    ? {...x, chargeWastage: e.target.checked}
                                                    : x,
                                                ),
                                              }
                                            : p,
                                        ),
                                      }))
                                    }
                                  />
                                  <span>Charge Wastage</span>
                                </label>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          updateAutoCalcConfig((prev) => ({
                            ...prev,
                            packages: prev.packages.map((p) =>
                              p.id === pkg.id
                                ? {
                                    ...p,
                                    lines: [
                                      ...p.lines,
                                      {
                                        id: `al_${Date.now().toString(36)}`,
                                        desc: '',
                                        unit: 'SFT',
                                        qty: 0,
                                        rate: 0,
                                      },
                                    ],
                                  }
                                : p,
                            ),
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-blue)] min-h-[38px] sm:min-h-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Line Item
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {/* Discount, VAT %, Manual Override */}
              <div className="cc-card-2 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                    Discount (BDT)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={autoCfg.discount || ''}
                    onChange={(e) =>
                      updateAutoCalcConfig((prev) => ({
                        ...prev,
                        discount: Number(e.target.value) || 0,
                      }))
                    }
                    className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                    VAT % (0–100)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={autoCfg.vatPct || ''}
                    onChange={(e) =>
                      updateAutoCalcConfig((prev) => ({
                        ...prev,
                        vatPct: Number(e.target.value) || 0,
                      }))
                    }
                    className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                    Manual Override Total (Optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={autoCfg.overrideTotal ?? ''}
                    onChange={(e) =>
                      updateAutoCalcConfig((prev) => ({
                        ...prev,
                        overrideTotal: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    placeholder="Leave blank to use calculated"
                    className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-mono"
                  />
                </div>
                {Boolean(
                  autoCfg.overrideTotal &&
                    autoCfg.overrideTotal > 0 &&
                    Math.round(autoCfg.overrideTotal) !== (autoCalcSummary?.calculatedGrandTotal || 0),
                ) && (
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-medium text-[var(--cc-warning)] mb-1">
                        Override Reason * (Required when overriding calculated total)
                      </label>
                      <input
                        type="text"
                        value={autoCfg.overrideReason || ''}
                        onChange={(e) =>
                          updateAutoCalcConfig((prev) => ({
                            ...prev,
                            overrideReason: e.target.value,
                          }))
                        }
                        placeholder="e.g. Special lump-sum client negotiation discount"
                        className="cc-input w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-xs"
                      />
                    </div>
                  )}
              </div>

              {tdsNeeded && (
                <div className="rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 p-3.5 space-y-2 text-xs">
                  <div className="font-bold text-[var(--cc-warning)]">
                    Waterproofing Technical Verification Required
                  </div>
                  <p className="text-[var(--cc-text-2)]">
                    Before applying a Cementitious system or Roof/Terrace waterproofing, confirm you have verified the manufacturer Technical Data Sheet (TDS), substrate condition, and approved application method.
                  </p>
                  <label className="inline-flex items-center gap-2 font-semibold text-[var(--cc-text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(autoCfg.wpTdsVerified)}
                      onChange={(e) =>
                        updateAutoCalcConfig((prev) => ({
                          ...prev,
                          wpTdsVerified: e.target.checked,
                        }))
                      }
                    />
                    <span>I have verified manufacturer TDS &amp; substrate suitability *</span>
                  </label>
                </div>
              )}

              {/* Live Summary Box */}
              {autoCalcSummary && (
                <div className="rounded-2xl border border-[var(--cc-blue)]/30 bg-[var(--cc-surface-2)] p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-[var(--cc-text-2)]">Base Packages Total:</span>
                    <span className="font-mono font-semibold">BDT {formatBdt(autoCalcSummary.baseTotal)}</span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-[var(--cc-text-2)]">Extra Treatments Charged:</span>
                    <span className="font-mono font-semibold">BDT {formatBdt(autoCalcSummary.extraTotal)}</span>
                  </div>
                  {autoCalcSummary.optionalTotal > 0 && (
                    <div className="flex flex-wrap justify-between gap-2 text-[var(--cc-text-muted)]">
                      <span>Optional Treatments (not added):</span>
                      <span className="font-mono">BDT {formatBdt(autoCalcSummary.optionalTotal)}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-[var(--cc-text-2)]">Subtotal:</span>
                    <span className="font-mono font-semibold">BDT {formatBdt(autoCalcSummary.subtotal)}</span>
                  </div>
                  {autoCalcSummary.discount > 0 && (
                    <div className="flex flex-wrap justify-between gap-2 text-[var(--cc-warning)]">
                      <span>Discount:</span>
                      <span className="font-mono">- BDT {formatBdt(autoCalcSummary.discount)}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-[var(--cc-text-2)]">VAT ({autoCalcSummary.vatPct}%):</span>
                    <span className="font-mono">BDT {formatBdt(autoCalcSummary.vatAmount)}</span>
                  </div>
                  {autoCalcSummary.overrideTotal !== null && (
                    <div className="flex flex-wrap justify-between gap-2 text-[var(--cc-warning)]">
                      <span>Calculated vs Override Diff:</span>
                      <span className="font-mono">
                        {autoCalcSummary.overrideDiff >= 0 ? '+' : ''}
                        {formatBdt(autoCalcSummary.overrideDiff)}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-[var(--cc-border)] text-sm font-bold text-[var(--cc-text)]">
                    <span>Grand Total:</span>
                    <span className="font-mono text-[var(--cc-cyan)]">
                      BDT {formatBdt(autoCalcSummary.finalGrandTotal)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--cc-text-2)] break-words">
                    <strong>EN:</strong> {autoCalcSummary.wordsEn}
                    <br />
                    <strong>BN:</strong> {autoCalcSummary.wordsBn}
                  </div>
                  {autoCalcSummary.comparison.hasMultiple &&
                    autoCalcSummary.comparison.lowestPackage &&
                    autoCalcSummary.comparison.highestPackage && (
                      <div className="pt-2 border-t border-[var(--cc-border-subtle)] text-[11px] text-[var(--cc-text-2)] break-words">
                        Comparison: {autoCalcSummary.comparison.lowestPackage.name} (BDT{' '}
                        {formatBdt(autoCalcSummary.comparison.lowestPackage.baseAmount)}) vs{' '}
                        {autoCalcSummary.comparison.highestPackage.name} (BDT{' '}
                        {formatBdt(autoCalcSummary.comparison.highestPackage.baseAmount)}) · Difference: BDT{' '}
                        {formatBdt(autoCalcSummary.comparison.spreadDiff)}
                      </div>
                    )}
                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => syncAutoSummaryToDocument(false)}
                      className="cc-grad-emerald w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white hover:opacity-95 min-h-[42px]"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Sync Calculated Totals &amp; BOQ to Document
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[var(--cc-warning)]/35 bg-[var(--cc-warning)]/10 px-3.5 py-2.5 text-xs text-[var(--cc-text)]">
                <strong className="text-[var(--cc-warning)]">Strict Non-Calculation Policy (Manual Mode):</strong> Enter quantity, unit rate, and amount manually, or switch to <strong>Auto-Calculate (V3.1)</strong> above.
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[var(--cc-text-muted)]">
                  Each BOQ line maps directly to the Price Schedule table in Preview and DOCX.
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setBoqRows((prev) => [...prev, emptyBoqRow(selectedWorks[0] || 'General')])
                  }
                  className="cc-grad-blue inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity min-h-[44px]"
                >
                  <Plus className="w-4 h-4" />
                  Add BOQ Line
                </button>
              </div>
            </>
          )}

          {boqRows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--cc-border)] p-5 text-center text-xs text-[var(--cc-text-muted)]">
              No BOQ lines added yet. Click &ldquo;Add BOQ Line&rdquo; to enter manual quantities, rates, and amounts, or click Skip if pricing is entered below.
            </p>
          ) : (
            <div className="space-y-4">
              {boqRows.map((row, idx) => (
                <div
                  key={row.id}
                  className="cc-card-2 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--cc-cyan)] tabular-nums">
                      BOQ Line #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setBoqRows((prev) => prev.filter((r) => r.id !== row.id))
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-danger)] hover:underline min-h-[36px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Work Category (Part)
                      </label>
                      <select
                        value={row.partWork}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, partWork: e.target.value} : r,
                            ),
                          )
                        }
                        className="cc-input w-full px-3 py-2 text-xs min-h-[42px]"
                      >
                        <option value="General">General</option>
                        {selectedWorks.map((w) => (
                          <option key={w} value={w}>
                            {splitOpt(w).en}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Description
                      </label>
                      <input
                        type="text"
                        value={row.description}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, description: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="e.g. Interior Luxury Painting"
                        className="cc-input w-full px-3 py-2 text-xs min-h-[42px]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Location / Area (Optional)
                      </label>
                      <input
                        type="text"
                        value={row.location || ''}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, location: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="e.g. Rooftop / Flat 3A"
                        className="cc-input w-full px-3 py-2 text-xs min-h-[42px]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Specification (Optional)
                      </label>
                      <input
                        type="text"
                        value={row.specification}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, specification: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="e.g. 2 putty, 1 sealer, 2 coats"
                        className="cc-input w-full px-3 py-2 text-xs min-h-[42px]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Line Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={row.notes || ''}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, notes: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="e.g. Excludes balcony"
                        className="cc-input w-full px-3 py-2 text-xs min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">Unit</label>
                      <input
                        type="text"
                        value={row.unit}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, unit: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="SFT / LS"
                        className="cc-input w-full px-3 py-2 text-xs min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">Quantity</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.qty}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, qty: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="Manual qty"
                        className="cc-input w-full px-3 py-2 text-xs font-mono tabular-nums min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Unit Rate (BDT)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.rate}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, rate: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="Manual rate"
                        className="cc-input w-full px-3 py-2 text-xs font-mono tabular-nums min-h-[42px]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-[11px] font-medium text-[var(--cc-text-2)] mb-1">
                        Amount (BDT) — Manual Entry Only
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.amount}
                        onChange={(e) =>
                          setBoqRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? {...r, amount: e.target.value} : r,
                            ),
                          )
                        }
                        placeholder="Manual amount (never auto-calculated)"
                        className="cc-input w-full px-3 py-2 text-xs font-mono tabular-nums min-h-[42px]"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Collapsible Optional Free-Text BOQ Fallback */}
          <div className="pt-2 border-t border-[var(--cc-border-subtle)]">
            <button
              type="button"
              onClick={() => setShowTextBoqFallback((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cc-blue)] hover:underline min-h-[40px]"
            >
              {showTextBoqFallback ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {showTextBoqFallback
                ? 'Hide Free-Text Quantity / Rate / BOQ Fields'
                : 'Show Free-Text Quantity / Rate / BOQ Fallback Fields (Optional)'}
            </button>
            {showTextBoqFallback && (
              <div className="mt-3 space-y-4">
                {renderQ('qty', {compactTextarea: true})}
                {renderQ('rates', {compactTextarea: true})}
                {renderQ('boq', {compactTextarea: true})}
              </div>
            )}
          </div>
        </div>
      );
    }

    // 12. VAT & Additional Charges Step
    if (k === 'vat_charges') {
      return (
        <div className="space-y-5">
          {renderQ('vat', {columns: 2})}
          {renderQ('taxnote', {compactTextarea: true})}
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)]">
              Treatment-wise Additional Charges
              <span className="ml-2 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
              <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                ট্রিটমেন্টভিত্তিক অতিরিক্ত চার্জ (যদি প্রযোজ্য হয় — সম্পূর্ণ ম্যানুয়াল)
              </span>
            </label>
            <textarea
              rows={2}
              value={extraConfig.additionalChargesText || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({...p, additionalChargesText: e.target.value}))
              }
              placeholder="e.g. Heavy crack grouting / old loose plaster chipping charged separately per site verification..."
              className="cc-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
      );
    }

    // 13. Conditional Warranty Step
    if (k === 'warranty_conditional') {
      return (
        <div className="space-y-5">
          {renderQ('warr', {columns: 3, hideLabel: !showWarrantyDetails})}
          {showWarrantyDetails && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[var(--cc-border-subtle)]">
              {renderQ('warrnote', {compactTextarea: true})}
              {renderQ('warr_excl', {compactTextarea: true})}
            </div>
          )}
        </div>
      );
    }

    // 14. Terms & Client Facilities Step
    if (k === 'terms_extra') {
      return (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderQ('terms', {compactTextarea: true})}
            {renderQ('accept', {compactTextarea: true})}
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--cc-text)]">
              Additional Commercial Clauses (one per line)
              <span className="ml-2 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
              <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                অতিরিক্ত বাণিজ্যিক শর্তাবলি (প্রতি লাইনে একটি শর্ত লিখুন)
              </span>
            </label>
            <textarea
              rows={2}
              value={extraConfig.customTermsText || ''}
              onChange={(e) =>
                setExtraConfig((p) => ({...p, customTermsText: e.target.value}))
              }
              placeholder="Optional extra terms appended to Commercial Terms & Conditions..."
              className="cc-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[var(--cc-text-2)] cursor-pointer min-h-[40px]">
              <input
                type="checkbox"
                checked={extraConfig.showAdditionalFacilities}
                onChange={(e) =>
                  setExtraConfig((p) => ({...p, showAdditionalFacilities: e.target.checked}))
                }
                className="h-4 w-4 rounded border-[var(--cc-border)] accent-[var(--cc-blue)]"
              />
              <span>Include Additional Client Facilities section</span>
            </label>
            {extraConfig.showAdditionalFacilities && (
              <textarea
                rows={2}
                value={extraConfig.additionalFacilitiesText || ''}
                onChange={(e) =>
                  setExtraConfig((p) => ({...p, additionalFacilitiesText: e.target.value}))
                }
                placeholder="Enter complimentary inspection, colour consultation, or post-work cleanup notes..."
                className="cc-input mt-2 w-full px-3.5 py-2.5 text-sm"
              />
            )}
          </div>
          <V2FollowupAndPackageTermsPanel
            v2={extraConfig.v2Checklist || {}}
            onChange={(updater) => patchV2(extraConfig, setExtraConfig, updater)}
          />
        </div>
      );
    }

    // 15. Document Settings Metadata Step
    if (k === 'doc_meta') {
      return (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-[var(--cc-text)] mb-1">
                Quotation Template Preset
                <span className="block text-xs font-normal text-[var(--cc-text-muted)] mt-0.5">
                  কোটেশন টেমপ্লেট ধরন
                </span>
              </label>
              <select
                value={extraConfig.templatePreset || 'auto'}
                onChange={(e) =>
                  setExtraConfig((p) => ({
                    ...p,
                    templatePreset: e.target.value as QuotationTemplatePreset,
                  }))
                }
                className="cc-input mt-1.5 w-full px-3.5 py-2.5 text-sm min-h-[46px]"
              >
                <option value="auto">Auto-detect from scope &amp; inputs</option>
                <option value="detailed_multi">Detailed Multi-Section / Separate Parts</option>
                <option value="per_flat">Per-Flat / Apartment Quotation</option>
                <option value="waterproofing_short">Waterproofing Short Proposal</option>
                <option value="bangla_short">Bangla Short Quotation</option>
              </select>
            </div>
            {renderQ('signer')}
            {renderQ('code')}
            {renderQ('qdate')}
          </div>
          {renderQ('notes', {compactTextarea: true})}
          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[var(--cc-border-subtle)] text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cc-cyan)]">
              <Lock className="w-3.5 h-3.5" />
              Page 1: Dedicated Formal Cover Letter (Always Included)
            </span>
            <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--cc-text-2)] min-h-[36px]">
              <input
                type="checkbox"
                checked={extraConfig.showWhyColourCat}
                onChange={(e) =>
                  setExtraConfig((p) => ({...p, showWhyColourCat: e.target.checked}))
                }
                className="h-4 w-4 rounded border-[var(--cc-border)] accent-[var(--cc-blue)]"
              />
              <span>Include Why COLOUR CAT (Full mode)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--cc-text-2)] min-h-[36px]">
              <input
                type="checkbox"
                checked={extraConfig.showWorkflow}
                onChange={(e) =>
                  setExtraConfig((p) => ({...p, showWorkflow: e.target.checked}))
                }
                className="h-4 w-4 rounded border-[var(--cc-border)] accent-[var(--cc-blue)]"
              />
              <span>Include Work Methodology / Sequence (Full mode)</span>
            </label>
          </div>
        </div>
      );
    }

    // 16. Custom User-Added Questions from Settings -> Form Builder
    if (k === 'custom_group' && currentStep.customQuestions) {
      return (
        <div className="space-y-5">
          {currentStep.customQuestions.map((q) => (
            <ChecklistQuestionField
              key={q.id}
              question={q}
              displayNo={qNumMap.get(q.id)}
              value={answers[q.id]}
              onChange={(val) => setAnswer(q.id, val)}
              onToggleMulti={(opt) => toggleMultiChip(q.id, opt)}
              hideLabel={currentStep.customQuestions!.length === 1}
              hasError={stepValidationIds.includes(q.id)}
            />
          ))}
        </div>
      );
    }

    // 17. Final Review All Answers Step
    if (k === 'review') {
      return (
        <QuotationWizardReview
          steps={wizardSteps}
          qMap={qMap}
          answers={effectiveDocInputs.answers}
          boqRows={effectiveDocInputs.boqRows}
          extraConfig={extraConfig}
          refNumber={refNumber}
          quotationNo={quotationNo}
          status={status}
          builtDoc={builtDoc}
          warnings={warnings}
          quotationId={quotationId}
          saving={saving}
          versionNote={versionNote}
          onChangeVersionNote={setVersionNote}
          onEditStep={(stepId) => goToStepId(stepId, {fromReview: true})}
          onSaveDraft={() => handleSave()}
          onSaveFinal={() => handleSave('Final')}
          onOpenPreview={() => setActiveTab('preview')}
          onDownloadDocx={handleDownloadDocx}
        />
      );
    }

    // 18. Default Schema Question Steps (1 question or 2-4 closely related questions)
    const ids = currentStep.questionIds;
    if (currentStep.id === 'step_works') {
      return (
        <div className="space-y-4">
          {renderQ('works', {columns: 2, hideLabel: true})}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--cc-border-subtle)] text-xs text-[var(--cc-text-2)]">
            <span>
              {activeDetailSheetBadges.length > 0
                ? `Conditional detail steps unlocked (${activeDetailSheetBadges.length}): ${activeDetailSheetBadges.join(' · ')}`
                : 'Selecting a work category unlocks its dedicated specification steps next.'}
            </span>
            <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={showAllSteps}
                onChange={(e) => setShowAllSteps(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--cc-border)] accent-[var(--cc-amber)]"
              />
              <span>Show all detail steps</span>
            </label>
          </div>
        </div>
      );
    }

    if (currentStep.id === 'step_struct') {
      return (
        <div className="space-y-5">
          {renderQ('struct', {columns: 2, hideLabel: true})}
          <V2PackageAllocationPanel
            selectedWorks={selectedWorks}
            v2={extraConfig.v2Checklist || {}}
            onChange={(updater) => patchV2(extraConfig, setExtraConfig, updater)}
          />
        </div>
      );
    }

    if (currentStep.id === 'step_paint_surface_prep') {
      return (
        <div className="space-y-5">
          {renderQ('paint_surface', {compactTextarea: true})}
          {renderQ('prep', {compactTextarea: true})}
          <V2PaintingExtrasPanel
            floorsStr={strVal(answers.floors)}
            v2={extraConfig.v2Checklist || {}}
            onChange={(updater) => patchV2(extraConfig, setExtraConfig, updater)}
          />
        </div>
      );
    }

    if (currentStep.id === 'step_wp_system') {
      return (
        <div className="space-y-5">
          <div className="space-y-4">
            {ids.map((id) => renderQ(id, {compactTextarea: true}))}
          </div>
          <V2WaterproofingMatrixPanel
            floorsStr={strVal(answers.floors)}
            v2={extraConfig.v2Checklist || {}}
            onChange={(updater) => patchV2(extraConfig, setExtraConfig, updater)}
            onSyncMaterialBy={(matVal) => {
              const cur = strVal(answers.mat).trim();
              if (!cur || cur === 'Client / ক্লায়েন্ট' || cur === 'COLOUR CAT / কালার ক্যাট') {
                setAnswer('mat', matVal);
              }
            }}
          />
        </div>
      );
    }

    if (currentStep.id === 'step_resp_matrix') {
      return (
        <div className="space-y-3">
          {ids.map((id) => renderQ(id, {responsibilityMode: true}))}
        </div>
      );
    }

    if (currentStep.singleQuestionFocus && ids.length === 1) {
      const q = qMap.get(ids[0]);
      const cols = q?.options && q.options.length > 5 && q.options.length <= 7 ? 2 : 2;
      return renderQ(ids[0], {columns: cols, hideLabel: true});
    }

    // Paired 2-column grid for short inputs or clean stack for textareas/radios
    const useTwoColGrid =
      ids.length === 2 &&
      ids.every((id) => {
        const t = qMap.get(id)?.type;
        return t === 'text' || t === 'number' || t === 'date';
      });

    return (
      <div className={useTwoColGrid ? 'grid grid-cols-1 md:grid-cols-2 gap-5' : 'space-y-5'}>
        {ids.map((id) => {
          const q = qMap.get(id);
          return renderQ(id, {
            columns: q?.type === 'chips1' && (q.options?.length || 0) >= 3 ? 2 : 2,
            compactTextarea: ids.length >= 3,
          });
        })}
      </div>
    );
  }

  const isLastStep = currentIdx === wizardSteps.length - 1;
  const hasRequiredInCurrentStep = currentStep.questionIds.some((id) =>
    Boolean(qMap.get(id)?.required && !qMap.get(id)?.disabled),
  );

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 md:pb-12 overflow-x-hidden">
      {/* Top Action Bar */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cc-border)] pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={requestBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-sm font-medium text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[42px] shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg md:text-xl font-bold text-[var(--cc-text)] truncate">
              {quotationId ? `Edit Quotation · ${quotationNo}` : 'Guided Quotation Builder'}
            </h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              {viewingVersion ? `Version ${viewingVersion} of ${versions.length} · ` : ''}
              {extraConfig.calcMode === 'auto'
                ? 'Step-by-step inspection & Auto-Calculate engine (V3.1)'
                : 'Step-by-step inspection & manual pricing (zero calculations)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border-subtle)] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all min-h-[36px] whitespace-nowrap ${
                activeTab === 'form'
                  ? 'cc-grad-blue text-white shadow-sm'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              Guided Form
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all min-h-[36px] whitespace-nowrap ${
                activeTab === 'preview'
                  ? 'cc-grad-blue text-white shadow-sm'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Document Preview
            </button>
          </div>

          {activeTab === 'form' && (
            <button
              type="button"
              onClick={() => {
                setQuickEntryParsed(null);
                setConfirmQuickEntryOverwrite(false);
                setShowQuickEntry(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-cyan)]/40 bg-[var(--cc-cyan)]/10 px-3 py-2 text-xs font-semibold text-[var(--cc-cyan)] hover:bg-[var(--cc-cyan)]/15 min-h-[40px] transition-colors"
            >
              <Zap className="w-4 h-4" />
              Quick Entry
            </button>
          )}

          {versions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowVersionDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[40px] transition-colors"
            >
              <History className="w-4 h-4" />
              Versions ({versions.length})
            </button>
          )}

          <button
            type="button"
            onClick={() => handleDownloadDocx()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-blue)]/40 bg-[var(--cc-blue)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--cc-blue)] hover:bg-[var(--cc-blue)]/15 min-h-[40px] transition-colors"
          >
            <FileDown className="w-4 h-4" />
            DOCX
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[40px] transition-colors"
          >
            <Printer className="w-4 h-4" />
            PDF / Print
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave()}
            className="cc-grad-amber inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 min-h-[40px] transition-opacity"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : quotationId ? 'Save New Version' : 'Save Draft'}
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {confirmDiscardBack && (
        <div className="no-print mb-4 rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--cc-warning)]">
            You have unsaved quotation edits. Leave without saving?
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
              className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 font-semibold text-white min-h-[36px]"
            >
              Leave &amp; Discard
            </button>
          </div>
        </div>
      )}
      {errorMsg && (
        <div className="no-print mb-4 rounded-xl border border-[var(--cc-danger)]/35 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="no-print mb-4 flex items-center gap-2 rounded-xl border border-[var(--cc-success)]/35 bg-[var(--cc-success)]/10 px-4 py-3 text-sm text-[var(--cc-success)]">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {/* Duplicate Customer Detection Banner */}
      {duplicateMatches.length > 0 && !customerId && !dismissedDuplicate && (
        <div className="no-print mb-4 rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-4 py-3 space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
            <div>
              <div className="text-sm font-bold text-[var(--cc-warning)]">
                Possible Existing Customer Detected
              </div>
              <div className="text-xs text-[var(--cc-text-2)]">
                {duplicateMatches[0].reason}: <strong className="text-[var(--cc-text)]">{duplicateMatches[0].customer.name}</strong>
                {duplicateMatches[0].customer.phone ? ` · ${duplicateMatches[0].customer.phone}` : ''}
                {duplicateMatches[0].customer.address ? ` · ${duplicateMatches[0].customer.address}` : ''}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => applyCustomer(duplicateMatches[0].customer)}
                className="cc-grad-blue rounded-lg px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
              >
                Use Existing
              </button>
              <button
                type="button"
                onClick={() => setDismissedDuplicate(true)}
                className="rounded-lg border border-[var(--cc-warning)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--cc-warning)] hover:bg-[var(--cc-warning)]/15"
              >
                Create New
              </button>
            </div>
          </div>
        </div>
      )}

      {(status === 'Final' || status === 'Approved') && (
        <div className="no-print mb-4 flex items-center gap-2 rounded-xl border border-[var(--cc-success)]/35 bg-[var(--cc-success)]/10 px-4 py-2.5 text-xs text-[var(--cc-success)]">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            This quotation version ({viewingVersion ? `v${viewingVersion}` : status}) is marked{' '}
            <strong>{status}</strong>. Prior finalized snapshots are immutable — saving any edits creates a new version automatically.
          </span>
        </div>
      )}

      {/* Version History Drawer */}
      {showVersionDrawer && versions.length > 0 && (
        <div className="no-print cc-card mb-5 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Quotation Version History (Prior versions remain immutable)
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
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-[var(--cc-text)]">
                    Version {v.version_number}
                  </span>
                  <span className="mx-2 text-[var(--cc-text-muted)]">·</span>
                  <span className="text-[var(--cc-text-2)]">{v.status}</span>
                  <span className="mx-2 text-[var(--cc-text-muted)]">·</span>
                  <span className="text-[var(--cc-text-muted)]">{new Date(v.created_at).toLocaleString()}</span>
                  {v.version_note && <span className="ml-2 text-[var(--cc-text-muted)]">({v.version_note})</span>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    loadVersionIntoState(v, customerId);
                    setShowVersionDrawer(false);
                  }}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 font-medium text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[40px]"
                >
                  {viewingVersion === v.version_number ? 'Currently Loaded' : 'Load Version'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* GUIDED STEP-BY-STEP WIZARD */}
      {activeTab === 'form' && (
        <div ref={stageTopRef} className="no-print mx-auto max-w-4xl space-y-5 scroll-mt-16">
          {/* Progress Header & Step Jump Trigger */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm">
                <span className="font-semibold text-[var(--cc-amber)]">
                  {currentStep.phaseCode === 'Review'
                    ? 'Final Review'
                    : `Section ${currentStep.phaseCode} · ${currentStep.phaseTitle}`}
                </span>
                <span className="text-[var(--cc-text-muted)]" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-[var(--cc-text)] tabular-nums">
                  Step {currentIdx + 1} of {wizardSteps.length}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {returnToReview && !isLastStep && (
                  <button
                    type="button"
                    onClick={() => goToStepId('step_review')}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-amber)]/35 bg-[var(--cc-amber)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--cc-amber)] hover:bg-[var(--cc-amber)]/20 min-h-[38px]"
                  >
                    Back to Review
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowStepsDrawer(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[38px] transition-colors"
                >
                  <ListChecks className="w-4 h-4 text-[var(--cc-cyan)]" />
                  All Steps
                </button>
              </div>
            </div>

            <div
              className="h-2 w-full rounded-full bg-[var(--cc-surface-2)] border border-[var(--cc-border-subtle)] overflow-hidden"
              role="progressbar"
              aria-valuenow={currentIdx + 1}
              aria-valuemin={1}
              aria-valuemax={wizardSteps.length}
              aria-label={`Step ${currentIdx + 1} of ${wizardSteps.length}`}
            >
              <div
                className="cc-grad-aurora h-full rounded-full transition-all duration-200"
                style={{width: `${progressPct}%`}}
              />
            </div>
          </div>

          {/* Spacious Single Wizard Card */}
          <div className="cc-card p-4 sm:p-8 space-y-6">
            {/* Step Heading & Instruction */}
            <header className="space-y-1.5 border-b border-[var(--cc-border-subtle)] pb-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-lg sm:text-2xl font-bold text-[var(--cc-text)] leading-snug">
                  {currentStep.titleEn}
                  {hasRequiredInCurrentStep && (
                    <span className="ml-1.5 text-[var(--cc-amber)]" title="Required">
                      *
                    </span>
                  )}
                </h2>
                <span className="text-xs font-medium text-[var(--cc-text-muted)]">
                  {hasRequiredInCurrentStep ? 'Required' : 'Optional'}
                </span>
              </div>
              {currentStep.titleBn && (
                <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
                  {currentStep.titleBn}
                </p>
              )}
              <p className="text-xs sm:text-sm text-[var(--cc-text-muted)] pt-1 leading-relaxed">
                {currentStep.instruction}
              </p>
            </header>

            {/* Step Answer Area */}
            <div className="min-h-[160px]">{renderWizardStepContent()}</div>

            {/* Step Inline Validation Notice */}
            {stepErrorMsg && (
              <div className="rounded-xl border border-[var(--cc-danger)]/35 bg-[var(--cc-danger)]/10 px-4 py-3 text-xs sm:text-sm text-[var(--cc-danger)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{stepErrorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleNextStep(true)}
                  className="text-xs font-semibold underline hover:no-underline min-h-[34px]"
                >
                  Skip for now (Draft)
                </button>
              </div>
            )}

            {/* Wizard Navigation Footer (Previous / Skip / Next) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 border-t border-[var(--cc-border-subtle)] pt-5">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={handlePrevStep}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2.5 text-sm font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] disabled:opacity-40 disabled:pointer-events-none min-h-[46px] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>

              {!isLastStep && (
                <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-2.5">
                  {currentStep.isOptional && (
                    <button
                      type="button"
                      onClick={() => handleNextStep(true)}
                      className="rounded-xl px-3.5 py-2.5 text-sm font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] min-h-[46px]"
                    >
                      Skip
                    </button>
                  )}

                  {returnToReview && (
                    <button
                      type="button"
                      onClick={() => goToStepId('step_review')}
                      className="rounded-xl border border-[var(--cc-amber)]/40 bg-[var(--cc-amber)]/10 px-4 py-2.5 text-sm font-semibold text-[var(--cc-amber)] hover:bg-[var(--cc-amber)]/20 min-h-[46px]"
                    >
                      Back to Review
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleNextStep(false)}
                    className="cc-grad-blue inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity min-h-[46px]"
                  >
                    {currentIdx === wizardSteps.length - 2 ? 'Review All Answers' : 'Next'}
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ALL STEPS NAVIGATOR MODAL */}
      {showStepsDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="All Wizard Steps"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowStepsDrawer(false);
          }}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4"
        >
          <div className="cc-card max-h-[90dvh] w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col">
            <div className="flex items-center justify-between border-b border-[var(--cc-border)] px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-bold text-[var(--cc-text)]">
                  All Wizard Steps ({wizardSteps.length})
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)]">
                  Jump directly to any step without losing entered answers
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStepsDrawer(false)}
                className="rounded-lg p-2 text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-2)] hover:text-[var(--cc-text)] min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close steps list"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
              {wizardSteps.map((s, idx) => {
                const isActive = s.id === currentStep.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => goToStepId(s.id)}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all min-h-[48px] ${
                      isActive
                        ? 'cc-grad-blue border-transparent text-white shadow-sm'
                        : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] hover:border-[var(--cc-blue)]/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">
                        <span className="tabular-nums opacity-75 mr-1.5">{idx + 1}.</span>
                        {s.titleEn}
                      </div>
                      <div
                        className={`text-[11px] truncate ${
                          isActive ? 'text-white/80' : 'text-[var(--cc-text-muted)]'
                        }`}
                      >
                        {s.phaseCode === 'Review' ? 'Final Review' : `Section ${s.phaseCode} · ${s.phaseTitle}`}
                      </div>
                    </div>
                    <div className="shrink-0 text-xs font-medium">
                      {s.isFilled && s.extraKind !== 'review' ? (
                        <Check
                          className={`w-4 h-4 ${
                            isActive ? 'text-white' : 'text-[var(--cc-success)]'
                          }`}
                        />
                      ) : !s.isOptional ? (
                        <span className={isActive ? 'text-white/95' : 'text-[var(--cc-amber)]'}>Required</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* QUICK ENTRY MODAL (BN/EN Multi-Line Parser) */}
      {showQuickEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Entry Parser"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowQuickEntry(false);
              setConfirmQuickEntryOverwrite(false);
            }
          }}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4"
        >
          <div className="cc-card max-h-[90dvh] w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--cc-border)] px-4 sm:px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-[var(--cc-text)] flex items-center gap-2">
                  <Zap className="w-4 h-4 shrink-0 text-[var(--cc-cyan)]" />
                  Quick Entry (Bangla / English)
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)]">
                  Paste key: value lines (Client, Mobile, Address, Floors, Works, Total, Discount, VAT)
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowQuickEntry(false);
                  setConfirmQuickEntryOverwrite(false);
                }}
                aria-label="Close Quick Entry"
                className="rounded-lg p-2 text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-2)] hover:text-[var(--cc-text)] min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickEntryText(QUICK_ENTRY_SAMPLE_EN);
                    setQuickEntryParsed(null);
                    setConfirmQuickEntryOverwrite(false);
                  }}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
                >
                  Load English Sample
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickEntryText(QUICK_ENTRY_SAMPLE_BN);
                    setQuickEntryParsed(null);
                    setConfirmQuickEntryOverwrite(false);
                  }}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
                >
                  Load Bangla Sample
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickEntryText('');
                    setQuickEntryParsed(null);
                    setConfirmQuickEntryOverwrite(false);
                  }}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text-muted)] min-h-[38px]"
                >
                  Clear
                </button>
              </div>
              <textarea
                rows={7}
                value={quickEntryText}
                onChange={(e) => {
                  setQuickEntryText(e.target.value);
                  setConfirmQuickEntryOverwrite(false);
                }}
                placeholder={QUICK_ENTRY_SAMPLE_EN}
                className="cc-input w-full px-3 py-2 text-xs font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickEntryParsed(parseQuickEntryText(quickEntryText));
                    setConfirmQuickEntryOverwrite(false);
                  }}
                  className="cc-grad-blue w-full sm:w-auto rounded-xl px-4 py-2 text-xs font-semibold text-white min-h-[42px]"
                >
                  Parse &amp; Preview
                </button>
              </div>

              {quickEntryParsed && (
                <div className="space-y-2.5 pt-2 border-t border-[var(--cc-border-subtle)] text-xs">
                  <div className="rounded-xl border border-[var(--cc-success)]/35 bg-[var(--cc-success)]/10 p-3">
                    <div className="font-bold text-[var(--cc-success)] mb-1">
                      Understood ({quickEntryParsed.understood.length})
                    </div>
                    {quickEntryParsed.understood.length === 0 ? (
                      <p className="text-[var(--cc-text-muted)]">No recognized fields found.</p>
                    ) : (
                      <ul className="space-y-1 text-[var(--cc-text)]">
                        {quickEntryParsed.understood.map((u, idx) => (
                          <li key={idx}>
                            <strong>{u.label}:</strong> {u.displayValue}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {quickEntryParsed.skipped.length > 0 && (
                    <div className="rounded-xl border border-[var(--cc-warning)]/35 bg-[var(--cc-warning)]/10 p-3">
                      <div className="font-bold text-[var(--cc-warning)] mb-1">
                        Skipped ({quickEntryParsed.skipped.length})
                      </div>
                      <ul className="space-y-0.5 text-[var(--cc-text-2)] font-mono">
                        {quickEntryParsed.skipped.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {quickEntryParsed.understood.length > 0 && (
                    confirmQuickEntryOverwrite ? (
                      <div className="rounded-xl border border-[var(--cc-warning)]/45 bg-[var(--cc-warning)]/10 p-3 space-y-2">
                        <div className="font-semibold text-[var(--cc-warning)]">
                          Existing form fields will be overwritten by matching Quick Entry values. Continue?
                        </div>
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmQuickEntryOverwrite(false)}
                            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text-2)] min-h-[38px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyQuickEntry(true)}
                            className="cc-grad-emerald rounded-lg px-4 py-1.5 text-xs font-semibold text-white min-h-[38px]"
                          >
                            Confirm &amp; Apply Fields
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleApplyQuickEntry(false)}
                          className="cc-grad-emerald w-full sm:w-auto rounded-xl px-4 py-2 text-xs font-semibold text-white min-h-[42px]"
                        >
                          Apply {quickEntryParsed.understood.length} Field(s) to Form
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FULL-SCREEN PROFESSIONAL DOCUMENT PREVIEW WORKSPACE */}
      {activeTab === 'preview' && (
        <QuotationPreview
          quotationId={quotationId}
          refNumber={refNumber}
          quotationNo={quotationNo}
          quoteDate={quoteDate}
          status={status}
          language={language}
          lengthMode={lengthMode}
          formatPref={formatPref}
          answers={effectiveDocInputs.answers}
          boqRows={effectiveDocInputs.boqRows}
          extraConfig={extraConfig}
          builtDoc={builtDoc}
          versions={versions}
          viewingVersion={viewingVersion}
          formSections={formSections}
          saving={saving}
          onBackToForm={() => setActiveTab('form')}
          onDownloadDocx={(snap) => handleDownloadDocx(snap)}
          onFinalize={(note) => handleSave('Final', note)}
          onLoadVersion={(v) => loadVersionIntoState(v, customerId)}
          onUpdateEditedDocument={(snap) =>
            setExtraConfig((prev) => ({...prev, editedDocument: snap}))
          }
          onSaveEditedDocument={(snap, targetStatus, note) =>
            handleSave(targetStatus, note, {...extraConfig, editedDocument: snap})
          }
        />
      )}
    </div>
  );
};
