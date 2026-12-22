import type {
  AgreementClause,
  AgreementData,
  AgreementPageSetup,
  BoqRow,
  DocumentCustomizationSettings,
  DocumentLanguage,
  QuotationAnswers,
  QuotationExtraConfig,
  QuotationLengthMode,
} from '../types';

export interface DocPageBlock {
  pageTitle?: string;
  pageBreakBefore?: boolean;
  sections: DocSection[];
}

export interface CoverLetterPayload {
  quotationNoLine: string;
  toLines: string[];
  subjectLine: string;
  salutation: string;
  introParagraph: string;
  summaryIntro: string;
  summaryBullets: string[];
  closingParagraph: string;
  signOffGreeting: string;
  signerName: string;
  signerTitle: string;
  signerContact: string;
  companyIdentityLine: string;
}

export interface DocSection {
  id: string;
  title: string;
  hideTitle?: boolean;
  isCoverLetter?: boolean;
  coverLetter?: CoverLetterPayload;
  paragraphs?: string[];
  bullets?: string[];
  kvRows?: Array<{label: string; value: string}>;
  table?: {
    headers: string[];
    rows: string[][];
    colWidthsPct?: number[];
    rightAlignCols?: number[];
  };
  isSignatureBlock?: boolean;
  isDraftNotice?: boolean;
}

export interface BuiltQuotationDoc {
  refNumber: string;
  quotationNo: string;
  displayDate: string;
  language: DocumentLanguage;
  lengthMode: QuotationLengthMode;
  pages: DocPageBlock[];
  warnings: string[];
  signatoryName: string;
  signatoryTitle: string;
  signatoryContact: string;
  companyName: string;
  tagline: string;
}

