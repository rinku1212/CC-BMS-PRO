import React, {useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_DOC_SETTINGS,
  QUOTATION_SECTION_LABELS,
} from '../data/defaultSettings';
import {DEFAULT_FORM_SECTIONS} from '../data/quotationFormSchema';
import {api} from '../lib/api';
import type {
  AgreementPageSetup,
  DocumentCustomizationSettings,
  DocumentFormatPref,
  DocumentLanguage,
  FormQuestion,
  FormSection,
  QuestionFieldType,
  QuotationLengthMode,
} from '../types';

interface Props {
  formSections: FormSection[];
  docSettings: DocumentCustomizationSettings;
  onUpdateFormSections: (sections: FormSection[]) => Promise<void>;
  onUpdateDocSettings: (settings: DocumentCustomizationSettings) => Promise<void>;
  onRestored: () => void;
}

export const SettingsCustomizationView: React.FC<Props> = ({
  formSections,
  docSettings,
  onUpdateFormSections,
  onUpdateDocSettings,
  onRestored,
}) => {
  const [subTab, setSubTab] = useState<'document' | 'form' | 'backup' | 'cloudflare'>('document');
  const [localSettings, setLocalSettings] = useState<DocumentCustomizationSettings>(docSettings);
  const [localSections, setLocalSections] = useState<FormSection[]>(formSections);
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    formSections[0]?.id || 'sec_client_project',
  );

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Restore confirmation state
  const [pendingBackup, setPendingBackup] = useState<Record<string, unknown> | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  async function saveDocSettings() {
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await onUpdateDocSettings(localSettings);
      setMsg('Document settings saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save document settings.');
    } finally {
      setSaving(false);
    }
  }

  async function resetDocSettings() {
    setLocalSettings(DEFAULT_DOC_SETTINGS);
    await onUpdateDocSettings(DEFAULT_DOC_SETTINGS);
    setMsg('Restored default document settings.');
  }

  async function saveFormSchema() {
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await onUpdateFormSections(localSections);
      setMsg('Form customization saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save form customization.');
    } finally {
      setSaving(false);
    }
  }

  async function restoreDefaultFormSchema() {
    setLocalSections(DEFAULT_FORM_SECTIONS);
    await onUpdateFormSections(DEFAULT_FORM_SECTIONS);
    setMsg('Restored original 81-question master form.');
  }

  async function handleExportBackup() {
    setErr('');
    try {
      const backup = await api.downloadBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `COLOUR_CAT_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMsg('Backup downloaded successfully.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Backup export failed.');
    }
  }

  function handleBackupFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setErr('');
    setConfirmOverwrite(false);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!Array.isArray(parsed.customers) || !Array.isArray(parsed.quotations)) {
          setErr('Selected file is not a valid COLOUR CAT backup JSON.');
          return;
        }
        setPendingBackup(parsed);
      } catch {
        setErr('Could not parse backup JSON file.');
      }
    };
    reader.readAsText(file);
  }

  async function handleConfirmRestore() {
    if (!pendingBackup) return;
    if (restoreMode === 'overwrite' && !confirmOverwrite) {
      setErr('Please confirm that you want to replace existing records before restoring.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      const res = await api.restoreBackup(pendingBackup, restoreMode);
      setPendingBackup(null);
      setConfirmOverwrite(false);
      onRestored();
      setMsg(
        `Restore complete: ${res.counts.customers} customers, ${res.counts.quotations} quotations, ${res.counts.agreements} agreements.`,
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setSaving(false);
    }
  }

  const activeSection = localSections.find((s) => s.id === selectedSectionId) || localSections[0];

  function updateQuestion(qId: string, patch: Partial<FormQuestion>) {
    setLocalSections((prev) =>
      prev.map((sec) =>
        sec.id !== activeSection.id
          ? sec
          : {
              ...sec,
              questions: sec.questions.map((q) => (q.id === qId ? {...q, ...patch} : q)),
            },
      ),
    );
  }

  function moveQuestion(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= activeSection.questions.length) return;
    setLocalSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== activeSection.id) return sec;
        const copy = [...sec.questions];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item);
        return {...sec, questions: copy};
      }),
    );
  }

  function addCustomQuestion() {
    const newQ: FormQuestion = {
      id: `custom_${Date.now().toString(36)}`,
      type: 'text',
      labelEn: 'New custom question',
      labelBn: 'নতুন প্রশ্ন',
      required: false,
      isCustom: true,
    };
    setLocalSections((prev) =>
      prev.map((sec) =>
        sec.id === activeSection.id ? {...sec, questions: [...sec.questions, newQ]} : sec,
      ),
    );
  }

  function deleteCustomQuestion(qId: string) {
    setLocalSections((prev) =>
      prev.map((sec) =>
        sec.id === activeSection.id
          ? {...sec, questions: sec.questions.filter((q) => q.id !== qId)}
          : sec,
      ),
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-12">
      <div className="mb-5">
        <h1 className="text-xl font-bold text-[#0F3557] dark:text-white">
          Settings & Easy Customization
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Customize form questions, document defaults, backup/restore, and Cloudflare deployment without touching code or master letterhead artwork.
        </p>
      </div>

      {err && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {err}
        </div>
      )}
      {msg && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Check className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="mb-5 flex flex-wrap gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 w-fit">
        {(
          [
            ['document', 'Document Customization'],
            ['form', 'Form Builder (81 Questions)'],
            ['backup', 'Backup & Restore'],
            ['cloudflare', 'Cloudflare Setup'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[38px] ${
              subTab === id
                ? 'bg-white dark:bg-slate-900 text-[#0F3557] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* DOCUMENT CUSTOMIZATION */}
      {subTab === 'document' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
                Defaults, Signatory & Company Details
              </h2>
              <button
                type="button"
                onClick={resetDocSettings}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to Default
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Language
                </label>
                <select
                  value={localSettings.defaultLanguage}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultLanguage: e.target.value as DocumentLanguage,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="English">English</option>
                  <option value="Bangla">Bangla</option>
                  <option value="Both">Both</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Length
                </label>
                <select
                  value={localSettings.defaultLengthMode}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultLengthMode: e.target.value as QuotationLengthMode,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="Full">Full Quotation</option>
                  <option value="Short">Short Quotation</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Format
                </label>
                <select
                  value={localSettings.defaultFormatPref}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultFormatPref: e.target.value as DocumentFormatPref,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="DOCX">Word (DOCX)</option>
                  <option value="PDF">PDF</option>
                  <option value="Both">Both</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Agreement Setup
                </label>
                <select
                  value={localSettings.defaultAgreementPageSetup}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultAgreementPageSetup: e.target.value as AgreementPageSetup,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="stamp_paper">Stamp Paper (210×337mm + A4)</option>
                  <option value="letterhead_a4">COLOUR CAT Letterhead (A4)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Signatory Name
                </label>
                <input
                  type="text"
                  value={localSettings.signatoryName}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, signatoryName: e.target.value}))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Signatory Title
                </label>
                <input
                  type="text"
                  value={localSettings.signatoryTitle}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, signatoryTitle: e.target.value}))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Area Code
                </label>
                <input
                  type="text"
                  value={localSettings.defaultAreaCode}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, defaultAreaCode: e.target.value}))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Office Address
                </label>
                <input
                  type="text"
                  value={localSettings.officeAddress}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, officeAddress: e.target.value}))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Contact Number
                </label>
                <input
                  type="text"
                  value={localSettings.mobileBody}
                  onChange={(e) =>
                    setLocalSettings((s) => ({...s, mobileBody: e.target.value}))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold text-[#0F3557] dark:text-white mb-2">
                Quotation Section Visibility (Optional sections can be toggled safely)
              </h3>
              <div className="flex flex-wrap gap-2">
                {Object.entries(QUOTATION_SECTION_LABELS).map(([secKey, lbl]) => {
                  const isHidden = localSettings.hiddenQuotationSections.includes(secKey);
                  return (
                    <button
                      key={secKey}
                      type="button"
                      onClick={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          hiddenQuotationSections: isHidden
                            ? s.hiddenQuotationSections.filter((k) => k !== secKey)
                            : [...s.hiddenQuotationSections, secKey],
                        }))
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        !isHidden
                          ? 'bg-[#0F3557] border-[#0F3557] text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {!isHidden ? 'Visible: ' : 'Hidden: '}
                      {lbl.en}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Commercial Terms (English — one per line)
                </label>
                <textarea
                  rows={5}
                  value={localSettings.defaultTermsEn.join('\n')}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultTermsEn: e.target.value.split('\n').filter(Boolean),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Commercial Terms (Bangla — one per line)
                </label>
                <textarea
                  rows={5}
                  value={localSettings.defaultTermsBn.join('\n')}
                  onChange={(e) =>
                    setLocalSettings((s) => ({
                      ...s,
                      defaultTermsBn: e.target.value.split('\n').filter(Boolean),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={saveDocSettings}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26A10] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#d95b09]"
              >
                <Save className="w-4 h-4" />
                Save Document Customization
              </button>
            </div>
          </section>
        </div>
      )}

      {/* FORM BUILDER */}
      {subTab === 'form' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
                Controlled Form Builder
              </h2>
              <p className="text-xs text-slate-500">
                Edit labels, types, options, order, or add custom questions without breaking the 81-question master form.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={restoreDefaultFormSchema}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default (81 Questions)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={saveFormSchema}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26A10] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d95b09]"
              >
                <Save className="w-3.5 h-3.5" />
                Save Form Changes
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
            <div className="space-y-1">
              {localSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSectionId(sec.id)}
                  className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    sec.id === activeSection.id
                      ? 'bg-[#0F3557] text-white'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {sec.titleEn} ({sec.questions.length})
                </button>
              ))}
            </div>

            <div className="lg:col-span-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!activeSection.disabled}
                    onChange={(e) =>
                      setLocalSections((prev) =>
                        prev.map((s) =>
                          s.id === activeSection.id ? {...s, disabled: !e.target.checked} : s,
                        ),
                      )
                    }
                  />
                  <span>Section Enabled: {activeSection.titleEn}</span>
                </label>
                <button
                  type="button"
                  onClick={addCustomQuestion}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F3557] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Custom Question
                </button>
              </div>

              {activeSection.questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2 bg-slate-50/40 dark:bg-slate-800/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-mono text-slate-400">#{idx + 1}</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!q.disabled}
                          onChange={(e) => updateQuestion(q.id, {disabled: !e.target.checked})}
                        />
                        <span>Enabled</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!q.required}
                          onChange={(e) => updateQuestion(q.id, {required: e.target.checked})}
                        />
                        <span>Required</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveQuestion(idx, -1)}
                        className="rounded border border-slate-200 dark:border-slate-700 p-1"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQuestion(idx, 1)}
                        className="rounded border border-slate-200 dark:border-slate-700 p-1"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {q.isCustom && (
                        <button
                          type="button"
                          onClick={() => deleteCustomQuestion(q.id)}
                          className="rounded border border-red-200 p-1 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={q.labelEn}
                      onChange={(e) => updateQuestion(q.id, {labelEn: e.target.value})}
                      placeholder="English label"
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={q.labelBn}
                      onChange={(e) => updateQuestion(q.id, {labelBn: e.target.value})}
                      placeholder="Bengali label"
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={q.type}
                      onChange={(e) =>
                        updateQuestion(q.id, {type: e.target.value as QuestionFieldType})
                      }
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    >
                      <option value="text">Text</option>
                      <option value="textarea">Long Text</option>
                      <option value="number">Number</option>
                      <option value="date">Date</option>
                      <option value="chips1">Single Select Chips</option>
                      <option value="chipsN">Multi Select Chips</option>
                      <option value="dropdown">Dropdown</option>
                    </select>
                  </div>

                  {(q.type === 'chips1' || q.type === 'chipsN' || q.type === 'dropdown') && (
                    <input
                      type="text"
                      value={(q.options || []).join(' | ')}
                      onChange={(e) =>
                        updateQuestion(q.id, {
                          options: e.target.value
                            .split('|')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Options separated by | (e.g. Option A/বিকল্প ক | Option B/বিকল্প খ)"
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* BACKUP & RESTORE */}
      {subTab === 'backup' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
              Download Full Backup
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Exports all saved customers, quotations, version histories, agreements, reference counters, and customization settings as a single portable JSON archive.
            </p>
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F3557] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0a2742]"
            >
              <Download className="w-4 h-4" />
              Download Backup JSON
            </button>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
              Restore From Backup
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Choose a backup JSON file. Existing records are never overwritten without explicit confirmation.
            </p>
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload className="w-4 h-4" />
              Select Backup File
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleBackupFileSelect}
                className="hidden"
              />
            </label>

            {pendingBackup && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-3 space-y-2.5 text-xs">
                <div className="font-semibold text-amber-900 dark:text-amber-200">
                  Backup ready to restore:
                  {' '}{(pendingBackup.customers as unknown[])?.length || 0} customers,
                  {' '}{(pendingBackup.quotations as unknown[])?.length || 0} quotations,
                  {' '}{(pendingBackup.agreements as unknown[])?.length || 0} agreements
                </div>
                <div className="space-y-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'merge'}
                      onChange={() => setRestoreMode('merge')}
                    />
                    <span>Merge / Update matching IDs (keeps existing records)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'overwrite'}
                      onChange={() => setRestoreMode('overwrite')}
                    />
                    <span>Overwrite entire database with backup</span>
                  </label>
                </div>

                {restoreMode === 'overwrite' && (
                  <label className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmOverwrite}
                      onChange={(e) => setConfirmOverwrite(e.target.checked)}
                    />
                    <span>I confirm this will delete current records and replace them with the backup.</span>
                  </label>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmRestore}
                    className="rounded-lg bg-[#F26A10] px-3.5 py-2 font-semibold text-white hover:bg-[#d95b09]"
                  >
                    {saving ? 'Restoring...' : 'Confirm Restore'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingBackup(null)}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* CLOUDFLARE DEPLOYMENT GUIDE */}
      {subTab === 'cloudflare' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-sm text-slate-700 dark:text-slate-200">
          <h2 className="text-base font-bold text-[#0F3557] dark:text-white">
            Cloudflare Workers + D1 + R2 Setup Guide
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            This repository includes ready-to-deploy Cloudflare configuration (<code className="font-mono">cloudflare/wrangler.toml</code>, <code className="font-mono">cloudflare/worker.ts</code>, and <code className="font-mono">migrations/0001_initial.sql</code>) using the exact same API contract and SQLite schema.
          </p>
          <ol className="list-decimal pl-5 space-y-2 text-xs leading-relaxed">
            <li>
              <strong>Install Wrangler CLI:</strong> Run <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm install -g wrangler</code> and sign in with <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npx wrangler login</code>.
            </li>
            <li>
              <strong>Create Cloudflare D1 Database:</strong> Run <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npx wrangler d1 create colourcat-db</code> and paste the returned <code className="font-mono">database_id</code> into <code className="font-mono">cloudflare/wrangler.toml</code>.
            </li>
            <li>
              <strong>Apply Database Migration:</strong> Run <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npx wrangler d1 migrations apply colourcat-db --remote</code>.
            </li>
            <li>
              <strong>Create R2 Bucket (Optional Template & Archive Storage):</strong> Run <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npx wrangler r2 bucket create colourcat-docs</code>.
            </li>
            <li>
              <strong>Build & Deploy:</strong> Run <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm run build</code> and <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npx wrangler deploy -c cloudflare/wrangler.toml</code>.
            </li>
          </ol>
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 text-xs text-slate-600 dark:text-slate-300">
            <strong>DOCX & PDF Note:</strong> Editable DOCX files are generated directly from the official <code className="font-mono">blank-quotation.docx</code> template in-browser via JSZip. Print-ready PDFs use the browser&apos;s native HarfBuzz Bengali shaping and official letterhead sheet so Cloudflare Workers never requires an external paid DOCX-to-PDF service.
          </div>
        </div>
      )}
    </div>
  );
};
