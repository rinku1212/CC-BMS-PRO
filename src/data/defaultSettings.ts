import type {
  AgreementClause,
  DocumentCustomizationSettings,
  QuotationExtraConfig,
} from '../types';

export const DEFAULT_QUOTATION_SECTIONS_ORDER = [
  'cover_letter',
  'client_project',
  'project_overview',
  'scope_of_work',
  'technical_specs',
  'work_methodology',
  'price_schedule',
  'materials_responsibility',
  'commercial_terms',
  'exclusions',
  'warranty',
  'why_colour_cat',
  'prepared_by',
];

export const QUOTATION_SECTION_LABELS: Record<string, {en: string; bn: string}> = {
  cover_letter: {en: 'Cover Letter', bn: 'কভার লেটার'},
  client_project: {en: 'Client & Project Information', bn: 'ক্লায়েন্ট ও প্রকল্প পরিচিতি'},
  project_overview: {en: 'Project Overview', bn: 'প্রকল্পের সারসংক্ষেপ'},
  scope_of_work: {en: 'Scope of Work', bn: 'কাজের পরিধি'},
  technical_specs: {en: 'Technical Specifications', bn: 'টেকনিক্যাল স্পেসিফিকেশন'},
  work_methodology: {en: 'Work Methodology', bn: 'কাজের পদ্ধতি ও ধাপ'},
  price_schedule: {en: 'Price Schedule / BOQ', bn: 'মূল্য তালিকা / BOQ'},
  materials_responsibility: {en: 'Material & Responsibility Details', bn: 'ম্যাটেরিয়াল ও দায়িত্ব বণ্টন'},
  commercial_terms: {en: 'Commercial Terms & Conditions', bn: 'বাণিজ্যিক শর্তাবলী'},
  exclusions: {en: 'Exclusions', bn: 'বাদ থাকা কাজ'},
  warranty: {en: 'Warranty', bn: 'ওয়ারেন্টি'},
  why_colour_cat: {en: 'Why COLOUR CAT', bn: 'কেন COLOUR CAT?'},
  prepared_by: {en: 'Prepared & Submitted By', bn: 'প্রস্তুত ও দাখিলকারী'},
};

export const DEFAULT_DOC_SETTINGS: DocumentCustomizationSettings = {
  defaultLanguage: 'English',
  defaultLengthMode: 'Full',
  defaultFormatPref: 'Both',
  defaultAgreementPageSetup: 'stamp_paper',
  companyName: 'COLOUR CAT',
  taglineEn: 'Trusted Painting & Waterproofing Expert.',
  taglineBn: 'বিশ্বস্ত পেইন্টিং ও ওয়াটারপ্রুফিং সেবা',
  officeAddress: 'Shop no- 202, 2nd Floor, CPDL RB Mid Town Shopping Mall, Muradpur, Chattogram.',
  mobileHeader: '01937-634684',
  mobileBody: '01937634684',
  email: 'colourcat.helpline@gmail.com',
  websiteUrl: 'https://colourcat.pages.dev/',
  facebookUrl: 'https://web.facebook.com/colourcat.bd',
  signatoryName: 'Rinku Barua',
  signatoryTitle: 'Manager (Planning & Marketing)',
  defaultAreaCode: 'khu',
  quotationSectionsOrder: DEFAULT_QUOTATION_SECTIONS_ORDER,
  hiddenQuotationSections: [],
  defaultTermsEn: [
    'All rates and amounts stated in this quotation are based on user-supplied project requirements and confirmed scope.',
    'Final site measurements and actual treated areas will be verified on site prior to execution where item-wise rates apply.',
    'Any additional work outside the agreed scope will only be undertaken after written approval of scope and price.',
    'Safe site access, water, electricity, and storage arrangements will be coordinated as agreed under Material & Responsibility Details.',
    'Work schedule is aligned for timely completion, subject to suitable weather, substrate readiness, and timely material supply.',
    'All payments are payable directly to COLOUR CAT against an official payment receipt as specified in the agreed schedule.',
  ],
  defaultTermsBn: [
    'এই কোটেশনে উল্লিখিত সকল দর ও মূল্য প্রকল্পের প্রদত্ত তথ্য ও অনুমোদিত কাজের পরিধির উপর ভিত্তি করে প্রণীত।',
    'আইটেমভিত্তিক কাজের ক্ষেত্রে চূড়ান্ত পরিমাপ সাইটে যৌথ যাচাইয়ের মাধ্যমে নিশ্চিত করা হবে।',
    'অনুমোদিত পরিধির বাইরের কোনো অতিরিক্ত কাজ লিখিত সম্মতি ও মূল্য অনুমোদনের পরই সম্পন্ন করা হবে।',
    'কাজের সময়সূচি নির্ধারিত সময়ে (timely completion) সম্পন্ন করার জন্য আবহাওয়া, সারফেসের প্রস্তুতি ও উপকরণ সরবরাহের সমন্বয় প্রয়োজন।',
    'সকল পেমেন্ট নির্ধারিত শর্ত অনুযায়ী সরাসরি COLOUR CAT-কে রশিদের বিপরীতে পরিশোধ করতে হবে।',
  ],
  whyColourCatEn: [
    'Systematic surface preparation and moisture assessment prior to application.',
    'Skilled application teams with dedicated site supervision and quality control.',
    'Clear item-wise scope, transparent responsibility matrix, and timely completion focus.',
  ],
  whyColourCatBn: [
    'কাজ শুরুর আগে সঠিক সারফেস প্রস্তুতি ও আর্দ্রতা যাচাই।',
    'দক্ষ টেকনিক্যাল টিম, নিয়মিত সাইট তদারকি ও মান নিয়ন্ত্রণ।',
    'স্পষ্ট কাজের পরিধি, দায়িত্ব বণ্টন ও নির্ধারিত সময়ে কাজ সম্পন্ন করার প্রতিশ্রুতি।',
  ],
};

