import React from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  Eye,
  FileDown,
  Save,
} from 'lucide-react';
import {strVal} from '../lib/docModel';
import type {BuiltQuotationDoc} from '../lib/docModel';
import type {WizardStepDef} from '../lib/quotationWizardSteps';
import type {
  BoqRow,
  DocumentStatus,
  FormQuestion,
  QuotationAnswers,
  QuotationExtraConfig,
} from '../types';
import {calculateAutoQuotation, formatBdt} from '../lib/quotationMath';
import {splitOpt} from './ChecklistFormControls';

interface Props {
  steps: WizardStepDef[];
  qMap: Map<string, FormQuestion>;
  answers: QuotationAnswers;
  boqRows: BoqRow[];
  extraConfig: QuotationExtraConfig;
  refNumber: string;
  quotationNo: string;
  status: DocumentStatus;
  builtDoc: BuiltQuotationDoc;
  warnings: string[];
  quotationId: string | null;
  saving: boolean;
  versionNote: string;
  onChangeVersionNote: (val: string) => void;
  onEditStep: (stepId: string) => void;
  onSaveDraft: () => void;
  onSaveFinal: () => void;
  onOpenPreview: () => void;
  onDownloadDocx: () => void;
}

function formatAnswerDisplay(val: string | string[] | undefined): string {
  if (Array.isArray(val)) {
    return val.map((x) => splitOpt(x).en).join(', ');
  }
  return String(val || '').trim();
}

