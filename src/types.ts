export type DocumentStatus = 'Draft' | 'Final' | 'Approved' | 'Rejected';
export type DocumentLanguage = 'English' | 'Bangla' | 'Both';
export type QuotationLengthMode = 'Full' | 'Short';
export type DocumentFormatPref = 'DOCX' | 'PDF' | 'Both';
export type AgreementPageSetup = 'stamp_paper' | 'letterhead_a4';

export type QuestionFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'chips1'
  | 'chipsN'
  | 'dropdown';

export interface FormQuestion {
  id: string;
  type: QuestionFieldType;
  labelEn: string;
  labelBn: string;
  options?: string[]; // Stored as "English/বাংলা" or plain string
  required?: boolean;
  disabled?: boolean;
  isCustom?: boolean;
  placeholder?: string;
}

export interface FormSection {
  id: string;
  titleEn: string;
  titleBn: string;
  conditionalWorkMatch?: string[]; // When set, section shows when any matching work is selected (or override enabled)
  disabled?: boolean;
  questions: FormQuestion[];
}

export interface BoqRow {
  id: string;
  partWork: string; // e.g. 'Interior painting', 'Waterproofing', 'PU coating', 'Tile', 'General'
  description: string;
  location?: string;
  specification: string;
  unit: string;
  qty: string;     // Stored verbatim, NEVER calculated
  rate: string;    // Stored verbatim, NEVER calculated
  amount: string;  // Stored verbatim, NEVER calculated
  notes?: string;
}

export interface QuotationAnswers {
  [questionId: string]: string | string[];
}

export type QuotationTemplatePreset =
  | 'auto'
  | 'detailed_multi'
  | 'per_flat'
  | 'waterproofing_short'
  | 'bangla_short';

export type EditablePageSize = 'A4' | 'A5' | 'Letter';
export type EditablePageOrientation = 'portrait' | 'landscape';

export interface EditableMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface EditableDocumentPage {
  id: string;
  html: string;
  pageSizeOverride?: EditablePageSize;
  orientationOverride?: EditablePageOrientation;
  sectionBreakAfter?: boolean;
}

export interface EditableDocumentSnapshot {
  version: 1;
  sourceType: 'quotation' | 'agreement';
  refNumber: string;
  displayDate: string;
  language: DocumentLanguage;
  useProtectedTemplate: boolean;
  stampPaperFirstPage?: boolean;
  stampTopMarginMm?: number;
  pageSize: EditablePageSize;
  orientation: EditablePageOrientation;
  marginsMm: EditableMarginsMm;
  showPageNumbers: boolean;
  customHeaderNote: string;
  customFooterNote: string;
  pages: EditableDocumentPage[];
  updatedAt: string;
  lastSavedVersionNote?: string;
}

export interface QuotationExtraConfig {
  showWhyColourCat: boolean;
  showWorkflow: boolean;
  showCoverLetter: boolean;
  showMoistureNote: boolean;
  showAdditionalFacilities: boolean;
  attentionPerson: string;
  customTermsText: string;
  templatePreset?: QuotationTemplatePreset;
  additionalChargesText?: string;
  toolsEquipmentResponsibility?: string;
  additionalFacilitiesText?: string;
  puDetails?: {
    locations: string;
    substratePrep: string;
    systemProduct: string;
    layers: string;
    thicknessCoverage: string;
    curingDetails: string;
  };
  epoxyDetails?: {
    locations: string;
    substrateCondition: string;
    surfacePrep: string;
    epoxySystem: string;
    primerBodyTopCoats: string;
    thicknessFinish: string;
    skirtingSample: string;
    curingTraffic: string;
  };
  qcDetails?: {
    checks: string[];
    inspectionRemarks: string;
  };
  specializedDetails?: {
    saltTreatment: string;
    gypsumDetails: string;
    pvcWpcDetails: string;
    otherWorkDetails: string;
  };
  perFlatDetails?: {
    totalFlats: string;
    flatSizeSqft: string;
    floorSummary: string;
    floorWisePaymentNote: string;
  };
  tileDetails?: {
    locations: string;
    substratePrep: string;
    adhesiveOrMortar: string;
    spacersClips: string;
    liftingResponsibility: string;
  };
  editedDocument?: EditableDocumentSnapshot;
}

