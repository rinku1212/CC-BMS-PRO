import React from 'react';
import {Check, ChevronDown, ChevronUp} from 'lucide-react';
import type {FormQuestion} from '../types';

export function splitOpt(opt: string): {en: string; bn: string} {
  const idx = opt.lastIndexOf('/');
  if (idx < 0) return {en: opt, bn: ''};
  return {en: opt.slice(0, idx), bn: opt.slice(idx + 1)};
}

function asArray(val: string | string[] | undefined): string[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

interface SectionCardProps {
  id: string;
  code: string;
  titleEn: string;
  titleBn: string;
  subtitle?: string;
  answeredCount?: number;
  totalCount?: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  children: React.ReactNode;
}

export const ChecklistSectionCard: React.FC<SectionCardProps> = ({
  id,
  code,
  titleEn,
  titleBn,
  subtitle,
  answeredCount,
  totalCount,
  collapsed,
  onToggleCollapse,
  children,
}) => {
  return (
    <section
      id={id}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden scroll-mt-4"
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 min-h-[54px] hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xs font-bold tracking-wide text-[#F26A10] shrink-0">
              {code}
            </span>
            <h2 className="text-sm md:text-base font-bold text-[#0F3557] dark:text-white">
              {titleEn}
            </h2>
            <span className="text-xs md:text-sm font-normal text-slate-600 dark:text-slate-300">
              {titleBn}
            </span>
          </div>
          {(subtitle || (typeof answeredCount === 'number' && typeof totalCount === 'number')) && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {typeof answeredCount === 'number' && typeof totalCount === 'number' && (
                <span className="font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                  {answeredCount} of {totalCount} filled
                </span>
              )}
              {typeof answeredCount === 'number' && subtitle && ' · '}
              {subtitle}
            </p>
          )}
        </div>
        {collapsed ? (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
        )}
      </button>
      {!collapsed && <div className="p-4 md:p-5 space-y-5">{children}</div>}
    </section>
  );
};

interface DetailSheetCardProps {
  sheetNo: string;
  titleEn: string;
  titleBn: string;
  subtitle?: string;
  answeredCount?: number;
  totalCount?: number;
  children: React.ReactNode;
}

export const DetailSheetCard: React.FC<DetailSheetCardProps> = ({
  sheetNo,
  titleEn,
  titleBn,
  subtitle,
  answeredCount,
  totalCount,
  children,
}) => {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-900/50 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 bg-[#0F3557]/[0.04] dark:bg-slate-800/80 px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[11px] font-bold tracking-wider text-[#F26A10] uppercase">
              {sheetNo}
            </span>
            <h3 className="text-sm font-bold text-[#0F3557] dark:text-white">
              {titleEn}
            </h3>
            <span className="text-xs text-slate-600 dark:text-slate-300">
              {titleBn}
            </span>
          </div>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          )}
        </div>
        {typeof answeredCount === 'number' && typeof totalCount === 'number' && (
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
            {answeredCount}/{totalCount} filled
          </span>
        )}
      </div>
      <div className="p-4 space-y-4">{children}</div>
    </div>
  );
};

interface SubGroupProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export const ChecklistSubGroup: React.FC<SubGroupProps> = ({title, subtitle, children}) => (
  <div className="space-y-3 pt-2 first:pt-0 border-t border-slate-200/70 dark:border-slate-800 first:border-t-0">
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F3557] dark:text-slate-200">
        {title}
      </h4>
      {subtitle && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
      )}
    </div>
    {children}
  </div>
);

interface ChecklistQuestionFieldProps {
  question: FormQuestion;
  value: string | string[] | undefined;
  displayNo?: number;
  onChange: (val: string | string[]) => void;
  onToggleMulti?: (option: string) => void;
  columns?: 1 | 2 | 3;
  responsibilityMode?: boolean;
  compactTextarea?: boolean;
  hideLabel?: boolean;
  hasError?: boolean;
}

