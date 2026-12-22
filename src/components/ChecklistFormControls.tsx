import React, {useId} from 'react';
import {Check, ChevronDown, ChevronUp} from 'lucide-react';
import type {FormQuestion} from '../types';

export function splitOpt(opt: string): {en: string; bn: string} {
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
  if (idx < 0) return {en: opt, bn: ''};
  return {en: opt.slice(0, idx).trim(), bn: opt.slice(idx + 1).trim()};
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
      className="cc-card overflow-hidden scroll-mt-4"
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left bg-[var(--cc-surface-2)] border-b border-[var(--cc-border)] min-h-[54px] hover:opacity-95 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xs font-bold tracking-wide text-[#1769E8] dark:text-[#00CFFF] shrink-0">
              {code}
            </span>
            <h2 className="text-sm md:text-base font-bold text-[var(--cc-text)]">
              {titleEn}
            </h2>
            <span className="text-xs md:text-sm font-normal text-[var(--cc-text-2)]">
              {titleBn}
            </span>
          </div>
          {(subtitle || (typeof answeredCount === 'number' && typeof totalCount === 'number')) && (
            <p className="mt-0.5 text-xs text-[var(--cc-text-muted)]">
              {typeof answeredCount === 'number' && typeof totalCount === 'number' && (
                <span className="font-medium text-[var(--cc-text-2)] tabular-nums">
                  {answeredCount} of {totalCount} filled
                </span>
              )}
              {typeof answeredCount === 'number' && subtitle && ' · '}
              {subtitle}
            </p>
          )}
        </div>
        {collapsed ? (
          <ChevronDown className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
        ) : (
          <ChevronUp className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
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
    <div className="cc-card-2 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cc-border)] bg-[var(--cc-surface)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[11px] font-bold tracking-wider text-[#1769E8] dark:text-[#00CFFF] uppercase">
              {sheetNo}
            </span>
            <h3 className="text-sm font-bold text-[var(--cc-text)]">
              {titleEn}
            </h3>
            <span className="text-xs text-[var(--cc-text-2)]">
              {titleBn}
            </span>
          </div>
          {subtitle && (
            <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">{subtitle}</p>
          )}
        </div>
        {typeof answeredCount === 'number' && typeof totalCount === 'number' && (
          <span className="text-xs font-semibold text-[var(--cc-text-2)] tabular-nums shrink-0">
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
  <div className="space-y-3 pt-2 first:pt-0 border-t border-[var(--cc-border-subtle)] first:border-t-0">
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wider text-[#1769E8] dark:text-[#00CFFF]">
        {title}
      </h4>
      {subtitle && (
        <p className="text-[11px] text-[var(--cc-text-muted)] mt-0.5">{subtitle}</p>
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
  const reactId = useId();
  const fieldId = `cc-q-${question.id}-${reactId}`;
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
      <div className="cc-card-2 p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--cc-text)]">
            {displayNo ? `${displayNo}. ` : ''}
            {question.labelEn}
            {question.required && <span className="ml-1 text-[#FF941F]">*</span>}
          </div>
          <div className="text-xs text-[var(--cc-text-2)]">
            {question.labelBn}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 min-w-0" role="radiogroup" aria-label={question.labelEn}>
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
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors min-h-[44px] text-left max-w-full ${
                  selected
                    ? 'bg-[#1769E8]/14 dark:bg-[#1677FF]/22 border-[#1769E8] dark:border-[#00CFFF] text-[#1769E8] dark:text-[#F5F7FC]'
                    : 'bg-[var(--cc-surface)] border-[var(--cc-border)] text-[var(--cc-text-2)] hover:border-[#1769E8]/60 dark:hover:border-[#00CFFF]/60 hover:text-[var(--cc-text)]'
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    selected
                      ? 'border-[#1769E8] bg-[#1769E8] dark:border-[#00CFFF] dark:bg-[#1677FF]'
                      : 'border-[var(--cc-border)]'
                  }`}
                >
                  {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span className="min-w-0 break-words">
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
        <label
          htmlFor={
            question.type === 'chips1' || question.type === 'chipsN'
              ? undefined
              : fieldId
          }
          className="block text-sm font-semibold text-[var(--cc-text)]"
        >
          {displayNo ? <span className="tabular-nums">{displayNo}. </span> : null}
          {question.labelEn}
          {question.required ? (
            <span className="ml-1 text-[#FF941F]" title="Required">*</span>
          ) : (
            <span className="ml-2 text-xs font-normal text-[var(--cc-text-muted)]">Optional</span>
          )}
          <span className="block text-xs font-normal text-[var(--cc-text-2)] mt-0.5">
            {question.labelBn}
          </span>
        </label>
      )}

      {(question.type === 'text' || question.type === 'number' || question.type === 'date') && (() => {
        const isPhoneField =
          question.type === 'text' &&
          (question.id === 'phone' || /^(alt_)?phone|mobile$/i.test(question.id));
        return (
          <input
            id={fieldId}
            type={
              question.type === 'number'
                ? 'text'
                : isPhoneField
                  ? 'tel'
                  : question.type
            }
            inputMode={
              question.type === 'number'
                ? 'decimal'
                : isPhoneField
                  ? 'tel'
                  : undefined
            }
            autoComplete="off"
            value={str}
            onChange={(e) => onChange(e.target.value)}
            placeholder={question.placeholder || ''}
            aria-label={hideLabel ? question.labelEn : undefined}
            aria-invalid={hasError || undefined}
            className={`${hideLabel ? '' : 'mt-1.5 '}cc-input w-full px-3.5 py-3 text-sm sm:text-[15px] min-h-[46px] ${
              hasError ? '!border-[#D83B50] dark:!border-[#FF5C70] ring-1 ring-[#D83B50]/40' : ''
            } ${question.type === 'number' || isPhoneField ? 'font-mono tabular-nums' : ''}`}
          />
        );
      })()}

      {question.type === 'textarea' && (
        <textarea
          id={fieldId}
          rows={compactTextarea ? 3 : 4}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          placeholder={question.placeholder || ''}
          aria-label={hideLabel ? question.labelEn : undefined}
          aria-invalid={hasError || undefined}
          className={`${hideLabel ? '' : 'mt-1.5 '}cc-input w-full px-3.5 py-3 text-sm sm:text-[15px] ${
            hasError ? '!border-[#D83B50] dark:!border-[#FF5C70] ring-1 ring-[#D83B50]/40' : ''
          }`}
        />
      )}

      {question.type === 'dropdown' && question.options && (
        <select
          id={fieldId}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          aria-label={hideLabel ? question.labelEn : undefined}
          aria-invalid={hasError || undefined}
          className={`${hideLabel ? '' : 'mt-1.5 '}cc-input w-full px-3.5 py-3 text-sm sm:text-[15px] min-h-[46px] ${
            hasError ? '!border-[#D83B50] dark:!border-[#FF5C70] ring-1 ring-[#D83B50]/40' : ''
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
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors min-h-[44px] ${
                  selected
                    ? 'bg-[#1769E8]/12 dark:bg-[#1677FF]/22 border-[#1769E8] dark:border-[#00CFFF] text-[#1769E8] dark:text-[#F5F7FC]'
                    : 'bg-[var(--cc-surface)] border-[var(--cc-border)] text-[var(--cc-text)] hover:border-[#1769E8]/60 dark:hover:border-[#00CFFF]/60'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    selected
                      ? 'border-[#1769E8] bg-[#1769E8] dark:border-[#00CFFF] dark:bg-[#1677FF]'
                      : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)]'
                  }`}
                >
                  {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span className="min-w-0 leading-snug break-words">
                  <span className="block text-xs sm:text-[13px] font-semibold">{p.en}</span>
                  {p.bn && (
                    <span className="block text-[11px] font-normal text-[var(--cc-text-2)]">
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
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors min-h-[46px] ${
                  selected
                    ? 'bg-[#1769E8]/12 dark:bg-[#1677FF]/22 border-[#1769E8] dark:border-[#00CFFF] text-[#1769E8] dark:text-[#F5F7FC]'
                    : 'bg-[var(--cc-surface)] border-[var(--cc-border)] text-[var(--cc-text)] hover:border-[#1769E8]/60 dark:hover:border-[#00CFFF]/60'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                    selected
                      ? 'border-[#1769E8] bg-[#1769E8] dark:border-[#00CFFF] dark:bg-[#1677FF] text-white'
                      : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)]'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span className="min-w-0 leading-snug break-words">
                  <span className="block text-xs sm:text-[13px] font-semibold">{p.en}</span>
                  {p.bn && (
                    <span className="block text-[11px] font-normal text-[var(--cc-text-2)]">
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