export interface CustomerRecord {
  id: string;
  name: string;
  designation: string;
  attention: string;
  phone: string;
  nid: string;
  father_name: string;
  address: string;
  project_name: string;
  area_code: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface QuotationSummary {
  id: string;
  ref_number: string;
  quotation_no: string;
  customer_id: string | null;
  client_name: string;
  phone: string;
  project_name: string;
  quote_date: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  length_mode: QuotationLengthMode;
  format_pref: DocumentFormatPref;
  current_version: number;
  created_at: string;
  updated_at: string;
}

export interface QuotationVersion {
  id: string;
  quotation_id: string;
  version_number: number;
  ref_number: string;
  quotation_no: string;
  quote_date: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  length_mode: QuotationLengthMode;
  format_pref: DocumentFormatPref;
  answers: QuotationAnswers;
  boq_rows: BoqRow[];
  extra_config: QuotationExtraConfig;
  version_note: string;
  created_at: string;
}

export interface AgreementClause {
  id: string;
  headingEn: string;
  headingBn: string;
  bodyEn: string;
  bodyBn: string;
  enabled: boolean;
  isDraftUnverified?: boolean;
}

export interface AgreementWitness {
  name: string;
  address: string;
  nid: string;
}

export interface AgreementData {
  quotationId: string | null;
  quotationRef: string;
  quotationNo: string;
  quotationDate: string;
  quotationVersion: number | null;
  agreementDate: string;
  placeOfAgreement: string;
  firstPartyName: string;
  firstPartyDesignation: string;
  firstPartyFatherName: string;
  firstPartyNid: string;
  firstPartyPhone: string;
  firstPartyAddress: string;
  secondPartyCompany: string;
  secondPartyRep: string;
  secondPartyDesignation: string;
  secondPartyAddress: string;
  projectName: string;
  projectAddress: string;
  scopeSummary: string;
  specificationsSummary: string;
  boqRows: BoqRow[];
  subtotal: string;
  discount: string;
  vatTreatment: string;
  vatNote: string;
  grandTotal: string;
  amountInWords: string;
  startDate: string;
  workDuration: string;
  bookingAdvanceAmount: string;
  paymentConditions: string;
  materialsAndResponsibilities: string;
  warrantyConditions: string;
  additionalTerms: string;
  annexureReferences: string;
  witness1: AgreementWitness;
  witness2: AgreementWitness;
  stampTopMarginMm: number;
  isDraftReviewedByUser: boolean;
  editedDocument?: EditableDocumentSnapshot;
}

export interface AgreementSummary {
  id: string;
  ref_number: string;
  quotation_id: string | null;
  quotation_ref: string;
  quotation_version: number | null;
  customer_id: string | null;
  client_name: string;
  phone: string;
  project_name: string;
  agreement_date: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  page_setup: AgreementPageSetup;
  current_version: number;
  created_at: string;
  updated_at: string;
}

export interface AgreementVersion {
  id: string;
  agreement_id: string;
  version_number: number;
  ref_number: string;
  agreement_date: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  page_setup: AgreementPageSetup;
  data: AgreementData;
  clauses: AgreementClause[];
  version_note: string;
  created_at: string;
}

export interface DocumentCustomizationSettings {
  defaultLanguage: DocumentLanguage;
  defaultLengthMode: QuotationLengthMode;
  defaultFormatPref: DocumentFormatPref;
  defaultAgreementPageSetup: AgreementPageSetup;
  companyName: string;
  taglineEn: string;
  taglineBn: string;
  officeAddress: string;
  mobileHeader: string;
  mobileBody: string;
  email: string;
  signatoryName: string;
  signatoryTitle: string;
  defaultAreaCode: string;
  quotationSectionsOrder: string[];
  hiddenQuotationSections: string[];
  defaultTermsEn: string[];
  defaultTermsBn: string[];
  whyColourCatEn: string[];
  whyColourCatBn: string[];
}
