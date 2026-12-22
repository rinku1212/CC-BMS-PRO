import type {
  BoqRow,
  FormQuestion,
  FormSection,
  QuotationAnswers,
  QuotationExtraConfig,
} from '../types';

export interface WorkCategoryFlags {
  painting: boolean;
  waterproofing: boolean;
  epoxy: boolean;
  pu: boolean;
  tile: boolean;
  salt: boolean;
  gypsum: boolean;
  pvc: boolean;
  roof: boolean;
  repair: boolean;
  ceiling: boolean;
  other: boolean;
}

export type WizardExtraKind =
  | 'setup'
  | 'per_flat_toggle'
  | 'wp_ponding'
  | 'epoxy_1'
  | 'epoxy_2'
  | 'epoxy_3'
  | 'pu_1'
  | 'pu_2'
  | 'tile_1'
  | 'tile_2'
  | 'salt'
  | 'gypsum'
  | 'pvc'
  | 'other'
  | 'tools_mat'
  | 'moisture_note'
  | 'qc_checklist'
  | 'boq_editor'
  | 'vat_charges'
  | 'warranty_conditional'
  | 'terms_extra'
  | 'doc_meta'
  | 'custom_group'
  | 'review';

export interface WizardStepDef {
  id: string;
  phaseCode: string;
  phaseTitle: string;
  titleEn: string;
  titleBn: string;
  instruction: string;
  questionIds: string[];
  extraKind?: WizardExtraKind;
  customQuestions?: FormQuestion[];
  singleQuestionFocus?: boolean;
  isOptional: boolean;
  isFilled: boolean;
}

export const KNOWN_SCHEMA_IDS = new Set([
  'client', 'phone', 'project', 'address', 'btype', 'floors', 'area', 'site_status', 'site_visit', 'visit_date',
  'surfaces', 'condition', 'diagnosis', 'moisture', 'existing', 'photos',
  'works', 'struct', 'opts', 'included', 'excl', 'sequence',
  'paint_surface', 'paint_brand', 'putty', 'primer', 'topcoat', 'coat_schedule', 'finish', 'colour', 'prep', 'method',
  'wp_location', 'wp_problem', 'wp_area', 'wp_system', 'wp_layers', 'wp_thickness', 'wp_prep', 'wp_test', 'wp_testnote',
  'qty', 'rates', 'boq', 'measure_status', 'wastage',
  'price_basis', 'show', 'discount', 'subtotal', 'vat', 'taxnote', 'grand', 'words',
  'mat', 'labour', 'labournote', 'scaf', 'safety', 'util', 'waste', 'access',
  'start', 'dur', 'working', 'pay', 'paynote', 'valid', 'delay',
  'warr', 'warrnote', 'warr_excl', 'terms', 'accept',
  'size', 'lang', 'fmt', 'signer', 'code', 'qdate', 'notes',
]);

export function isFilledAnswerValue(val: string | string[] | undefined): boolean {
  if (Array.isArray(val)) return val.length > 0;
  return Boolean(String(val || '').trim());
}

function hasAnyStringValue(obj: Record<string, string> | undefined, keys: string[]): boolean {
  if (!obj) return false;
  return keys.some((k) => Boolean(obj[k] && obj[k].trim()));
}

export function computeWorkCategoryFlags(params: {
  selectedWorks: string[];
  showAllSteps: boolean;
  secMap: Map<string, FormSection>;
}): WorkCategoryFlags {
  const {selectedWorks, showAllSteps, secMap} = params;
  const paintEnabled = !secMap.get('sec_painting_spec')?.disabled;
  const wpEnabled = !secMap.get('sec_waterproofing_spec')?.disabled;

  const painting =
    paintEnabled &&
    (showAllSteps ||
      selectedWorks.some((w) => {
        const l = w.toLowerCase();
        return (
          l.includes('interior painting') ||
          l.includes('exterior painting') ||
          l.includes('enamel')
        );
      }));
  const waterproofing =
    wpEnabled &&
    (showAllSteps ||
      selectedWorks.some((w) => w.toLowerCase().includes('waterproofing')));
  const epoxy =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().includes('epoxy'));
  const pu =
    showAllSteps || selectedWorks.some((w) => /\bpu\b|pu coating/i.test(w));
  const tile =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().includes('tile'));
  const salt =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().includes('salt'));
  const gypsum =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().includes('gypsum'));
  const pvc =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().includes('pvc'));
  const roof =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().startsWith('roof/'));
  const repair =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().startsWith('repair/'));
  const ceiling =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().includes('ceiling & decoration'));
  const other =
    showAllSteps || selectedWorks.some((w) => w.toLowerCase().startsWith('other'));

  return {painting, waterproofing, epoxy, pu, tile, salt, gypsum, pvc, roof, repair, ceiling, other};
}

