import type {
  BoqRow,
  ExtraTreatmentConfig,
  QuotationAnswers,
  QuotationAutoCalcConfig,
  QuotationAutoPackageConfig,
  V2ChecklistData,
} from '../types';

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const EN_TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

const BN_0_99 = (
  'শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোল সতেরো আঠারো ঊনিশ ' +
  'বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ' +
  'ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ ' +
  'চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ ' +
  'পঞ্চাশ একান্ন বাহান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ' +
  'ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর ' +
  'সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি ' +
  'আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি অষ্টাশি ঊননব্বই ' +
  'নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই'
).split(' ');

export function normalizeDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[০-৯]/g, (ch) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(ch)),
  );
}

export function normalizeBdMobileDigits(raw: unknown): string {
  let digits = normalizeDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('880')) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  return digits;
}

export function isValidBdMobile(raw: unknown): boolean {
  return /^01[3-9]\d{8}$/.test(normalizeBdMobileDigits(raw));
}

export function safeNonNegNumber(val: unknown): number {
  const cleaned = normalizeDigits(val).replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function formatBdt(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return rounded.toLocaleString('en-IN');
}

function twoDigitsEn(n: number): string {
  if (n <= 0) return '';
  if (n < 20) return EN_ONES[n];
  const tens = Math.floor(n / 10);
  const rem = n % 10;
  return rem ? `${EN_TENS[tens]} ${EN_ONES[rem]}` : EN_TENS[tens];
}

function integerToWordsEn(num: number): string {
  let n = Math.min(Math.max(0, Math.floor(num)), 999999999);
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const scales: Array<[number, string]> = [
    [10000000, 'Crore'],
    [100000, 'Lakh'],
    [1000, 'Thousand'],
    [100, 'Hundred'],
  ];
  for (const [unit, label] of scales) {
    if (n >= unit) {
      const q = Math.floor(n / unit);
      n %= unit;
      const chunk = unit === 100 ? EN_ONES[q] : twoDigitsEn(q);
      if (chunk) parts.push(`${chunk} ${label}`);
    }
  }
  if (n > 0) parts.push(twoDigitsEn(n));
  return parts.join(' ').trim();
}

export function numberToWordsEn(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Zero Taka Only';
  const capped = Math.min(Math.max(0, amount), 999999999.99);
  let whole = Math.floor(capped);
  let poisha = Math.round((capped - whole) * 100);
  if (poisha === 100) {
    whole += 1;
    poisha = 0;
  }
  const wholeWords = integerToWordsEn(whole);
  if (poisha > 0) {
    return `${wholeWords} Taka and ${twoDigitsEn(poisha)} Poisha Only`;
  }
  return `${wholeWords} Taka Only`;
}

function integerToWordsBn(num: number): string {
  let n = Math.min(Math.max(0, Math.floor(num)), 999999999);
  if (n === 0) return BN_0_99[0];
  const parts: string[] = [];
  const scales: Array<[number, string]> = [
    [10000000, 'কোটি'],
    [100000, 'লক্ষ'],
    [1000, 'হাজার'],
    [100, 'শত'],
  ];
  for (const [unit, label] of scales) {
    if (n >= unit) {
      const q = Math.floor(n / unit);
      n %= unit;
      parts.push(`${BN_0_99[q] || String(q)} ${label}`);
    }
  }
  if (n > 0) parts.push(BN_0_99[n] || String(n));
  return parts.join(' ').trim();
}

export function numberToWordsBn(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'শূন্য টাকা মাত্র';
  const capped = Math.min(Math.max(0, amount), 999999999.99);
  let whole = Math.floor(capped);
  let poisha = Math.round((capped - whole) * 100);
  if (poisha === 100) {
    whole += 1;
    poisha = 0;
  }
  const wholeWords = integerToWordsBn(whole);
  if (poisha > 0) {
    return `${wholeWords} টাকা ${BN_0_99[poisha] || String(poisha)} পয়সা মাত্র`;
  }
  return `${wholeWords} টাকা মাত্র`;
}

export function computeTileAreaWithWastage(
  qty: number,
  wastagePct: number,
  chargeWastage: boolean,
): {
  measuredQty: number;
  wastageQty: number;
  chargeableQty: number;
} {
  const measuredQty = Math.max(0, Number.isFinite(qty) ? qty : 0);
  const pct = Math.min(Math.max(0, Number.isFinite(wastagePct) ? wastagePct : 0), 100);
  const wastageQty = Number(((measuredQty * pct) / 100).toFixed(2));
  const chargeableQty = chargeWastage
    ? Number((measuredQty + wastageQty).toFixed(2))
    : measuredQty;
  return {measuredQty, wastageQty, chargeableQty};
}

export interface ComputedExtraItem {
  key: string;
  mode: 'Extra' | 'Optional';
  unit: string;
  qty: number;
  rate: number;
  amount: number;
  notes?: string;
}

export function computeExtraTreatmentsTotals(
  extraTreatments?: Record<string, ExtraTreatmentConfig>,
): {
  extraTotal: number;
  optionalTotal: number;
  items: ComputedExtraItem[];
} {
  const items: ComputedExtraItem[] = [];
  let extraTotal = 0;
  let optionalTotal = 0;
  if (!extraTreatments || typeof extraTreatments !== 'object') {
    return {extraTotal: 0, optionalTotal: 0, items: []};
  }

  for (const [key, cfg] of Object.entries(extraTreatments)) {
    if (!cfg || (cfg.mode !== 'Extra' && cfg.mode !== 'Optional')) continue;
    const isLump = /^(?:ls|l\.s\.)$|lump|job/i.test((cfg.unit || '').trim());
    const qty = isLump ? 1 : safeNonNegNumber(cfg.qty);
    const rate = safeNonNegNumber(cfg.rate);
    const amount = Math.round(qty * rate);
    if (cfg.mode === 'Extra') extraTotal += amount;
    else optionalTotal += amount;
    items.push({
      key,
      mode: cfg.mode,
      unit: cfg.unit || (isLump ? 'LS' : 'SFT'),
      qty,
      rate,
      amount,
      notes: cfg.notes,
    });
  }

  return {extraTotal, optionalTotal, items};
}

export interface ComputedAutoLine {
  id: string;
  desc: string;
  spec?: string;
  unit: string;
  measuredQty: number;
  wastageQty: number;
  chargeableQty: number;
  rate: number;
  amount: number;
  notes?: string;
}

export interface ComputedAutoPackage {
  id: string;
  name: string;
  pricingMode: 1 | 2 | 3;
  baseAmount: number;
  lineDetails: ComputedAutoLine[];
  taxableShare: number;
  vatShare: number;
  packageTotal: number;
}

export interface AutoQuotationSummary {
  packages: ComputedAutoPackage[];
  baseTotal: number;
  extraTotal: number;
  optionalTotal: number;
  extraItems: ComputedExtraItem[];
  subtotal: number;
  discount: number;
  taxableSubtotal: number;
  vatPct: number;
  vatAmount: number;
  calculatedGrandTotal: number;
  overrideTotal: number | null;
  overrideDiff: number;
  finalGrandTotal: number;
  comparison: {
    hasMultiple: boolean;
    lowestPackage?: {id: string; name: string; baseAmount: number};
    highestPackage?: {id: string; name: string; baseAmount: number};
    spreadDiff: number;
  };
  wordsEn: string;
  wordsBn: string;
  generatedBoqRows: BoqRow[];
}

export function calculateAutoQuotation(
  config: QuotationAutoCalcConfig,
  extraTreatments?: Record<string, ExtraTreatmentConfig>,
): AutoQuotationSummary {
  const pkgList: QuotationAutoPackageConfig[] = Array.isArray(config.packages)
    ? config.packages
    : [];

  const computedPkgs: ComputedAutoPackage[] = [];
  const generatedBoqRows: BoqRow[] = [];

  for (let pIdx = 0; pIdx < pkgList.length; pIdx++) {
    const pkg = pkgList[pIdx];
    const pkgName = (pkg.name || `Package ${pIdx + 1}`).trim();
    const lineDetails: ComputedAutoLine[] = [];
    let baseAmount = 0;

    if (pkg.pricingMode === 1) {
      for (const ln of pkg.lines || []) {
        const rawQty = Math.max(0, Number(ln.qty) || 0);
        const rawRate = Math.max(0, Number(ln.rate) || 0);
        const waste = ln.isTile
          ? computeTileAreaWithWastage(
              rawQty,
              Number(ln.wastagePct) || 0,
              Boolean(ln.chargeWastage),
            )
          : {measuredQty: rawQty, wastageQty: 0, chargeableQty: rawQty};
        const amt = Math.round(waste.chargeableQty * rawRate);
        baseAmount += amt;
        lineDetails.push({
          id: ln.id,
          desc: ln.desc,
          spec: ln.spec,
          unit: ln.unit || 'SFT',
          measuredQty: waste.measuredQty,
          wastageQty: waste.wastageQty,
          chargeableQty: waste.chargeableQty,
          rate: rawRate,
          amount: amt,
          notes: ln.notes,
        });
        generatedBoqRows.push({
          id: ln.id,
          partWork: pkgName,
          description: ln.desc || pkgName,
          specification: ln.spec || '',
          unit: ln.unit || 'SFT',
          qty: String(waste.chargeableQty),
          rate: formatBdt(rawRate),
          amount: formatBdt(amt),
          notes:
            waste.wastageQty > 0
              ? `Measured ${waste.measuredQty} + ${waste.wastageQty} wastage${ln.notes ? `; ${ln.notes}` : ''}`
              : ln.notes || '',
        });
      }
    } else if (pkg.pricingMode === 2) {
      const flats = Math.max(0, Math.floor(Number(pkg.flatsCount) || 0));
      const perFlat = Math.max(0, Number(pkg.perFlatRate) || 0);
      baseAmount = Math.round(flats * perFlat);
      generatedBoqRows.push({
        id: `boq_pkg_${pkg.id}`,
        partWork: pkgName,
        description: `${pkgName} (Per-Flat Package Rate)`,
        specification: `${flats} Flats × BDT ${formatBdt(perFlat)}`,
        unit: 'Flat',
        qty: String(flats),
        rate: formatBdt(perFlat),
        amount: formatBdt(baseAmount),
      });
    } else {
      baseAmount = Math.round(Math.max(0, Number(pkg.lumpSum) || 0));
      generatedBoqRows.push({
        id: `boq_pkg_${pkg.id}`,
        partWork: pkgName,
        description: `${pkgName} (Lump Sum Package)`,
        specification: 'All-inclusive lump sum package',
        unit: 'LS',
        qty: '1',
        rate: formatBdt(baseAmount),
        amount: formatBdt(baseAmount),
      });
    }

    computedPkgs.push({
      id: pkg.id,
      name: pkgName,
      pricingMode: pkg.pricingMode,
      baseAmount,
      lineDetails,
      taxableShare: baseAmount,
      vatShare: 0,
      packageTotal: baseAmount,
    });
  }

  const extras = computeExtraTreatmentsTotals(extraTreatments);
  for (const ex of extras.items.filter((i) => i.mode === 'Extra')) {
    generatedBoqRows.push({
      id: `boq_extra_${ex.key}`,
      partWork: 'Extra Treatments',
      description: ex.key.replace(/^wp_/, 'Waterproofing: ').replace(/_/g, ' '),
      specification: ex.notes || '',
      unit: ex.unit,
      qty: String(ex.qty),
      rate: formatBdt(ex.rate),
      amount: formatBdt(ex.amount),
    });
  }

  const baseTotal = computedPkgs.reduce((acc, p) => acc + p.baseAmount, 0);
  const subtotal = baseTotal + extras.extraTotal;
  const rawDiscount = Math.round(Math.max(0, Number(config.discount) || 0));
  const discount = Math.min(rawDiscount, subtotal);
  const taxableSubtotal = Math.max(0, subtotal - discount);
  const vatPct = Math.min(Math.max(0, Number(config.vatPct) || 0), 100);
  const vatAmount = Math.round((taxableSubtotal * vatPct) / 100);
  const calculatedGrandTotal = taxableSubtotal + vatAmount;

  // Allocate proportional VAT share for multi-package comparison clarity
  for (const pkg of computedPkgs) {
    const shareRatio = subtotal > 0 ? pkg.baseAmount / subtotal : 0;
    const pkgDisc = Math.round(discount * shareRatio);
    pkg.taxableShare = Math.max(0, pkg.baseAmount - pkgDisc);
    pkg.vatShare = Math.round((pkg.taxableShare * vatPct) / 100);
    pkg.packageTotal = pkg.taxableShare + pkg.vatShare;
  }

  const rawOverride =
    config.overrideTotal !== null && config.overrideTotal !== undefined
      ? Math.round(Number(config.overrideTotal) || 0)
      : null;
  const overrideTotal = rawOverride && rawOverride > 0 ? rawOverride : null;
  const finalGrandTotal = overrideTotal !== null ? overrideTotal : calculatedGrandTotal;
  const overrideDiff = overrideTotal !== null ? overrideTotal - calculatedGrandTotal : 0;

  let comparison: AutoQuotationSummary['comparison'] = {
    hasMultiple: computedPkgs.length > 1,
    spreadDiff: 0,
  };
  if (computedPkgs.length > 1) {
    const sorted = [...computedPkgs].sort((a, b) => a.baseAmount - b.baseAmount);
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    comparison = {
      hasMultiple: true,
      lowestPackage: {id: low.id, name: low.name, baseAmount: low.baseAmount},
      highestPackage: {id: high.id, name: high.name, baseAmount: high.baseAmount},
      spreadDiff: high.baseAmount - low.baseAmount,
    };
  }

  return {
    packages: computedPkgs,
    baseTotal,
    extraTotal: extras.extraTotal,
    optionalTotal: extras.optionalTotal,
    extraItems: extras.items,
    subtotal,
    discount,
    taxableSubtotal,
    vatPct,
    vatAmount,
    calculatedGrandTotal,
    overrideTotal,
    overrideDiff,
    finalGrandTotal,
    comparison,
    wordsEn: numberToWordsEn(finalGrandTotal),
    wordsBn: numberToWordsBn(finalGrandTotal),
    generatedBoqRows,
  };
}

export function needsWaterproofingTdsCheck(
  answers: QuotationAnswers,
  v2?: V2ChecklistData,
): boolean {
  const works = Array.isArray(answers.works)
    ? answers.works.join(' ')
    : String(answers.works || '');
  const hasWpWork =
    /waterproof|ওয়াটারপ্রুফ/i.test(works) ||
    Boolean(answers.wp_system || answers.wp_location || v2?.wpProducts?.length);
  if (!hasWpWork) return false;

  const wpSystem = String(answers.wp_system || '').toLowerCase();
  const wpProducts = (v2?.wpProducts || []).join(' ').toLowerCase();
  const wpLocation = Array.isArray(answers.wp_location)
    ? answers.wp_location.join(' ').toLowerCase()
    : String(answers.wp_location || '').toLowerCase();
  const matrixLocs = Object.values(v2?.wpLocationMatrix || {})
    .flat()
    .join(' ')
    .toLowerCase();

  const hasCementitious =
    /cementitious|2k|সিমেন্টিশাস|২কে/.test(wpSystem) ||
    /cementitious|2k|সিমেন্টিশাস|২কে/.test(wpProducts);
  const hasRoof =
    /roof|terrace|ছাদ|টেরেস/.test(wpLocation) || /roof|terrace|ছাদ|টেরেস/.test(matrixLocs);

  return hasCementitious || hasRoof;
}

export function validateQuotationForIssue(params: {
  targetStatus: string;
  answers: QuotationAnswers;
  calcMode: 'manual' | 'auto';
  autoConfig?: QuotationAutoCalcConfig;
  extraTreatments?: Record<string, ExtraTreatmentConfig>;
  v2?: V2ChecklistData;
}): {errors: string[]; warnings: string[]} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const {targetStatus, answers, calcMode, autoConfig, extraTreatments, v2} = params;

  const phone = String(answers.phone || '').trim();
  if (phone && !isValidBdMobile(phone)) {
    errors.push(
      'Mobile number must be a valid 11-digit Bangladesh number (01XXXXXXXXX).',
    );
  } else if (targetStatus === 'Final' && !phone) {
    errors.push('Client mobile number is required before marking Final.');
  }

  const floorsRaw = normalizeDigits(answers.floors || '').trim();
  if (floorsRaw) {
    if (/^-\s*\d/.test(floorsRaw)) {
      errors.push('Number of floors cannot be negative.');
    } else if (/^\d+(\.\d+)?$/.test(floorsRaw) && !Number.isInteger(Number(floorsRaw))) {
      errors.push('Number of floors must be a whole number.');
    }
  }
  const flatsRaw = normalizeDigits(v2?.flatCount || '').trim();
  if (flatsRaw) {
    if (/^-\s*\d/.test(flatsRaw)) {
      errors.push('Number of flats cannot be negative.');
    } else if (/^\d+(\.\d+)?$/.test(flatsRaw) && !Number.isInteger(Number(flatsRaw))) {
      errors.push('Number of flats must be a whole number.');
    }
  }
  const wastageRaw = normalizeDigits(v2?.tileWastagePct || '').trim();
  if (wastageRaw && /^-?\d+(\.\d+)?$/.test(wastageRaw)) {
    const wNum = Number(wastageRaw);
    if (wNum < 0 || wNum > 100) {
      errors.push('Tile wastage percentage must be between 0 and 100.');
    }
  }
  if (extraTreatments && typeof extraTreatments === 'object') {
    for (const [key, cfg] of Object.entries(extraTreatments)) {
      if (!cfg || (cfg.mode !== 'Extra' && cfg.mode !== 'Optional')) continue;
      const isLump = /^(?:ls|l\.s\.)$|lump|job/i.test((cfg.unit || '').trim());
      const rawQty = normalizeDigits(cfg.qty || '').replace(/,/g, '').trim();
      const rawRate = normalizeDigits(cfg.rate || '').replace(/,/g, '').trim();
      if (/^-\s*\d/.test(rawQty) || /^-\s*\d/.test(rawRate)) {
        errors.push(`Extra treatment (${key}): negative quantity or rate is not allowed.`);
      } else if (
        targetStatus === 'Final' &&
        cfg.mode === 'Extra' &&
        ((!isLump && safeNonNegNumber(rawQty) <= 0) || safeNonNegNumber(rawRate) <= 0)
      ) {
        errors.push(`Extra treatment (${key}): enter positive quantity and rate before finalizing.`);
      }
    }
  }

  const tdsRequired = needsWaterproofingTdsCheck(answers, v2);
  if (tdsRequired && !autoConfig?.wpTdsVerified) {
    if (targetStatus === 'Final' || calcMode === 'auto') {
      errors.push(
        'Waterproofing TDS verification is required for Cementitious systems or Roof/Terrace waterproofing.',
      );
    } else {
      warnings.push(
        'Cementitious / Roof waterproofing selected — verify manufacturer Technical Data Sheet (TDS) before issuing.',
      );
    }
  }

  if (calcMode === 'auto' && autoConfig) {
    const summary = calculateAutoQuotation(autoConfig, extraTreatments);

    if (autoConfig.packages.length === 0) {
      errors.push('Add at least one pricing package in Auto-Calculate mode.');
    }

    for (let i = 0; i < autoConfig.packages.length; i++) {
      const p = autoConfig.packages[i];
      const label = p.name || `Package ${i + 1}`;
      if (p.pricingMode === 1) {
        if (!p.lines.length) {
          errors.push(`${label}: add at least one line item.`);
        }
        for (const ln of p.lines) {
          if (ln.qty < 0 || ln.rate < 0) {
            errors.push(`${label} (${ln.desc || 'Line'}): negative quantity or rate is not allowed.`);
          } else if (targetStatus === 'Final' && (ln.qty <= 0 || ln.rate <= 0)) {
            errors.push(`${label} (${ln.desc || 'Line'}): quantity and rate must be greater than zero.`);
          }
        }
      } else if (p.pricingMode === 2) {
        if (p.perFlatRate < 0 || p.flatsCount < 0) {
          errors.push(`${label}: per-flat rate and flat count cannot be negative.`);
        } else if (!Number.isInteger(p.flatsCount)) {
          errors.push(`${label}: flat count must be a whole number.`);
        } else if (targetStatus === 'Final' && (p.perFlatRate <= 0 || p.flatsCount <= 0)) {
          errors.push(`${label}: enter positive per-flat rate and flat count.`);
        }
      } else if (p.pricingMode === 3) {
        if (p.lumpSum < 0) {
          errors.push(`${label}: lump sum price cannot be negative.`);
        } else if (targetStatus === 'Final' && p.lumpSum <= 0) {
          errors.push(`${label}: lump sum total must be greater than zero.`);
        }
      }
    }

    if (autoConfig.discount < 0) {
      errors.push('Discount cannot be negative.');
    } else if (autoConfig.discount > summary.subtotal) {
      errors.push('Discount cannot exceed the subtotal.');
    }

    if (autoConfig.vatPct < 0 || autoConfig.vatPct > 100) {
      errors.push('VAT % must be between 0 and 100.');
    }

    if (
      autoConfig.overrideTotal !== null &&
      autoConfig.overrideTotal !== undefined &&
      autoConfig.overrideTotal > 0
    ) {
      if (summary.calculatedGrandTotal <= 0) {
        errors.push('A manual override total cannot replace a zero calculated quotation.');
      } else if (
        Math.round(autoConfig.overrideTotal) !== summary.calculatedGrandTotal &&
        !(autoConfig.overrideReason || '').trim()
      ) {
        errors.push('Enter an override reason when manual total differs from calculated total.');
      }
    }

    if (targetStatus === 'Final' && summary.finalGrandTotal <= 0) {
      errors.push('Calculated grand total must be greater than zero before finalizing.');
    }
  }

  return {errors, warnings};
}