export const DEFAULT_EXTRA_CONFIG: QuotationExtraConfig = {
  showWhyColourCat: true,
  showWorkflow: true,
  showCoverLetter: true,
  showMoistureNote: true,
  showAdditionalFacilities: false,
  attentionPerson: '',
  customTermsText: '',
  templatePreset: 'auto',
  additionalChargesText: '',
  toolsEquipmentResponsibility: '',
  additionalFacilitiesText: '',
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
  qcDetails: {
    checks: [],
    inspectionRemarks: '',
  },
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

export const DEFAULT_AGREEMENT_CLAUSES: AgreementClause[] = [
  {
    id: 'cl_1',
    headingEn: '1. Contract Documents',
    headingBn: '১. চুক্তির দলিলসমূহ',
    bodyEn:
      'The referenced COLOUR CAT Quotation forms part of this Agreement. In case of any conflict between the Quotation and this Agreement, the terms of this Agreement shall prevail.',
    bodyBn:
      'উল্লিখিত COLOUR CAT কোটেশন এই চুক্তির অংশ হিসেবে গণ্য হবে। কোটেশন ও এই চুক্তির মধ্যে কোনো অমিল দেখা দিলে এই চুক্তির শর্তাবলি প্রাধান্য পাবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_2',
    headingEn: '2. Scope of Work & Specifications',
    headingBn: '২. কাজের পরিধি ও স্পেসিফিকেশন',
    bodyEn:
      'COLOUR CAT shall execute the agreed scope of work strictly in accordance with the specifications transferred from the referenced quotation and any agreed modifications recorded herein.',
    bodyBn:
      'কোটেশনে নির্ধারিত কাজের পরিধি ও স্পেসিফিকেশন অনুযায়ী এবং এই চুক্তিতে উল্লিখিত সংশোধনী সাপেক্ষে COLOUR CAT কাজ সম্পন্ন করবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_3',
    headingEn: '3. Contract Price & Payment Terms',
    headingBn: '৩. চুক্তিমূল্য ও পেমেন্টের শর্তাবলি',
    bodyEn:
      'All financial values stated in this Agreement are as manually agreed and recorded. Payments shall be made directly to COLOUR CAT against official receipts in accordance with the agreed payment schedule.',
    bodyBn:
      'এই চুক্তিতে উল্লিখিত সকল মূল্য ও শর্ত উভয় পক্ষের সম্মতিতে নির্ধারিত। নির্ধারিত সময়সূচি অনুযায়ী রশিদের বিপরীতে সরাসরি COLOUR CAT-কে অর্থ পরিশোধ করতে হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_4',
    headingEn: '4. Materials, Site & Responsibilities',
    headingBn: '৪. উপকরণ, সরঞ্জাম ও সাইটের দায়িত্ব',
    bodyEn:
      'Material supply, labour, scaffolding, water, electricity, storage, and safe site access shall be arranged strictly as specified in the Material & Responsibility section.',
    bodyBn:
      'উপকরণ সরবরাহ, শ্রমিক, স্ক্যাফোল্ডিং, পানি, বিদ্যুৎ, স্টোরেজ এবং সাইটে নিরাপদ প্রবেশের ব্যবস্থা দায়িত্ব বণ্টন অংশ অনুযায়ী পরিচালিত হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_5',
    headingEn: '5. Commencement, Duration & Timely Completion',
    headingBn: '৫. কাজ শুরু, সময়সীমা ও বিলম্ব সংক্রান্ত শর্ত',
    bodyEn:
      'Work shall commence on the agreed start date and aim for timely completion within the agreed duration, subject to timely material availability, site readiness, access, weather, and payment milestones.',
    bodyBn:
      'নির্ধারিত তারিখে কাজ শুরু করে নির্ধারিত সময়সীমার মধ্যে সম্পন্ন করার লক্ষ্য থাকবে; তবে উপকরণ সরবরাহ, সাইট প্রস্তুতি, আবহাওয়া বা পেমেন্টে বিলম্ব হলে সময়সীমা তদনুযায়ী সমন্বয় করা হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_6',
    headingEn: '6. Inspection, Warranty & Exclusions',
    headingBn: '৬. পরিদর্শন, ওয়ারেন্টি ও ব্যতিক্রমসমূহ',
    bodyEn:
      'Upon completion, both parties shall inspect the completed work. Any agreed warranty and exclusions apply solely as recorded in the Warranty & Conditions section.',
    bodyBn:
      'কাজ শেষে উভয় পক্ষ যৌথভাবে পরিদর্শন করবে। প্রযোজ্য ওয়ারেন্টি ও ব্যতিক্রমসমূহ কেবল ওয়ারেন্টি ও শর্তাবলি অংশে লিখিত শর্ত অনুযায়ী কার্যকর হবে।',
    enabled: true,
    isDraftUnverified: true,
  },
  {
    id: 'cl_7',
    headingEn: '7. Governing Law & General Provisions',
    headingBn: '৭. সাধারণ শর্তাবলি',
    bodyEn:
      'Any amendment to this Agreement must be in writing and signed by both parties. Please ensure all clauses are reviewed by legal counsel prior to formal execution.',
    bodyBn:
      'এই চুক্তির যেকোনো পরিবর্তন উভয় পক্ষের লিখিত সম্মতিতে হতে হবে। চূড়ান্ত স্বাক্ষরের পূর্বে সকল ধারা যাচাই ও প্রয়োজনে আইনজীবীর পরামর্শ গ্রহণ করুন।',
    enabled: true,
    isDraftUnverified: true,
  },
];
