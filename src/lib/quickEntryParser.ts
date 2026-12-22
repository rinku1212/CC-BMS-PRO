import type {
  QuotationAnswers,
  QuotationAutoCalcConfig,
  V2ChecklistData,
} from '../types';
import {
  formatBdt,
  normalizeBdMobileDigits,
  normalizeDigits,
  numberToWordsEn,
} from './quotationMath';

export interface QuickEntryParsedItem {
  key: string;
  label: string;
  displayValue: string;
}

export interface QuickEntryResult {
  understood: QuickEntryParsedItem[];
  skipped: string[];
  patchAnswers: Partial<QuotationAnswers>;
  patchAttentionPerson?: string;
  patchV2: Partial<V2ChecklistData>;
  patchAutoCalc: Partial<QuotationAutoCalcConfig> & {
    suggestedLumpSum?: number;
    suggestedPerFlat?: number;
    suggestedRatePerSft?: number;
  };
}

export const QUICK_ENTRY_SAMPLE_BN = [
  'ক্লায়েন্ট: পিটু বড়ুয়া',
  'মোবাইল: 01712345678',
  'ভবন: শান্তিনিকেতন অ্যাপার্টমেন্ট',
  'ঠিকানা: জানাখীল, ফটিকছড়ি, চট্টগ্রাম',
  'তলা: 5',
  'ফ্ল্যাট: 8',
  'এরিয়া: 6400',
  'কাজ: ইন্টেরিয়র, এক্সটেরিয়র, ওয়াটারপ্রুফিং',
  'দাম: 155000',
  'ডিসকাউন্ট: 5000',
  'ভ্যাট: 5',
  'পেমেন্ট: ২০% অগ্রিম, ৮০% কাজ শেষে',
  'সময়: 30',
  'ওয়ারেন্টি: ২ বছর',
].join('\n');

export const QUICK_ENTRY_SAMPLE_EN = [
  'Client: Pitu Barua',
  'Mobile: 01712345678',
  'Building: Shantiniketan Apartment',
  'Address: Janakhil, Fatikchhari, Chattogram',
  'Floors: 5',
  'Flats: 8',
  'Area: 6400',
  'Works: Interior, Exterior, Waterproofing',
  'Total: 155000',
  'Discount: 5000',
  'VAT: 5',
  'Payment: 20% advance, 80% on completion',
  'Days: 30',
  'Warranty: 2 years',
].join('\n');