export const QuotationWizardReview: React.FC<Props> = ({
  steps,
  qMap,
  answers,
  boqRows,
  extraConfig,
  refNumber,
  quotationNo,
  status,
  builtDoc,
  warnings,
  quotationId,
  saving,
  versionNote,
  onChangeVersionNote,
  onEditStep,
  onSaveDraft,
  onSaveFinal,
  onOpenPreview,
  onDownloadDocx,
}) => {
  const reviewableSteps = steps.filter((s) => s.extraKind !== 'review');

  // Group steps by phaseCode + phaseTitle
  const phaseGroups: Array<{
    key: string;
    phaseCode: string;
    phaseTitle: string;
    items: WizardStepDef[];
  }> = [];

  for (const s of reviewableSteps) {
    const key = `${s.phaseCode}:${s.phaseTitle}`;
    let group = phaseGroups.find((g) => g.key === key);
    if (!group) {
      group = {
        key,
        phaseCode: s.phaseCode,
        phaseTitle: s.phaseTitle,
        items: [],
      };
      phaseGroups.push(group);
    }
    group.items.push(s);
  }

  function getExtraEntriesForStep(step: WizardStepDef): Array<{label: string; value: string}> {
    const rows: Array<{label: string; value: string}> = [];

    if (step.extraKind === 'setup') {
      if (refNumber.trim()) rows.push({label: 'Ref Number', value: refNumber});
      if (quotationNo.trim()) rows.push({label: 'Quotation No.', value: quotationNo});
      rows.push({label: 'Status', value: status});
      if (extraConfig.attentionPerson.trim()) {
        rows.push({label: 'Attention Person', value: extraConfig.attentionPerson});
      }
    }

    if (step.extraKind === 'per_flat_toggle' && extraConfig.perFlatDetails) {
      const pf = extraConfig.perFlatDetails;
      if (pf.totalFlats.trim()) rows.push({label: 'Total Flats', value: pf.totalFlats});
      if (pf.flatSizeSqft.trim()) rows.push({label: 'Approx. Flat Size', value: pf.flatSizeSqft});
      if (pf.floorSummary.trim()) rows.push({label: 'Floor / Unit Breakdown', value: pf.floorSummary});
      if (pf.floorWisePaymentNote.trim()) {
        rows.push({label: 'Floor-wise Payment', value: pf.floorWisePaymentNote});
      }
    }

    if (step.extraKind === 'epoxy_1' && extraConfig.epoxyDetails) {
      const e = extraConfig.epoxyDetails;
      if (e.locations.trim()) rows.push({label: 'Epoxy Area & Qty', value: e.locations});
      if (e.substrateCondition.trim()) rows.push({label: 'Substrate Condition', value: e.substrateCondition});
      if (e.surfacePrep.trim()) rows.push({label: 'Surface Preparation', value: e.surfacePrep});
    }
    if (step.extraKind === 'epoxy_2' && extraConfig.epoxyDetails) {
      const e = extraConfig.epoxyDetails;
      if (e.epoxySystem.trim()) rows.push({label: 'Epoxy System', value: e.epoxySystem});
      if (e.primerBodyTopCoats.trim()) rows.push({label: 'Primer / Body / Top Coats', value: e.primerBodyTopCoats});
      if (e.thicknessFinish.trim()) rows.push({label: 'Thickness & Finish', value: e.thicknessFinish});
    }
    if (step.extraKind === 'epoxy_3' && extraConfig.epoxyDetails) {
      const e = extraConfig.epoxyDetails;
      if (e.skirtingSample.trim()) rows.push({label: 'Skirting & Mock-up', value: e.skirtingSample});
      if (e.curingTraffic.trim()) rows.push({label: 'Curing & Traffic Open', value: e.curingTraffic});
    }

    if (step.extraKind === 'pu_1' && extraConfig.puDetails) {
      const p = extraConfig.puDetails;
      if (p.locations.trim()) rows.push({label: 'PU Locations', value: p.locations});
      if (p.systemProduct.trim()) rows.push({label: 'PU System & Product', value: p.systemProduct});
      if (p.substratePrep.trim()) rows.push({label: 'Substrate Preparation', value: p.substratePrep});
    }
    if (step.extraKind === 'pu_2' && extraConfig.puDetails) {
      const p = extraConfig.puDetails;
      if (p.layers.trim()) rows.push({label: 'Coats / Layers', value: p.layers});
      if (p.thicknessCoverage.trim()) rows.push({label: 'Thickness & Coverage', value: p.thicknessCoverage});
      if (p.curingDetails.trim()) rows.push({label: 'Curing & Ponding Test', value: p.curingDetails});
    }

    if (step.extraKind === 'tile_1' && extraConfig.tileDetails) {
      const t = extraConfig.tileDetails;
      if (t.locations.trim()) rows.push({label: 'Tile Locations', value: t.locations});
      if (t.substratePrep.trim()) rows.push({label: 'Substrate Prep', value: t.substratePrep});
      if (t.adhesiveOrMortar.trim()) rows.push({label: 'Mortar / Adhesive & Grout', value: t.adhesiveOrMortar});
    }
    if (step.extraKind === 'tile_2' && extraConfig.tileDetails) {
      const t = extraConfig.tileDetails;
      if (t.spacersClips.trim()) rows.push({label: 'Spacers & Cutting', value: t.spacersClips});
      if (t.liftingResponsibility.trim()) rows.push({label: 'Material Lifting', value: t.liftingResponsibility});
    }

    if (step.extraKind === 'salt' && extraConfig.specializedDetails?.saltTreatment.trim()) {
      rows.push({label: 'Salt / Fungus / Algae Notes', value: extraConfig.specializedDetails.saltTreatment});
    }
    if (step.extraKind === 'gypsum' && extraConfig.specializedDetails?.gypsumDetails.trim()) {
      rows.push({label: 'Gypsum Details', value: extraConfig.specializedDetails.gypsumDetails});
    }
    if (step.extraKind === 'pvc' && extraConfig.specializedDetails?.pvcWpcDetails.trim()) {
      rows.push({label: 'PVC / WPC Details', value: extraConfig.specializedDetails.pvcWpcDetails});
    }
    if (step.extraKind === 'other' && extraConfig.specializedDetails?.otherWorkDetails.trim()) {
      rows.push({label: 'Other Work Details', value: extraConfig.specializedDetails.otherWorkDetails});
    }

    if (step.extraKind === 'tools_mat' && extraConfig.toolsEquipmentResponsibility?.trim()) {
      rows.push({label: 'Tools & Equipment Responsibility', value: extraConfig.toolsEquipmentResponsibility});
    }

    if (step.extraKind === 'qc_checklist') {
      if ((extraConfig.qcDetails?.checks?.length || 0) > 0) {
        rows.push({label: 'QC Checkpoints', value: extraConfig.qcDetails!.checks.join(', ')});
      }
      if (extraConfig.qcDetails?.inspectionRemarks?.trim()) {
        rows.push({label: 'Inspection Remarks', value: extraConfig.qcDetails.inspectionRemarks});
      }
    }

    if (step.extraKind === 'boq_editor') {
      if (extraConfig.calcMode === 'auto' && extraConfig.autoCalcConfig) {
        const ac = extraConfig.autoCalcConfig;
        const sum = calculateAutoQuotation(ac, extraConfig.v2Checklist?.extraTreatments);
        rows.push({
          label: 'Pricing Engine',
          value: `Auto-Calculate (V3.1) · ${ac.packages.length} package(s)`,
        });
        rows.push({
          label: 'Subtotal / Discount / VAT',
          value: `BDT ${formatBdt(sum.subtotal)} · Discount: BDT ${formatBdt(sum.discount)} · VAT ${sum.vatPct}%: BDT ${formatBdt(sum.vatAmount)}`,
        });
        if (sum.extraTotal > 0 || sum.optionalTotal > 0) {
          rows.push({
            label: 'Extra / Optional Treatments',
            value: `Extra: BDT ${formatBdt(sum.extraTotal)} · Optional: BDT ${formatBdt(sum.optionalTotal)}`,
          });
        }
        if (ac.overrideTotal !== null && ac.overrideTotal !== undefined) {
          rows.push({
            label: 'Manual Override Total',
            value: `BDT ${formatBdt(ac.overrideTotal)}${ac.overrideReason ? ` (${ac.overrideReason})` : ''}`,
          });
        }
        rows.push({
          label: 'Calculated Grand Total',
          value: `BDT ${formatBdt(sum.finalGrandTotal)}`,
        });
        if (ac.wpTdsVerified) {
          rows.push({label: 'Waterproofing TDS', value: 'Verified'});
        }
      }
      if (boqRows.length > 0) {
        boqRows.forEach((r, idx) => {
          rows.push({
            label: `BOQ #${idx + 1} (${splitOpt(r.partWork).en})`,
            value: `${r.description || '—'}${r.location ? ` · ${r.location}` : ''} | Qty: ${r.qty || '—'} ${r.unit} · Rate: ${r.rate || '—'} · Amount: ${r.amount || '—'}`,
          });
        });
      }
    }

    if (step.extraKind === 'vat_charges' && extraConfig.additionalChargesText?.trim()) {
      rows.push({label: 'Treatment-wise Additional Charges', value: extraConfig.additionalChargesText});
    }

    if (step.extraKind === 'terms_extra') {
      if (extraConfig.customTermsText.trim()) {
        rows.push({label: 'Custom Commercial Clauses', value: extraConfig.customTermsText});
      }
      if (extraConfig.showAdditionalFacilities && extraConfig.additionalFacilitiesText?.trim()) {
        rows.push({label: 'Additional Client Facilities', value: extraConfig.additionalFacilitiesText});
      }
    }

    if (step.extraKind === 'doc_meta') {
      const v2 = extraConfig.v2Checklist;
      if (v2?.flatCount?.trim()) rows.push({label: 'Flats Count', value: v2.flatCount});
      if (v2?.buildingCondition?.trim()) rows.push({label: 'Building Condition', value: v2.buildingCondition});
      if (v2?.buildingAgeType?.trim() || v2?.buildingAgeYears?.trim()) {
        rows.push({
          label: 'Building Age',
          value: [v2.buildingAgeType, v2.buildingAgeYears ? `${v2.buildingAgeYears} yrs` : '']
            .filter(Boolean)
            .join(' · '),
        });
      }
      if (v2?.wpProducts && v2.wpProducts.length > 0) {
        rows.push({label: 'WP Products', value: v2.wpProducts.map((p) => splitOpt(p).en).join(', ')});
      }
      if (v2?.wpLocationMatrix && Object.keys(v2.wpLocationMatrix).length > 0) {
        const activeWp = Object.entries(v2.wpLocationMatrix)
          .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
          .map(([loc, arr]) => `${splitOpt(loc).en}: ${arr.map((f) => splitOpt(f).en).join(', ')}`);
        if (activeWp.length > 0) {
          rows.push({label: 'WP Location Matrix', value: activeWp.join(' | ')});
        }
      }
      if (v2?.extraTreatments && Object.keys(v2.extraTreatments).length > 0) {
        const activeTr = Object.entries(v2.extraTreatments)
          .filter(([, cfg]) => cfg && cfg.mode && cfg.mode !== 'None')
          .map(([k, cfg]) => `${k}: ${cfg.mode}${cfg.qty || cfg.rate ? ` (${cfg.qty || '0'} ${cfg.unit || ''} @ ${cfg.rate || '0'})` : ''}`);
        if (activeTr.length > 0) {
          rows.push({label: 'Extra Treatments', value: activeTr.join(' | ')});
        }
      }
      if (v2?.followupDate?.trim()) {
        rows.push({
          label: 'Scheduled Follow-up',
          value: [v2.followupDate, v2.nextAction, v2.followupNotes].filter(Boolean).join(' · '),
        });
      }
      if (extraConfig.templatePreset && extraConfig.templatePreset !== 'auto') {
        rows.push({label: 'Template Preset', value: extraConfig.templatePreset});
      }
      rows.push({
        label: 'Document Options',
        value: [
          'Page 1 Cover Letter (Always Included)',
          extraConfig.showWhyColourCat ? 'Why COLOUR CAT' : '',
          extraConfig.showWorkflow ? 'Work Methodology' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }

    return rows;
  }

  // Check missing required fields across active steps
  const missingRequiredSteps = reviewableSteps.filter((step) =>
    step.questionIds.some((id) => {
      const q = qMap.get(id);
      return Boolean(q?.required && !formatAnswerDisplay(answers[id]));
    }),
  );

  return (
    <div className="space-y-6">
      {/* Document Readiness & Non-Calculation Notices */}
      <div className="cc-card-2 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-[var(--cc-text)] break-words">
            Quotation Summary · {quotationNo || 'DRAFT'}
          </div>
          <p className="text-xs text-[var(--cc-text-2)] mt-0.5 tabular-nums break-words">
            Client: {strVal(answers.client) || 'Not entered'} · {builtDoc.pages.length} estimated document pages ·{' '}
            {extraConfig.calcMode === 'auto'
              ? 'Auto-Calculate (V3.1) totals synced on save'
              : 'Manual financial values preserved verbatim'}
          </p>
        </div>
        <div className="text-xs font-semibold text-[#168653] dark:text-[#27C98A] inline-flex items-center gap-1.5 shrink-0">
          <Check className="w-4 h-4" />
          {reviewableSteps.filter((s) => s.isFilled).length} of {reviewableSteps.length} steps filled
        </div>
      </div>

      {missingRequiredSteps.length > 0 && (
        <div className="rounded-xl border border-[#D83B50]/35 bg-[#D83B50]/10 p-4 text-xs text-[#D83B50] dark:text-[#FF5C70]">
          <div className="font-bold mb-1.5">
            Required fields missing (needed before marking as Final):
          </div>
          <div className="flex flex-wrap gap-2">
            {missingRequiredSteps.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onEditStep(s.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D83B50]/40 bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[#D83B50] dark:text-[#FF5C70] hover:opacity-90 min-h-[36px]"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Fix: {s.titleEn}
              </button>
            ))}
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-xl border border-[#B77910]/35 dark:border-[#FFB547]/35 bg-[#B77910]/10 dark:bg-[#FFB547]/10 p-4 text-xs text-[#B77910] dark:text-[#FFB547]">
          <div className="flex items-center gap-1.5 font-semibold mb-1">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {extraConfig.calcMode === 'auto'
              ? 'Missing Field Notices (sync or complete before issuing)'
              : 'Missing Field Notices (never auto-calculated or fabricated)'}
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[var(--cc-text-2)]">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Categorized Review List with Step-level Edit Actions */}
      <div className="divide-y divide-[var(--cc-border)] border-t border-b border-[var(--cc-border)]">
        {phaseGroups.map((group) => (
          <div key={group.key} className="py-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#1769E8] dark:text-[#00CFFF]">
              Section {group.phaseCode} · {group.phaseTitle}
            </h3>
            <div className="space-y-3">
              {group.items.map((step) => {
                const questionEntries = step.questionIds
                  .map((id) => {
                    const q = qMap.get(id);
                    if (!q || q.disabled) return null;
                    return {
                      id,
                      label: q.labelEn,
                      required: q.required,
                      value: formatAnswerDisplay(answers[id]),
                    };
                  })
                  .filter(Boolean) as Array<{
                  id: string;
                  label: string;
                  required?: boolean;
                  value: string;
                }>;

                const extraEntries = getExtraEntriesForStep(step);
                const allEntries = [...questionEntries.map((x) => ({label: x.label, value: x.value, required: x.required})), ...extraEntries.map((x) => ({...x, required: false}))];
                const filledEntries = allEntries.filter((e) => e.value.trim() !== '');

                return (
                  <div
                    key={step.id}
                    className="cc-card-2 px-4 py-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--cc-text)]">
                          {step.titleEn}
                        </div>
                        {filledEntries.length === 0 && (
                          <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                            Skipped / No answer entered
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditStep(step.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[#1769E8] dark:hover:border-[#00CFFF] shrink-0 min-h-[38px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    </div>

                    {filledEntries.length > 0 && (
                      <dl className="mt-2.5 space-y-1.5 border-t border-[var(--cc-border-subtle)] pt-2.5 text-xs">
                        {filledEntries.map((entry, idx) => (
                          <div
                            key={`${step.id}-${idx}`}
                            className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-3"
                          >
                            <dt className="font-medium text-[var(--cc-text-2)] min-w-0 break-words">
                              {entry.label}
                            </dt>
                            <dd className="sm:col-span-2 text-[var(--cc-text)] whitespace-pre-wrap break-words min-w-0">
                              {entry.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Version Note & Primary Generation / Save Actions */}
      <div className="space-y-4 pt-2">
        <div>
          <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
            Version Note (Optional)
          </label>
          <input
            type="text"
            value={versionNote}
            onChange={(e) => onChangeVersionNote(e.target.value)}
            placeholder={
              quotationId
                ? 'Describe what changed in this version...'
                : 'Initial inspection draft'
            }
            className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[46px]"
          />
        </div>

        <div className="grid grid-cols-1 min-[420px]:flex min-[420px]:flex-wrap min-[420px]:items-center min-[420px]:justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onSaveDraft}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2.5 text-sm font-semibold text-[var(--cc-text)] hover:border-[#1769E8] dark:hover:border-[#00CFFF] disabled:opacity-60 min-h-[46px]"
          >
            <Save className="w-4 h-4" />
            {quotationId ? 'Save New Version' : 'Save Draft'}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={onSaveFinal}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl cc-grad-emerald px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 min-h-[46px]"
          >
            <Check className="w-4 h-4" />
            Save as Final
          </button>

          <button
            type="button"
            onClick={onOpenPreview}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl cc-grad-blue px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 min-h-[46px]"
          >
            <Eye className="w-4 h-4" />
            Preview Quotation
          </button>

          <button
            type="button"
            onClick={onDownloadDocx}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#1769E8]/40 dark:border-[#00CFFF]/40 bg-[#1769E8]/10 dark:bg-[#1677FF]/15 px-4 py-2.5 text-sm font-semibold text-[#1769E8] dark:text-[#00CFFF] hover:opacity-90 min-h-[46px]"
          >
            <FileDown className="w-4 h-4" />
            Download DOCX
          </button>
        </div>
      </div>
    </div>
  );
};
