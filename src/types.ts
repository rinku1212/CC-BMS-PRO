export type DocumentStatus = 'Draft' | 'Final' | 'Approved' | 'Rejected';
export type DocumentLanguage = 'English' | 'Bangla' | 'Both';
export type QuotationLengthMode = 'Full' | 'Short';
export type DocumentFormatPref = 'DOCX' | 'PDF' | 'Both';
export type AgreementPageSetup = 'stamp_paper' | 'letterhead_a4';
export type AgreementCategory = 'customer' | 'painter';

export type CustomerType = 'Individual' | 'Corporate' | 'Developer' | 'Contractor' | 'Other';
export type CustomerStatus = 'Lead' | 'Active' | 'Repeat' | 'Inactive';
export type CustomerPriority = 'Low' | 'Normal' | 'High' | 'VIP';

export type ProjectStatus = 'Lead' | 'Active' | 'On Hold' | 'Completed' | 'Cancelled';
export type SiteVisitStatus = 'Scheduled' | 'Completed' | 'Quoted' | 'Closed';
export type FollowupStatus = 'Pending' | 'Completed' | 'Cancelled';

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
  qty: string; // Stored verbatim, NEVER auto-calculated
  rate: string; // Stored verbatim, NEVER auto-calculated
  amount: string; // Stored verbatim, NEVER auto-calculated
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

export interface ExtraTreatmentConfig {
  mode: '' | 'None' | 'Included' | 'Extra' | 'Optional';
  unit: string;
  rate: string;
  qty: string;
  notes?: string;
}

export interface PackageTermsConfig {
  waterBy?: string;
  powerBy?: string;
  stayStoreRoom?: string;
  debrisBy?: string;
  workingHours?: string;
  extraWorkPolicy?: string;
  extraWorkRate?: string;
  durationDays?: string;
  delayCauses?: string[];
  validityDays?: string;
  warrantyType?: string;
  warrantyConditions?: string;
}

export interface V2ChecklistData {
  // Client / Site additions from colourcat_quotation_form_v2
  locationSlug?: string;
  buildingCondition?: string;
  buildingAgeType?: string;
  buildingAgeYears?: string;
  floorCountConfirmed?: string;
  flatCount?: string;
  inspectionRemarks?: string;
  // Package grouping & per-work settings
  packageMode?: 'Separate packages' | 'One package (lump sum)';
  combineInteriorExterior?: boolean;
  workPackageMap?: Record<string, string>; // e.g. { int: '1', ext: '1', wp: '2' }
  workFloorsMap?: Record<string, string[]>; // e.g. { int: ['Ground', 'Floor 1', 'Roof'] }
  // Interior & Exterior v2 details
  interiorCoatSystem?: string;
  interiorPriorWork?: string;
  interiorFurnitureHandling?: string;
  interiorEnamelItems?: string[];
  interiorCeilingPaint?: string;
  exteriorExcludedItems?: string[];
  exteriorEnamelItems?: string[];
  // Extra treatments matrix
  extraTreatments?: Record<string, ExtraTreatmentConfig>;
  // Per-work responsibilities
  workResponsibilities?: Record<
    string,
    {
      materialBy?: string;
      labourBy?: string;
      liftingOver4Floors?: string;
      scrapeOldPaint?: string;
      shadeTestPatch?: string;
      leftoverMaterialGoesTo?: string;
    }
  >;
  // Waterproofing v2 extended matrix
  wpArrangement?: string;
  wpProducts?: string[];
  wpTreatments?: string[];
  wpLocationMatrix?: Record<string, string[]>; // product -> locations
  wpBrand?: string;
  wpCoats?: string;
  wpProtectiveScreed?: string;
  wpOldTileRemoval?: string;
  wpNewTileBy?: string;
  wpPipeDrainWork?: string;
  // Tile v2 extended fields
  tilePlaces?: string[];
  tileSize?: string;
  tileRemoveOld?: string;
  tileClipsSpacers?: string;
  tileClipQty?: string;
  tileClipsBy?: string;
  tileFixingMethod?: string;
  tileGroutType?: string;
  tileSkirting?: string;
  tileWastagePct?: string;
  tileBoughtBy?: string;
  tileCuttingToolsBy?: string;
  tileClientDeliversToFloor?: string;
  // Gypsum v2 extended fields
  gypsumType?: string;
  gypsumBoardType?: string;
  gypsumFrameType?: string;
  gypsumCorniceCove?: string;
  gypsumLightCutouts?: string;
  gypsumDesignStyle?: string;
  gypsumAreaSqft?: string;
  // Roof / Repair / Ceiling / Other simple specs
  simpleWorkSpecs?: Record<
    string,
    {
      area?: string;
      systemType?: string;
      coats?: string;
      brand?: string;
      customWorkName?: string;
    }
  >;
  // Package Terms & Follow-up
  packageTerms?: Record<string, PackageTermsConfig>;
  followupDate?: string;
  nextAction?: string;
  followupNotes?: string;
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
  v2Checklist?: V2ChecklistData;
  editedDocument?: EditableDocumentSnapshot;
  calcMode?: 'manual' | 'auto';
  autoCalcConfig?: QuotationAutoCalcConfig;
}

