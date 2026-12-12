import type {
  BoqRow,
  FormSection,
  QuotationAnswers,
  QuotationExtraConfig,
  QuotationVersion,
} from '../types';

export type DiffStatus = 'added' | 'removed' | 'modified';

export interface FieldDiffItem {
  key: string;
  category: 'Metadata' | 'Client & Project' | 'Technical & Scope' | 'Financial (Manual)' | 'Document Options';
  label: string;
  oldValue: string;
  newValue: string;
  status: DiffStatus;
}

export interface BoqDiffItem {
  index: number;
  rowLabel: string;
  status: DiffStatus;
  oldRow?: BoqRow;
  newRow?: BoqRow;
  changedColumns: string[];
}

export interface QuotationVersionDiffResult {
  baseLabel: string;
  targetLabel: string;
  fieldDiffs: FieldDiffItem[];
  boqDiffs: BoqDiffItem[];
  totalChanges: number;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
}

const FINANCIAL_QUESTION_IDS = new Set([
  'price_basis',
  'measure_status',
  'show',
  'boq',
  'rates',
  'qty',
  'subtotal',
  'discount',
  'vat',
  'taxnote',
  'grand',
  'words',
  'pay',
  'paynote',
]);

function formatVal(val: string | string[] | boolean | undefined | null): string {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'boolean') return val ? 'Enabled' : 'Disabled';
  return String(val).trim();
}

export interface ComparableQuotationSnapshot {
  label: string;
  ref_number: string;
  quotation_no: string;
  quote_date: string;
  status: string;
  language: string;
  length_mode: string;
  format_pref: string;
  answers: QuotationAnswers;
  boq_rows: BoqRow[];
  extra_config: QuotationExtraConfig;
}

export function snapshotFromVersion(v: QuotationVersion): ComparableQuotationSnapshot {
  return {
    label: `Version ${v.version_number} (${v.status})`,
    ref_number: v.ref_number,
    quotation_no: v.quotation_no,
    quote_date: v.quote_date,
    status: v.status,
    language: v.language,
    length_mode: v.length_mode,
    format_pref: v.format_pref,
    answers: v.answers || {},
    boq_rows: Array.isArray(v.boq_rows) ? v.boq_rows : [],
    extra_config: v.extra_config,
  };
}

/**
 * Strictly read-only structural and textual comparison between two quotation snapshots.
 * Never performs financial calculations or modifies any stored values.
 */
