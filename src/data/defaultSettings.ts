import type {
  AgreementClause,
  DocumentCustomizationSettings,
  QuotationExtraConfig,
} from '../types';

/**
 * Default company and document settings populated from verified COLOUR CAT facts in:
 * public/assets/aistudio/Quotation_and_Agreement_App_Handover_385c0cc8.md (Section 1.1 & Appendix B).
 * No pricing rules or lawyer-approved contract clauses are invented.
 */
export const DEFAULT_DOC_SETTINGS: DocumentCustomizationSettings = {
  defaultLanguage: 'English',
  defaultLengthMode: 'Full',
  defaultFormatPref: 'Both',
  defaultAgreementPageSetup: 'stamp_paper',
  companyName: 'COLOUR CAT',
  taglineEn: 'Trusted Painting & Waterproofing Expert.',
  taglineBn: 'বিশ্বস্ত পেইন্টিং ও ওয়াটারপ্রুফিং সেবা',
  officeAddress:
    'Shop no- 202, 2nd Floor, CPDL RB Mid Town Shopping Mall, Muradpur, Chattogram.',
  mobileHeader: '01937-634684',
  mobileBody: '01937634684',
  email: 'colourcat.helpline@gmail.com',
  websiteUrl: '',
  facebookUrl: 'https://facebook.com/colourcat.bd',
  signatoryName: 'Rinku Barua',
  signatoryTitle: 'Manager (Planning & Marketing)',
  defaultAreaCode: 'khu',
  quotationSectionsOrder: [
    'client_project',
    'project_overview',
    'scope_of_work',
    'work_methodology',
    'technical_specs',
    'price_schedule',
    'materials_responsibility',
    'warranty',
    'exclusions',
    'commercial_terms',
    'why_colour_cat',
    'prepared_by',
  ],
  hiddenQuotationSections: [],
  // Source: Handover Doc Appendix B (Obokash common terms draft — review before final issue)
  defaultTermsEn: [
    'Separate quotations: Individual quotation parts may be accepted independently; these terms apply to each accepted quotation.',
    'Rates and measurement: All rates are in BDT per sq. ft. of measured area. Final quantities and contract price are confirmed after site inspection and measurement, before commencement.',
    'Additional work: Any work outside the approved scope requires written approval of its price and extent before execution.',
    'Material handling: The Owner delivers all materials to the floor where work is done. Any lifting/lowering by COLOUR CAT is priced separately by discussion.',
    'Owner-supplied materials: The Owner ensures that supplied products are suitable for the intended application and available in sufficient quantities.',
    'Scaffolding / rope access: Arrangements and responsibility are to be agreed in writing before commencement.',
    'Site conditions and delays: Work is subject to safe access, suitable weather, appropriate surface conditions and timely material supply.',
    'Commencement and duration: Start date is fixed after site measurement, written scope confirmation, receipt of agreed advance payment, and handover of safe site access.',
    'Payment: Payments follow the written schedule agreed in the work order/contract and are made directly to COLOUR CAT against a payment receipt.',
    'Validity: Valid for 30 days from the quotation date unless specified otherwise.',
    'Warranty: Any workmanship warranty is agreed separately in writing, including duration, coverage and limitations.',
  ],
  defaultTermsBn: [
    'পৃথক কোটেশন: প্রতিটি কাজের অংশ আলাদাভাবে অনুমোদন করা যাবে এবং অনুমোদিত অংশে এই শর্তাবলি প্রযোজ্য হবে।',
    'দর ও পরিমাপ: চূড়ান্ত পরিমাণ ও চুক্তিমূল্য সাইট পরিদর্শন ও পরিমাপের পর কাজ শুরুর পূর্বে নিশ্চিত করা হবে।',
    'অতিরিক্ত কাজ: অনুমোদিত পরিধির বাইরের যেকোনো কাজের জন্য পূর্বে লিখিত অনুমোদন ও দর নির্ধারণ প্রয়োজন।',
    'মালামাল পরিবহন: কাজের ফ্লোরে মালামাল পৌঁছে দেওয়ার দায়িত্ব মালিকপক্ষের; অতিরিক্ত উত্তোলন/নামানোর খরচ আলোচনা সাপেক্ষে নির্ধারিত হবে।',
    'মালিক সরবরাহকৃত মালামাল: সরবরাহকৃত পণ্য কাজের উপযোগী ও পর্যাপ্ত পরিমাণে থাকা মালিকপক্ষ নিশ্চিত করবে।',
    'স্ক্যাফোল্ডিং / রোপ অ্যাক্সেস: কাজ শুরুর পূর্বে দায়িত্ব লিখিতভাবে নির্ধারণ করা হবে।',
    'সাইটের অবস্থা ও বিলম্ব: নিরাপদ প্রবেশাধিকার, উপযোগী আবহাওয়া, সারফেসের অবস্থা ও সময়মতো মালামাল সরবরাহের ওপর সময়সূচি নির্ভর করবে।',
    'কাজ শুরু ও সময়সীমা: পরিমাপ, লিখিত অনুমোদন, অগ্রিম গ্রহণ ও নিরাপদ সাইট হস্তান্তরের পর শুরুর তারিখ নির্ধারিত হবে।',
    'পেমেন্ট: চুক্তিতে নির্ধারিত সূচি অনুযায়ী রশিদের বিপরীতে সরাসরি COLOUR CAT-কে পরিশোধ করতে হবে।',
    'মেয়াদ: ভিন্ন কিছু উল্লেখ না থাকলে কোটেশন তারিখের পর ৩০ দিন বৈধ থাকবে।',
    'ওয়ারেন্টি: প্রযোজ্য ক্ষেত্রে কাজের ওয়ারেন্টি সময়সীমা, আওতা ও শর্তসহ আলাদা লিখিতভাবে নির্ধারণ করা হবে।',
  ],
  whyColourCatEn: [
    'Dedicated supervision and structured quality inspection before handover.',
    'Moisture meter assessment of accessible surfaces prior to application.',
    'Clear, itemized work scope and transparent commercial terms.',
  ],
  whyColourCatBn: [
    'হস্তান্তরের পূর্বে নির্ধারিত তদারকি ও মান নিয়ন্ত্রণ পরিদর্শন।',
    'কাজ শুরুর পূর্বে প্রযোজ্য ক্ষেত্রে ময়েশ্চার মিটার দ্বারা আর্দ্রতা যাচাই।',
    'স্পষ্ট কাজের পরিধি ও স্বচ্ছ বাণিজ্যিক শর্তাবলি।',
  ],
};

