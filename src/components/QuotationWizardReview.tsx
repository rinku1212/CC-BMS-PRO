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

    if (step.extraKind === 'boq_editor' && boqRows.length > 0) {
      boqRows.forEach((r, idx) => {
        rows.push({
          label: `BOQ #${idx + 1} (${splitOpt(r.partWork).en})`,
          value: `${r.description || '—'}${r.location ? ` · ${r.location}` : ''} | Qty: ${r.qty || '—'} ${r.unit} · Rate: ${r.rate || '—'} · Amount: ${r.amount || '—'}`,
        });
      });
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
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-[#0F3557] dark:text-white">
            Quotation Summary · {quotationNo || 'DRAFT'}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
            Client: {strVal(answers.client) || 'Not entered'} · {builtDoc.pages.length} estimated document pages · Manual financial values preserved verbatim
          </p>
        </div>
        <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
          <Check className="w-4 h-4" />
          {reviewableSteps.filter((s) => s.isFilled).length} of {reviewableSteps.length} steps filled
        </div>
      </div>

      {missingRequiredSteps.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50/80 dark:border-red-900 dark:bg-red-950/30 p-4 text-xs text-red-900 dark:text-red-200">
          <div className="font-bold mb-1.5">
            Required fields missing (needed before marking as Final):
          </div>
          <div className="flex flex-wrap gap-2">
            {missingRequiredSteps.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onEditStep(s.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-1.5 font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 min-h-[36px]"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Fix: {s.titleEn}
              </button>
            ))}
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-1.5 font-semibold mb-1">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Missing Field Notices (never auto-calculated or fabricated)
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Categorized Review List with Step-level Edit Actions */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
        {phaseGroups.map((group) => (
          <div key={group.key} className="py-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F26A10]">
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
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 px-4 py-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#0F3557] dark:text-white">
                          {step.titleEn}
                        </div>
                        {filledEntries.length === 0 && (
                          <div className="text-xs text-slate-400 mt-0.5">
                            Skipped / No answer entered
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditStep(step.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-[#0F3557] dark:text-slate-100 hover:border-[#F26A10] shrink-0 min-h-[38px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    </div>

                    {filledEntries.length > 0 && (
                      <dl className="mt-2.5 space-y-1.5 border-t border-slate-200/70 dark:border-slate-800 pt-2.5 text-xs">
                        {filledEntries.map((entry, idx) => (
                          <div
                            key={`${step.id}-${idx}`}
                            className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-3"
                          >
                            <dt className="font-medium text-slate-500 dark:text-slate-400">
                              {entry.label}
                            </dt>
                            <dd className="sm:col-span-2 text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">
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
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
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
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[46px]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onSaveDraft}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 min-h-[46px]"
          >
            <Save className="w-4 h-4" />
            {quotationId ? 'Save New Version' : 'Save Draft'}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={onSaveFinal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F3557] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0a2742] disabled:opacity-60 min-h-[46px]"
          >
            <Check className="w-4 h-4" />
            Save as Final
          </button>

          <button
            type="button"
            onClick={onOpenPreview}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F26A10] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#d95b09] min-h-[46px]"
          >
            <Eye className="w-4 h-4" />
            Preview Quotation
          </button>

          <button
            type="button"
            onClick={onDownloadDocx}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0F3557] dark:border-slate-600 px-4 py-2.5 text-sm font-semibold text-[#0F3557] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[46px]"
          >
            <FileDown className="w-4 h-4" />
            Download DOCX
          </button>
        </div>
      </div>
    </div>
  );
};