export function compareQuotationSnapshots(
  base: ComparableQuotationSnapshot,
  target: ComparableQuotationSnapshot,
  formSections: FormSection[],
): QuotationVersionDiffResult {
  const fieldDiffs: FieldDiffItem[] = [];

  const pushDiff = (
    key: string,
    category: FieldDiffItem['category'],
    label: string,
    oldRaw: string | string[] | boolean | undefined | null,
    newRaw: string | string[] | boolean | undefined | null,
  ) => {
    const oldValue = formatVal(oldRaw);
    const newValue = formatVal(newRaw);
    if (oldValue === newValue) return;
    let status: DiffStatus = 'modified';
    if (!oldValue && newValue) status = 'added';
    else if (oldValue && !newValue) status = 'removed';
    fieldDiffs.push({key, category, label, oldValue, newValue, status});
  };

  // 1. Metadata
  pushDiff('meta_ref', 'Metadata', 'Reference Number', base.ref_number, target.ref_number);
  pushDiff('meta_qno', 'Metadata', 'Quotation No.', base.quotation_no, target.quotation_no);
  pushDiff('meta_date', 'Metadata', 'Quotation Date', base.quote_date, target.quote_date);
  pushDiff('meta_status', 'Metadata', 'Status', base.status, target.status);
  pushDiff('meta_lang', 'Metadata', 'Language Mode', base.language, target.language);
  pushDiff('meta_len', 'Metadata', 'Length Mode', base.length_mode, target.length_mode);
  pushDiff('meta_fmt', 'Metadata', 'Preferred Format', base.format_pref, target.format_pref);

  // 2. Question answers mapped to form schema labels
  const seenQuestionIds = new Set<string>();
  for (const sec of formSections) {
    for (const q of sec.questions) {
      seenQuestionIds.add(q.id);
      let category: FieldDiffItem['category'] = 'Technical & Scope';
      if (sec.id === 'sec_client_project') category = 'Client & Project';
      else if (FINANCIAL_QUESTION_IDS.has(q.id)) category = 'Financial (Manual)';

      pushDiff(
        `q_${q.id}`,
        category,
        q.labelEn,
        base.answers[q.id],
        target.answers[q.id],
      );
    }
  }

  // Catch any custom or legacy answer keys not in current schema
  const extraKeys = new Set([
    ...Object.keys(base.answers || {}),
    ...Object.keys(target.answers || {}),
  ]);
  for (const k of extraKeys) {
    if (seenQuestionIds.has(k)) continue;
    pushDiff(
      `q_${k}`,
      FINANCIAL_QUESTION_IDS.has(k) ? 'Financial (Manual)' : 'Technical & Scope',
      k,
      base.answers[k],
      target.answers[k],
    );
  }

  // 3. Extra Config / Options
  pushDiff('opt_cover', 'Document Options', 'Include Cover Letter', base.extra_config?.showCoverLetter, target.extra_config?.showCoverLetter);
  pushDiff('opt_workflow', 'Document Options', 'Include Work Methodology', base.extra_config?.showWorkflow, target.extra_config?.showWorkflow);
  pushDiff('opt_why', 'Document Options', 'Include Why COLOUR CAT', base.extra_config?.showWhyColourCat, target.extra_config?.showWhyColourCat);
  pushDiff('opt_attn', 'Document Options', 'Attention Person', base.extra_config?.attentionPerson, target.extra_config?.attentionPerson);
  pushDiff('opt_terms', 'Document Options', 'Additional Custom Terms', base.extra_config?.customTermsText, target.extra_config?.customTermsText);
  pushDiff('opt_tools', 'Document Options', 'Tools & Equipment Responsibility', base.extra_config?.toolsEquipmentResponsibility, target.extra_config?.toolsEquipmentResponsibility);
  pushDiff('opt_charges', 'Document Options', 'Additional Charges', base.extra_config?.additionalChargesText, target.extra_config?.additionalChargesText);
  pushDiff('opt_tile_loc', 'Document Options', 'Tile Locations', base.extra_config?.tileDetails?.locations, target.extra_config?.tileDetails?.locations);
  pushDiff('opt_tile_sub', 'Document Options', 'Tile Substrate Prep', base.extra_config?.tileDetails?.substratePrep, target.extra_config?.tileDetails?.substratePrep);
  pushDiff('opt_tile_adh', 'Document Options', 'Tile Mortar / Adhesive', base.extra_config?.tileDetails?.adhesiveOrMortar, target.extra_config?.tileDetails?.adhesiveOrMortar);
  pushDiff('opt_tile_sp', 'Document Options', 'Tile Spacers / Clips', base.extra_config?.tileDetails?.spacersClips, target.extra_config?.tileDetails?.spacersClips);
  pushDiff('opt_tile_lift', 'Document Options', 'Tile Material Lifting', base.extra_config?.tileDetails?.liftingResponsibility, target.extra_config?.tileDetails?.liftingResponsibility);
  pushDiff('opt_pu_loc', 'Technical & Scope', 'PU Application Locations', base.extra_config?.puDetails?.locations, target.extra_config?.puDetails?.locations);
  pushDiff('opt_pu_sys', 'Technical & Scope', 'PU System & Product', base.extra_config?.puDetails?.systemProduct, target.extra_config?.puDetails?.systemProduct);
  pushDiff('opt_epoxy_loc', 'Technical & Scope', 'Epoxy Application Locations', base.extra_config?.epoxyDetails?.locations, target.extra_config?.epoxyDetails?.locations);
  pushDiff('opt_epoxy_sys', 'Technical & Scope', 'Epoxy System & Product', base.extra_config?.epoxyDetails?.epoxySystem, target.extra_config?.epoxyDetails?.epoxySystem);
  pushDiff('opt_qc_checks', 'Technical & Scope', 'QC & Inspection Checks', base.extra_config?.qcDetails?.checks, target.extra_config?.qcDetails?.checks);
  pushDiff('opt_qc_rem', 'Technical & Scope', 'Inspection Remarks', base.extra_config?.qcDetails?.inspectionRemarks, target.extra_config?.qcDetails?.inspectionRemarks);
  pushDiff(
    'opt_edited_doc',
    'Document Options',
    'Word-Editor Customized Document',
    base.extra_config?.editedDocument
      ? `Edited (${base.extra_config.editedDocument.pages.length} page(s), ${base.extra_config.editedDocument.pageSize} ${base.extra_config.editedDocument.orientation})`
      : '',
    target.extra_config?.editedDocument
      ? `Edited (${target.extra_config.editedDocument.pages.length} page(s), ${target.extra_config.editedDocument.pageSize} ${target.extra_config.editedDocument.orientation})`
      : '',
  );

  // 4. BOQ rows comparison (positional + id matching, verbatim string compare)
  const boqDiffs: BoqDiffItem[] = [];
  const maxRows = Math.max(base.boq_rows.length, target.boq_rows.length);
  for (let i = 0; i < maxRows; i++) {
    const oldRow = base.boq_rows[i];
    const newRow = target.boq_rows[i];
    if (!oldRow && newRow) {
      boqDiffs.push({
        index: i + 1,
        rowLabel: newRow.description || `BOQ Row #${i + 1}`,
        status: 'added',
        newRow,
        changedColumns: ['Added row'],
      });
    } else if (oldRow && !newRow) {
      boqDiffs.push({
        index: i + 1,
        rowLabel: oldRow.description || `BOQ Row #${i + 1}`,
        status: 'removed',
        oldRow,
        changedColumns: ['Removed row'],
      });
    } else if (oldRow && newRow) {
      const changedColumns: string[] = [];
      if (oldRow.partWork.trim() !== newRow.partWork.trim()) changedColumns.push('Category');
      if (oldRow.description.trim() !== newRow.description.trim()) changedColumns.push('Description');
      if ((oldRow.location || '').trim() !== (newRow.location || '').trim()) changedColumns.push('Location');
      if (oldRow.specification.trim() !== newRow.specification.trim()) changedColumns.push('Specification');
      if (oldRow.unit.trim() !== newRow.unit.trim()) changedColumns.push('Unit');
      if (oldRow.qty.trim() !== newRow.qty.trim()) changedColumns.push('Qty');
      if (oldRow.rate.trim() !== newRow.rate.trim()) changedColumns.push('Rate');
      if (oldRow.amount.trim() !== newRow.amount.trim()) changedColumns.push('Amount');
      if ((oldRow.notes || '').trim() !== (newRow.notes || '').trim()) changedColumns.push('Notes');
      if (changedColumns.length > 0) {
        boqDiffs.push({
          index: i + 1,
          rowLabel: newRow.description || oldRow.description || `BOQ Row #${i + 1}`,
          status: 'modified',
          oldRow,
          newRow,
          changedColumns,
        });
      }
    }
  }

  const allStatuses = [...fieldDiffs.map((f) => f.status), ...boqDiffs.map((b) => b.status)];
  return {
    baseLabel: base.label,
    targetLabel: target.label,
    fieldDiffs,
    boqDiffs,
    totalChanges: allStatuses.length,
    addedCount: allStatuses.filter((s) => s === 'added').length,
    removedCount: allStatuses.filter((s) => s === 'removed').length,
    modifiedCount: allStatuses.filter((s) => s === 'modified').length,
  };
}