/**
 * NOTE (from Handover Doc Section 0.2 & 4.1–4.3):
 * No signed/lawyer-reviewed customer agreement sample was uploaded.
 * These clause outlines mirror the 13-section structure from Section 4.2 and MUST be reviewed
 * by a lawyer / owner before legal use (flagged isDraftUnverified: true).
 */
export const DEFAULT_AGREEMENT_CLAUSES: AgreementClause[] = [
  {
    id: 'cl_1',
    headingEn: '1. Contract Documents',
    headingBn: '১. চুক্তির দলিলসমূহ',
    bodyEn:
      'The approved quotation (Annexure A) and any attached schedule (Annexure B) form part of this agreement. In case of conflict, this agreement prevails.',
    bodyBn:
      'অনুমোদিত কোটেশন (সংযুক্তি ক) এবং প্রযোজ্য শিডিউল (সংযুক্তি খ) এই চুক্তির অংশ। কোনো অমিল থাকলে এই চুক্তি প্রাধান্য পাবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_2',
    headingEn: '2. Scope of Work',
    headingBn: '২. কাজের পরিধি',
    bodyEn:
      'Work shall follow the approved scope, surface preparation steps, and specifications recorded in the attached quotation.',
    bodyBn:
      'সংযুক্ত কোটেশনে উল্লিখিত অনুমোদিত কাজের পরিধি, সারফেস প্রস্তুতি ও স্পেসিফিকেশন অনুযায়ী কাজ সম্পন্ন করা হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_3',
    headingEn: '3. Contract Price',
    headingBn: '৩. চুক্তিমূল্য',
    bodyEn:
      'Contract pricing is based on the rates or lump sum stated in the quotation and final measured quantities confirmed on site.',
    bodyBn:
      'কোটেশনে উল্লিখিত দর বা এককালীন মূল্য এবং সাইটে নিশ্চিতকৃত চূড়ান্ত পরিমাপের ভিত্তিতে চুক্তিমূল্য নির্ধারিত হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_4',
    headingEn: '4. Materials, Site and Supervision',
    headingBn: '৪. উপকরণ, সাইট ও তদারকি',
    bodyEn:
      'Material supply, site access, utilities, and supervision follow the responsibility matrix agreed between both parties.',
    bodyBn:
      'মালামাল সরবরাহ, সাইটে প্রবেশাধিকার, পানি-বিদ্যুৎ ও তদারকি উভয় পক্ষের সম্মত দায়িত্ব বণ্টন অনুযায়ী পরিচালিত হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_5',
    headingEn: '5. Time of Completion',
    headingBn: '৫. কাজ সম্পন্ন করার সময়সীমা',
    bodyEn:
      'Timely completion targets are calculated from commencement and subject to extension for late material supply, access/utility delays, weather, or approved scope changes.',
    bodyBn:
      'কাজ শুরুর তারিখ থেকে নির্ধারিত সময়সীমা গণনা হবে; মালামাল বা সাইট হস্তান্তরে বিলম্ব, আবহাওয়া বা অনুমোদিত পরিবর্তনের কারণে সময় বাড়তে পারে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_6',
    headingEn: '6. Payment Terms',
    headingBn: '৬. পেমেন্টের শর্তাবলি',
    bodyEn:
      'Payments shall be made strictly against receipts per the agreed schedule (advance, milestone, running bill, or floor-wise completion as entered).',
    bodyBn:
      'নির্ধারিত পেমেন্ট সূচি অনুযায়ী (অগ্রিম, ধাপভিত্তিক, রানিং বিল বা ফ্লোরভিত্তিক) রশিদের বিপরীতে পেমেন্ট পরিশোধ করতে হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_7',
    headingEn: '7. Inspection, Defects & Warranty',
    headingBn: '৭. পরিদর্শন, ত্রুটি সংশোধন ও ওয়ারেন্টি',
    bodyEn:
      'Completion is recorded by joint inspection. Any agreed defect-rectification window or warranty conditions must be filled in manually and confirmed in writing.',
    bodyBn:
      'যৌথ পরিদর্শনের মাধ্যমে কাজ সমাপ্তি রেকর্ড করা হবে। যেকোনো ত্রুটি সংশোধন সময় বা ওয়ারেন্টি শর্ত লিখিতভাবে নিশ্চিত করতে হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_8',
    headingEn: '8. Additional Work and Exclusions',
    headingBn: '৮. অতিরিক্ত কাজ ও বাদ থাকা কাজ',
    bodyEn:
      'Any additional work beyond the approved scope requires written approval before execution. Listed exclusions are outside this contract.',
    bodyBn:
      'অনুমোদিত পরিধির বাইরের অতিরিক্ত কাজের জন্য পূর্বে লিখিত অনুমোদন প্রয়োজন। তালিকাভুক্ত বাদ থাকা কাজ এই চুক্তির বাইরে থাকবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_9',
    headingEn: '9. Care, Safety and Workers',
    headingBn: '৯. যত্ন, নিরাপত্তা ও শ্রমিক',
    bodyEn:
      'COLOUR CAT shall supervise its workers to follow safe working practices and maintain reasonable cleanliness of client premises.',
    bodyBn:
      'COLOUR CAT নিরাপদ কর্মপদ্ধতি অনুসরণ ও ক্লায়েন্টের প্রাঙ্গণের পরিচ্ছন্নতা বজায় রাখতে শ্রমিকদের তদারকি করবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_10',
    headingEn: '10. Termination',
    headingBn: '১০. চুক্তি বাতিল',
    bodyEn:
      'Termination notice period and settlement of completed work value shall be finalized mutually and reviewed legally prior to signing.',
    bodyBn:
      'চুক্তি বাতিলের নোটিশ সময় এবং সম্পন্ন কাজের বিল নিষ্পত্তির নিয়ম স্বাক্ষরের পূর্বে উভয় পক্ষ ও আইনজীবী দ্বারা যাচাই করতে হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_11',
    headingEn: '11. Force Majeure',
    headingBn: '১১. অনিবার্য কারণ',
    bodyEn:
      'Neither party is liable for delay caused by natural disasters, severe weather, or events beyond reasonable control.',
    bodyBn:
      'প্রাকৃতিক দুর্যোগ, বিরূপ আবহাওয়া বা নিয়ন্ত্রণ-বহির্ভূত অনিবার্য কারণে বিলম্বের জন্য কোনো পক্ষ দায়ী থাকবে না।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_12',
    headingEn: '12. Dispute Resolution',
    headingBn: '১২. বিরোধ নিষ্পত্তি',
    bodyEn:
      'Any dispute shall first be addressed through mutual discussion; unresolved matters follow applicable Bangladeshi law and mutually confirmed jurisdiction (review with lawyer).',
    bodyBn:
      'যেকোনো বিরোধ প্রথমে আলোচনার মাধ্যমে সমাধানের চেষ্টা করা হবে; অমীমাংসিত বিষয়ে বাংলাদেশের প্রযোজ্য আইন ও নির্ধারিত আদালতের এখতিয়ার প্রযোজ্য হবে (আইনজীবী যাচাই সাপেক্ষে)।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_13',
    headingEn: '13. General Provisions',
    headingBn: '১৩. সাধারণ শর্তাবলি',
    bodyEn:
      'Amendments must be in writing and signed by both parties. Two original copies are executed for First Party and Second Party.',
    bodyBn:
      'যেকোনো সংশোধনী লিখিত ও উভয় পক্ষের স্বাক্ষরিত হতে হবে। প্রথম পক্ষ ও দ্বিতীয় পক্ষের জন্য দুটি মূল কপি সংরক্ষণ করা হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
];

export const DEFAULT_EXTRA_CONFIG: QuotationExtraConfig = {
  showWhyColourCat: true,
  showWorkflow: true,
  showCoverLetter: true,
  showMoistureNote: true,
  showAdditionalFacilities: true,
  attentionPerson: '',
  customTermsText: '',
  templatePreset: 'detailed_multi',
  puDetails: {
    locations: '',
    substratePrep: '',
    systemProduct: '',
    layers: '',
    thicknessCoverage: '',
    curingDetails: '',
  },
  epoxyDetails: {
    locations: '',
    substrateCondition: '',
    surfacePrep: '',
    epoxySystem: '',
    primerBodyTopCoats: '',
    thicknessFinish: '',
    skirtingSample: '',
    curingTraffic: '',
  },
  qcDetails: {checks: [], inspectionRemarks: ''},
  specializedDetails: {
    saltTreatment: '',
    gypsumDetails: '',
    pvcWpcDetails: '',
    otherWorkDetails: '',
  },
  perFlatDetails: {
    totalFlats: '',
    flatSizeSqft: '',
    floorSummary: '',
    floorWisePaymentNote: '',
  },
  tileDetails: {
    locations: '',
    substratePrep: '',
    adhesiveOrMortar: '',
    spacersClips: '',
    liftingResponsibility: '',
  },
};

export const QUOTATION_SECTION_LABELS: Record<string, {en: string; bn: string}> = {
  client_project: {en: 'Client & Project', bn: 'ক্লায়েন্ট ও প্রজেক্ট'},
  project_overview: {en: 'Project Overview', bn: 'প্রকল্প পরিচিতি'},
  scope_of_work: {en: 'Scope of Work', bn: 'কাজের পরিধি'},
  work_methodology: {en: 'Work Methodology', bn: 'কাজের পদ্ধতি'},
  technical_specs: {en: 'Technical Specifications', bn: 'টেকনিক্যাল স্পেসিফিকেশন'},
  price_schedule: {en: 'Price Schedule & BOQ', bn: 'মূল্য তালিকা ও BOQ'},
  materials_responsibility: {en: 'Materials & Responsibilities', bn: 'ম্যাটেরিয়াল ও দায়িত্ব বণ্টন'},
  warranty: {en: 'Warranty', bn: 'ওয়ারেন্টি'},
  exclusions: {en: 'Exclusions', bn: 'বাদ থাকা কাজ'},
  commercial_terms: {en: 'Commercial Terms & Conditions', bn: 'বাণিজ্যিক শর্তাবলি'},
  why_colour_cat: {en: 'Why COLOUR CAT', bn: 'কেন COLOUR CAT?'},
  prepared_by: {en: 'Prepared & Submitted By', bn: 'প্রস্তুত ও দাখিলকারী'},
};