export interface BuiltAgreementDoc {
  refNumber: string;
  displayDate: string;
  language: DocumentLanguage;
  pageSetup: AgreementPageSetup;
  stampTopMarginMm: number;
  title: string;
  subtitle: string;
  pages: DocPageBlock[];
  warnings: string[];
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

export function strVal(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val.join(', ');
  return typeof val === 'string' ? val.trim() : '';
}

export function arrVal(val: string | string[] | undefined): string[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    return val.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Extracts English or Bangla half from "English/বাংলা" option labels.
 */
export function localizeOption(opt: string, lang: DocumentLanguage): string {
  let bnBoundary = -1;
  for (let i = 0; i < opt.length; i++) {
    if (opt[i] === '/') {
      const before = opt.slice(0, i);
      const after = opt.slice(i + 1);
      if (!/[\u0980-\u09FF]/.test(before) && /[\u0980-\u09FF]/.test(after)) {
        if (/^[\u0980-\u09FF]/.test(after.trimStart())) {
          bnBoundary = i;
          break;
        }
        bnBoundary = i;
      }
    }
  }
  const idx = bnBoundary >= 0 ? bnBoundary : opt.lastIndexOf('/');
  if (idx < 0) return opt;
  const en = opt.slice(0, idx).trim();
  const bn = opt.slice(idx + 1).trim();
  if (lang === 'English') return en;
  if (lang === 'Bangla') return bn || en;
  return `${en} / ${bn}`;
}

export function localizeList(vals: string[], lang: DocumentLanguage): string {
  return vals.map((v) => localizeOption(v, lang)).join(', ');
}

function hasWork(works: string[], keyword: string): boolean {
  return works.some((w) => w.toLowerCase().includes(keyword.toLowerCase()));
}

function pickText(lang: DocumentLanguage, en: string, bn: string): string {
  if (lang === 'English') return en;
  if (lang === 'Bangla') return bn;
  return `${en} / ${bn}`;
}

function pickBlock(lang: DocumentLanguage, en: string, bn: string): string {
  if (lang === 'English') return en;
  if (lang === 'Bangla') return bn;
  return `${en}\n${bn}`;
}

function toBengaliDigitsStr(val: string | number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(val)
    .split('')
    .map((c) => (c >= '0' && c <= '9' ? digits[Number(c)] : c))
    .join('');
}

function formatSectionTitle(seq: number, lang: DocumentLanguage, enTitle: string, bnTitle: string): string {
  if (lang === 'Bangla') {
    return `${toBengaliDigitsStr(seq)}. ${bnTitle}`;
  }
  if (lang === 'Both') {
    return `${seq}. ${enTitle} / ${bnTitle}`;
  }
  return `${seq}. ${enTitle}`;
}

/**
 * Validates missing financial or required fields without EVER computing or inventing values.
 */
export function getQuotationWarnings(
  answers: QuotationAnswers,
  boqRows: BoqRow[],
): string[] {
  const warnings: string[] = [];
  if (!strVal(answers.client)) {
    warnings.push('Client name is blank.');
  }
  if (!strVal(answers.address)) {
    warnings.push('Project address is blank.');
  }
  if (arrVal(answers.works).length === 0) {
    warnings.push('No scope of work selected.');
  }
  const grand = strVal(answers.grand);
  const showMode = strVal(answers.show);
  const hasBoqAmounts = boqRows.some((r) => r.amount.trim() !== '' || r.rate.trim() !== '');
  if (!grand && !hasBoqAmounts && !strVal(answers.rates) && !strVal(answers.boq)) {
    warnings.push('No rates, BOQ amounts, or Grand Total entered (no automatic calculation will be performed).');
  } else if (!grand && (showMode.includes('grand total') || showMode.includes('Package'))) {
    warnings.push('Grand Total is blank (no automatic calculation will be performed).');
  }
  return warnings;
}

function formatBoqDescriptionCell(r: BoqRow, lang: DocumentLanguage): string {
  const parts: string[] = [];
  if (r.description.trim()) parts.push(r.description.trim());
  if (r.location && r.location.trim()) {
    parts.push(`${pickText(lang, 'Location', 'স্থান')}: ${r.location.trim()}`);
  }
  if (r.specification.trim()) {
    parts.push(`${pickText(lang, 'Spec', 'স্পেসিফিকেশন')}: ${r.specification.trim()}`);
  }
  if (r.notes && r.notes.trim()) {
    parts.push(`${pickText(lang, 'Note', 'নোট')}: ${r.notes.trim()}`);
  }
  return parts.join('\n') || '—';
}

export function buildQuotationDocument(params: {
  refNumber: string;
  quotationNo: string;
  quoteDate: string;
  language: DocumentLanguage;
  lengthMode: QuotationLengthMode;
  answers: QuotationAnswers;
  boqRows: BoqRow[];
  extraConfig: QuotationExtraConfig;
  settings: DocumentCustomizationSettings;
}): BuiltQuotationDoc {
  const {refNumber, quotationNo, quoteDate, language, lengthMode, answers, boqRows, extraConfig, settings} = params;
  const isEn = language === 'English';
  const isBn = language === 'Bangla';
  const isBoth = language === 'Both';
  const displayDate = formatDisplayDate(quoteDate);
  const works = arrVal(answers.works);
  const structVal = strVal(answers.struct);
  const isSeparateParts = structVal.toLowerCase().includes('separate') && works.length > 1;
  const hiddenSet = new Set(settings.hiddenQuotationSections || []);

  // Strict conditional work flags (Waterproofing + PU will NEVER trigger Painting!)
  const hasPaintingWork =
    hasWork(works, 'Interior painting') ||
    hasWork(works, 'Exterior painting') ||
    hasWork(works, 'Enamel');
  const hasWaterproofingWork = hasWork(works, 'Waterproofing');
  const hasPuWork = works.some((w) => /\bpu\b|pu coating/i.test(w));
  const hasTileWork = hasWork(works, 'Tile');
  const hasEpoxyWork = hasWork(works, 'Epoxy');
  const hasSaltWork = hasWork(works, 'Salt');
  const hasGypsumWork = hasWork(works, 'Gypsum');
  const hasPvcWork = hasWork(works, 'PVC');
  const hasOtherWork =
    works.some((w) => w.toLowerCase().startsWith('other')) ||
    hasWork(works, 'Roof') ||
    hasWork(works, 'Repair') ||
    hasWork(works, 'Ceiling');
  const v2 = extraConfig.v2Checklist;

  // Determine template preset (auto-detect or explicit)
  const pf = extraConfig.perFlatDetails;
  const hasPerFlatInfo = Boolean(
    pf && (pf.totalFlats.trim() || pf.flatSizeSqft.trim() || pf.floorSummary.trim() || pf.floorWisePaymentNote.trim()),
  );
  const preset =
    extraConfig.templatePreset && extraConfig.templatePreset !== 'auto'
      ? extraConfig.templatePreset
      : isSeparateParts
        ? 'detailed_multi'
        : hasPerFlatInfo
          ? 'per_flat'
          : hasWaterproofingWork && !hasPaintingWork && !hasTileWork && !hasPuWork
            ? 'waterproofing_short'
            : isBn && lengthMode === 'Short'
              ? 'bangla_short'
              : 'detailed_multi';

  const clientName = strVal(answers.client);
  const clientPhone = strVal(answers.phone);
  const projectName = strVal(answers.project);
  const projectAddress = strVal(answers.address);
  const worksText = localizeList(works, language);
  const signer = strVal(answers.signer) || settings.signatoryName || 'Rinku Barua';

  const pages: DocPageBlock[] = [];

  // ============================================================================
  // PAGE 1: DEDICATED FORMAL COVER LETTER ONLY (Non-negotiable Part B)
  // Never contains Project Info tables, Technical Specs, BOQ, or Financial values!
  // ============================================================================
  const toLines: string[] = [];
  if (clientName) toLines.push(clientName);
  if (extraConfig.attentionPerson.trim()) {
    toLines.push(`${pickText(language, 'Attention', 'দৃষ্টি আকর্ষণ')}: ${extraConfig.attentionPerson.trim()}`);
  }
  if (projectName) toLines.push(projectName);
  if (projectAddress) toLines.push(projectAddress);
  if (clientPhone) toLines.push(`${pickText(language, 'Contact', 'যোগাযোগ')}: ${clientPhone}`);
  if (toLines.length === 0) {
    toLines.push(pickText(language, 'The Owner / Authorized Representative', 'ভবন মালিক / অনুমোদিত প্রতিনিধি'));
  }

  const subjectWorkLabel = worksText || pickText(language, 'Proposed Painting / Waterproofing / Finishing Works', 'প্রস্তাবিত কাজ');
  const subjectPlace = projectName
    ? ` ${isBn ? '—' : 'at'} ${projectName}${projectAddress ? `, ${projectAddress}` : ''}`
    : projectAddress
      ? ` ${isBn ? '—' : 'at'} ${projectAddress}`
      : '';

  const subjectLine = isBn
    ? `বিষয়: ${subjectWorkLabel} সংক্রান্ত কোটেশন প্রস্তাব${subjectPlace}।`
    : isBoth
      ? `Subject: Quotation for ${subjectWorkLabel}${subjectPlace} / বিষয়: ${subjectWorkLabel} সংক্রান্ত কোটেশন`
      : `Subject: Quotation for ${subjectWorkLabel}${subjectPlace}.`;

  let introEn = `Thank you for inviting ${settings.companyName} to submit a quotation for the proposed works${projectName ? ` at ${projectName}` : ''}. Based strictly on the project requirements provided to us, we are pleased to submit this organized proposal for timely completion and reliable workmanship.`;
  let introBn = `${settings.companyName}-কে আপনার প্রজেক্টের কাজের কোটেশন দাখিলের সুযোগ দেওয়ার জন্য আন্তরিক ধন্যবাদ। আপনার প্রদত্ত তথ্যের ভিত্তিতে নির্ধারিত সময়ে (timely completion) ও মানসম্মত কাজের লক্ষ্যে আমরা আমাদের আনুষ্ঠানিক প্রস্তাবনা নিচে উপস্থাপন করছি।`;

  if (preset === 'per_flat') {
    introEn = `Thank you for giving ${settings.companyName} the opportunity to submit this per-flat quotation${projectName ? ` for ${projectName}` : ''}. In accordance with the project details provided, we are pleased to present our structured per-flat work proposal designed for consistent quality and timely completion.`;
    introBn = `${settings.companyName}-কে প্রতি ফ্ল্যাট ভিত্তিক কাজের কোটেশন দাখিলের সুযোগ দেওয়ার জন্য ধন্যবাদ। আপনার প্রদত্ত তথ্য অনুযায়ী নির্ধারিত সময়ে মানসম্মত কাজের জন্য আমাদের সুশৃঙ্খল ফ্ল্যাট-ভিত্তিক প্রস্তাবনা সংযুক্ত করা হলো।`;
  } else if (preset === 'waterproofing_short') {
    introEn = `Thank you for giving ${settings.companyName} the opportunity to submit a specialized waterproofing quotation${projectName ? ` for ${projectName}` : ''}. Following the supplied inspection requirements, we are pleased to present a concise technical and commercial proposal focused on durable moisture protection and timely completion.`;
    introBn = `${settings.companyName}-কে ওয়াটারপ্রুফিং কাজের কোটেশন দাখিলের সুযোগ দেওয়ার জন্য ধন্যবাদ। আপনার প্রদত্ত চাহিদা ও সাইটের তথ্যের ভিত্তিতে টেকসই সমাধান ও নির্ধারিত সময়ে কাজ সম্পন্নের লক্ষ্যে আমাদের সংক্ষিপ্ত ও স্পষ্ট প্রস্তাবনা নিচে সংযুক্ত করা হলো।`;
  } else if (isSeparateParts) {
    introEn = `Thank you for giving ${settings.companyName} the opportunity to submit this quotation${projectName ? ` for ${projectName}` : ''}. For clarity and convenient evaluation, each selected work category has been organized into a separate quotation part alongside consolidated terms and responsibilities.`;
    introBn = `${settings.companyName}-কে আপনার প্রজেক্টের কোটেশন দাখিলের সুযোগ দেওয়ার জন্য ধন্যবাদ। সহজ পর্যালোচনার সুবিধার্থে প্রতিটি নির্বাচিত কাজের ধরনকে আলাদা আলাদা অংশে এবং সাধারণ শর্তাবলি সুবিন্যস্তভাবে সংযুক্ত করা হয়েছে।`;
  }

  // Brief non-pricing summary bullets of what is actually enclosed
  const summaryBullets: string[] = [];
  if (works.length > 0) {
    summaryBullets.push(
      pickText(
        language,
        `Scope of Proposed Works: ${localizeList(works, 'English')}`,
        `প্রস্তাবিত কাজের পরিধি: ${localizeList(works, 'Bangla')}`,
      ),
    );
  }
  if (hasPaintingWork || hasWaterproofingWork || hasPuWork || hasTileWork || hasEpoxyWork) {
    summaryBullets.push(
      pickText(
        language,
        'Work-specific technical specifications, material brands, and application methodology (no unrelated services included).',
        'নির্বাচিত কাজের নির্দিষ্ট টেকনিক্যাল স্পেসিফিকেশন, পণ্যের বিবরণ ও প্রয়োগ পদ্ধতি।',
      ),
    );
  }
  summaryBullets.push(
    pickText(
      language,
      'Measurement, BOQ & Price Schedule (placed on the following pages for transparent review).',
      'পরিমাপ, BOQ ও মূল্য তালিকা (পরবর্তী পৃষ্ঠাসমূহে সংযুক্ত)।',
    ),
  );
  summaryBullets.push(
    pickText(
      language,
      'Material, labour & site responsibilities, work schedule, and commercial terms & conditions.',
      'ম্যাটেরিয়াল, শ্রমিক ও সাইটের দায়িত্ব বণ্টন, সময়সূচি এবং বাণিজ্যিক শর্তাবলি।',
    ),
  );

  const closingEn =
    'Kindly review the attached scope of work, specifications, schedule, and commercial terms. Should you require any clarification or site coordination prior to approval, please feel free to contact us directly.';
  const closingBn =
    'সংযুক্ত কাজের পরিধি, স্পেসিফিকেশন, সময়সূচি ও বাণিজ্যিক শর্তাবলি পর্যালোচনা করার জন্য অনুরোধ রইল। অনুমোদনের পূর্বে কোনো তথ্য বা সাইট সমন্বয়ের প্রয়োজন হলে অনুগ্রহ করে আমাদের সাথে যোগাযোগ করবেন।';

  const coverPayload: CoverLetterPayload = {
    quotationNoLine: isBn
      ? `কোটেশন নং: ${quotationNo}   |   তারিখ: ${displayDate || '—'}`
      : isBoth
        ? `Quotation No.: ${quotationNo}   |   Date / তারিখ: ${displayDate || '—'}`
        : `Quotation No.: ${quotationNo}   |   Date: ${displayDate || '—'}`,
    toLines,
    subjectLine,
    salutation: pickText(language, 'Dear Sir,', 'জনাব,'),
    introParagraph: pickBlock(language, introEn, introBn),
    summaryIntro: pickText(
      language,
      'This quotation package includes the following:',
      'এই কোটেশন প্রস্তাবনায় যা অন্তর্ভুক্ত রয়েছে:',
    ),
    summaryBullets,
    closingParagraph: pickBlock(language, closingEn, closingBn),
    signOffGreeting: pickText(language, 'Yours faithfully,', 'আপনার বিশ্বস্ত,'),
    signerName: signer,
    signerTitle: settings.signatoryTitle,
    signerContact: `${pickText(language, 'Contact', 'যোগাযোগ')}: ${settings.mobileBody}`,
    companyIdentityLine: `${settings.companyName} — ${isBn ? settings.taglineBn : settings.taglineEn}`,
  };

  const coverParasFallback = [
    coverPayload.quotationNoLine,
    `${pickText(language, 'To', 'বরাবর')}:\n${coverPayload.toLines.join('\n')}`,
    coverPayload.subjectLine,
    coverPayload.salutation,
    coverPayload.introParagraph,
    coverPayload.summaryIntro,
    ...coverPayload.summaryBullets.map((b) => `• ${b}`),
    coverPayload.closingParagraph,
    `${coverPayload.signOffGreeting}\n${coverPayload.signerName}\n${coverPayload.signerTitle}\n${coverPayload.signerContact}\n${coverPayload.companyIdentityLine}`,
  ];

  // Page 1 MUST ALWAYS be Cover Letter ONLY
  pages.push({
    pageTitle: pickText(language, 'Cover Letter', 'কভার লেটার'),
    sections: [
      {
        id: 'cover_letter',
        title: pickText(language, 'Cover Letter', 'কভার লেটার'),
        hideTitle: true,
        isCoverLetter: true,
        coverLetter: coverPayload,
        paragraphs: coverParasFallback,
      },
    ],
  });

  // ============================================================================
  // PAGE 2 ONWARD: MAIN QUOTATION (Strict Sequential Numbering & Canonical Mapping)
  // ============================================================================
  let sectionCounter = 0;
  const nextTitle = (en: string, bn: string) => {
    sectionCounter += 1;
    return formatSectionTitle(sectionCounter, language, en, bn);
  };

  // Helper: 1. Project Overview & Client Information
  const buildOverviewSection = (): DocSection | null => {
    if (hiddenSet.has('client_project')) return null;
    const kvRows: Array<{label: string; value: string}> = [];
    if (quotationNo) kvRows.push({label: pickText(language, 'Quotation No.', 'কোটেশন নং'), value: quotationNo});
    if (clientName) kvRows.push({label: pickText(language, 'Client Name & Designation', 'ক্লায়েন্টের নাম ও পদবি'), value: clientName});
    if (extraConfig.attentionPerson.trim()) kvRows.push({label: pickText(language, 'Attention', 'দৃষ্টি আকর্ষণ'), value: extraConfig.attentionPerson.trim()});
    if (clientPhone) kvRows.push({label: pickText(language, 'Contact Number', 'যোগাযোগ নম্বর'), value: clientPhone});
    if (projectName) kvRows.push({label: pickText(language, 'Project Name', 'প্রজেক্টের নাম'), value: projectName});
    if (projectAddress) kvRows.push({label: pickText(language, 'Project Address', 'প্রজেক্টের ঠিকানা'), value: projectAddress});
    if (strVal(answers.btype)) kvRows.push({label: pickText(language, 'Property Type', 'প্রপার্টির ধরন'), value: localizeOption(strVal(answers.btype), language)});
    if (strVal(answers.floors)) kvRows.push({label: pickText(language, 'Number of Floors', 'তলার সংখ্যা'), value: strVal(answers.floors)});
    if (strVal(answers.area)) kvRows.push({label: pickText(language, 'Approximate Area', 'আনুমানিক এলাকা'), value: strVal(answers.area)});
    if (pf?.totalFlats?.trim()) kvRows.push({label: pickText(language, 'Number of Flats', 'মোট ফ্ল্যাট সংখ্যা'), value: pf.totalFlats.trim()});
    if (pf?.flatSizeSqft?.trim()) kvRows.push({label: pickText(language, 'Approx. Area per Flat', 'প্রতি ফ্ল্যাটের আনুমানিক আয়তন'), value: pf.flatSizeSqft.trim()});
    if (pf?.floorSummary?.trim()) kvRows.push({label: pickText(language, 'Floor Configuration', 'ফ্লোর বিন্যাস'), value: pf.floorSummary.trim()});
    if (strVal(answers.site_status)) kvRows.push({label: pickText(language, 'Site Status', 'সাইটের অবস্থা'), value: localizeOption(strVal(answers.site_status), language)});
    if (v2?.buildingCondition?.trim()) kvRows.push({label: pickText(language, 'Building Condition', 'ভবনের অবস্থা'), value: v2.buildingCondition.trim()});
    if (v2?.buildingAgeType?.trim()) {
      kvRows.push({
        label: pickText(language, 'Building Age', 'ভবনের বয়স'),
        value: `${v2.buildingAgeType.trim()}${v2.buildingAgeYears?.trim() ? ` (${v2.buildingAgeYears.trim()} yrs)` : ''}`,
      });
    }
    if (v2?.flatCount?.trim()) kvRows.push({label: pickText(language, 'Flat / Unit Count', 'ফ্ল্যাট সংখ্যা'), value: v2.flatCount.trim()});
    if (v2?.packageMode?.trim()) kvRows.push({label: pickText(language, 'Package Structure', 'প্যাকেজ কাঠামো'), value: v2.packageMode.trim()});
    if (kvRows.length === 0) return null;
    return {
      id: 'client_project',
      title: nextTitle('Project Overview & Client Information', 'প্রকল্প পরিচিতি ও ক্লায়েন্টের তথ্য'),
      kvRows,
    };
  };

  // Helper: 2. Site Inspection & Existing Condition
  const buildSiteConditionSection = (): DocSection | null => {
    if (hiddenSet.has('project_overview')) return null;
    const kv: Array<{label: string; value: string}> = [];
    if (strVal(answers.site_visit)) {
      const vd = formatDisplayDate(strVal(answers.visit_date));
      kv.push({
        label: pickText(language, 'Site Inspection Status', 'সাইট পরিদর্শনের অবস্থা'),
        value: `${localizeOption(strVal(answers.site_visit), language)}${vd ? ` (${vd})` : ''}`,
      });
    } else if (strVal(answers.visit_date)) {
      kv.push({
        label: pickText(language, 'Inspection Date', 'পরিদর্শনের তারিখ'),
        value: formatDisplayDate(strVal(answers.visit_date)),
      });
    }
    if (arrVal(answers.surfaces).length > 0) kv.push({label: pickText(language, 'Affected / Target Surfaces', 'যে সারফেসে কাজ হবে'), value: localizeList(arrVal(answers.surfaces), language)});
    if (arrVal(answers.condition).length > 0) kv.push({label: pickText(language, 'Observed Condition', 'সারফেসের বর্তমান অবস্থা'), value: localizeList(arrVal(answers.condition), language)});
    if (strVal(answers.existing)) kv.push({label: pickText(language, 'Existing Paint / Coating', 'আগের রং / কোটিং'), value: strVal(answers.existing)});
    if (strVal(answers.moisture)) kv.push({label: pickText(language, 'Moisture Meter Readings', 'ময়েশ্চার মিটার রিডিং'), value: strVal(answers.moisture)});
    if (strVal(answers.photos)) kv.push({label: pickText(language, 'Site Photo References', 'সাইটের ছবির রেফারেন্স'), value: strVal(answers.photos)});
    if (extraConfig.qcDetails?.checks && extraConfig.qcDetails.checks.length > 0) {
      kv.push({
        label: pickText(language, 'Quality Control & Inspection Checks', 'মান নিয়ন্ত্রণ ও পরিদর্শন যাচাই'),
        value: extraConfig.qcDetails.checks.join(', '),
      });
    }
    if (extraConfig.qcDetails?.inspectionRemarks?.trim() || v2?.inspectionRemarks?.trim()) {
      kv.push({
        label: pickText(language, 'Inspection Remarks', 'পরিদর্শন মন্তব্য'),
        value: extraConfig.qcDetails?.inspectionRemarks?.trim() || v2?.inspectionRemarks?.trim() || '',
      });
    }

    const paras: string[] = [];
    if (extraConfig.showMoistureNote && strVal(answers.moisture)) {
      paras.push(
        pickText(
          language,
          'Note: Moisture meter readings are indicative only on accessible surfaces and do not establish hidden moisture sources or replace structural defect rectification.',
          'দ্রষ্টব্য: ময়েশ্চার মিটারের রিডিং কেবল পরিদর্শিত সারফেসের প্রাথমিক ধারণা প্রদান করে; এটি অদৃশ্য লিকেজ বা কাঠামোগত ত্রুটি সমাধানের বিকল্প নয়।',
        ),
      );
    }
    if (kv.length === 0 && paras.length === 0) return null;
    return {
      id: 'project_overview',
      title: nextTitle('Site Inspection & Existing Condition', 'সাইট পরিদর্শন ও বর্তমান অবস্থা'),
      kvRows: kv.length > 0 ? kv : undefined,
      paragraphs: paras.length > 0 ? paras : undefined,
    };
  };

  // Helper: 3. Scope of Work
  const buildScopeSection = (filterWork?: string): DocSection | null => {
    if (hiddenSet.has('scope_of_work')) return null;
    const kv: Array<{label: string; value: string}> = [];
    if (filterWork) {
      kv.push({label: pickText(language, 'Work Category', 'কাজের ধরন'), value: localizeOption(filterWork, language)});
    } else if (worksText) {
      kv.push({label: pickText(language, 'Selected Works', 'নির্বাচিত কাজসমূহ'), value: worksText});
    }
    if (v2?.workFloorsMap && Object.keys(v2.workFloorsMap).length > 0) {
      const floorEntries = Object.entries(v2.workFloorsMap)
        .filter(([, floors]) => Array.isArray(floors) && floors.length > 0)
        .map(([wk, floors]) => `${wk.toUpperCase()}: ${floors.map((f) => localizeOption(f, language)).join(', ')}`);
      if (floorEntries.length > 0) {
        kv.push({label: pickText(language, 'Selected Floors', 'নির্বাচিত ফ্লোর'), value: floorEntries.join(' | ')});
      }
    }
    if (strVal(answers.opts)) kv.push({label: pickText(language, 'Selected Options & Summary', 'বিকল্প ও কোট সারসংক্ষেপ'), value: strVal(answers.opts)});
    if (strVal(answers.included)) kv.push({label: pickText(language, 'Included Work & Boundaries', 'অন্তর্ভুক্ত কাজ ও সীমা'), value: strVal(answers.included)});
    if (v2?.exteriorExcludedItems && v2.exteriorExcludedItems.length > 0) {
      kv.push({label: pickText(language, 'Excluded Surface Items', 'বাদ থাকা অংশ'), value: v2.exteriorExcludedItems.join(', ')});
    }
    if (kv.length === 0) return null;
    return {
      id: filterWork ? `scope_${filterWork}` : 'scope_of_work',
      title: nextTitle('Scope of Work', 'কাজের পরিধি'),
      kvRows: kv,
    };
  };

  // Helper: 4. Treatment Plan / Application Method (Canonical fields: diagnosis, sequence, prep, wp_prep, puDetails.substratePrep, epoxyDetails.surfacePrep, method, wp_test, curing)
  const buildTreatmentSection = (opts: {
    painting?: boolean;
    waterproofing?: boolean;
    pu?: boolean;
    epoxy?: boolean;
    includeGeneral?: boolean;
  }): DocSection | null => {
    if (hiddenSet.has('work_methodology')) return null;
    const kv: Array<{label: string; value: string}> = [];
    if (opts.includeGeneral && strVal(answers.diagnosis)) {
      kv.push({label: pickText(language, 'Diagnosis & Treatment Plan', 'সমস্যা নির্ণয় ও প্রস্তাবিত সমাধান'), value: strVal(answers.diagnosis)});
    }
    if (opts.painting && strVal(answers.prep)) {
      kv.push({label: pickText(language, 'Painting Surface Preparation', 'পেইন্টিং সারফেস প্রস্তুতি'), value: strVal(answers.prep)});
    }
    if (opts.painting && arrVal(answers.method).length > 0) {
      kv.push({label: pickText(language, 'Painting Application Method', 'প্রয়োগ পদ্ধতি'), value: localizeList(arrVal(answers.method), language)});
    }
    if (opts.waterproofing && strVal(answers.wp_prep)) {
      kv.push({label: pickText(language, 'Waterproofing Preparation & Detailing', 'ওয়াটারপ্রুফিং প্রস্তুতি ও ডিটেইলিং'), value: strVal(answers.wp_prep)});
    }
    if (opts.waterproofing && strVal(answers.wp_test)) {
      kv.push({
        label: pickText(language, 'Water / Ponding Test', 'পানি / পন্ডিং টেস্ট'),
        value: `${localizeOption(strVal(answers.wp_test), language)}${strVal(answers.wp_testnote) ? ` — ${strVal(answers.wp_testnote)}` : ''}`,
      });
    } else if (opts.waterproofing && strVal(answers.wp_testnote)) {
      kv.push({label: pickText(language, 'Ponding Test Criteria', 'টেস্টের মানদণ্ড'), value: strVal(answers.wp_testnote)});
    }
    if (opts.pu && extraConfig.puDetails?.substratePrep?.trim()) {
      kv.push({label: pickText(language, 'PU Coating Surface Preparation', 'পিইউ কোটিং সারফেস প্রস্তুতি'), value: extraConfig.puDetails.substratePrep.trim()});
    }
    if (opts.pu && extraConfig.puDetails?.curingDetails?.trim()) {
      kv.push({label: pickText(language, 'PU Application & Curing Details', 'পিইউ প্রয়োগ ও কিউরিং'), value: extraConfig.puDetails.curingDetails.trim()});
    }
    if (opts.epoxy && extraConfig.epoxyDetails?.surfacePrep?.trim()) {
      kv.push({label: pickText(language, 'Epoxy Surface Preparation', 'ইপোক্সি সারফেস প্রস্তুতি'), value: extraConfig.epoxyDetails.surfacePrep.trim()});
    }
    if (opts.epoxy && extraConfig.epoxyDetails?.curingTraffic?.trim()) {
      kv.push({label: pickText(language, 'Epoxy Curing & Traffic Readiness', 'ইপোক্সি কিউরিং ও ব্যবহার শুরু'), value: extraConfig.epoxyDetails.curingTraffic.trim()});
    }
    const paras: string[] = [];
    if (opts.includeGeneral && extraConfig.showWorkflow && strVal(answers.sequence)) {
      paras.push(`${pickText(language, 'Execution Sequence', 'কাজের ধাপ/ক্রম')}: ${strVal(answers.sequence)}`);
    }
    if (kv.length === 0 && paras.length === 0) return null;
    return {
      id: 'treatment_plan',
      title: nextTitle('Treatment Plan & Application Method', 'চিকিৎসা পরিকল্পনা ও প্রয়োগ পদ্ধতি'),
      kvRows: kv.length > 0 ? kv : undefined,
      paragraphs: paras.length > 0 ? paras : undefined,
    };
  };

  // Helper: 5. Technical Specifications (STRICTLY work-conditional, NO brand/coat duplication)
  const buildTechnicalSpecsSections = (flags: {
    painting: boolean;
    waterproofing: boolean;
    pu: boolean;
    epoxy: boolean;
    tile: boolean;
  }): DocSection[] => {
    if (hiddenSet.has('technical_specs')) return [];
    const sections: DocSection[] = [];

    if (flags.painting) {
      const kv: Array<{label: string; value: string}> = [];
      if (strVal(answers.paint_surface)) kv.push({label: pickText(language, 'Surface-wise Details', 'সারফেস অনুযায়ী বিবরণ'), value: strVal(answers.paint_surface)});
      if (v2?.interiorCoatSystem?.trim()) kv.push({label: pickText(language, 'Coat System', 'কোট সিস্টেম'), value: v2.interiorCoatSystem.trim()});
      if (v2?.interiorPriorWork?.trim()) kv.push({label: pickText(language, 'Prior Work by Others', 'পূর্ববর্তী কাজ'), value: v2.interiorPriorWork.trim()});
      if (v2?.interiorFurnitureHandling?.trim()) kv.push({label: pickText(language, 'Furniture Protection', 'ফার্নিচার সুরক্ষা'), value: v2.interiorFurnitureHandling.trim()});
      if (v2?.interiorEnamelItems && v2.interiorEnamelItems.length > 0) kv.push({label: pickText(language, 'Enamel Items Included', 'এনামেল আইটেম'), value: v2.interiorEnamelItems.join(', ')});
      if (v2?.interiorCeilingPaint?.trim()) kv.push({label: pickText(language, 'Ceiling Paint System', 'সিলিং পেইন্ট'), value: v2.interiorCeilingPaint.trim()});
      if (v2?.exteriorEnamelItems && v2.exteriorEnamelItems.length > 0) kv.push({label: pickText(language, 'Exterior Enamel / Grill / Railings', 'বাইরের এনামেল / গ্রিল / রেলিং'), value: v2.exteriorEnamelItems.join(', ')});
      if (arrVal(answers.finish).length > 0) kv.push({label: pickText(language, 'Required Finish', 'কাঙ্ক্ষিত ফিনিশ'), value: localizeList(arrVal(answers.finish), language)});
      if (strVal(answers.colour)) kv.push({label: pickText(language, 'Colour & Approval', 'কালার ও অনুমোদন'), value: strVal(answers.colour)});
      if (v2?.extraTreatments) {
        const activeExtras = Object.entries(v2.extraTreatments)
          .filter(([k, cfg]) => cfg && cfg.mode && cfg.mode !== 'None' && !k.startsWith('wp_'))
          .map(([k, cfg]) => {
            const parts = [k.replace(/^[^_]+_/, '').toUpperCase(), cfg.mode];
            if (cfg.qty) parts.push(`Qty: ${cfg.qty} ${cfg.unit || ''}`.trim());
            if (cfg.rate) parts.push(`Rate: ${cfg.rate}`);
            if (cfg.notes) parts.push(cfg.notes);
            return parts.join(' · ');
          });
        if (activeExtras.length > 0) {
          kv.push({label: pickText(language, 'Additional Painting Treatments', 'অতিরিক্ত সারফেস ট্রিটমেন্ট'), value: activeExtras.join('\n')});
        }
      }
      if (kv.length > 0) {
        sections.push({
          id: 'painting_spec',
          title: nextTitle('Painting Technical Specifications', 'পেইন্টিং টেকনিক্যাল স্পেসিফিকেশন'),
          kvRows: kv,
        });
      }
    }

    if (flags.waterproofing) {
      const kv: Array<{label: string; value: string}> = [];
      if (v2?.wpArrangement?.trim()) kv.push({label: pickText(language, 'Service Arrangement', 'কাজের ধরন'), value: v2.wpArrangement.trim()});
      if (arrVal(answers.wp_location).length > 0) kv.push({label: pickText(language, 'Waterproofing Locations', 'ওয়াটারপ্রুফিংয়ের স্থান'), value: localizeList(arrVal(answers.wp_location), language)});
      if (v2?.wpProducts && v2.wpProducts.length > 0) kv.push({label: pickText(language, 'Selected WP Products', 'নির্বাচিত ওয়াটারপ্রুফিং পণ্য'), value: localizeList(v2.wpProducts, language)});
      if (v2?.wpTreatments && v2.wpTreatments.length > 0) kv.push({label: pickText(language, 'Treatment Steps', 'ট্রিটমেন্ট ধাপ'), value: localizeList(v2.wpTreatments, language)});
      if (v2?.wpLocationMatrix && Object.keys(v2.wpLocationMatrix).length > 0) {
        const matrixLines = Object.entries(v2.wpLocationMatrix)
          .filter(([, locs]) => Array.isArray(locs) && locs.length > 0)
          .map(([prod, locs]) => `${localizeOption(prod, language)}: ${locs.join(', ')}`);
        if (matrixLines.length > 0) {
          kv.push({label: pickText(language, 'Product-to-Location Schedule', 'পণ্য ও স্থান নির্ধারণ'), value: matrixLines.join('\n')});
        }
      }
      if (strVal(answers.wp_problem)) kv.push({label: pickText(language, 'Leakage / Dampness Details', 'সমস্যার বিবরণ'), value: strVal(answers.wp_problem)});
      if (strVal(answers.wp_area)) kv.push({label: pickText(language, 'Treatment Area & Quantity', 'ট্রিটমেন্টের এলাকা ও পরিমাণ'), value: strVal(answers.wp_area)});
      if (v2?.wpProtectiveScreed?.trim()) kv.push({label: pickText(language, 'Protective Screed / Plinth', 'প্রোটেক্টিভ স্ক্রিড'), value: v2.wpProtectiveScreed.trim()});
      if (v2?.wpOldTileRemoval?.trim()) kv.push({label: pickText(language, 'Old Tile Removal & New Tile', 'পুরাতন টাইলস অপসারণ'), value: `${v2.wpOldTileRemoval}${v2.wpNewTileBy ? ` · New tile: ${v2.wpNewTileBy}` : ''}`});
      if (v2?.wpPipeDrainWork?.trim()) kv.push({label: pickText(language, 'Pipe / Drain Cutting', 'পাইপ ও ড্রেন কাজ'), value: v2.wpPipeDrainWork.trim()});
      if (v2?.extraTreatments) {
        const activeWpExtras = Object.entries(v2.extraTreatments)
          .filter(([k, cfg]) => cfg && cfg.mode && cfg.mode !== 'None' && k.startsWith('wp_'))
          .map(([k, cfg]) => {
            const parts = [k.replace(/^wp_/, '').toUpperCase(), cfg.mode];
            if (cfg.qty) parts.push(`Qty: ${cfg.qty} ${cfg.unit || ''}`.trim());
            if (cfg.rate) parts.push(`Rate: ${cfg.rate}`);
            if (cfg.notes) parts.push(cfg.notes);
            return parts.join(' · ');
          });
        if (activeWpExtras.length > 0) {
          kv.push({label: pickText(language, 'Additional Waterproofing Treatments', 'অতিরিক্ত ওয়াটারপ্রুফিং ট্রিটমেন্ট'), value: activeWpExtras.join('\n')});
        }
      }
      if (kv.length > 0) {
        sections.push({
          id: 'waterproofing_spec',
          title: nextTitle('Waterproofing Technical Specifications', 'ওয়াটারপ্রুফিং টেকনিক্যাল স্পেসিফিকেশন'),
          kvRows: kv,
        });
      }
    }

    if (flags.pu && extraConfig.puDetails) {
      const pu = extraConfig.puDetails;
      const kv: Array<{label: string; value: string}> = [];
      if (pu.locations.trim()) kv.push({label: pickText(language, 'PU Coating Location & Substrate', 'পিইউ কোটিংয়ের স্থান ও সারফেস'), value: pu.locations.trim()});
      if (kv.length > 0) {
        sections.push({
          id: 'pu_spec',
          title: nextTitle('PU Coating Technical Specifications', 'পিইউ কোটিং টেকনিক্যাল স্পেসিফিকেশন'),
          kvRows: kv,
        });
      }
    }

    if (flags.epoxy && extraConfig.epoxyDetails) {
      const ep = extraConfig.epoxyDetails;
      const kv: Array<{label: string; value: string}> = [];
      if (ep.locations.trim()) kv.push({label: pickText(language, 'Epoxy Application Area', 'ইপোক্সি কাজের স্থান'), value: ep.locations.trim()});
      if (ep.substrateCondition.trim()) kv.push({label: pickText(language, 'Existing Substrate Condition', 'ফ্লোর / সাবস্ট্রেটের অবস্থা'), value: ep.substrateCondition.trim()});
      if (ep.skirtingSample.trim()) kv.push({label: pickText(language, 'Skirting & Sample Mock-up', 'স্কার্টিং ও স্যাম্পল অনুমোদন'), value: ep.skirtingSample.trim()});
      if (kv.length > 0) {
        sections.push({
          id: 'epoxy_spec',
          title: nextTitle('Epoxy Work Technical Specifications', 'ইপোক্সি কাজের টেকনিক্যাল স্পেসিফিকেশন'),
          kvRows: kv,
        });
      }
    }

    if (flags.tile && (extraConfig.tileDetails || v2?.tilePlaces?.length || v2?.tileSize || v2?.tileFixingMethod)) {
      const td = extraConfig.tileDetails;
      const kv: Array<{label: string; value: string}> = [];
      if (td?.locations.trim()) kv.push({label: pickText(language, 'Tile Work Locations', 'টাইল কাজের স্থান'), value: td.locations.trim()});
      if (v2?.tilePlaces && v2.tilePlaces.length > 0) kv.push({label: pickText(language, 'Tiled Surfaces', 'টাইলসের স্থান'), value: v2.tilePlaces.join(', ')});
      if (v2?.tileSize?.trim()) kv.push({label: pickText(language, 'Tile Size & Type', 'টাইলসের মাপ ও ধরন'), value: v2.tileSize.trim()});
      if (td?.substratePrep.trim() || v2?.tileRemoveOld?.trim()) kv.push({label: pickText(language, 'Substrate & Old Tile Removal', 'সারফেস ও পুরাতন টাইলস অপসারণ'), value: [td?.substratePrep.trim(), v2?.tileRemoveOld ? `Remove old tiles: ${v2.tileRemoveOld}` : ''].filter(Boolean).join(' · ')});
      if (td?.adhesiveOrMortar.trim() || v2?.tileFixingMethod?.trim() || v2?.tileGroutType?.trim()) {
        kv.push({
          label: pickText(language, 'Mortar / Adhesive & Grout', 'মসলা / অ্যাডহেসিভ ও গ্রাউট'),
          value: [
            td?.adhesiveOrMortar.trim(),
            v2?.tileFixingMethod ? `Fixing: ${v2.tileFixingMethod}` : '',
            v2?.tileGroutType ? `Grout: ${v2.tileGroutType}` : '',
          ].filter(Boolean).join(' · '),
        });
      }
      if (td?.spacersClips.trim() || v2?.tileClipsSpacers?.trim() || v2?.tileClipQty?.trim()) {
        kv.push({
          label: pickText(language, 'Spacers / Clips & Cutting Tools', 'স্পেসার / ক্লিপ ও কাটিং টুলস'),
          value: [
            td?.spacersClips.trim(),
            v2?.tileClipsSpacers?.trim(),
            v2?.tileClipQty ? `Qty: ${v2.tileClipQty}` : '',
            v2?.tileClipsBy ? `Clips by: ${v2.tileClipsBy}` : '',
            v2?.tileCuttingToolsBy ? `Cutting tools by: ${v2.tileCuttingToolsBy}` : '',
          ].filter(Boolean).join(' · '),
        });
      }
      if (v2?.tileSkirting?.trim()) kv.push({label: pickText(language, 'Skirting Work', 'স্কার্টিং কাজ'), value: v2.tileSkirting.trim()});
      if (v2?.tileWastagePct?.trim()) kv.push({label: pickText(language, 'Tile Wastage Allowance', 'টাইলস অপচয় হার'), value: `${v2.tileWastagePct.trim()}%`});
      if (v2?.tileBoughtBy?.trim() || v2?.tileClientDeliversToFloor?.trim()) {
        kv.push({
          label: pickText(language, 'Tile Supply & Delivery', 'টাইলস সরবরাহ ও ডেলিভারি'),
          value: [
            v2?.tileBoughtBy ? `Tiles supplied by: ${v2.tileBoughtBy}` : '',
            v2?.tileClientDeliversToFloor ? `Delivery to floor: ${v2.tileClientDeliversToFloor}` : '',
          ].filter(Boolean).join(' · '),
        });
      }
      if (kv.length > 0) {
        sections.push({
          id: 'tile_spec',
          title: nextTitle('Tile Work Specifications', 'টাইল কাজের স্পেসিফিকেশন'),
          kvRows: kv,
        });
      }
    }

    return sections;
  };

  // Helper: 6. Brand & Material Specifications (ONLY selected work brands — never duplicated elsewhere)
  const buildBrandMaterialSection = (flags: {
    painting: boolean;
    waterproofing: boolean;
    pu: boolean;
    epoxy: boolean;
  }): DocSection | null => {
    if (hiddenSet.has('technical_specs')) return null;
    const kv: Array<{label: string; value: string}> = [];
    if (flags.painting && strVal(answers.paint_brand)) {
      kv.push({label: pickText(language, 'Paint Brand & Products', 'পেইন্ট ব্র্যান্ড ও প্রোডাক্ট'), value: strVal(answers.paint_brand)});
    }
    if (flags.waterproofing && (strVal(answers.wp_system) || v2?.wpBrand?.trim())) {
      kv.push({
        label: pickText(language, 'Waterproofing System & Brand', 'ওয়াটারপ্রুফিং সিস্টেম ও ব্র্যান্ড'),
        value: [strVal(answers.wp_system), v2?.wpBrand?.trim()].filter(Boolean).join(' · '),
      });
    }
    if (flags.pu && extraConfig.puDetails?.systemProduct?.trim()) {
      kv.push({label: pickText(language, 'Specified PU System & Product', 'নির্ধারিত পিইউ সিস্টেম ও পণ্য'), value: extraConfig.puDetails.systemProduct.trim()});
    }
    if (flags.epoxy && extraConfig.epoxyDetails?.epoxySystem?.trim()) {
      kv.push({label: pickText(language, 'Specified Epoxy System & Product', 'নির্ধারিত ইপোক্সি সিস্টেম ও পণ্য'), value: extraConfig.epoxyDetails.epoxySystem.trim()});
    }
    if (kv.length === 0) return null;
    return {
      id: 'brand_materials',
      title: nextTitle('Brand & Material Specifications', 'ব্র্যান্ড ও ম্যাটেরিয়াল স্পেসিফিকেশন'),
      kvRows: kv,
    };
  };

  // Helper: 7. Coat / Layer Schedule
  const buildCoatLayerSection = (flags: {
    painting: boolean;
    waterproofing: boolean;
    pu: boolean;
    epoxy: boolean;
  }): DocSection | null => {
    if (hiddenSet.has('technical_specs')) return null;
    const kv: Array<{label: string; value: string}> = [];
    if (flags.painting) {
      if (strVal(answers.putty)) kv.push({label: pickText(language, 'Putty (Product & Coats)', 'পুটি (ধরন ও কোট সংখ্যা)'), value: strVal(answers.putty)});
      if (strVal(answers.primer)) kv.push({label: pickText(language, 'Primer / Sealer (Product & Coats)', 'প্রাইমার / সিলার (ধরন ও কোট সংখ্যা)'), value: strVal(answers.primer)});
      if (strVal(answers.topcoat)) kv.push({label: pickText(language, 'Finish Paint (Product & Coats)', 'ফিনিশ পেইন্ট (ধরন ও কোট সংখ্যা)'), value: strVal(answers.topcoat)});
      if (strVal(answers.coat_schedule)) kv.push({label: pickText(language, 'Complete Coat Schedule', 'সম্পূর্ণ কোট সংখ্যা'), value: strVal(answers.coat_schedule)});
    }
    if (flags.waterproofing) {
      if (strVal(answers.wp_layers) || v2?.wpCoats?.trim()) {
        kv.push({
          label: pickText(language, 'Waterproofing Layer & Coat Schedule', 'ওয়াটারপ্রুফিং লেয়ার ও কোট সংখ্যা'),
          value: [strVal(answers.wp_layers), v2?.wpCoats?.trim()].filter(Boolean).join(' · '),
        });
      }
      if (strVal(answers.wp_thickness)) kv.push({label: pickText(language, 'Coverage / Thickness / Consumption', 'কভারেজ / পুরুত্ব / ব্যবহার'), value: strVal(answers.wp_thickness)});
    }
    if (flags.pu && extraConfig.puDetails) {
      if (extraConfig.puDetails.layers.trim()) kv.push({label: pickText(language, 'PU Primer & Coating Layers', 'পিইউ প্রাইমার ও কোটিং লেয়ার'), value: extraConfig.puDetails.layers.trim()});
      if (extraConfig.puDetails.thicknessCoverage.trim()) kv.push({label: pickText(language, 'PU Thickness / Coverage', 'পিইউ পুরুত্ব / কভারেজ'), value: extraConfig.puDetails.thicknessCoverage.trim()});
    }
    if (flags.epoxy && extraConfig.epoxyDetails) {
      if (extraConfig.epoxyDetails.primerBodyTopCoats.trim()) kv.push({label: pickText(language, 'Epoxy Primer, Body & Top Coats', 'ইপোক্সি প্রাইমার, বডি ও টপ কোট'), value: extraConfig.epoxyDetails.primerBodyTopCoats.trim()});
      if (extraConfig.epoxyDetails.thicknessFinish.trim()) kv.push({label: pickText(language, 'Epoxy Thickness & Finish', 'ইপোক্সি পুরুত্ব ও ফিনিশ'), value: extraConfig.epoxyDetails.thicknessFinish.trim()});
    }
    if (kv.length === 0) return null;
    return {
      id: 'coat_layer_schedule',
      title: nextTitle('Coat / Layer Schedule', 'কোট ও লেয়ারের সময়সূচি'),
      kvRows: kv,
    };
  };

  // Helper: 8 & 9. Measurement & BOQ + Price Schedule (ZERO auto-calculations!)
  const buildMeasurementAndPriceSections = (filterWork?: string, includeTotals = true): DocSection[] => {
    if (hiddenSet.has('price_schedule')) return [];
    const out: DocSection[] = [];

    const matchingRows = filterWork
      ? boqRows.filter(
          (r) =>
            r.partWork === filterWork ||
            r.partWork.toLowerCase().includes(localizeOption(filterWork, 'English').toLowerCase()),
        )
      : boqRows;
    const rowsToShow = matchingRows.length > 0 ? matchingRows : !filterWork ? boqRows : [];

    // 8. Measurement & BOQ meta (only when provided)
    const measKv: Array<{label: string; value: string}> = [];
    if (strVal(answers.measure_status)) measKv.push({label: pickText(language, 'Measurement Basis', 'পরিমাপের ভিত্তি'), value: localizeOption(strVal(answers.measure_status), language)});
    if (strVal(answers.wastage)) measKv.push({label: pickText(language, 'Wastage Allowance', 'অপচয় হিসাব'), value: strVal(answers.wastage)});
    if (rowsToShow.length === 0 && strVal(answers.qty)) {
      measKv.push({label: pickText(language, 'Measured Quantities', 'পরিমাপ'), value: strVal(answers.qty)});
    }
    if (measKv.length > 0) {
      out.push({
        id: filterWork ? `meas_${filterWork}` : 'measurement_boq',
        title: nextTitle('Measurement & BOQ Basis', 'পরিমাপ ও BOQ ভিত্তি'),
        kvRows: measKv,
      });
    }

    // 9. Price Schedule (Canonical structured BOQ rows OR fallback text)
    const paras: string[] = [];
    if (strVal(answers.price_basis)) {
      paras.push(`${pickText(language, 'Pricing Basis', 'মূল্য নির্ধারণের ভিত্তি')}: ${localizeOption(strVal(answers.price_basis), language)}`);
    }
    if (strVal(answers.show)) {
      paras.push(`${pickText(language, 'Presentation Mode', 'প্রদর্শনের ধরন')}: ${localizeOption(strVal(answers.show), language)}`);
    }

    const tableRows = rowsToShow.map((r, i) => [
      isBn ? toBengaliDigitsStr(i + 1) : String(i + 1),
      formatBoqDescriptionCell(r, language),
      r.unit.trim() || '—',
      r.qty.trim() || '—',
      r.rate.trim() || '—',
      r.amount.trim() || '—',
    ]);

    if (tableRows.length === 0) {
      if (strVal(answers.boq)) paras.push(strVal(answers.boq));
      if (strVal(answers.rates)) paras.push(`${pickText(language, 'Quoted Rates', 'নির্ধারিত দর')}: ${strVal(answers.rates)}`);
    }

    const totalsKv: Array<{label: string; value: string}> = [];
    if (includeTotals) {
      if (strVal(answers.subtotal)) totalsKv.push({label: pickText(language, 'Subtotal (BDT)', 'সাবটোটাল (টাকা)'), value: strVal(answers.subtotal)});
      if (strVal(answers.discount)) totalsKv.push({label: pickText(language, 'Discount', 'ডিসকাউন্ট'), value: strVal(answers.discount)});
      if (strVal(answers.vat)) totalsKv.push({label: pickText(language, 'VAT / Tax Treatment', 'ভ্যাট / ট্যাক্স'), value: `${localizeOption(strVal(answers.vat), language)}${strVal(answers.taxnote) ? ` — ${strVal(answers.taxnote)}` : ''}`});
      else if (strVal(answers.taxnote)) totalsKv.push({label: pickText(language, 'VAT / Tax Details', 'ভ্যাট / ট্যাক্স বিবরণ'), value: strVal(answers.taxnote)});
      if (strVal(answers.grand)) totalsKv.push({label: pickText(language, 'Grand Total (BDT)', 'সর্বমোট (টাকা)'), value: strVal(answers.grand)});
      if (strVal(answers.words)) totalsKv.push({label: pickText(language, 'Amount in Words', 'টাকার পরিমাণ কথায়'), value: strVal(answers.words)});
    }

    if (tableRows.length > 0 || paras.length > 0 || totalsKv.length > 0) {
      out.push({
        id: filterWork ? `price_${filterWork}` : 'price_schedule',
        title: nextTitle('Price Schedule', 'মূল্য তালিকা (Price Schedule)'),
        paragraphs: paras.length > 0 ? paras : undefined,
        table:
          tableRows.length > 0
            ? {
                headers: [
                  pickText(language, 'SL', 'ক্রমিক'),
                  pickText(language, 'Work Description & Location', 'কাজের বিবরণ ও স্থান'),
                  pickText(language, 'Unit', 'একক'),
                  pickText(language, 'Qty', 'পরিমাণ'),
                  pickText(language, 'Rate (BDT)', 'দর (টাকা)'),
                  pickText(language, 'Amount (BDT)', 'মোট (টাকা)'),
                ],
                rows: tableRows,
                colWidthsPct: [7, 41, 10, 12, 15, 15],
                rightAlignCols: [3, 4, 5],
              }
            : undefined,
        kvRows: totalsKv.length > 0 ? totalsKv : undefined,
      });
    }

    return out;
  };

  // Assemble Page 2+ Body Pages
  if (isSeparateParts) {
    // Page 2: Overview, Site Condition & Quotation Parts Index (Obokash Tower style)
    const overviewPageSections: DocSection[] = [];
    const ov = buildOverviewSection();
    if (ov) overviewPageSections.push(ov);
    const sc = buildSiteConditionSection();
    if (sc) overviewPageSections.push(sc);
    const globalScope = buildScopeSection();
    if (globalScope) overviewPageSections.push(globalScope);

    const startPartPage = 3;
    overviewPageSections.push({
      id: 'parts_index',
      title: nextTitle('Quotation Parts Index', 'কোটেশন অংশের সূচি'),
      table: {
        headers: [
          pickText(language, 'Part', 'অংশ'),
          pickText(language, 'Work Category', 'কাজের ধরন'),
          pickText(language, 'Page', 'পৃষ্ঠা'),
        ],
        rows: works.map((w, idx) => [
          isBn
            ? `কোটেশন ${toBengaliDigitsStr(String(idx + 1).padStart(2, '0'))}`
            : `Quotation ${String(idx + 1).padStart(2, '0')}`,
          localizeOption(w, language),
          isBn ? toBengaliDigitsStr(startPartPage + idx) : String(startPartPage + idx),
        ]),
        colWidthsPct: [24, 58, 18],
      },
    });
    pages.push({pageBreakBefore: true, sections: overviewPageSections});

    // Pages 3..N: Each selected work type on its own clean Quotation Part page
    works.forEach((w, idx) => {
      const partSections: DocSection[] = [];
      const wLower = w.toLowerCase();
      const isPaintCat = wLower.includes('interior') || wLower.includes('exterior') || wLower.includes('enamel');
      const isWpCat = wLower.includes('waterproofing');
      const isPuCat = /\bpu\b|pu coating/i.test(wLower);
      const isEpoxyCat = wLower.includes('epoxy');
      const isTileCat = wLower.includes('tile');

      const partTitle = isBn
        ? `কোটেশন ${toBengaliDigitsStr(String(idx + 1).padStart(2, '0'))} — ${localizeOption(w, language)}`
        : `QUOTATION ${String(idx + 1).padStart(2, '0')} — ${localizeOption(w, language)}`;

      partSections.push({
        id: `part_${idx + 1}`,
        title: partTitle,
        paragraphs: [
          pickText(
            language,
            `Dedicated technical and commercial schedule for ${localizeOption(w, 'English')}.`,
            `${localizeOption(w, 'Bangla')} কাজের পৃথক বিবরণ ও মূল্য তালিকা।`,
          ),
        ],
      });

      const partTreat = buildTreatmentSection({
        painting: isPaintCat,
        waterproofing: isWpCat,
        pu: isPuCat,
        epoxy: isEpoxyCat,
        includeGeneral: idx === 0,
      });
      if (partTreat) partSections.push(partTreat);

      partSections.push(
        ...buildTechnicalSpecsSections({
          painting: isPaintCat,
          waterproofing: isWpCat,
          pu: isPuCat,
          epoxy: isEpoxyCat,
          tile: isTileCat,
        }),
      );

      const partBrand = buildBrandMaterialSection({
        painting: isPaintCat,
        waterproofing: isWpCat,
        pu: isPuCat,
        epoxy: isEpoxyCat,
      });
      if (partBrand) partSections.push(partBrand);

      const partCoat = buildCoatLayerSection({
        painting: isPaintCat,
        waterproofing: isWpCat,
        pu: isPuCat,
        epoxy: isEpoxyCat,
      });
      if (partCoat) partSections.push(partCoat);

      partSections.push(...buildMeasurementAndPriceSections(w, false));
      if (partSections.length > 0) {
        pages.push({pageBreakBefore: true, sections: partSections});
      }
    });
  } else {
    // Unified Package Quotation (Monir Waterproofing, WP+PU, Painting, Nil Nirjon, Pitu Barua, Bakalia)
    const mainSections: DocSection[] = [];
    const ov = buildOverviewSection();
    if (ov) mainSections.push(ov);
    const sc = buildSiteConditionSection();
    if (sc) mainSections.push(sc);
    const scopeSec = buildScopeSection();
    if (scopeSec) mainSections.push(scopeSec);

    const treatSec = buildTreatmentSection({
      painting: hasPaintingWork,
      waterproofing: hasWaterproofingWork,
      pu: hasPuWork,
      epoxy: hasEpoxyWork,
      includeGeneral: true,
    });
    if (treatSec) mainSections.push(treatSec);

    mainSections.push(
      ...buildTechnicalSpecsSections({
        painting: hasPaintingWork,
        waterproofing: hasWaterproofingWork,
        pu: hasPuWork,
        epoxy: hasEpoxyWork,
        tile: hasTileWork,
      }),
    );

    const brandSec = buildBrandMaterialSection({
      painting: hasPaintingWork,
      waterproofing: hasWaterproofingWork,
      pu: hasPuWork,
      epoxy: hasEpoxyWork,
    });
    if (brandSec) mainSections.push(brandSec);

    const coatSec = buildCoatLayerSection({
      painting: hasPaintingWork,
      waterproofing: hasWaterproofingWork,
      pu: hasPuWork,
      epoxy: hasEpoxyWork,
    });
    if (coatSec) mainSections.push(coatSec);

    if (hasSaltWork && (extraConfig.specializedDetails?.saltTreatment?.trim() || (!hasPaintingWork && strVal(answers.diagnosis)))) {
      mainSections.push({
        id: 'salt_treatment_note',
        title: nextTitle('Salt / Fungus / Algae Treatment', 'সল্ট, ফাঙ্গাস ও অ্যালগি ট্রিটমেন্ট'),
        paragraphs: [extraConfig.specializedDetails?.saltTreatment?.trim() || strVal(answers.diagnosis)],
      });
    }
    if (
      hasGypsumWork &&
      (extraConfig.specializedDetails?.gypsumDetails?.trim() ||
        v2?.gypsumType ||
        v2?.gypsumBoardType ||
        v2?.gypsumFrameType ||
        v2?.gypsumAreaSqft)
    ) {
      const gKv: Array<{label: string; value: string}> = [];
      if (v2?.gypsumType?.trim()) gKv.push({label: pickText(language, 'Gypsum Work Type', 'জিপসাম কাজের ধরন'), value: v2.gypsumType.trim()});
      if (v2?.gypsumBoardType?.trim()) gKv.push({label: pickText(language, 'Board Thickness & Grade', 'বোর্ডের পুরুত্ব ও মান'), value: v2.gypsumBoardType.trim()});
      if (v2?.gypsumFrameType?.trim()) gKv.push({label: pickText(language, 'Framing System', 'ফ্রেমিং সিস্টেম'), value: v2.gypsumFrameType.trim()});
      if (v2?.gypsumCorniceCove?.trim()) gKv.push({label: pickText(language, 'Cornice / LED Cove', 'কর্নিস ও এলইডি কোভ'), value: v2.gypsumCorniceCove.trim()});
      if (v2?.gypsumLightCutouts?.trim()) gKv.push({label: pickText(language, 'Light & Fan Cutouts', 'লাইট ও ফ্যান কাটআউট'), value: v2.gypsumLightCutouts.trim()});
      if (v2?.gypsumDesignStyle?.trim()) gKv.push({label: pickText(language, 'Design Style', 'ডিজাইন স্টাইল'), value: v2.gypsumDesignStyle.trim()});
      if (v2?.gypsumAreaSqft?.trim()) gKv.push({label: pickText(language, 'Gypsum Area (SFT)', 'জিপসাম পরিমাপ (স্কয়ার ফিট)'), value: v2.gypsumAreaSqft.trim()});
      mainSections.push({
        id: 'gypsum_spec',
        title: nextTitle('Gypsum Work Specifications', 'জিপসাম কাজের বিবরণ'),
        kvRows: gKv.length > 0 ? gKv : undefined,
        paragraphs: extraConfig.specializedDetails?.gypsumDetails?.trim()
          ? [extraConfig.specializedDetails.gypsumDetails.trim()]
          : undefined,
      });
    }
    if (hasPvcWork && extraConfig.specializedDetails?.pvcWpcDetails?.trim()) {
      mainSections.push({
        id: 'pvc_wpc_spec',
        title: nextTitle('PVC / WPC Work Specifications', 'পিভিসি / ডব্লিউপিসি কাজের বিবরণ'),
        paragraphs: [extraConfig.specializedDetails.pvcWpcDetails.trim()],
      });
    }
    if (hasOtherWork && (extraConfig.specializedDetails?.otherWorkDetails?.trim() || (v2?.simpleWorkSpecs && Object.keys(v2.simpleWorkSpecs).length > 0))) {
      const otherKv: Array<{label: string; value: string}> = [];
      if (v2?.simpleWorkSpecs) {
        for (const [swKey, sw] of Object.entries(v2.simpleWorkSpecs)) {
          if (!sw) continue;
          const summary = [
            sw.customWorkName,
            sw.area ? `Area: ${sw.area}` : '',
            sw.systemType ? `System/Type: ${sw.systemType}` : '',
            sw.coats ? `Coats: ${sw.coats}` : '',
            sw.brand ? `Brand: ${sw.brand}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          if (summary) {
            otherKv.push({label: swKey.toUpperCase(), value: summary});
          }
        }
      }
      mainSections.push({
        id: 'other_work_spec',
        title: nextTitle('Roof / Repair / Ceiling / Other Specifications', 'ছাদ / মেরামত / সিলিং ও অন্যান্য কাজের বিবরণ'),
        kvRows: otherKv.length > 0 ? otherKv : undefined,
        paragraphs: extraConfig.specializedDetails?.otherWorkDetails?.trim()
          ? [extraConfig.specializedDetails.otherWorkDetails.trim()]
          : undefined,
      });
    }

    mainSections.push(...buildMeasurementAndPriceSections(undefined, true));

    if (mainSections.length > 0) {
      pages.push({pageBreakBefore: true, sections: mainSections});
    }
  }

  // ============================================================================
  // CLOSING SECTIONS: Consolidated Summary (if Separate), Responsibilities,
  // Schedule, Payment, Warranty & Exclusions, Commercial Terms, Why COLOUR CAT,
  // Additional Facilities, Prepared & Submitted By
  // ============================================================================
  const closingSections: DocSection[] = [];

  if (isSeparateParts) {
    const summaryKv: Array<{label: string; value: string}> = [];
    if (strVal(answers.subtotal)) summaryKv.push({label: pickText(language, 'Subtotal (BDT)', 'সাবটোটাল (টাকা)'), value: strVal(answers.subtotal)});
    if (strVal(answers.discount)) summaryKv.push({label: pickText(language, 'Discount', 'ডিসকাউন্ট'), value: strVal(answers.discount)});
    if (strVal(answers.vat)) summaryKv.push({label: pickText(language, 'VAT / Tax Treatment', 'ভ্যাট / ট্যাক্স'), value: `${localizeOption(strVal(answers.vat), language)}${strVal(answers.taxnote) ? ` — ${strVal(answers.taxnote)}` : ''}`});
    if (strVal(answers.grand)) summaryKv.push({label: pickText(language, 'Grand Total (BDT)', 'সর্বমোট (টাকা)'), value: strVal(answers.grand)});
    if (strVal(answers.words)) summaryKv.push({label: pickText(language, 'Amount in Words', 'টাকার পরিমাণ কথায়'), value: strVal(answers.words)});
    if (summaryKv.length > 0) {
      closingSections.push({
        id: 'price_summary_common',
        title: nextTitle('Consolidated Price Summary', 'সামগ্রিক মূল্য সারসংক্ষেপ'),
        kvRows: summaryKv,
      });
    }
  }

  // 10. Treatment-wise Additional Charges (ONLY if supplied)
  if (extraConfig.additionalChargesText?.trim()) {
    closingSections.push({
      id: 'additional_charges',
      title: nextTitle('Treatment-wise Additional Charges', 'ট্রিটমেন্টভিত্তিক অতিরিক্ত চার্জ'),
      paragraphs: [extraConfig.additionalChargesText.trim()],
    });
  }

  // 11. Material, Labour & Site Responsibility
  if (!hiddenSet.has('materials_responsibility')) {
    const matKv: Array<{label: string; value: string}> = [];
    if (strVal(answers.mat)) matKv.push({label: pickText(language, 'Material Supply', 'ম্যাটেরিয়াল সরবরাহ'), value: strVal(answers.mat)});
    if (strVal(answers.labour)) matKv.push({label: pickText(language, 'Labour Responsibility', 'শ্রমিকের দায়িত্ব'), value: localizeOption(strVal(answers.labour), language)});
    if (strVal(answers.labournote)) matKv.push({label: pickText(language, 'Team / Workday Notes', 'টিম ও কাজের বিবরণ'), value: strVal(answers.labournote)});
    if (strVal(answers.scaf)) matKv.push({label: pickText(language, 'Scaffolding / Rope Access', 'স্ক্যাফোল্ডিং / রোপ অ্যাক্সেস'), value: localizeOption(strVal(answers.scaf), language)});
    if (strVal(answers.util)) matKv.push({label: pickText(language, 'Water, Electricity & Storage', 'পানি, বিদ্যুৎ ও স্টোরেজ'), value: localizeOption(strVal(answers.util), language)});
    if (strVal(answers.waste)) matKv.push({label: pickText(language, 'Waste / Debris Removal', 'ময়লা/বর্জ্য অপসারণ'), value: localizeOption(strVal(answers.waste), language)});
    if (strVal(answers.access)) matKv.push({label: pickText(language, 'Access & Site Protection', 'প্রবেশ, সময় ও সুরক্ষা'), value: strVal(answers.access)});
    if (hasTileWork && extraConfig.tileDetails?.liftingResponsibility?.trim()) {
      matKv.push({
        label: pickText(language, 'Tile Material Lifting / Lowering', 'টাইলস ওঠানো-নামানো'),
        value: extraConfig.tileDetails.liftingResponsibility.trim(),
      });
    }
    if (v2?.workResponsibilities && Object.keys(v2.workResponsibilities).length > 0) {
      const respLines = Object.entries(v2.workResponsibilities)
        .filter(([, r]) => r && (r.materialBy || r.labourBy || r.liftingOver4Floors || r.scrapeOldPaint || r.shadeTestPatch || r.leftoverMaterialGoesTo))
        .map(([wk, r]) => {
          const bits = [
            r.materialBy ? `Material: ${r.materialBy}` : '',
            r.labourBy ? `Labour: ${r.labourBy}` : '',
            r.liftingOver4Floors ? `Lifting >4F: ${r.liftingOver4Floors}` : '',
            r.scrapeOldPaint ? `Old Scrape: ${r.scrapeOldPaint}` : '',
            r.shadeTestPatch ? `Test Patch: ${r.shadeTestPatch}` : '',
            r.leftoverMaterialGoesTo ? `Leftover: ${r.leftoverMaterialGoesTo}` : '',
          ].filter(Boolean);
          return `${wk.toUpperCase()}: ${bits.join(' | ')}`;
        });
      if (respLines.length > 0) {
        matKv.push({
          label: pickText(language, 'Work-wise Responsibility Matrix', 'কাজভিত্তিক দায়িত্ব বিভাজন'),
          value: respLines.join('\n'),
        });
      }
    }
    const pkgTermEntries = Object.entries(v2?.packageTerms || {});
    if (pkgTermEntries.length > 0) {
      const siteUtilNotes = pkgTermEntries
        .map(([pkgKey, pt]) => {
          const bits = [
            pt.waterBy ? `Water: ${pt.waterBy}` : '',
            pt.powerBy ? `Power: ${pt.powerBy}` : '',
            pt.stayStoreRoom ? `Room/Store: ${pt.stayStoreRoom}` : '',
            pt.debrisBy ? `Debris: ${pt.debrisBy}` : '',
          ].filter(Boolean);
          return bits.length ? `${pkgKey}: ${bits.join(' | ')}` : '';
        })
        .filter(Boolean);
      if (siteUtilNotes.length > 0) {
        matKv.push({
          label: pickText(language, 'Package Site Facilities', 'প্যাকেজভিত্তিক সাইট সুবিধা'),
          value: siteUtilNotes.join('\n'),
        });
      }
    }
    if (matKv.length > 0) {
      closingSections.push({
        id: 'materials_responsibility',
        title: nextTitle('Material, Labour & Site Responsibility', 'ম্যাটেরিয়াল, শ্রমিক ও সাইটের দায়িত্ব'),
        kvRows: matKv,
      });
    }
  }

  // Also include Standalone Extra Treatments when Painting wasn't selected and no other section rendered them
  if (
    !hasPaintingWork &&
    !hasWaterproofingWork &&
    v2?.extraTreatments &&
    Object.values(v2.extraTreatments).some((cfg) => cfg && cfg.mode && cfg.mode !== 'None')
  ) {
    const extraList = Object.entries(v2.extraTreatments)
      .filter(([, cfg]) => cfg && cfg.mode && cfg.mode !== 'None')
      .map(([k, cfg]) => ({
        label: k.replace(/^[^_]+_/, '').toUpperCase(),
        value: [cfg.mode, cfg.qty ? `Qty: ${cfg.qty} ${cfg.unit || ''}`.trim() : '', cfg.rate ? `Rate: ${cfg.rate}` : '', cfg.notes || ''].filter(Boolean).join(' · '),
      }));
    if (extraList.length > 0) {
      closingSections.push({
        id: 'standalone_extra_treatments',
        title: nextTitle('Additional Treatment Matrix', 'অতিরিক্ত ট্রিটমেন্ট বিবরণ'),
        kvRows: extraList,
      });
    }
  }

  // 12. Tools, Equipment & Safety Responsibility (ONLY if safety or tools entered)
  if (strVal(answers.safety) || extraConfig.toolsEquipmentResponsibility?.trim()) {
    const safetyKv: Array<{label: string; value: string}> = [];
    if (extraConfig.toolsEquipmentResponsibility?.trim()) {
      safetyKv.push({
        label: pickText(language, 'Tools & Equipment', 'যন্ত্রপাতি ও সরঞ্জাম'),
        value: extraConfig.toolsEquipmentResponsibility.trim(),
      });
    }
    if (strVal(answers.safety)) {
      safetyKv.push({
        label: pickText(language, 'Safety, PPE & Harness', 'সেফটি, PPE ও নিরাপত্তা'),
        value: strVal(answers.safety),
      });
    }
    closingSections.push({
      id: 'tools_safety',
      title: nextTitle('Tools, Equipment & Safety Responsibility', 'সরঞ্জাম ও সাইট নিরাপত্তার দায়িত্ব'),
      kvRows: safetyKv,
    });
  }

  // 13. Work Schedule (ONLY if start/duration/working/delay or package schedule entered)
  const pkgScheduleNotes = Object.entries(v2?.packageTerms || {})
    .map(([pkgKey, pt]) => {
      const bits = [
        pt.durationDays ? `Duration: ${pt.durationDays} days` : '',
        pt.workingHours ? `Hours: ${pt.workingHours}` : '',
        pt.delayCauses?.length ? `Exclusions/Delays: ${pt.delayCauses.join(', ')}` : '',
      ].filter(Boolean);
      return bits.length ? `${pkgKey}: ${bits.join(' | ')}` : '';
    })
    .filter(Boolean);
  if (strVal(answers.start) || strVal(answers.dur) || strVal(answers.working) || strVal(answers.delay) || pkgScheduleNotes.length > 0) {
    const schedKv: Array<{label: string; value: string}> = [];
    if (strVal(answers.start)) schedKv.push({label: pickText(language, 'Expected Start Date', 'সম্ভাব্য শুরুর তারিখ'), value: formatDisplayDate(strVal(answers.start))});
    if (strVal(answers.dur)) schedKv.push({label: pickText(language, 'Estimated Duration', 'আনুমানিক সময়সীমা'), value: strVal(answers.dur)});
    if (strVal(answers.working)) schedKv.push({label: pickText(language, 'Working Hours & Phasing', 'কাজের সময় ও ধাপ'), value: strVal(answers.working)});
    if (strVal(answers.delay)) schedKv.push({label: pickText(language, 'Delay & Site-Readiness Conditions', 'বিলম্ব ও সাইট প্রস্তুতি শর্ত'), value: strVal(answers.delay)});
    if (pkgScheduleNotes.length > 0) schedKv.push({label: pickText(language, 'Package-wise Schedule', 'প্যাকেজভিত্তিক সময়সূচি'), value: pkgScheduleNotes.join('\n')});
    closingSections.push({
      id: 'work_schedule',
      title: nextTitle('Work Schedule', 'কাজের সময়সূচি'),
      kvRows: schedKv,
    });
  }

  // 14. Payment Terms (ONLY if pay/paynote/floorWisePaymentNote entered)
  if (strVal(answers.pay) || strVal(answers.paynote) || pf?.floorWisePaymentNote?.trim()) {
    const payKv: Array<{label: string; value: string}> = [];
    if (strVal(answers.pay)) payKv.push({label: pickText(language, 'Payment Method', 'পেমেন্ট পদ্ধতি'), value: localizeOption(strVal(answers.pay), language)});
    if (strVal(answers.paynote)) payKv.push({label: pickText(language, 'Payment Schedule & Milestones', 'পেমেন্ট সূচি ও ধাপ'), value: strVal(answers.paynote)});
    if (pf?.floorWisePaymentNote?.trim()) payKv.push({label: pickText(language, 'Floor-wise Payment Arrangement', 'ফ্লোর-ভিত্তিক পেমেন্ট ব্যবস্থা'), value: pf.floorWisePaymentNote.trim()});
    closingSections.push({
      id: 'payment_terms',
      title: nextTitle('Payment Terms', 'পেমেন্টের শর্তাবলি'),
      kvRows: payKv,
    });
  }

  // 15. Warranty & Exclusions (ONLY if warranty or exclusions entered)
  const pkgWarrantyNotes = Object.entries(v2?.packageTerms || {})
    .map(([pkgKey, pt]) => {
      const bits = [
        pt.warrantyType ? `Warranty: ${pt.warrantyType}` : '',
        pt.warrantyConditions ? pt.warrantyConditions : '',
      ].filter(Boolean);
      return bits.length ? `${pkgKey}: ${bits.join(' — ')}` : '';
    })
    .filter(Boolean);
  const hasWarrantyInput = Boolean(strVal(answers.warr) || strVal(answers.warrnote) || strVal(answers.warr_excl) || pkgWarrantyNotes.length > 0);
  const hasExclInput = Boolean(strVal(answers.excl));
  if ((!hiddenSet.has('warranty') && hasWarrantyInput) || (!hiddenSet.has('exclusions') && hasExclInput)) {
    const warrKv: Array<{label: string; value: string}> = [];
    if (!hiddenSet.has('warranty')) {
      if (strVal(answers.warr)) warrKv.push({label: pickText(language, 'Warranty', 'ওয়ারেন্টি'), value: localizeOption(strVal(answers.warr), language)});
      if (strVal(answers.warrnote)) warrKv.push({label: pickText(language, 'Warranty Period & Coverage', 'মেয়াদ ও আওতা'), value: strVal(answers.warrnote)});
      if (strVal(answers.warr_excl)) warrKv.push({label: pickText(language, 'Warranty Exclusions', 'ওয়ারেন্টির ব্যতিক্রম'), value: strVal(answers.warr_excl)});
      if (pkgWarrantyNotes.length > 0) warrKv.push({label: pickText(language, 'Package-wise Warranty', 'প্যাকেজভিত্তিক ওয়ারেন্টি'), value: pkgWarrantyNotes.join('\n')});
    }
    if (!hiddenSet.has('exclusions') && hasExclInput) {
      warrKv.push({label: pickText(language, 'Excluded Work Items', 'বাদ থাকা কাজসমূহ'), value: strVal(answers.excl)});
    }
    if (warrKv.length > 0) {
      closingSections.push({
        id: 'warranty_exclusions',
        title: nextTitle('Warranty & Exclusions', 'ওয়ারেন্টি ও বাদ থাকা কাজ'),
        kvRows: warrKv,
      });
    }
  }

  // 16. Commercial Terms & Conditions (Concise, no duplication of payment/schedule)
  if (!hiddenSet.has('commercial_terms')) {
    const termsBullets: string[] = [];
    if (strVal(answers.valid)) {
      termsBullets.push(
        pickText(
          language,
          `Quotation Validity: ${strVal(answers.valid)} days from the quotation date.`,
          `কোটেশনের মেয়াদ: কোটেশনের তারিখ থেকে ${toBengaliDigitsStr(strVal(answers.valid))} দিন।`,
        ),
      );
    }
    Object.entries(v2?.packageTerms || {}).forEach(([pkgKey, pt]) => {
      if (pt.validityDays) {
        termsBullets.push(`${pkgKey}: Validity ${pt.validityDays} days.`);
      }
      if (pt.extraWorkPolicy) {
        termsBullets.push(`${pkgKey}: Extra Work Policy — ${pt.extraWorkPolicy}${pt.extraWorkRate ? ` (${pt.extraWorkRate})` : ''}`);
      }
    });
    if (strVal(answers.terms)) termsBullets.push(strVal(answers.terms));
    if (strVal(answers.accept)) {
      termsBullets.push(`${pickText(language, 'Approval / Acceptance', 'অনুমোদন নির্দেশনা')}: ${strVal(answers.accept)}`);
    }
    if (extraConfig.customTermsText.trim()) {
      termsBullets.push(...extraConfig.customTermsText.split('\n').map((s) => s.trim()).filter(Boolean));
    }

    const baseTermsPool = isEn
      ? settings.defaultTermsEn
      : isBn
        ? settings.defaultTermsBn
        : [...settings.defaultTermsEn.slice(0, 3), ...settings.defaultTermsBn.slice(0, 3)];
    const selectedBaseTerms = lengthMode === 'Short' ? baseTermsPool.slice(0, 3) : baseTermsPool;
    termsBullets.push(...selectedBaseTerms);

    if (termsBullets.length > 0) {
      closingSections.push({
        id: 'commercial_terms',
        title: nextTitle('Commercial Terms & Conditions', 'বাণিজ্যিক শর্তাবলি'),
        bullets: termsBullets,
      });
    }
  }

  if (strVal(answers.notes)) {
    closingSections.push({
      id: 'final_notes',
      title: nextTitle('Additional Notes', 'বিশেষ দ্রষ্টব্য'),
      paragraphs: [strVal(answers.notes)],
    });
  }

  // 17. Why COLOUR CAT (Only in Full mode & enabled)
  if (lengthMode === 'Full' && extraConfig.showWhyColourCat && !hiddenSet.has('why_colour_cat')) {
    closingSections.push({
      id: 'why_colour_cat',
      title: nextTitle('Why COLOUR CAT', 'কেন COLOUR CAT?'),
      bullets: isEn
        ? settings.whyColourCatEn
        : isBn
          ? settings.whyColourCatBn
          : [...settings.whyColourCatEn, ...settings.whyColourCatBn],
    });
  }

  // 18. Additional Facilities (Only if selected & non-empty)
  if (extraConfig.showAdditionalFacilities && extraConfig.additionalFacilitiesText?.trim()) {
    closingSections.push({
      id: 'additional_facilities',
      title: nextTitle('Additional Client Facilities', 'অতিরিক্ত সুবিধাসমূহ'),
      paragraphs: [extraConfig.additionalFacilitiesText.trim()],
    });
  }

  // 19. Prepared & Submitted By (Stacked professional block, localized, NO "Accepted By")
  if (!hiddenSet.has('prepared_by')) {
    closingSections.push({
      id: 'prepared_by',
      title: nextTitle('Prepared & Submitted By', 'প্রস্তুত ও দাখিলকারী'),
      paragraphs: [
        `${signer}`,
        `${settings.signatoryTitle}`,
        `${pickText(language, 'Contact', 'যোগাযোগ')}: ${settings.mobileBody}`,
        `${pickText(language, 'Signature', 'স্বাক্ষর')}: ________________________`,
        `${pickText(language, 'Date', 'তারিখ')}: ____________________________`,
        `${settings.companyName} — ${isBn ? settings.taglineBn : settings.taglineEn}`,
      ],
      isSignatureBlock: true,
    });
  }

  // Decide cleanly whether Closing sections need a page break or stay flowing in Short mode
  if (closingSections.length > 0) {
    const breakClosing = lengthMode === 'Full' || isSeparateParts || pages.length >= 2;
    if (breakClosing) {
      pages.push({pageBreakBefore: true, sections: closingSections});
    } else {
      pages[pages.length - 1].sections.push(...closingSections);
    }
  }

  return {
    refNumber,
    quotationNo,
    displayDate,
    language,
    lengthMode,
    pages,
    warnings: getQuotationWarnings(answers, boqRows),
    signatoryName: signer,
    signatoryTitle: settings.signatoryTitle,
    signatoryContact: settings.mobileBody,
    companyName: settings.companyName,
    tagline: isBn ? settings.taglineBn : settings.taglineEn,
  };
}

export function buildAgreementDocument(params: {
  refNumber: string;
  language: DocumentLanguage;
  pageSetup: AgreementPageSetup;
  data: AgreementData;
  clauses: AgreementClause[];
  settings: DocumentCustomizationSettings;
}): BuiltAgreementDoc {
  const {refNumber, language, pageSetup, data, clauses, settings} = params;
  const isEn = language === 'English';
  const isBn = language === 'Bangla';
  const isPainter = data.agreementCategory === 'painter';
  const displayDate = formatDisplayDate(data.agreementDate);
  const warnings: string[] = [];

  if (!data.isDraftReviewedByUser) {
    warnings.push('Agreement clauses are editable draft templates and have not yet been marked as reviewed.');
  }
  if (isPainter) {
    if (!(data.painterName || data.firstPartyName).trim()) {
      warnings.push('Painter / Team Leader name is blank.');
    }
  } else if (!data.firstPartyName.trim()) {
    warnings.push('First Party (Owner/Client) name is blank.');
  }
  if (!data.grandTotal.trim() && !(data.painterRateTerms || '').trim() && data.boqRows.every((r) => !r.amount.trim())) {
    warnings.push('Contract price / rate terms are blank.');
  }

  const title = isPainter
    ? isBn
      ? 'পেইন্টার ও কাজের চুক্তিপত্র (Painter & Workforce Agreement)'
      : isEn
        ? 'PAINTER & WORKFORCE SERVICE AGREEMENT'
        : 'PAINTER & WORKFORCE AGREEMENT / পেইন্টার চুক্তিপত্র'
    : isBn
      ? 'কাজের চুক্তিপত্র (Work Order & Agreement)'
      : isEn
        ? 'WORK ORDER & SERVICE AGREEMENT'
        : 'WORK ORDER & SERVICE AGREEMENT / কাজের চুক্তিপত্র';

  const subtitle = data.projectName
    ? `${data.projectName}${data.projectAddress ? ` — ${data.projectAddress}` : ''}`
    : data.projectAddress || '';

  const painterDisplayName = data.painterName || data.firstPartyName || '____________________';
  const painterPartyValue = [
    painterDisplayName,
    data.painterPhone || data.firstPartyPhone ? `${isBn ? 'ফোন' : 'Phone'}: ${data.painterPhone || data.firstPartyPhone}` : '',
    data.painterNid || data.firstPartyNid ? `${isBn ? 'জাতীয় পরিচয়পত্র নং' : 'NID'}: ${data.painterNid || data.firstPartyNid}` : '',
    data.painterAddress || data.firstPartyAddress ? `${isBn ? 'ঠিকানা' : 'Address'}: ${data.painterAddress || data.firstPartyAddress}` : '',
    data.painterWorkType ? `${isBn ? 'কাজের ধরন' : 'Work Category'}: ${data.painterWorkType}` : '',
    data.painterTeamSize ? `${isBn ? 'টিম সদস্য' : 'Team Size'}: ${data.painterTeamSize}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const contractorPartyValue = [
    data.secondPartyCompany || settings.companyName,
    `${isBn ? 'পক্ষে' : 'Represented by'}: ${data.secondPartyRep || settings.signatoryName}, ${data.secondPartyDesignation || settings.signatoryTitle}`,
    data.secondPartyAddress || settings.officeAddress,
    `Contact: ${settings.mobileBody}`,
  ].join('\n');

  const page1Sections: DocSection[] = [
    {
      id: 'agr_header_notice',
      title,
      paragraphs: [
        isBn
          ? `চুক্তি রেফারেন্স: ${refNumber}   |   তারিখ: ${displayDate || '____________'}   |   স্থান: ${data.placeOfAgreement || '____________'}`
          : `Agreement Ref: ${refNumber}   |   Date: ${displayDate || '____________'}   |   Place: ${data.placeOfAgreement || '____________'}`,
        data.quotationNo
          ? isBn
            ? `রেফারেন্স কোটেশন: ${data.quotationNo} (Ref: ${data.quotationRef || '—'}, তারিখ: ${formatDisplayDate(data.quotationDate) || '—'})`
            : `Referenced Quotation: ${data.quotationNo} (Ref: ${data.quotationRef || '—'}, Date: ${formatDisplayDate(data.quotationDate) || '—'})`
          : '',
      ].filter(Boolean),
    },
    {
      id: 'agr_parties',
      title: pickText(language, 'Parties to the Agreement', 'চুক্তির পক্ষদ্বয়'),
      kvRows: isPainter
        ? [
            {
              label: pickText(language, 'First Party (COLOUR CAT Agency)', 'প্রথম পক্ষ (COLOUR CAT কর্তৃপক্ষ)'),
              value: contractorPartyValue,
            },
            {
              label: pickText(language, 'Second Party (Painter / Head Craftsman)', 'দ্বিতীয় পক্ষ (পেইন্টার / প্রধান মিস্ত্রি)'),
              value: painterPartyValue,
            },
          ]
        : [
            {
              label: pickText(language, 'First Party (Owner / Client)', 'প্রথম পক্ষ (মালিক / ক্লায়েন্ট)'),
              value: [
                data.firstPartyName || '____________________',
                data.firstPartyDesignation ? `${data.firstPartyDesignation}` : '',
                data.firstPartyFatherName ? `${isBn ? 'পিতা' : "Father's Name"}: ${data.firstPartyFatherName}` : '',
                data.firstPartyNid ? `${isBn ? 'জাতীয় পরিচয়পত্র নং' : 'NID'}: ${data.firstPartyNid}` : '',
                data.firstPartyPhone ? `${isBn ? 'ফোন' : 'Phone'}: ${data.firstPartyPhone}` : '',
                data.firstPartyAddress ? `${isBn ? 'ঠিকানা' : 'Address'}: ${data.firstPartyAddress}` : '',
              ]
                .filter(Boolean)
                .join('\n'),
            },
            {
              label: pickText(language, 'Second Party (Contractor)', 'দ্বিতীয় পক্ষ (ঠিকাদার)'),
              value: contractorPartyValue,
            },
          ],
    },
  ];

  // Commercial & Technical summary transferred verbatim from Quotation
  const summaryKv: Array<{label: string; value: string}> = [];
  if (data.scopeSummary) summaryKv.push({label: pickText(language, 'Scope of Work', 'কাজের পরিধি'), value: data.scopeSummary});
  if (data.specificationsSummary) summaryKv.push({label: pickText(language, 'Specifications', 'স্পেসিফিকেশন'), value: data.specificationsSummary});
  if (data.startDate || data.workDuration) {
    summaryKv.push({
      label: pickText(language, 'Schedule & Duration', 'কাজ শুরু ও সময়সীমা'),
      value: `${data.startDate ? `${pickText(language, 'Start Date', 'শুরুর তারিখ')}: ${formatDisplayDate(data.startDate)}  ` : ''}${data.workDuration ? `${pickText(language, 'Duration', 'সময়সীমা')}: ${data.workDuration}` : ''}`.trim(),
    });
  }
  if (data.subtotal) summaryKv.push({label: pickText(language, 'Subtotal (BDT)', 'সাবটোটাল (টাকা)'), value: data.subtotal});
  if (data.discount) summaryKv.push({label: pickText(language, 'Discount', 'ডিসকাউন্ট'), value: data.discount});
  if (data.vatTreatment) summaryKv.push({label: pickText(language, 'VAT / Tax', 'ভ্যাট / ট্যাক্স'), value: `${data.vatTreatment}${data.vatNote ? ` — ${data.vatNote}` : ''}`});
  if (data.grandTotal) summaryKv.push({label: pickText(language, 'Contract Grand Total (BDT)', 'চুক্তিমূল্য / সর্বমোট (টাকা)'), value: data.grandTotal});
  if (data.amountInWords) summaryKv.push({label: pickText(language, 'Amount in Words', 'টাকার পরিমাণ কথায়'), value: data.amountInWords});
  if (data.bookingAdvanceAmount) summaryKv.push({label: pickText(language, 'Advance / Booking Amount', 'অগ্রিম / বুকিং'), value: data.bookingAdvanceAmount});
  if (data.paymentConditions) summaryKv.push({label: pickText(language, 'Payment Conditions', 'পেমেন্টের শর্ত'), value: data.paymentConditions});
  if (data.materialsAndResponsibilities) summaryKv.push({label: pickText(language, 'Materials & Responsibilities', 'উপকরণ ও দায়িত্ব'), value: data.materialsAndResponsibilities});
  if (data.warrantyConditions) summaryKv.push({label: pickText(language, 'Warranty Conditions', 'ওয়ারেন্টি শর্ত'), value: data.warrantyConditions});
  if (data.additionalTerms) summaryKv.push({label: pickText(language, 'Additional Conditions', 'অতিরিক্ত শর্তাবলি'), value: data.additionalTerms});
  if (data.painterRateTerms) {
    summaryKv.push({
      label: pickText(language, 'Painter Labour / Rate Terms', 'পেইন্টারের মজুরি / রেট শর্ত'),
      value: data.painterRateTerms,
    });
  }
  if (data.annexureReferences) summaryKv.push({label: pickText(language, 'Annexures', 'সংযুক্তিসমূহ'), value: data.annexureReferences});

  const page2Sections: DocSection[] = [];
  if (summaryKv.length > 0) {
    page2Sections.push({
      id: 'agr_commercial_summary',
      title: pickText(language, 'Project, Financial & Payment Summary', 'প্রকল্প, মূল্য ও পেমেন্ট সারসংক্ষেপ'),
      kvRows: summaryKv,
    });
  }

  if (data.boqRows.length > 0) {
    page2Sections.push({
      id: 'agr_boq',
      title: pickText(language, 'Agreed BOQ / Rate Schedule', 'অনুমোদিত BOQ / দর তালিকা'),
      table: {
        headers: [
          pickText(language, 'SL', 'ক্রমিক'),
          pickText(language, 'Description', 'বিবরণ'),
          pickText(language, 'Unit', 'একক'),
          pickText(language, 'Qty', 'পরিমাণ'),
          pickText(language, 'Rate', 'দর'),
          pickText(language, 'Amount', 'মোট'),
        ],
        rows: data.boqRows.map((r, i) => [
          String(i + 1),
          r.description + (r.specification ? `\n${r.specification}` : ''),
          r.unit || '—',
          r.qty || '—',
          r.rate || '—',
          r.amount || '—',
        ]),
        colWidthsPct: [7, 41, 10, 12, 15, 15],
        rightAlignCols: [3, 4, 5],
      },
    });
  }

  const activeClauses = clauses.filter((c) => c.enabled);
  const firstPageClauses = activeClauses.slice(0, 2);
  const restClauses = activeClauses.slice(2);

  for (const cl of firstPageClauses) {
    page1Sections.push({
      id: cl.id,
      title: pickText(language, cl.headingEn, cl.headingBn),
      paragraphs: [pickText(language, cl.bodyEn, cl.bodyBn)],
    });
  }

  for (const cl of restClauses) {
    page2Sections.push({
      id: cl.id,
      title: pickText(language, cl.headingEn, cl.headingBn),
      paragraphs: [pickText(language, cl.bodyEn, cl.bodyBn)],
    });
  }

  page2Sections.push({
    id: 'agr_review_note',
    title: pickText(language, 'Agreement Review Note', 'চুক্তি পর্যালোচনা নোট'),
    paragraphs: [
      pickBlock(
        language,
        'This agreement is a working document prepared for review and mutual acceptance. Please verify all details and terms before signing. Legal review is recommended where necessary.',
        'এই চুক্তিপত্রটি পারস্পরিক পর্যালোচনা ও সম্মতির জন্য প্রস্তুতকৃত একটি কার্যনির্বাহী দলিল। স্বাক্ষরের পূর্বে অনুগ্রহ করে সকল তথ্য ও শর্তাবলি যাচাই করুন। প্রয়োজনে আইনগত পর্যালোচনা করার পরামর্শ দেওয়া যাচ্ছে।',
      ),
    ],
    isDraftNotice: true,
  });

  page2Sections.push({
    id: 'agr_signatures',
    title: pickText(language, 'Signatures & Witnesses', 'স্বাক্ষর ও সাক্ষীগণ'),
    table: {
      headers: isPainter
        ? [
            pickText(language, 'First Party (COLOUR CAT)', 'প্রথম পক্ষ (COLOUR CAT)'),
            pickText(language, 'Second Party (Painter / Leader)', 'দ্বিতীয় পক্ষ (পেইন্টার)'),
          ]
        : [
            pickText(language, 'First Party (Owner / Client)', 'প্রথম পক্ষ (মালিক / ক্লায়েন্ট)'),
            pickText(language, 'Second Party (COLOUR CAT)', 'দ্বিতীয় পক্ষ (COLOUR CAT)'),
          ],
      rows: [
        isPainter
          ? [
              `${pickText(language, 'Signature', 'স্বাক্ষর')}: ______________________\n${pickText(language, 'Name', 'নাম')}: ${data.secondPartyRep || settings.signatoryName}\n${pickText(language, 'Date', 'তারিখ')}: ______________`,
              `${pickText(language, 'Signature', 'স্বাক্ষর')}: ______________________\n${pickText(language, 'Name', 'নাম')}: ${painterDisplayName}\n${pickText(language, 'Date', 'তারিখ')}: ______________`,
            ]
          : [
              `${pickText(language, 'Signature', 'স্বাক্ষর')}: ______________________\n${pickText(language, 'Name', 'নাম')}: ${data.firstPartyName || '__________________'}\n${pickText(language, 'Date', 'তারিখ')}: ______________`,
              `${pickText(language, 'Signature', 'স্বাক্ষর')}: ______________________\n${pickText(language, 'Name', 'নাম')}: ${data.secondPartyRep || settings.signatoryName}\n${pickText(language, 'Date', 'তারিখ')}: ______________`,
            ],
        [
          `${pickText(language, 'Witness 1', 'সাক্ষী ১')}: ${data.witness1.name || '__________________'}\n${pickText(language, 'Address', 'ঠিকানা')}: ${data.witness1.address || '__________________'}\n${pickText(language, 'NID', 'NID')}: ${data.witness1.nid || '__________________'}`,
          `${pickText(language, 'Witness 2', 'সাক্ষী ২')}: ${data.witness2.name || '__________________'}\n${pickText(language, 'Address', 'ঠিকানা')}: ${data.witness2.address || '__________________'}\n${pickText(language, 'NID', 'NID')}: ${data.witness2.nid || '__________________'}`,
        ],
      ],
      colWidthsPct: [50, 50],
    },
    isSignatureBlock: true,
  });

  return {
    refNumber,
    displayDate,
    language,
    pageSetup,
    stampTopMarginMm: data.stampTopMarginMm || 70,
    title,
    subtitle,
    pages: [{sections: page1Sections}, {pageBreakBefore: true, sections: page2Sections}],
    warnings,
  };
}