export const ChecklistQuestionField: React.FC<ChecklistQuestionFieldProps> = ({
  question,
  value,
  displayNo,
  onChange,
  onToggleMulti,
  columns = 2,
  responsibilityMode = false,
  compactTextarea = false,
  hideLabel = false,
  hasError = false,
}) => {
  const arr = asArray(value);
  const str = typeof value === 'string' ? value : '';

  const gridClass =
    columns === 1
      ? 'grid-cols-1'
      : columns === 3
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  if (responsibilityMode && question.type === 'chips1' && question.options) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[#14202E] dark:text-slate-100">
            {displayNo ? `${displayNo}. ` : ''}
            {question.labelEn}
            {question.required && <span className="ml-1 text-[#F26A10]">*</span>}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {question.labelBn}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 shrink-0" role="radiogroup" aria-label={question.labelEn}>
          {question.options.map((opt) => {
            const selected = str === opt;
            const p = splitOpt(opt);
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(selected ? '' : opt)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors min-h-[44px] text-left ${
                  selected
                    ? 'bg-[#0F3557] border-[#0F3557] text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0F3557]'
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    selected
                      ? 'border-white bg-[#F26A10]'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span>
                  {p.en}
                  {p.bn ? <span className="opacity-80"> / {p.bn}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {!hideLabel && (
        <label className="block text-sm font-semibold text-[#14202E] dark:text-slate-100">
          {displayNo ? <span className="tabular-nums">{displayNo}. </span> : null}
          {question.labelEn}
          {question.required ? (
            <span className="ml-1 text-[#F26A10]" title="Required">*</span>
          ) : (
            <span className="ml-2 text-xs font-normal text-slate-400">Optional</span>
          )}
          <span className="block text-xs font-normal text-slate-500 dark:text-slate-400 mt-0.5">
            {question.labelBn}
          </span>
        </label>
      )}

      {(question.type === 'text' || question.type === 'number' || question.type === 'date') && (
        <input
          type={question.type === 'number' ? 'text' : question.type}
          inputMode={question.type === 'number' ? 'decimal' : undefined}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          placeholder={question.placeholder || ''}
          aria-label={hideLabel ? question.labelEn : undefined}
          className={`${hideLabel ? '' : 'mt-1.5 '}w-full rounded-xl border bg-slate-50/70 dark:bg-slate-800 px-3.5 py-3 text-sm sm:text-[15px] text-[#14202E] dark:text-white focus:border-[#F26A10] focus:ring-1 focus:ring-[#F26A10] focus:outline-none min-h-[46px] ${
            hasError
              ? 'border-red-400 dark:border-red-600 ring-1 ring-red-300'
              : 'border-slate-200 dark:border-slate-700'
          } ${question.type === 'number' ? 'font-mono tabular-nums' : ''}`}
        />
      )}

      {question.type === 'textarea' && (
        <textarea
          rows={compactTextarea ? 3 : 4}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          placeholder={question.placeholder || ''}
          aria-label={hideLabel ? question.labelEn : undefined}
          className={`${hideLabel ? '' : 'mt-1.5 '}w-full rounded-xl border bg-slate-50/70 dark:bg-slate-800 px-3.5 py-3 text-sm sm:text-[15px] text-[#14202E] dark:text-white focus:border-[#F26A10] focus:ring-1 focus:ring-[#F26A10] focus:outline-none ${
            hasError
              ? 'border-red-400 dark:border-red-600 ring-1 ring-red-300'
              : 'border-slate-200 dark:border-slate-700'
          }`}
        />
      )}

      {question.type === 'dropdown' && question.options && (
        <select
          value={str}
          onChange={(e) => onChange(e.target.value)}
          aria-label={hideLabel ? question.labelEn : undefined}
          className={`${hideLabel ? '' : 'mt-1.5 '}w-full rounded-xl border bg-slate-50/70 dark:bg-slate-800 px-3.5 py-3 text-sm sm:text-[15px] text-[#14202E] dark:text-white focus:border-[#F26A10] focus:outline-none min-h-[46px] ${
            hasError
              ? 'border-red-400 dark:border-red-600 ring-1 ring-red-300'
              : 'border-slate-200 dark:border-slate-700'
          }`}
        >
          <option value="">Select...</option>
          {question.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      )}

      {question.type === 'chips1' && question.options && (
        <div
          className={`mt-2 grid ${gridClass} gap-2`}
          role="radiogroup"
          aria-label={question.labelEn}
        >
          {question.options.map((opt) => {
            const selected = str === opt;
            const p = splitOpt(opt);
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(selected ? '' : opt)}
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors min-h-[44px] ${
                  selected
                    ? 'bg-[#0F3557]/[0.06] dark:bg-[#0F3557]/40 border-[#0F3557] dark:border-[#7db4e6] text-[#0F3557] dark:text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0F3557]/60'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    selected
                      ? 'border-[#0F3557] bg-[#0F3557] dark:border-[#F26A10] dark:bg-[#F26A10]'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                  }`}
                >
                  {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span className="min-w-0 leading-snug">
                  <span className="block text-xs sm:text-[13px] font-semibold">{p.en}</span>
                  {p.bn && (
                    <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      {p.bn}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {question.type === 'chipsN' && question.options && (
        <div
          className={`mt-2 grid ${gridClass} gap-2`}
          role="group"
          aria-label={question.labelEn}
        >
          {question.options.map((opt) => {
            const selected = arr.includes(opt);
            const p = splitOpt(opt);
            return (
              <button
                key={opt}
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={() =>
                  onToggleMulti
                    ? onToggleMulti(opt)
                    : onChange(selected ? arr.filter((x) => x !== opt) : [...arr, opt])
                }
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors min-h-[46px] ${
                  selected
                    ? 'bg-[#0F3557]/[0.06] dark:bg-[#0F3557]/40 border-[#0F3557] dark:border-[#F26A10] text-[#0F3557] dark:text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0F3557]/60'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                    selected
                      ? 'border-[#F26A10] bg-[#F26A10] text-white'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span className="min-w-0 leading-snug">
                  <span className="block text-xs sm:text-[13px] font-semibold">{p.en}</span>
                  {p.bn && (
                    <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      {p.bn}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