export interface QuotationAutoPackageLine {
  id: string;
  desc: string;
  spec?: string;
  unit: string;
  qty: number;
  rate: number;
  isTile?: boolean;
  wastagePct?: number;
  chargeWastage?: boolean;
  notes?: string;
}

export interface QuotationAutoPackageConfig {
  id: string;
  name: string;
  workKeys?: string[];
  pricingMode: 1 | 2 | 3; // 1 = item x rate, 2 = per-flat x flats, 3 = lump sum
  lumpSum: number;
  perFlatRate: number;
  flatsCount: number;
  lines: QuotationAutoPackageLine[];
}

export interface QuotationAutoCalcConfig {
  packages: QuotationAutoPackageConfig[];
  discount: number;
  vatPct: number;
  overrideTotal?: number | null;
  overrideReason?: string;
  wpTdsVerified?: boolean;
  languageMode?: 'EN' | 'BN' | 'Both';
}

export interface CustomerRecord {
  id: string;
  name: string;
  designation: string;
  attention: string;
  phone: string;
  alt_phone: string;
  nid: string;
  father_name: string;
  address: string;
  area_name: string;
  area_code: string;
  project_name: string;
  customer_type: CustomerType | string;
  status: CustomerStatus | string;
  priority: CustomerPriority | string;
  notes: string;
  last_activity_at: string;
  archived: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectRecord {
  id: string;
  customer_id: string | null;
  name: string;
  address: string;
  area_name: string;
  area_code: string;
  property_type: string;
  status: ProjectStatus | string;
  notes: string;
  archived: number;
  created_at: string;
  updated_at: string;
}

export interface SiteVisitRecord {
  id: string;
  customer_id: string | null;
  project_id: string | null;
  ref_number: string;
  visit_date: string;
  site_address: string;
  purpose: string;
  inspector: string;
  category: string;
  observations: string;
  measurements: string;
  surface_conditions: string;
  recommendations: string;
  required_materials: string;
  next_action: string;
  followup_date: string;
  summary_report: string;
  detailed_report: string;
  status: SiteVisitStatus | string;
  worker_id?: string | null;
  worker_name?: string;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  customer_phone?: string;
  project_name?: string;
}

export interface FollowupRecord {
  id: string;
  customer_id: string | null;
  project_id: string | null;
  site_visit_id: string | null;
  quotation_id: string | null;
  agreement_id: string | null;
  title: string;
  due_date: string;
  priority: CustomerPriority | string;
  purpose: string;
  notes: string;
  next_action: string;
  status: FollowupStatus | string;
  completed_at: string;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  customer_phone?: string;
  project_name?: string;
  quotation_no?: string;
}

export interface CentralDocumentRecord {
  id: string;
  customer_id: string | null;
  project_id: string | null;
  site_visit_id: string | null;
  quotation_id: string | null;
  agreement_id: string | null;
  worker_id?: string | null;
  category: string;
  title: string;
  file_name: string;
  stored_name: string;
  mime_type: string;
  file_size: number;
  caption: string;
  notes: string;
  archived: number;
  is_protected: number;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  project_name?: string;
  worker_name?: string;
}

export interface QuotationSummary {
  id: string;
  ref_number: string;
  quotation_no: string;
  customer_id: string | null;
  project_id?: string | null;
  site_visit_id?: string | null;
  client_name: string;
  phone: string;
  project_name: string;
  quote_date: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  length_mode: QuotationLengthMode;
  format_pref: DocumentFormatPref;
  followup_date?: string;
  next_action?: string;
  archived?: number;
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
  settings_snapshot?: Partial<DocumentCustomizationSettings> | null;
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
  agreementCategory?: AgreementCategory;
  workerId?: string | null;
  painterName?: string;
  painterPhone?: string;
  painterNid?: string;
  painterAddress?: string;
  painterWorkType?: string;
  painterTeamSize?: string;
  painterRateTerms?: string;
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
  agreement_category?: AgreementCategory;
  quotation_id: string | null;
  quotation_ref: string;
  quotation_version: number | null;
  customer_id: string | null;
  project_id?: string | null;
  worker_id?: string | null;
  client_name: string;
  phone: string;
  project_name: string;
  painter_name?: string;
  painter_phone?: string;
  work_type?: string;
  agreement_date: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  page_setup: AgreementPageSetup;
  archived?: number;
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
  settings_snapshot?: Partial<DocumentCustomizationSettings> | null;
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
  websiteUrl: string;
  facebookUrl: string;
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

export type WorkerAvailabilityStatus = 'Available' | 'Busy' | 'On Leave' | 'Inactive';

export interface WorkerCategoryRecord {
  id: string;
  name: string;
  sort_order: number;
  is_default: number;
  worker_count?: number;
  created_at: string;
  updated_at: string;
}

export interface WorkerRecord {
  id: string;
  full_name: string;
  primary_phone: string;
  normalized_primary_phone: string;
  alt_phone: string;
  normalized_alt_phone: string;
  whatsapp_number: string;
  primary_category_id: string | null;
  primary_category_name: string;
  category_ids: string[];
  category_names: string[];
  skills: string[];
  photo_data_url: string;
  address: string;
  working_area: string;
  years_experience: number | null;
  specialization: string;
  daily_rate: string;
  contract_rate: string;
  availability_status: WorkerAvailabilityStatus | string;
  personal_notes: string;
  emergency_contact: string;
  linked_customer_id: string | null;
  linked_customer_name?: string;
  is_favorite: number;
  import_source: 'manual' | 'phone_picker' | 'vcf' | string;
  owner_uid?: string;
  last_contacted_at: string;
  last_viewed_at: string;
  saved_to_phone_at: string;
  archived: number;
  created_at: string;
  updated_at: string;
}

export interface WorkerProjectAssignmentRecord {
  id: string;
  worker_id: string;
  project_id: string | null;
  site_visit_id: string | null;
  agreement_id: string | null;
  role_title: string;
  work_status: 'Assigned' | 'In Progress' | 'Completed' | 'Cancelled' | string;
  start_date: string;
  end_date: string;
  daily_rate_agreed: string;
  attendance_days: number;
  total_paid: string;
  payment_status: 'Pending' | 'Partial' | 'Paid' | string;
  notes: string;
  created_at: string;
  updated_at: string;
  project_name?: string;
  site_visit_ref?: string;
  agreement_ref?: string;
}

export interface WorkerNoteRecord {
  id: string;
  worker_id: string;
  note_text: string;
  note_type: 'General' | 'Call Log' | 'Site Feedback' | 'Payment' | string;
  created_at: string;
}

export interface WorkerProfileBundle {
  worker: WorkerRecord;
  assignments: WorkerProjectAssignmentRecord[];
  notes: WorkerNoteRecord[];
  site_visits: SiteVisitRecord[];
  agreements: AgreementSummary[];
  documents: CentralDocumentRecord[];
}

export interface WorkerDuplicateMatch {
  worker: WorkerRecord;
  matchedField: 'primary_phone' | 'alt_phone';
  normalizedNumber: string;
  reason: string;
}

export type KnowledgeDocStatus = 'draft' | 'indexed' | 'published' | 'archived';

export interface KnowledgeExtractionLogEntry {
  at: string;
  event: string;
  pageNumber?: number;
  status?: string;
  message: string;
}

export interface KnowledgeDocumentRecord {
  id: string;
  slug: string;
  document_id: string | null;
  title_bn: string;
  title_en: string;
  category: string;
  document_type: string;
  language: string;
  status: KnowledgeDocStatus;
  source_file_name: string;
  source_sha256: string;
  page_count: number;
  extracted_pages_count: number;
  failed_pages_count: number;
  extraction_log: KnowledgeExtractionLogEntry[];
  tags: string[];
  is_protected: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  file_size?: number;
  mime_type?: string;
}

export interface KnowledgePageRecord {
  id: string;
  page_number: number;
  section_heading: string;
  raw_text: string;
  keywords_text: string;
  char_count: number;
  extraction_status: 'extracted' | 'empty' | 'failed';
  error_message: string;
}

export interface KnowledgeSearchHit {
  chunkId: string;
  knowledgeDocId: string;
  documentId: string | null;
  slug: string;
  titleBn: string;
  titleEn: string;
  category: string;
  documentType: string;
  pageCount: number;
  pageNumber: number;
  sectionHeading: string;
  snippet: string;
  score: number;
  matchedTerms: string[];
}

export interface AiDoctorCitation {
  knowledgeDocId: string;
  documentId: string | null;
  docTitleBn: string;
  docTitleEn: string;
  pageNumber: number;
  pageCount: number;
  sectionHeading: string;
  quote: string;
  score: number;
}

export interface AiDoctorChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiDoctorAnswerPayload {
  answer: string;
  language: 'bn' | 'en' | 'bilingual';
  evidenceSufficient: boolean;
  generationMode: 'gemini' | 'grounded_retrieval';
  fallbackReason?: 'gemini_unconfigured' | 'gemini_timeout' | 'gemini_error' | 'citation_unverified';
  citations: AiDoctorCitation[];
  matchedPagesCount: number;
  disclaimer: string;
}

export interface GlobalSearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  meta?: string;
}

export interface GlobalSearchResponse {
  query: string;
  total: number;
  results: {
    customers: GlobalSearchResultItem[];
    projects: GlobalSearchResultItem[];
    quotations: GlobalSearchResultItem[];
    agreements: GlobalSearchResultItem[];
    documents: GlobalSearchResultItem[];
    workers: GlobalSearchResultItem[];
  };
}