export function buildWizardSteps(params: {
  formSections: FormSection[];
  qMap: Map<string, FormQuestion>;
  secMap: Map<string, FormSection>;
  selectedWorks: string[];
  workFlags: WorkCategoryFlags;
  answers: QuotationAnswers;
  extraConfig: QuotationExtraConfig;
  boqRows: BoqRow[];
  refNumber: string;
  quotationNo: string;
  showAllSteps: boolean;
  showWarrantyDetails: boolean;
  showPerFlatFields: boolean;
}): WizardStepDef[] {
  const {
    formSections,
    qMap,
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
  } = params;

  const steps: WizardStepDef[] = [];

  const activeIds = (ids: string[]) =>
    ids.filter((id) => {
      const q = qMap.get(id);
      return Boolean(q && !q.disabled);
    });

  const hasRequiredIn = (ids: string[]) =>
    ids.some((id) => Boolean(qMap.get(id)?.required));

  const anyFilledIn = (ids: string[]) =>
    ids.some((id) => isFilledAnswerValue(answers[id]));

  const pushSchemaStep = (def: {
    id: string;
    phaseCode: string;
    phaseTitle: string;
    titleEn: string;
    titleBn: string;
    instruction: string;
    ids: string[];
    extraKind?: WizardExtraKind;
    extraFilled?: boolean;
    singleQuestionFocus?: boolean;
  }) => {
    const enabled = activeIds(def.ids);
    if (enabled.length === 0 && !def.extraKind) return;
    steps.push({
      id: def.id,
      phaseCode: def.phaseCode,
      phaseTitle: def.phaseTitle,
      titleEn: def.titleEn,
      titleBn: def.titleBn,
      instruction: def.instruction,
      questionIds: enabled,
      extraKind: def.extraKind,
      singleQuestionFocus:
        def.singleQuestionFocus ?? (enabled.length === 1 && !def.extraKind),
      isOptional: !hasRequiredIn(enabled),
      isFilled: anyFilledIn(enabled) || Boolean(def.extraFilled),
    });
  };

  // ---------------- PHASE A: CLIENT & PROJECT ----------------
  steps.push({
    id: 'step_setup',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Customer Link & Quotation Reference',
    titleBn: 'সংরক্ষিত ক্লায়েন্ট ও রেফারেন্স নম্বর',
    instruction:
      'Optionally load a saved customer and confirm the quotation reference numbers and status.',
    questionIds: [],
    extraKind: 'setup',
    isOptional: true,
    isFilled: Boolean(
      refNumber.trim() || quotationNo.trim() || extraConfig.attentionPerson.trim(),
    ),
  });

  pushSchemaStep({
    id: 'step_client_contact',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Client Name & Contact Number',
    titleBn: 'ক্লায়েন্টের নাম, পদবি ও ফোন নম্বর',
    instruction:
      'Enter the client or company contact name exactly as it should appear on the cover letter.',
    ids: ['client', 'phone'],
  });

  pushSchemaStep({
    id: 'step_project_address',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Project Name & Site Address',
    titleBn: 'প্রজেক্টের নাম ও পূর্ণ ঠিকানা',
    instruction:
      'Provide the project or building title and the full site address with area.',
    ids: ['project', 'address'],
  });

  pushSchemaStep({
    id: 'step_btype',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Property Type',
    titleBn: 'প্রপার্টির ধরন',
    instruction: 'Select the category that best describes the project property.',
    ids: ['btype'],
    singleQuestionFocus: true,
  });

  const pf = extraConfig.perFlatDetails;
  const pfFilled = Boolean(
    pf &&
      (pf.totalFlats.trim() ||
        pf.flatSizeSqft.trim() ||
        pf.floorSummary.trim() ||
        pf.floorWisePaymentNote.trim()),
  );
  pushSchemaStep({
    id: 'step_dimensions',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Floors, Area & Apartment Breakdown',
    titleBn: 'তলা সংখ্যা, মোট এলাকা ও ফ্ল্যাটের বিবরণ',
    instruction:
      'Enter approximate floors and total area, or expand per-flat breakdown for apartment projects.',
    ids: ['floors', 'area'],
    extraKind: 'per_flat_toggle',
    extraFilled: showPerFlatFields && pfFilled,
  });

  pushSchemaStep({
    id: 'step_site_status',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Project & Site Status',
    titleBn: 'প্রজেক্ট ও সাইটের বর্তমান অবস্থা',
    instruction: 'Select whether the building is new, occupied, vacant, or under renovation.',
    ids: ['site_status'],
    singleQuestionFocus: true,
  });

  pushSchemaStep({
    id: 'step_site_inspection',
    phaseCode: 'A',
    phaseTitle: 'Client & Project',
    titleEn: 'Site Inspection Status & Date',
    titleBn: 'সাইট পরিদর্শনের অবস্থা ও তারিখ',
    instruction: 'Record whether site inspection and measurements have been completed.',
    ids: ['site_visit', 'visit_date'],
  });

  // ---------------- PHASE B: SCOPE & SITE ASSESSMENT ----------------
  pushSchemaStep({
    id: 'step_works',
    phaseCode: 'B',
    phaseTitle: 'Work Scope & Condition',
    titleEn: 'Which Works Are Needed?',
    titleBn: 'কী কী কাজ লাগবে?',
    instruction:
      'Select all required work categories. Detail steps for each selected work will appear next.',
    ids: ['works'],
    singleQuestionFocus: true,
  });

  pushSchemaStep({
    id: 'step_struct',
    phaseCode: 'B',
    phaseTitle: 'Work Scope & Condition',
    titleEn: 'Quotation Structure',
    titleBn: 'আলাদা কোটেশন, নাকি একটাই প্যাকেজ?',
    instruction:
      'Choose whether selected works should be grouped into Separate Parts (01, 02, 03) or One Package.',
    ids: ['struct'],
    singleQuestionFocus: true,
  });

  pushSchemaStep({
    id: 'step_surfaces',
    phaseCode: 'B',
    phaseTitle: 'Work Scope & Condition',
    titleEn: 'Affected / Surfaces to Be Treated',
    titleBn: 'যে সারফেসে কাজ হবে',
    instruction: 'Check all building surfaces included in this inspection.',
    ids: ['surfaces'],
    singleQuestionFocus: true,
  });

  pushSchemaStep({
    id: 'step_condition',
    phaseCode: 'B',
    phaseTitle: 'Work Scope & Condition',
    titleEn: 'Observed Surface Conditions',
    titleBn: 'সারফেসের বর্তমান অবস্থা',
    instruction: 'Check all defects or conditions observed during site inspection.',
    ids: ['condition'],
    singleQuestionFocus: true,
  });

  pushSchemaStep({
    id: 'step_diagnosis',
    phaseCode: 'B',
    phaseTitle: 'Work Scope & Condition',
    titleEn: 'Existing Coating & Problem Diagnosis',
    titleBn: 'আগের রঙ/কোটিং ও সমস্যার বিবরণ',
    instruction:
      'Note existing surface conditions, suspected leakage or dampness sources, and recommended treatment.',
    ids: ['existing', 'diagnosis'],
  });

  pushSchemaStep({
    id: 'step_scope_bounds',
    phaseCode: 'B',
    phaseTitle: 'Work Scope & Condition',
    titleEn: 'Options, Boundaries & Work Sequence',
    titleBn: 'বিকল্প, কাজের সীমা ও প্রস্তাবিত ধাপ',
    instruction:
      'Specify optional A/B packages, included boundaries, exclusions, and proposed work sequence.',
    ids: ['opts', 'included', 'excl', 'sequence'],
  });

  // ---------------- PHASE C: CONDITIONAL DETAIL STEPS ----------------
  if (workFlags.painting) {
    pushSchemaStep({
      id: 'step_paint_surface_prep',
      phaseCode: 'C',
      phaseTitle: 'Painting Details',
      titleEn: 'Painting Surfaces & Surface Preparation',
      titleBn: 'পেইন্টিং সারফেস ও প্রস্তুতি',
      instruction:
        'Describe wall, ceiling, wood, or metal locations and required scraping, sanding, or crack preparation.',
      ids: ['paint_surface', 'prep'],
    });
    pushSchemaStep({
      id: 'step_paint_materials',
      phaseCode: 'C',
      phaseTitle: 'Painting Details',
      titleEn: 'Paint Brand, Putty, Primer & Topcoat',
      titleBn: 'পেইন্ট ব্র্যান্ড, পুটি, প্রাইমার ও ফিনিশ পেইন্ট',
      instruction:
        'Specify exact paint brands, putty, primer/sealer, and topcoat products with coat counts.',
      ids: ['paint_brand', 'putty', 'primer', 'topcoat'],
    });
    pushSchemaStep({
      id: 'step_paint_schedule_colour',
      phaseCode: 'C',
      phaseTitle: 'Painting Details',
      titleEn: 'Complete Coat Schedule & Colour Details',
      titleBn: 'সম্পূর্ণ কোট শিডিউল ও কালার অনুমোদন',
      instruction:
        'Summarize the material-by-material coat schedule and colour code/approval responsibility.',
      ids: ['coat_schedule', 'colour'],
    });
    pushSchemaStep({
      id: 'step_paint_finish_method',
      phaseCode: 'C',
      phaseTitle: 'Painting Details',
      titleEn: 'Required Finish & Application Method',
      titleBn: 'কাঙ্ক্ষিত ফিনিশ ও প্রয়োগের পদ্ধতি',
      instruction: 'Select the required paint finish types and application methods.',
      ids: ['finish', 'method'],
    });
  }

  if (workFlags.waterproofing) {
    pushSchemaStep({
      id: 'step_wp_location',
      phaseCode: 'C',
      phaseTitle: 'Waterproofing Details',
      titleEn: 'Waterproofing Locations',
      titleBn: 'ওয়াটারপ্রুফিংয়ের স্থান',
      instruction: 'Select all areas requiring waterproofing treatment.',
      ids: ['wp_location'],
      singleQuestionFocus: true,
    });
    pushSchemaStep({
      id: 'step_wp_problem_area',
      phaseCode: 'C',
      phaseTitle: 'Waterproofing Details',
      titleEn: 'Leakage Source & Treatment Area',
      titleBn: 'লিকেজের বিবরণ ও ট্রিটমেন্ট এলাকা',
      instruction:
        'Describe leakage/dampness symptoms and enter measured waterproofing area with unit.',
      ids: ['wp_problem', 'wp_area'],
    });
    pushSchemaStep({
      id: 'step_wp_system',
      phaseCode: 'C',
      phaseTitle: 'Waterproofing Details',
      titleEn: 'Waterproofing System, Coats, Thickness & Prep',
      titleBn: 'সিস্টেম, লেয়ার ও কোট, পুরুত্ব এবং সারফেস প্রস্তুতি',
      instruction:
        'Specify waterproofing product/system, distinct layers and coats, thickness/coverage, and slope/crack prep.',
      ids: ['wp_system', 'wp_layers', 'wp_thickness', 'wp_prep'],
    });
    pushSchemaStep({
      id: 'step_wp_test',
      phaseCode: 'C',
      phaseTitle: 'Waterproofing Details',
      titleEn: 'Water / Ponding Test Requirements',
      titleBn: 'পানি / পন্ডিং টেস্ট',
      instruction:
        'Indicate whether a ponding water test is included and enter duration or acceptance notes if applicable.',
      ids: ['wp_test', 'wp_testnote'],
      extraKind: 'wp_ponding',
    });
  }

  if (workFlags.epoxy) {
    const ep = extraConfig.epoxyDetails as unknown as Record<string, string> | undefined;
    steps.push({
      id: 'step_epoxy_1',
      phaseCode: 'C',
      phaseTitle: 'Epoxy Details',
      titleEn: 'Epoxy Area, Substrate & Preparation',
      titleBn: 'ইপোক্সি কাজের স্থান, ফ্লোরের অবস্থা ও প্রস্তুতি',
      instruction:
        'Record epoxy application area, existing concrete condition, and grinding/degreasing prep.',
      questionIds: [],
      extraKind: 'epoxy_1',
      isOptional: true,
      isFilled: hasAnyStringValue(ep, ['locations', 'substrateCondition', 'surfacePrep']),
    });
    steps.push({
      id: 'step_epoxy_2',
      phaseCode: 'C',
      phaseTitle: 'Epoxy Details',
      titleEn: 'Epoxy System, Coats & Film Thickness',
      titleBn: 'ইপোক্সি সিস্টেম, কোট ও পুরুত্ব',
      instruction:
        'Specify selected epoxy product/system, primer/body/topcoats, and DFT thickness or anti-slip finish.',
      questionIds: [],
      extraKind: 'epoxy_2',
      isOptional: true,
      isFilled: hasAnyStringValue(ep, ['epoxySystem', 'primerBodyTopCoats', 'thicknessFinish']),
    });
    steps.push({
      id: 'step_epoxy_3',
      phaseCode: 'C',
      phaseTitle: 'Epoxy Details',
      titleEn: 'Epoxy Skirting, Mock-up & Curing Time',
      titleBn: 'ইপোক্সি স্কার্টিং, স্যাম্পল ও কিউরিং সময়',
      instruction:
        'Specify coving/skirting requirements, sample mock-up, and foot/heavy traffic curing time.',
      questionIds: [],
      extraKind: 'epoxy_3',
      isOptional: true,
      isFilled: hasAnyStringValue(ep, ['skirtingSample', 'curingTraffic']),
    });
  }

  if (workFlags.pu) {
    const pu = extraConfig.puDetails as unknown as Record<string, string> | undefined;
    steps.push({
      id: 'step_pu_1',
      phaseCode: 'C',
      phaseTitle: 'PU Coating Details',
      titleEn: 'PU Locations, Product & Preparation',
      titleBn: 'পিইউ কোটিংয়ের স্থান, পণ্য ও সারফেস প্রস্তুতি',
      instruction:
        'Enter PU coating locations, elastomeric/aliphatic PU system, and substrate preparation.',
      questionIds: [],
      extraKind: 'pu_1',
      isOptional: true,
      isFilled: hasAnyStringValue(pu, ['locations', 'systemProduct', 'substratePrep']),
    });
    steps.push({
      id: 'step_pu_2',
      phaseCode: 'C',
      phaseTitle: 'PU Coating Details',
      titleEn: 'PU Coats, Thickness & Curing / Ponding Test',
      titleBn: 'পিইউ স্তর, পুরুত্ব ও কিউরিং',
      instruction:
        'Specify PU layers/mesh reinforcement, dry film thickness/coverage, and curing or ponding test.',
      questionIds: [],
      extraKind: 'pu_2',
      isOptional: true,
      isFilled: hasAnyStringValue(pu, ['layers', 'thicknessCoverage', 'curingDetails']),
    });
  }

  if (workFlags.tile) {
    const td = extraConfig.tileDetails as unknown as Record<string, string> | undefined;
    steps.push({
      id: 'step_tile_1',
      phaseCode: 'C',
      phaseTitle: 'Tile Work Details',
      titleEn: 'Tile Locations, Leveling & Adhesive',
      titleBn: 'টাইল কাজের স্থান, লেভেলিং ও অ্যাডহেসিভ',
      instruction:
        'Specify tile locations, substrate leveling preparation, and mortar/adhesive or grout.',
      questionIds: [],
      extraKind: 'tile_1',
      isOptional: true,
      isFilled: hasAnyStringValue(td, ['locations', 'substratePrep', 'adhesiveOrMortar']),
    });
    steps.push({
      id: 'step_tile_2',
      phaseCode: 'C',
      phaseTitle: 'Tile Work Details',
      titleEn: 'Tile Spacers & Material Lifting',
      titleBn: 'স্পেসার, কাটিং ও ম্যাটেরিয়াল উত্তোলনের দায়িত্ব',
      instruction:
        'Note spacer/clip usage, cutting tools, and tile delivery/lifting responsibility.',
      questionIds: [],
      extraKind: 'tile_2',
      isOptional: true,
      isFilled: hasAnyStringValue(td, ['spacersClips', 'liftingResponsibility']),
    });
  }

  if (workFlags.salt) {
    steps.push({
      id: 'step_salt',
      phaseCode: 'C',
      phaseTitle: 'Specialized Work Details',
      titleEn: 'Salt, Fungus & Algae Treatment Details',
      titleBn: 'সল্ট, ফাঙ্গাস ও অ্যালগি ট্রিটমেন্ট',
      instruction:
        'Describe affected walls, scraping depth, chemical wash, and anti-fungal treatment notes.',
      questionIds: [],
      extraKind: 'salt',
      isOptional: true,
      isFilled: Boolean(extraConfig.specializedDetails?.saltTreatment?.trim()),
    });
  }

  if (workFlags.gypsum) {
    steps.push({
      id: 'step_gypsum',
      phaseCode: 'C',
      phaseTitle: 'Specialized Work Details',
      titleEn: 'Gypsum Work Details',
      titleBn: 'জিপসাম কাজের বিবরণ',
      instruction:
        'Specify ceiling/partition design, board thickness, framing, jointing, and finishing.',
      questionIds: [],
      extraKind: 'gypsum',
      isOptional: true,
      isFilled: Boolean(extraConfig.specializedDetails?.gypsumDetails?.trim()),
    });
  }

  if (workFlags.pvc) {
    steps.push({
      id: 'step_pvc',
      phaseCode: 'C',
      phaseTitle: 'Specialized Work Details',
      titleEn: 'PVC / WPC Work Details',
      titleBn: 'পিভিসি / ডব্লিউপিসি কাজের বিবরণ',
      instruction:
        'Specify panel locations, dimensions, profile thickness, frame fixing, and trim details.',
      questionIds: [],
      extraKind: 'pvc',
      isOptional: true,
      isFilled: Boolean(extraConfig.specializedDetails?.pvcWpcDetails?.trim()),
    });
  }

  if (workFlags.other || workFlags.roof || workFlags.repair || workFlags.ceiling) {
    steps.push({
      id: 'step_other',
      phaseCode: 'C',
      phaseTitle: 'Specialized Work Details',
      titleEn: 'Roof, Repair, Ceiling & Other Work Specs',
      titleBn: 'ছাদ, মেরামত, সিলিং ও অন্যান্য কাজের বিবরণ',
      instruction:
        'Specify area, system/type, coats, brand, and technical scope for Roof, Repair, Ceiling, or Other works.',
      questionIds: [],
      extraKind: 'other',
      isOptional: true,
      isFilled: Boolean(
        extraConfig.specializedDetails?.otherWorkDetails?.trim() ||
          Object.keys(extraConfig.v2Checklist?.simpleWorkSpecs || {}).length > 0,
      ),
    });
  }

  // ---------------- PHASE D: MATERIALS & RESPONSIBILITY ----------------
  pushSchemaStep({
    id: 'step_resp_matrix',
    phaseCode: 'D',
    phaseTitle: 'Materials & Responsibility',
    titleEn: 'Site Responsibility Allocation',
    titleBn: 'শ্রমিক, স্ক্যাফোল্ডিং, পানি-বিদ্যুৎ ও বর্জ্যের দায়িত্ব',
    instruction:
      'Tap an option to assign responsibility; tap again to leave unselected if not applicable.',
    ids: ['labour', 'scaf', 'util', 'waste'],
  });

  pushSchemaStep({
    id: 'step_mat_tools',
    phaseCode: 'D',
    phaseTitle: 'Materials & Responsibility',
    titleEn: 'Materials, Tools & Team Notes',
    titleBn: 'ম্যাটেরিয়াল, যন্ত্রপাতি ও টিমের বিবরণ',
    instruction:
      'Specify material supply responsibilities, tools/equipment ownership, and team productivity notes.',
    ids: ['mat', 'labournote'],
    extraKind: 'tools_mat',
    extraFilled: Boolean(extraConfig.toolsEquipmentResponsibility?.trim()),
  });

  pushSchemaStep({
    id: 'step_safety_access',
    phaseCode: 'D',
    phaseTitle: 'Materials & Responsibility',
    titleEn: 'Safety Equipment & Site Access',
    titleBn: 'সেফটি সরঞ্জাম ও সাইটে প্রবেশাধিকার',
    instruction:
      'Record PPE/safety arrangements, working access, furniture shifting, and surface protection.',
    ids: ['safety', 'access'],
  });

  // ---------------- PHASE E: QUALITY CONTROL & INSPECTION ----------------
  pushSchemaStep({
    id: 'step_moisture_photos',
    phaseCode: 'E',
    phaseTitle: 'QC & Inspection',
    titleEn: 'Moisture Meter Readings & Site Photos',
    titleBn: 'ময়েশ্চার মিটার রিডিং ও সাইটের ছবি',
    instruction:
      'Record moisture readings if measured and reference site photo file names.',
    ids: ['moisture', 'photos'],
    extraKind: 'moisture_note',
  });

  steps.push({
    id: 'step_qc_checklist',
    phaseCode: 'E',
    phaseTitle: 'QC & Inspection',
    titleEn: 'Quality Control Verification Checklist',
    titleBn: 'মান নিয়ন্ত্রণ ও পরিদর্শন চেকলিস্ট',
    instruction:
      'Check applicable quality control verification points and add any inspection remarks.',
    questionIds: [],
    extraKind: 'qc_checklist',
    isOptional: true,
    isFilled: Boolean(
      (extraConfig.qcDetails?.checks?.length || 0) > 0 ||
        extraConfig.qcDetails?.inspectionRemarks?.trim(),
    ),
  });

  // ---------------- PHASE F: SCHEDULE & PLANNING ----------------
  pushSchemaStep({
    id: 'step_schedule_dates',
    phaseCode: 'F',
    phaseTitle: 'Schedule & Planning',
    titleEn: 'Expected Start Date & Duration',
    titleBn: 'সম্ভাব্য শুরু ও কাজের সময়সীমা',
    instruction: 'Enter expected start date and estimated project duration.',
    ids: ['start', 'dur'],
  });

  pushSchemaStep({
    id: 'step_schedule_phasing',
    phaseCode: 'F',
    phaseTitle: 'Schedule & Planning',
    titleEn: 'Working Hours, Phasing & Delay Conditions',
    titleBn: 'কাজের সময়, ধাপ ও বিলম্ব-সংক্রান্ত শর্ত',
    instruction:
      'Specify permitted working hours/phasing and weather or site-readiness delay conditions.',
    ids: ['working', 'delay'],
  });

  // ---------------- PHASE G: MEASUREMENT, BOQ & PRICING ----------------
  pushSchemaStep({
    id: 'step_measure_basis',
    phaseCode: 'G',
    phaseTitle: 'Pricing & BOQ',
    titleEn: 'Measurement Basis & Wastage',
    titleBn: 'পরিমাপের ভিত্তি ও অপচয় হিসাব',
    instruction:
      'Select how measurements were obtained and note any wastage allowance if applicable.',
    ids: ['measure_status', 'wastage'],
  });

  pushSchemaStep({
    id: 'step_boq_items',
    phaseCode: 'G',
    phaseTitle: 'Pricing & BOQ',
    titleEn: 'Bill of Quantities & Pricing Engine',
    titleBn: 'কাজের তালিকা ও দর (ম্যানুয়াল / অটো-ক্যালকুলেট)',
    instruction:
      'Choose Manual Verbatim Mode (zero auto math) or Auto-Calculate Mode (V3.1) to compute item totals, per-flat, lump sum, discount, VAT & words.',
    ids: ['qty', 'rates', 'boq'],
    extraKind: 'boq_editor',
    extraFilled: boqRows.length > 0,
  });

  pushSchemaStep({
    id: 'step_price_display',
    phaseCode: 'G',
    phaseTitle: 'Pricing & BOQ',
    titleEn: 'Pricing Basis & Quotation Display',
    titleBn: 'মূল্য নির্ধারণের ভিত্তি ও প্রদর্শন ধরন',
    instruction:
      'Choose item-wise vs lump sum pricing and what pricing breakdown should appear in the quotation.',
    ids: ['price_basis', 'show'],
  });

  pushSchemaStep({
    id: 'step_manual_totals',
    phaseCode: 'G',
    phaseTitle: 'Pricing & BOQ',
    titleEn: 'Subtotal, Grand Total, Discount & Amount in Words',
    titleBn: 'সাবটোটাল, সর্বমোট, ডিসকাউন্ট ও কথায়',
    instruction:
      'In Manual Mode, entered values are preserved verbatim. In Auto-Calculate Mode, these totals update automatically from your packages.',
    ids: ['subtotal', 'grand', 'discount', 'words'],
  });

  pushSchemaStep({
    id: 'step_vat_charges',
    phaseCode: 'G',
    phaseTitle: 'Pricing & BOQ',
    titleEn: 'VAT / Tax & Additional Charges',
    titleBn: 'ভ্যাট/ট্যাক্স ও অতিরিক্ত চার্জ',
    instruction:
      'Select VAT/tax treatment and note any applicable tax basis or separate treatment charges.',
    ids: ['vat', 'taxnote'],
    extraKind: 'vat_charges',
    extraFilled: Boolean(extraConfig.additionalChargesText?.trim()),
  });

  // ---------------- PHASE H: TERMS & WARRANTY ----------------
  pushSchemaStep({
    id: 'step_payment_terms',
    phaseCode: 'H',
    phaseTitle: 'Terms & Warranty',
    titleEn: 'Quotation Validity & Payment Schedule',
    titleBn: 'মেয়াদ, পেমেন্ট পদ্ধতি ও সূচি',
    instruction:
      'Enter validity days, payment method, and milestone percentages or amounts.',
    ids: ['valid', 'pay', 'paynote'],
  });

  pushSchemaStep({
    id: 'step_warranty',
    phaseCode: 'H',
    phaseTitle: 'Terms & Warranty',
    titleEn: 'Warranty Coverage & Exclusions',
    titleBn: 'ওয়ারেন্টি ও শর্তাবলি',
    instruction:
      'Choose whether warranty applies. Period and exclusions expand when Yes or Separate is selected.',
    ids: showWarrantyDetails ? ['warr', 'warrnote', 'warr_excl'] : ['warr'],
    extraKind: 'warranty_conditional',
    singleQuestionFocus: !showWarrantyDetails,
  });

  pushSchemaStep({
    id: 'step_terms_conditions',
    phaseCode: 'H',
    phaseTitle: 'Terms & Warranty',
    titleEn: 'Commercial Terms & Client Acceptance',
    titleBn: 'বাণিজ্যিক শর্ত ও অনুমোদন বিবরণ',
    instruction:
      'Add variation/change-order terms, client acceptance notes, custom clauses, or facilities.',
    ids: ['terms', 'accept'],
    extraKind: 'terms_extra',
    extraFilled: Boolean(
      extraConfig.customTermsText?.trim() ||
        (extraConfig.showAdditionalFacilities &&
          extraConfig.additionalFacilitiesText?.trim()),
    ),
  });

  // ---------------- PHASE I: DOCUMENT SETTINGS ----------------
  pushSchemaStep({
    id: 'step_doc_format',
    phaseCode: 'I',
    phaseTitle: 'Document Settings',
    titleEn: 'Document Language, Length & Format',
    titleBn: 'ডকুমেন্টের ভাষা, দৈর্ঘ্য ও ফরম্যাট',
    instruction: 'Choose the output language, full/short mode, and preferred export format.',
    ids: ['lang', 'size', 'fmt'],
  });

  pushSchemaStep({
    id: 'step_doc_meta',
    phaseCode: 'I',
    phaseTitle: 'Document Settings',
    titleEn: 'Signatory, Area Code, Date & Final Notes',
    titleBn: 'স্বাক্ষরকারী, এলাকা কোড, তারিখ ও চূড়ান্ত নির্দেশনা',
    instruction:
      'Confirm signatory, reference area code, quotation date, template preset, and final instructions.',
    ids: ['signer', 'code', 'qdate', 'notes'],
    extraKind: 'doc_meta',
    extraFilled: Boolean(
      extraConfig.templatePreset && extraConfig.templatePreset !== 'auto',
    ),
  });

  // ---------------- CUSTOM QUESTIONS ADDED VIA SETTINGS -> FORM BUILDER ----------------
  for (const sec of formSections) {
    if (sec.disabled) continue;
    if (!showAllSteps && sec.conditionalWorkMatch && sec.conditionalWorkMatch.length > 0) {
      const matched =
        selectedWorks.length > 0 &&
        sec.conditionalWorkMatch.some((kw) =>
          selectedWorks.some((w) => w.toLowerCase().includes(kw.toLowerCase())),
        );
      if (!matched) continue;
    }
    const extras = sec.questions.filter(
      (q) => !q.disabled && !KNOWN_SCHEMA_IDS.has(q.id),
    );
    for (let i = 0; i < extras.length; i += 3) {
      const chunk = extras.slice(i, i + 3);
      steps.push({
        id: `step_custom_${sec.id}_${i}`,
        phaseCode: 'Custom',
        phaseTitle: sec.titleEn,
        titleEn: `${sec.titleEn} — Additional Fields`,
        titleBn: sec.titleBn,
        instruction: 'Complete any custom questions configured in Settings -> Form Builder.',
        questionIds: chunk.map((q) => q.id),
        extraKind: 'custom_group',
        customQuestions: chunk,
        singleQuestionFocus: chunk.length === 1,
        isOptional: !chunk.some((q) => q.required),
        isFilled: chunk.some((q) => isFilledAnswerValue(answers[q.id])),
      });
    }
  }

  // ---------------- FINAL REVIEW ALL ANSWERS STEP ----------------
  steps.push({
    id: 'step_review',
    phaseCode: 'Review',
    phaseTitle: 'Review & Generate',
    titleEn: 'Review All Answers Before Generation',
    titleBn: 'কোটেশন তৈরির আগে সব উত্তর যাচাই করুন',
    instruction:
      'Review all entered project, technical, and financial details below. Click Edit on any item to jump back to that step.',
    questionIds: [],
    extraKind: 'review',
    isOptional: true,
    isFilled: true,
  });

  return steps;
}