function nzKey(s: string): string {
  return normalizeDigits(s)
    .toLowerCase()
    .replace(/[\s._\-()'"]+/g, '');
}

function hasAny(text: string, words: string[]): boolean {
  const n = nzKey(text);
  return words.some((w) => n.includes(nzKey(w)));
}

function parseAmount(raw: string): number {
  const cleaned = normalizeDigits(raw).replace(/,/g, '');
  let sum = 0;
  let found = false;
  cleaned.replace(
    /(\d+(?:\.\d+)?)\s*(কোটি|crore|লাখ|লক্ষ|lakh|lac|হাজার|hajar|thousand|k\b)?/gi,
    (_m, numStr: string, unit: string | undefined) => {
      found = true;
      const u = (unit || '').toLowerCase();
      const mult =
        /কোটি|crore/.test(u)
          ? 1e7
          : /লাখ|লক্ষ|lakh|lac/.test(u)
            ? 1e5
            : /হাজার|hajar|thousand|^k/.test(u)
              ? 1e3
              : 1;
      sum += Number(numStr) * mult;
      return _m;
    },
  );
  return found && Number.isFinite(sum) ? sum : NaN;
}

function parseDateIso(raw: string): string {
  const s = normalizeDigits(raw).trim();
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

const WORK_SYNONYMS: Array<[string, string[]]> = [
  ['Interior painting/ইন্টেরিয়র পেইন্ট', ['ইন্টেরিয়র', 'interior', 'ভেতর']],
  ['Exterior painting/এক্সটেরিয়র পেইন্ট', ['এক্সটেরিয়র', 'exterior', 'বাইরে', 'বাহির']],
  ['Waterproofing/ওয়াটারপ্রুফিং', ['ওয়াটারপ্রুফ', 'waterproof', 'damp', 'ড্যাম্প', 'ছাদ', 'roof']],
  ['Tile/টাইল', ['টাইল', 'tile']],
  ['Enamel & metal/এনামেল ও মেটাল', ['enamel', 'এনামেল', 'grill', 'গ্রিল', 'metal', 'ধাতু']],
  ['Salt, fungus, algae treatment/সল্ট, ফাঙ্গাস, অ্যালগি', ['সল্ট', 'salt', 'fungus', 'ফাঙ্গাস', 'algae', 'শ্যাওলা', 'শেওলা']],
  ['Epoxy/ইপোক্সি', ['ইপোক্সি', 'epoxy']],
  ['PU coating/পিইউ কোটিং', ['পিইউ', 'polyurethane', 'pucoat']],
  ['Gypsum/জিপসাম', ['জিপসাম', 'gypsum', 'সিলিং', 'ceiling']],
  ['PVC/WPC/পিভিসি/ডব্লিউপিসি', ['pvc', 'wpc', 'পিভিসি']],
  ['Other/অন্যান্য', ['অন্যান্য', 'other', 'মেরামত', 'repair', 'decoration']],
];

function parseWorksList(raw: string): string[] {
  const tokens = normalizeDigits(raw)
    .split(/[,،;+&/]|\band\b|এবং/i)
    .map((x) => x.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const tok of tokens) {
    const match = WORK_SYNONYMS.find(([, syms]) => hasAny(tok, syms));
    if (match && !out.includes(match[0])) {
      out.push(match[0]);
    }
  }
  return out;
}

export function parseQuickEntryText(text: string): QuickEntryResult {
  const understood: QuickEntryParsedItem[] = [];
  const skipped: string[] = [];
  const patchAnswers: Partial<QuotationAnswers> = {};
  const patchV2: Partial<V2ChecklistData> = {};
  const patchAutoCalc: QuickEntryResult['patchAutoCalc'] = {};
  let patchAttentionPerson: string | undefined;

  const lines = String(text || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const ln = rawLine.trim();
    if (!ln) continue;

    const match = /^([^:：=]+)[:：=]\s*(.+)$/.exec(ln) || /^(\S+)\s+(.+)$/.exec(ln);
    if (!match || !match[2].trim()) {
      skipped.push(ln);
      continue;
    }

    const rawKey = match[1].trim();
    const val = match[2].trim();
    const kb = nzKey(rawKey).replace(/[1-4]$/, '');
    const num = parseAmount(val);

    let matched = false;

    if (/^(ক্লায়েন্ট|ক্লায়েন্টেরনাম|নাম|client|clientname|name)$/.test(kb)) {
      patchAnswers.client = val;
      understood.push({key: rawKey, label: 'Client Name', displayValue: val});
      matched = true;
    } else if (/^(মোবাইল|মোবাইলনম্বর|ফোন|mobile|phone)$/.test(kb)) {
      const normalized = normalizeBdMobileDigits(val);
      if (normalized.length >= 10) {
        patchAnswers.phone = normalized;
        understood.push({key: rawKey, label: 'Mobile', displayValue: normalized});
      } else {
        skipped.push(ln);
      }
      matched = true;
    } else if (/^(বরাবর|attention)$/.test(kb)) {
      patchAttentionPerson = val;
      understood.push({key: rawKey, label: 'Attention', displayValue: val});
      matched = true;
    } else if (/^(ভবন|ভবনেরনাম|প্রজেক্ট|প্রজেক্টেরনাম|বিল্ডিং|building|project)$/.test(kb)) {
      patchAnswers.project = val;
      understood.push({key: rawKey, label: 'Project / Building', displayValue: val});
      matched = true;
    } else if (/^(ঠিকানা|address)$/.test(kb)) {
      patchAnswers.address = val;
      understood.push({key: rawKey, label: 'Site Address', displayValue: val});
      matched = true;
    } else if (/^(লোকেশন|প্রজেক্টলোকেশন|location|area_code|code)$/.test(kb)) {
      patchV2.locationSlug = val;
      understood.push({key: rawKey, label: 'Location', displayValue: val});
      matched = true;
    } else if (/^(ভবনেরধরন|প্রপার্টি|property|btype|buildingtype)$/.test(kb)) {
      const bVal = hasAny(val, ['কমার্শিয়াল', 'commercial'])
        ? 'Commercial space/বাণিজ্যিক স্থান'
        : hasAny(val, ['অফিস', 'office'])
          ? 'Office/অফিস'
          : hasAny(val, ['কারখানা', 'ফ্যাক্টরি', 'factory', 'industrial'])
            ? 'Factory/ফ্যাক্টরি'
            : hasAny(val, ['ফ্ল্যাট', 'flat', 'অ্যাপার্টমেন্ট', 'apartment'])
              ? 'Flat/ফ্ল্যাট'
              : hasAny(val, ['বাড়ি', 'house', 'residential'])
                ? 'House/বাড়ি'
                : 'Building/বিল্ডিং';
      patchAnswers.btype = bVal;
      understood.push({key: rawKey, label: 'Property Type', displayValue: bVal});
      matched = true;
    } else if (/^(তলা|তলাসংখ্যা|floors?)$/.test(kb)) {
      if (Number.isNaN(num) || num <= 0) {
        skipped.push(ln);
      } else {
        const fl = String(Math.round(num));
        patchAnswers.floors = fl;
        understood.push({key: rawKey, label: 'Floors', displayValue: fl});
      }
      matched = true;
    } else if (/^(ফ্ল্যাট|ফ্লাট|ফ্ল্যাটসংখ্যা|flats?)$/.test(kb)) {
      if (Number.isNaN(num) || num <= 0) {
        skipped.push(ln);
      } else {
        const flats = String(Math.round(num));
        patchV2.flatCount = flats;
        understood.push({key: rawKey, label: 'Flats', displayValue: flats});
      }
      matched = true;
    } else if (/^(এরিয়া|ফ্লোরএরিয়া|area|sqft)$/.test(kb)) {
      if (Number.isNaN(num) || num <= 0) {
        skipped.push(ln);
      } else {
        const areaStr = `${formatBdt(num)} SFT`;
        patchAnswers.area = areaStr;
        understood.push({key: rawKey, label: 'Area', displayValue: areaStr});
      }
      matched = true;
    } else if (/^(ভিজিট|সাইটভিজিট|visit|visitdate)$/.test(kb)) {
      const d = parseDateIso(val);
      if (d) {
        patchAnswers.visit_date = d;
        patchAnswers.site_visit = 'Inspected/পরিদর্শন হয়েছে';
        understood.push({key: rawKey, label: 'Visit Date', displayValue: d});
      } else {
        skipped.push(ln);
      }
      matched = true;
    } else if (/^(ফলোআপ|followup)$/.test(kb)) {
      const d = parseDateIso(val);
      if (d) {
        patchV2.followupDate = d;
        understood.push({key: rawKey, label: 'Follow-up Date', displayValue: d});
      } else {
        skipped.push(ln);
      }
      matched = true;
    } else if (/^(কাজ|কাজগুলো|works?)$/.test(kb)) {
      const works = parseWorksList(val);
      if (works.length > 0) {
        patchAnswers.works = works;
        understood.push({
          key: rawKey,
          label: 'Selected Works',
          displayValue: works
            .map((w) => {
              const m = w.match(/^(.*?)\/(?=[\u0980-\u09FF])/);
              return (m ? m[1] : w.split('/')[0]).trim();
            })
            .join(', '),
        });
      } else {
        skipped.push(ln);
      }
      matched = true;
    } else if (/^(দাম|মূল্য|মোট|টাকা|সর্বমোট|price|total|amount|grand)$/.test(kb)) {
      if (Number.isNaN(num) || num <= 0) {
        skipped.push(ln);
      } else if (hasAny(val, ['ফ্ল্যাট', 'ফ্লাট', 'flat'])) {
        patchAutoCalc.suggestedPerFlat = Math.round(num);
        understood.push({
          key: rawKey,
          label: 'Per-Flat Rate',
          displayValue: `BDT ${formatBdt(num)} / flat`,
        });
      } else {
        const rounded = Math.round(num);
        patchAutoCalc.suggestedLumpSum = rounded;
        patchAnswers.subtotal = formatBdt(rounded);
        patchAnswers.grand = formatBdt(rounded);
        patchAnswers.words = numberToWordsEn(rounded);
        understood.push({
          key: rawKey,
          label: 'Total Price',
          displayValue: `BDT ${formatBdt(rounded)}`,
        });
      }
      matched = true;
    } else if (/^(প্রতিফ্ল্যাট|প্রতিফ্লাট|perflat)$/.test(kb)) {
      if (Number.isNaN(num) || num <= 0) {
        skipped.push(ln);
      } else {
        patchAutoCalc.suggestedPerFlat = Math.round(num);
        understood.push({
          key: rawKey,
          label: 'Per-Flat Rate',
          displayValue: `BDT ${formatBdt(num)}`,
        });
      }
      matched = true;
    } else if (/^(রেট|rate)$/.test(kb)) {
      if (Number.isNaN(num) || num <= 0) {
        skipped.push(ln);
      } else {
        patchAutoCalc.suggestedRatePerSft = num;
        patchAnswers.rates = `BDT ${num} / SFT`;
        understood.push({key: rawKey, label: 'Unit Rate', displayValue: `BDT ${num}/SFT`});
      }
      matched = true;
    } else if (/^(ডিসকাউন্ট|ছাড়|discount)$/.test(kb)) {
      if (Number.isNaN(num) || num < 0) {
        skipped.push(ln);
      } else {
        const disc = Math.round(num);
        patchAutoCalc.discount = disc;
        patchAnswers.discount = formatBdt(disc);
        understood.push({key: rawKey, label: 'Discount', displayValue: `BDT ${formatBdt(disc)}`});
      }
      matched = true;
    } else if (/^(ভ্যাট|vat)$/.test(kb)) {
      if (Number.isNaN(num) || num < 0 || num > 100) {
        skipped.push(ln);
      } else {
        patchAutoCalc.vatPct = num;
        patchAnswers.vat = num > 0 ? 'Excluded/ধরা নেই' : 'Included/ধরা আছে';
        patchAnswers.taxnote = num > 0 ? `VAT ${num}% applicable as per NBR rules` : '';
        understood.push({key: rawKey, label: 'VAT %', displayValue: `${num}%`});
      }
      matched = true;
    } else if (/^(পেমেন্ট|payment)$/.test(kb)) {
      const nVal = normalizeDigits(val);
      const payVal = hasAny(val, ['রানিং', 'running'])
        ? 'Running bills/রানিং বিল'
        : hasAny(val, ['30/40/30', 'percent', 'শতাংশ'])
          ? 'Fixed percentage schedule/নির্দিষ্ট শতাংশ'
          : /20.*80|অগ্রিম|advance|milestone|ধাপ/.test(nVal)
            ? 'Advance + milestone payments/অগ্রিম + ধাপভিত্তিক পেমেন্ট'
            : 'As per contract/চুক্তি অনুযায়ী';
      patchAnswers.pay = payVal;
      patchAnswers.paynote = val;
      understood.push({key: rawKey, label: 'Payment Terms', displayValue: val});
      matched = true;
    } else if (/^(সময়|দিন|duration|days)$/.test(kb)) {
      const dur = Number.isNaN(num) ? val : `${Math.round(num)} Days`;
      patchAnswers.dur = dur;
      understood.push({key: rawKey, label: 'Duration', displayValue: dur});
      matched = true;
    } else if (/^(মেয়াদ|validity)$/.test(kb)) {
      const valid = Number.isNaN(num) ? val : String(Math.round(num));
      patchAnswers.valid = valid;
      understood.push({key: rawKey, label: 'Quotation Validity', displayValue: `${valid} Days`});
      matched = true;
    } else if (/^(ওয়ারেন্টি|warranty)$/.test(kb)) {
      const warr = hasAny(val, ['নেই', 'none', 'no'])
        ? 'No/না'
        : hasAny(val, ['আলাদা', 'separate'])
          ? 'Separate in writing/আলাদা লিখিতভাবে'
          : 'Yes/হ্যাঁ';
      patchAnswers.warr = warr;
      if (!warr.startsWith('No')) {
        patchAnswers.warrnote = val;
      }
      understood.push({key: rawKey, label: 'Warranty', displayValue: val});
      matched = true;
    } else if (/^(ম্যাটেরিয়াল|material)$/.test(kb)) {
      const mat = hasAny(val, ['ক্লায়েন্ট', 'client', 'মালিক'])
        ? 'Client/ক্লায়েন্ট'
        : hasAny(val, ['শেয়ার', 'share'])
          ? 'Shared/যৌথ'
          : 'COLOUR CAT/কালার ক্যাট';
      patchAnswers.mat = mat;
      understood.push({key: rawKey, label: 'Materials By', displayValue: mat});
      matched = true;
    } else if (/^(শ্রমিক|labour|labor)$/.test(kb)) {
      const lab = hasAny(val, ['ক্লায়েন্ট', 'client'])
        ? 'Client/ক্লায়েন্ট দেবে'
        : hasAny(val, ['শেয়ার', 'share'])
          ? 'Shared/যৌথভাবে'
          : hasAny(val, ['পরে', 'agreed', 'later'])
            ? 'To be agreed/পরে ঠিক হবে'
            : 'COLOUR CAT/ক্লায়েন্টকে নয়, COLOUR CAT দেবে';
      patchAnswers.labour = lab;
      understood.push({key: rawKey, label: 'Labour & Tools By', displayValue: lab});
      matched = true;
    } else if (/^(স্ক্যাফোল্ডিং|scaffolding)$/.test(kb)) {
      const scaf = hasAny(val, ['পরে', 'later', 'agree'])
        ? 'Agree later/পরে ঠিক হবে'
        : hasAny(val, ['শেয়ার', 'share'])
          ? 'Shared/যৌথভাবে'
          : hasAny(val, ['ক্লায়েন্ট', 'client', 'মালিক', 'owner'])
            ? 'Owner/মালিক'
            : 'COLOUR CAT';
      patchAnswers.scaf = scaf;
      understood.push({key: rawKey, label: 'Scaffolding By', displayValue: scaf});
      matched = true;
    } else if (/^(বাদ|exclude|excluded)$/.test(kb)) {
      patchAnswers.excl = val;
      understood.push({key: rawKey, label: 'Exclusions', displayValue: val});
      matched = true;
    } else if (/^(মন্তব্য|রিমার্কস|নোট|notes?|remarks?)$/.test(kb)) {
      patchAnswers.notes = val;
      understood.push({key: rawKey, label: 'Notes', displayValue: val});
      matched = true;
    } else if (/^(পরবর্তীকাজ|nextaction)$/.test(kb)) {
      patchV2.nextAction = val;
      understood.push({key: rawKey, label: 'Next Action', displayValue: val});
      matched = true;
    }

    if (!matched) {
      skipped.push(ln);
    }
  }

  return {
    understood,
    skipped,
    patchAnswers,
    patchAttentionPerson,
    patchV2,
    patchAutoCalc,
  };
}
