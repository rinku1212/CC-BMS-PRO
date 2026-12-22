import React from 'react';
import type {
  ExtraTreatmentConfig,
  PackageTermsConfig,
  QuotationExtraConfig,
  V2ChecklistData,
} from '../types';
import {normalizeDigits} from '../lib/quotationMath';
import {splitOpt} from './ChecklistFormControls';

export const V2_UNITS = [
  'Sq. Ft.',
  'Sq. Meter',
  'Running Ft. (RFT)',
  'Piece',
  'Set',
  'Job / Lump Sum',
  'Custom',
];

export const V2_WP_PRODUCTS = [
  'Fiber paint / ফাইবার পেইন্ট',
  'Roof waterproofing coating / রুফ ওয়াটারপ্রুফিং কোটিং',
  'Crack filling / ক্র্যাক ফিলিং',
  '2K cementitious waterproofing / ২কে সিমেন্টিশাস ওয়াটারপ্রুফিং',
  'Slate finish / স্লেট ফিনিশ',
  'Silicone finish / সিলিকন ফিনিশ',
  'Acrylic waterproofing coating / অ্যাক্রিলিক ওয়াটারপ্রুফিং কোটিং',
  'Elastomeric waterproofing / ইলাস্টোমেরিক ওয়াটারপ্রুফিং',
  'PU waterproofing coating / পিইউ ওয়াটারপ্রুফিং কোটিং',
  'Bituminous waterproofing / বিটুমিনাস ওয়াটারপ্রুফিং',
  'Cementitious waterproofing / সিমেন্টিশাস ওয়াটারপ্রুফিং',
  'Waterproofing membrane / ওয়াটারপ্রুফিং মেমব্রেন',
  'Custom / Other / কাস্টম / অন্যান্য',
];

export const V2_WP_LOCATIONS = [
  'Roof / Terrace',
  'Bathroom',
  'Toilet',
  'Balcony',
  'Water tank',
  'Basement',
  'External wall',
  'Other',
];

export const V2_WP_TREATMENTS = [
  'Crack repair & filling / ক্র্যাক মেরামত ও ফিলিং',
  'Joint sealing / জয়েন্ট সিলিং',
  'Expansion joint treatment / এক্সপ্যানশন জয়েন্ট ট্রিটমেন্ট',
  'Leakage treatment / লিকেজ ট্রিটমেন্ট',
  'Damp proof treatment / ড্যাম্প প্রুফ ট্রিটমেন্ট',
  'Surface preparation / সারফেস প্রস্তুতি',
  'Primer application / প্রাইমার অ্যাপ্লিকেশন',
  'Protective top coat / প্রোটেক্টিভ টপ কোট',
  'Drainage outlet treatment / ড্রেনেজ আউটলেট ট্রিটমেন্ট',
];

export const V2_EXTRA_TREATMENTS = [
  {key: 'salt', label: 'Salt Wash / সল্ট ওয়াশ'},
  {key: 'fun', label: 'Fungicidal / ফাঙ্গিসাইডাল'},
  {key: 'alg', label: 'Algae Treatment / শ্যাওলা ট্রিটমেন্ট'},
  {key: 'crk', label: 'Crack Treatment / ক্র্যাক ট্রিটমেন্ট'},
  {key: 'pol', label: 'Repair Polymer / রিপেয়ার পলিমার'},
];

export function buildFloorOptions(floorCountStr: string): string[] {
  const n = Math.max(1, Math.min(60, parseInt(floorCountStr || '1', 10) || 1));
  const out = ['Ground / নিচতলা'];
  for (let i = 1; i < n; i++) {
    out.push(`Floor ${i} / ${i} তলা`);
  }
  out.push('Roof / ছাদ');
  return out;
}

export function patchV2(
  extraConfig: QuotationExtraConfig,
  setExtraConfig: React.Dispatch<React.SetStateAction<QuotationExtraConfig>>,
  updater: (prev: V2ChecklistData) => V2ChecklistData,
) {
  setExtraConfig((prev) => ({
    ...prev,
    v2Checklist: updater(prev.v2Checklist || {}),
  }));
}

function toggleArrayItem(arr: string[] | undefined, val: string): string[] {
  const list = arr || [];
  return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
}

interface ChipRowProps {
  label: string;
  options: string[];
  selected: string | string[] | undefined;
  multi?: boolean;
  onSelect: (opt: string) => void;
}

const ChipRow: React.FC<ChipRowProps> = ({label, options, selected, multi, onSelect}) => {
  const isSelected = (opt: string) =>
    multi
      ? Array.isArray(selected) && selected.includes(opt)
      : selected === opt;
  return (
    <div>
      <div className="text-xs font-semibold text-[var(--cc-text)] mb-1.5">
        {label}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const on = isSelected(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onSelect(opt)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[38px] ${
                on
                  ? 'border-[#1769E8] dark:border-[#00CFFF] bg-[#1769E8]/14 dark:bg-[#1677FF]/22 text-[#1769E8] dark:text-[#F5F7FC] font-semibold'
                  : 'border-[var(--cc-border)] bg-[var(--cc-surface)] text-[var(--cc-text-2)] hover:border-[#1769E8]/60 dark:hover:border-[#00CFFF]/60 hover:text-[var(--cc-text)]'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const V2ClientBuildingExtras: React.FC<{
  v2: V2ChecklistData;
  onChange: (updater: (prev: V2ChecklistData) => V2ChecklistData) => void;
}> = ({v2, onChange}) => {
  return (
    <div className="space-y-4 pt-3 border-t border-[var(--cc-border-subtle)]">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
            Project Location (used in exported file name) / প্রজেক্ট লোকেশন
          </label>
          <input
            type="text"
            value={v2.locationSlug || ''}
            onChange={(e) => onChange((p) => ({...p, locationSlug: e.target.value}))}
            placeholder="e.g. Nasirabad / Khulshi / Agrabad"
            className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[44px]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
            Number of Flats (for Per-Flat projects) / ফ্ল্যাট সংখ্যা
          </label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={v2.flatCount || ''}
            onChange={(e) => onChange((p) => ({...p, flatCount: e.target.value}))}
            placeholder="e.g. 12"
            className={`cc-input w-full px-3.5 py-2.5 text-sm font-mono min-h-[44px] ${
              v2.flatCount && !/^\d+$/.test(normalizeDigits(v2.flatCount).trim())
                ? '!border-[#D83B50] dark:!border-[#FF5C70] ring-1 ring-[#D83B50]/40'
                : ''
            }`}
          />
          {v2.flatCount && !/^\d+$/.test(normalizeDigits(v2.flatCount).trim()) && (
            <p className="mt-1 text-[11px] text-[#D83B50] dark:text-[#FF5C70]">
              Enter a whole number (e.g. 8 or 12).
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ChipRow
          label="Building Condition / ভবনের অবস্থা"
          options={['Good / ভালো', 'Average / মাঝারি', 'Poor / খারাপ']}
          selected={v2.buildingCondition}
          onSelect={(opt) =>
            onChange((p) => ({
              ...p,
              buildingCondition: p.buildingCondition === opt ? '' : opt,
            }))
          }
        />
        <ChipRow
          label="Building Age / ভবন"
          options={['New construction / নতুন নির্মাণ', 'Existing / পুরাতন']}
          selected={v2.buildingAgeType}
          onSelect={(opt) =>
            onChange((p) => ({
              ...p,
              buildingAgeType: p.buildingAgeType === opt ? '' : opt,
            }))
          }
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
            Building Age (Years) / ভবনের বয়স (বছর)
          </label>
          <input
            type="text"
            value={v2.buildingAgeYears || ''}
            onChange={(e) => onChange((p) => ({...p, buildingAgeYears: e.target.value}))}
            placeholder="e.g. 8 years"
            className="cc-input w-full px-3.5 py-2.5 text-sm min-h-[44px]"
          />
        </div>
        <ChipRow
          label="Floor Count Confirmed on Site? / তলা সংখ্যা সাইটে নিশ্চিত?"
          options={['Yes / হ্যাঁ', 'No / না']}
          selected={v2.floorCountConfirmed}
          onSelect={(opt) =>
            onChange((p) => ({
              ...p,
              floorCountConfirmed: p.floorCountConfirmed === opt ? '' : opt,
            }))
          }
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
          Inspection Remarks / ইন্সপেকশন মন্তব্য
        </label>
        <textarea
          rows={2}
          value={v2.inspectionRemarks || ''}
          onChange={(e) => onChange((p) => ({...p, inspectionRemarks: e.target.value}))}
          placeholder="Site access notes, moisture observations, or client instructions..."
          className="cc-input w-full px-3.5 py-2 text-sm"
        />
      </div>
    </div>
  );
};

export const V2PackageAllocationPanel: React.FC<{
  selectedWorks: string[];
  v2: V2ChecklistData;
  onChange: (updater: (prev: V2ChecklistData) => V2ChecklistData) => void;
}> = ({selectedWorks, v2, onChange}) => {
  if (selectedWorks.length === 0) return null;
  const hasInt = selectedWorks.some((w) => w.toLowerCase().includes('interior'));
  const hasExt = selectedWorks.some((w) => w.toLowerCase().includes('exterior'));

  return (
    <div className="space-y-4 pt-3 border-t border-[var(--cc-border-subtle)]">
      <ChipRow
        label="Package Mode (v2 Checklist) / প্যাকেজ"
        options={['Separate packages', 'One package (lump sum)']}
        selected={v2.packageMode || 'Separate packages'}
        onSelect={(opt) =>
          onChange((p) => ({
            ...p,
            packageMode: opt as V2ChecklistData['packageMode'],
          }))
        }
      />

      {v2.packageMode !== 'One package (lump sum)' && hasInt && hasExt && (
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--cc-text)] cursor-pointer min-h-[38px]">
          <input
            type="checkbox"
            checked={Boolean(v2.combineInteriorExterior)}
            onChange={(e) =>
              onChange((p) => ({...p, combineInteriorExterior: e.target.checked}))
            }
            className="h-4 w-4 rounded border-[var(--cc-border)]"
          />
          <span>Interior &amp; Exterior together in one package / ইন্টেরিয়র ও এক্সটেরিয়র একই প্যাকেজে</span>
        </label>
      )}

      {v2.packageMode !== 'One package (lump sum)' && selectedWorks.length > 1 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--cc-text-2)]">
            Assign Package Number (1–4) per Work / কাজের প্যাকেজ নম্বর
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {selectedWorks.map((w) => {
              const pkg = v2.workPackageMap?.[w] || '1';
              return (
                <div
                  key={w}
                  className="flex flex-wrap items-center justify-between gap-2 cc-card-2 px-3 py-2"
                >
                  <span className="text-xs font-medium text-[var(--cc-text)] truncate min-w-0">
                    {splitOpt(w).en}
                  </span>
                  <div className="flex gap-1.5 shrink-0">
                    {['1', '2', '3', '4'].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() =>
                          onChange((p) => ({
                            ...p,
                            workPackageMap: {...(p.workPackageMap || {}), [w]: num},
                          }))
                        }
                        className={`w-9 h-9 sm:w-7 sm:h-7 rounded-lg text-xs font-bold ${
                          pkg === num
                            ? 'cc-grad-blue text-white'
                            : 'bg-[var(--cc-surface)] border border-[var(--cc-border)] text-[var(--cc-text-2)]'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const V2ExtraTreatmentsMatrix: React.FC<{
  workKey: string;
  v2: V2ChecklistData;
  onChange: (updater: (prev: V2ChecklistData) => V2ChecklistData) => void;
}> = ({workKey, v2, onChange}) => {
  const treatments = v2.extraTreatments || {};
  return (
    <div className="space-y-3 pt-3 border-t border-[var(--cc-border-subtle)]">
      <div className="text-xs font-bold text-[#1769E8] dark:text-[#00CFFF]">
        Extra Treatments (Manual verbatim in Manual Mode; auto-added in Auto-Calculate) / এক্সট্রা ট্রিটমেন্ট
      </div>
      <div className="space-y-2.5">
        {V2_EXTRA_TREATMENTS.map((tr) => {
          const mapKey = `${workKey}_${tr.key}`;
          const cur: ExtraTreatmentConfig = treatments[mapKey] || {
            mode: 'None',
            unit: 'Sq. Ft.',
            rate: '',
            qty: '',
          };
          const updateRow = (patch: Partial<ExtraTreatmentConfig>) =>
            onChange((p) => ({
              ...p,
              extraTreatments: {
                ...(p.extraTreatments || {}),
                [mapKey]: {...cur, ...patch},
              },
            }));

          return (
            <div
              key={tr.key}
              className="cc-card-2 p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--cc-text)]">
                  {tr.label}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(['None', 'Included', 'Extra', 'Optional'] as const).map((md) => (
                    <button
                      key={md}
                      type="button"
                      onClick={() => updateRow({mode: md})}
                      className={`rounded-lg px-2.5 py-1.5 sm:py-1 text-[11px] font-semibold border min-h-[36px] sm:min-h-0 ${
                        (cur.mode || 'None') === md
                          ? 'cc-grad-blue border-transparent text-white'
                          : 'bg-[var(--cc-surface)] border-[var(--cc-border)] text-[var(--cc-text-2)]'
                      }`}
                    >
                      {md}
                    </button>
                  ))}
                </div>
              </div>
              {(cur.mode === 'Extra' || cur.mode === 'Optional') && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <select
                    aria-label={`${tr.label} unit`}
                    value={cur.unit || 'Sq. Ft.'}
                    onChange={(e) => updateRow({unit: e.target.value})}
                    className="cc-input px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    {V2_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`${tr.label} manual quantity`}
                    value={cur.qty || ''}
                    onChange={(e) => updateRow({qty: e.target.value})}
                    placeholder="Manual Qty"
                    className="cc-input px-2.5 py-2 text-xs font-mono min-h-[40px]"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`${tr.label} manual rate`}
                    value={cur.rate || ''}
                    onChange={(e) => updateRow({rate: e.target.value})}
                    placeholder="Manual Rate (BDT)"
                    className="cc-input px-2.5 py-2 text-xs font-mono min-h-[40px]"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const V2WaterproofingMatrixPanel: React.FC<{
  floorsStr: string;
  v2: V2ChecklistData;
  onChange: (updater: (prev: V2ChecklistData) => V2ChecklistData) => void;
  onSyncMaterialBy?: (matVal: string) => void;
}> = ({floorsStr, v2, onChange, onSyncMaterialBy}) => {
  const floorOpts = buildFloorOptions(floorsStr);
  const selectedProducts = v2.wpProducts || [];
  const selectedLocs = v2.wpLocationMatrix ? Object.values(v2.wpLocationMatrix).flat() : [];

  return (
    <div className="space-y-4 pt-3 border-t border-[var(--cc-border-subtle)]">
      <ChipRow
        label="Waterproofing Arrangement / ব্যবস্থা"
        options={['Supply & apply / সরবরাহ ও প্রয়োগ', 'Apply only / শুধু প্রয়োগ', 'Supply only / শুধু সরবরাহ']}
        selected={v2.wpArrangement}
        onSelect={(opt) => {
          onChange((p) => ({...p, wpArrangement: p.wpArrangement === opt ? '' : opt}));
          if (onSyncMaterialBy) {
            if (opt.startsWith('Apply only')) onSyncMaterialBy('Client / ক্লায়েন্ট');
            else onSyncMaterialBy('COLOUR CAT / কালার ক্যাট');
          }
        }}
      />

      <ChipRow
        label="Floors Included (Waterproofing) / কোন ফ্লোরে"
        options={floorOpts}
        selected={v2.workFloorsMap?.wp || []}
        multi
        onSelect={(opt) =>
          onChange((p) => ({
            ...p,
            workFloorsMap: {
              ...(p.workFloorsMap || {}),
              wp: toggleArrayItem(p.workFloorsMap?.wp, opt),
            },
          }))
        }
      />

      <ChipRow
        label="WP Products / Systems (Multiple) / প্রোডাক্ট / সিস্টেম"
        options={V2_WP_PRODUCTS}
        selected={selectedProducts}
        multi
        onSelect={(opt) =>
          onChange((p) => ({...p, wpProducts: toggleArrayItem(p.wpProducts, opt)}))
        }
      />

      <ChipRow
        label="WP Treatments / Preparations (Multiple) / ট্রিটমেন্ট ও প্রস্তুতি"
        options={V2_WP_TREATMENTS}
        selected={v2.wpTreatments || []}
        multi
        onSelect={(opt) =>
          onChange((p) => ({...p, wpTreatments: toggleArrayItem(p.wpTreatments, opt)}))
        }
      />

      {selectedProducts.length > 0 && (
        <div className="cc-card-2 p-3 space-y-2.5">
          <div className="text-xs font-bold text-[var(--cc-text)]">
            Product → Location Applicability Matrix (Where each product applies)
          </div>
          {selectedProducts.map((prod) => (
            <div key={prod} className="space-y-1">
              <div className="text-[11px] font-semibold text-[var(--cc-text-2)]">
                {splitOpt(prod).en}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {V2_WP_LOCATIONS.map((loc) => {
                  const mapped = v2.wpLocationMatrix?.[prod] || [];
                  const on = mapped.includes(loc);
                  return (
                    <button
                      key={loc}
                      type="button"
                      onClick={() =>
                        onChange((p) => ({
                          ...p,
                          wpLocationMatrix: {
                            ...(p.wpLocationMatrix || {}),
                            [prod]: toggleArrayItem(p.wpLocationMatrix?.[prod], loc),
                          },
                        }))
                      }
                      className={`rounded-lg border px-2.5 sm:px-2 py-1.5 sm:py-1 text-[11px] min-h-[36px] sm:min-h-0 ${
                        on
                          ? 'cc-grad-blue border-transparent text-white font-semibold'
                          : 'border-[var(--cc-border)] bg-[var(--cc-surface)] text-[var(--cc-text-2)]'
                      }`}
                    >
                      {loc}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {selectedLocs.length === 0 && (
            <p className="text-[11px] text-[var(--cc-text-muted)]">
              Tap locations above to map where each selected waterproofing product applies.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ChipRow
          label="WP Brand / ব্র্যান্ড"
          options={['Nippon', 'Sika', 'Fosroc', 'Other']}
          selected={v2.wpBrand}
          onSelect={(opt) => onChange((p) => ({...p, wpBrand: p.wpBrand === opt ? '' : opt}))}
        />
        <ChipRow
          label="Coats / কোট"
          options={['1', '2', '3']}
          selected={v2.wpCoats}
          onSelect={(opt) => onChange((p) => ({...p, wpCoats: p.wpCoats === opt ? '' : opt}))}
        />
        <ChipRow
          label="Protective Screed Under Tile by Us? / টাইলের নিচে পুডিং?"
          options={['Yes', 'No']}
          selected={v2.wpProtectiveScreed}
          onSelect={(opt) =>
            onChange((p) => ({...p, wpProtectiveScreed: p.wpProtectiveScreed === opt ? '' : opt}))
          }
        />
        <ChipRow
          label="Old Tile Removal / পুরাতন টাইল ভাঙা"
          options={['No', 'Us', 'Client']}
          selected={v2.wpOldTileRemoval}
          onSelect={(opt) =>
            onChange((p) => ({...p, wpOldTileRemoval: p.wpOldTileRemoval === opt ? '' : opt}))
          }
        />
        <ChipRow
          label="New Tile Laid By / নতুন টাইল বসাবে"
          options={['Us', 'Client', 'Other']}
          selected={v2.wpNewTileBy}
          onSelect={(opt) =>
            onChange((p) => ({...p, wpNewTileBy: p.wpNewTileBy === opt ? '' : opt}))
          }
        />
        <ChipRow
          label="Pipe & Drain Surround Work / পাইপ ও ড্রেনের কাজ"
          options={['Yes', 'No']}
          selected={v2.wpPipeDrainWork}
          onSelect={(opt) =>
            onChange((p) => ({...p, wpPipeDrainWork: p.wpPipeDrainWork === opt ? '' : opt}))
          }
        />
      </div>

      <V2ExtraTreatmentsMatrix workKey="wp" v2={v2} onChange={onChange} />
    </div>
  );
};

export const V2PaintingExtrasPanel: React.FC<{
  floorsStr: string;
  v2: V2ChecklistData;
  onChange: (updater: (prev: V2ChecklistData) => V2ChecklistData) => void;
}> = ({floorsStr, v2, onChange}) => {
  const floorOpts = buildFloorOptions(floorsStr);
  return (
    <div className="space-y-4 pt-3 border-t border-[var(--cc-border-subtle)]">
      <ChipRow
        label="Floors Included (Painting) / কোন ফ্লোরে"
        options={floorOpts}
        selected={v2.workFloorsMap?.paint || []}
        multi
        onSelect={(opt) =>
          onChange((p) => ({
            ...p,
            workFloorsMap: {
              ...(p.workFloorsMap || {}),
              paint: toggleArrayItem(p.workFloorsMap?.paint, opt),
            },
          }))
        }
      />

      <ChipRow
        label="Coat System (v2) / কোট সিস্টেম"
        options={[
          'A: Sealer 1, Putty 2, Top 2',
          'B: Sealer 2, Putty 3, Top 2',
          'Custom',
        ]}
        selected={v2.interiorCoatSystem}
        onSelect={(opt) =>
          onChange((p) => ({...p, interiorCoatSystem: p.interiorCoatSystem === opt ? '' : opt}))
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ChipRow
          label="Prior Work by Others / আগের কাজ"
          options={['None', 'Prep done', 'Prep & sealer done']}
          selected={v2.interiorPriorWork}
          onSelect={(opt) =>
            onChange((p) => ({...p, interiorPriorWork: p.interiorPriorWork === opt ? '' : opt}))
          }
        />
        <ChipRow
          label="Furniture Moving / Masking / ফার্নিচার সুরক্ষা"
          options={['No', 'Yes, us', 'Yes, client']}
          selected={v2.interiorFurnitureHandling}
          onSelect={(opt) =>
            onChange((p) => ({
              ...p,
              interiorFurnitureHandling: p.interiorFurnitureHandling === opt ? '' : opt,
            }))
          }
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ChipRow
          label="Enamel Items Included / এনামেল আইটেম"
          options={['Windows', 'Grills', 'Doors', 'Railings']}
          selected={v2.interiorEnamelItems || []}
          multi
          onSelect={(opt) =>
            onChange((p) => ({
              ...p,
              interiorEnamelItems: toggleArrayItem(p.interiorEnamelItems, opt),
            }))
          }
        />
        <ChipRow
          label="Excluded Items (Exterior/General) / বাদ থাকবে"
          options={['Windows', 'Doors', 'Balcony', 'Boundary wall', 'Grills', 'Roof', 'Ground floor']}
          selected={v2.exteriorExcludedItems || []}
          multi
          onSelect={(opt) =>
            onChange((p) => ({
              ...p,
              exteriorExcludedItems: toggleArrayItem(p.exteriorExcludedItems, opt),
            }))
          }
        />
      </div>

      <V2ExtraTreatmentsMatrix workKey="paint" v2={v2} onChange={onChange} />
    </div>
  );
};

export const V2FollowupAndPackageTermsPanel: React.FC<{
  v2: V2ChecklistData;
  onChange: (updater: (prev: V2ChecklistData) => V2ChecklistData) => void;
}> = ({v2, onChange}) => {
  const pkgTerms: PackageTermsConfig = v2.packageTerms?.['1'] || {};
  const setPkg = (patch: Partial<PackageTermsConfig>) =>
    onChange((p) => ({
      ...p,
      packageTerms: {
        ...(p.packageTerms || {}),
        '1': {...pkgTerms, ...patch},
      },
    }));

  return (
    <div className="space-y-4 pt-3 border-t border-[var(--cc-border-subtle)]">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ChipRow
          label="Worker Stay / Store Room / থাকার বা স্টোর রুম"
          options={['Yes', 'No']}
          selected={pkgTerms.stayStoreRoom}
          onSelect={(opt) => setPkg({stayStoreRoom: pkgTerms.stayStoreRoom === opt ? '' : opt})}
        />
        <ChipRow
          label="Extra Work Policy / অতিরিক্ত কাজের নিয়ম"
          options={['Priced by discussion', 'Fixed rate']}
          selected={pkgTerms.extraWorkPolicy}
          onSelect={(opt) => setPkg({extraWorkPolicy: pkgTerms.extraWorkPolicy === opt ? '' : opt})}
        />
      </div>

      {pkgTerms.extraWorkPolicy === 'Fixed rate' && (
        <div>
          <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
            Extra Work Fixed Rate / অতিরিক্ত কাজের রেট
          </label>
          <input
            type="text"
            value={pkgTerms.extraWorkRate || ''}
            onChange={(e) => setPkg({extraWorkRate: e.target.value})}
            placeholder="e.g. BDT 35 / SFT"
            className="cc-input w-full px-3.5 py-2 text-sm min-h-[44px]"
          />
        </div>
      )}

      <div className="cc-card-2 border-[#1769E8]/25 dark:border-[#00CFFF]/25 p-3.5 space-y-3">
        <div className="text-xs font-bold text-[var(--cc-text)]">
          Follow-up &amp; Next Action (Synced automatically to Reminders on Save)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--cc-text-2)] mb-1">
              Follow-up Date / ফলোআপের তারিখ
            </label>
            <input
              type="date"
              value={v2.followupDate || ''}
              onChange={(e) => onChange((p) => ({...p, followupDate: e.target.value}))}
              className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--cc-text-2)] mb-1">
              Next Action / পরবর্তী কাজ
            </label>
            <input
              type="text"
              value={v2.nextAction || ''}
              onChange={(e) => onChange((p) => ({...p, nextAction: e.target.value}))}
              placeholder="e.g. Call client for approval & advance"
              className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-[var(--cc-text-2)] mb-1">
            Follow-up Notes / ফলোআপ নোট
          </label>
          <input
            type="text"
            value={v2.followupNotes || ''}
            onChange={(e) => onChange((p) => ({...p, followupNotes: e.target.value}))}
            placeholder="Optional reminder notes..."
            className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
          />
        </div>
      </div>
    </div>
  );
};
