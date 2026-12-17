import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {EditableDocumentSnapshot} from '../types';
import type {BuiltAgreementDoc, BuiltQuotationDoc, DocSection} from '../lib/docModel';
import {getPageDimensionsMm} from '../lib/editableDocModel';
import {highlightQueryInHtml} from '../lib/editorHtmlAst';

// Exact A4 dimensions in CSS px at 96dpi (210mm × 297mm)
export const A4_WIDTH_PX = 793.7;
export const A4_HEIGHT_PX = 1122.52;
const MM_TO_PX = 3.7795275591;

interface Props {
  type: 'quotation' | 'agreement';
  quotationDoc?: BuiltQuotationDoc;
  agreementDoc?: BuiltAgreementDoc;
  /** Optional Word-editor customized document snapshot */
  editedSnapshot?: EditableDocumentSnapshot | null;
  /** Optional proportional zoom scale (e.g. 0.45 on mobile Fit-to-Width, 1.0 on Desktop 100%) */
  scale?: number;
  /** Optional plain-text search query (English or Bangla) highlighted safely without HTML injection */
  searchQuery?: string;
  /** Callback registering rendered .print-sheet DOM elements by 0-based page index */
  onPageRef?: (pageIndex: number, el: HTMLDivElement | null) => void;
  /** Optional spacing between pages in px (default 24px) */
  pageGapPx?: number;
  /** Whether to show realistic paper shadow on white A4 page */
  elevatedShadow?: boolean;
}

function toBengaliDigits(num: number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num)
    .split('')
    .map((c) => digits[Number(c)] ?? c)
    .join('');
}

function renderHighlightedText(text: string, query?: string): React.ReactNode {
  const q = (query || '').trim();
  if (!q || !text) return text;

  const lowerText = text.toLowerCase();
  const lowerQuery = q.toLowerCase();
  if (!lowerText.includes(lowerQuery)) return text;

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = 0;
  while (cursor < text.length) {
    const foundAt = lowerText.indexOf(lowerQuery, cursor);
    if (foundAt === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (foundAt > cursor) {
      parts.push(text.slice(cursor, foundAt));
    }
    const matchedSegment = text.slice(foundAt, foundAt + q.length);
    parts.push(
      <mark
        key={`m_${matchIdx}_${foundAt}`}
        data-search-match="true"
        className="search-match"
      >
        {matchedSegment}
      </mark>,
    );
    matchIdx += 1;
    cursor = foundAt + q.length;
  }
  return parts;
}

function SectionBlock({sec, searchQuery}: {sec: DocSection; searchQuery?: string}) {
  if (sec.isCoverLetter && sec.coverLetter) {
    const cl = sec.coverLetter;
    return (
      <div className="space-y-4 text-[10pt] leading-[1.55] text-[#14202E]">
        <div className="border-b border-[#D5DCE5] pb-2 font-bold text-[#0F3557]">
          {renderHighlightedText(cl.quotationNoLine, searchQuery)}
        </div>

        <div className="space-y-0.5 pt-1 whitespace-pre-line">
          {cl.toLines.map((line, i) => (
            <div key={i} className={i === 0 ? 'font-bold text-[#0F3557]' : ''}>
              {renderHighlightedText(line, searchQuery)}
            </div>
          ))}
        </div>

        <div className="border-b-2 border-[#F26A10] pb-1.5 font-bold text-[10.5pt] text-[#0F3557]">
          {renderHighlightedText(cl.subjectLine, searchQuery)}
        </div>

        <p className="font-bold text-[#14202E] pt-1">
          {renderHighlightedText(cl.salutation, searchQuery)}
        </p>

        <p className="whitespace-pre-line">
          {renderHighlightedText(cl.introParagraph, searchQuery)}
        </p>

        <div className="space-y-1.5">
          <p className="font-semibold text-[#0F3557]">
            {renderHighlightedText(cl.summaryIntro, searchQuery)}
          </p>
          <ul className="space-y-1.5 pl-4">
            {cl.summaryBullets.map((b, idx) => (
              <li
                key={idx}
                className="relative pl-2.5 before:content-['•'] before:absolute before:-left-2.5 before:text-[#F26A10] before:font-bold whitespace-pre-line"
              >
                {renderHighlightedText(b, searchQuery)}
              </li>
            ))}
          </ul>
        </div>

        <p className="whitespace-pre-line">
          {renderHighlightedText(cl.closingParagraph, searchQuery)}
        </p>

        <div className="pt-4 space-y-1" style={{breakInside: 'avoid'}}>
          <p className="mb-5">{renderHighlightedText(cl.signOffGreeting, searchQuery)}</p>
          <p className="font-bold text-[10.5pt] text-[#0F3557]">
            {renderHighlightedText(cl.signerName, searchQuery)}
          </p>
          <p className="text-[9.5pt]">{renderHighlightedText(cl.signerTitle, searchQuery)}</p>
          <p className="text-[9.5pt]">{renderHighlightedText(cl.signerContact, searchQuery)}</p>
          <p className="pt-1 font-bold text-[#F26A10]">
            {renderHighlightedText(cl.companyIdentityLine, searchQuery)}
          </p>
        </div>
      </div>
    );
  }

  if (sec.isDraftNotice) {
    return (
      <div
        className="mt-3 mb-3 pt-2 border-t border-[#D5DCE5]"
        style={{breakInside: 'avoid'}}
      >
        {!sec.hideTitle && sec.title && (
          <p className="text-[8.5pt] font-semibold text-[#4A5568] mb-0.5">
            {renderHighlightedText(sec.title, searchQuery)}
          </p>
        )}
        {sec.paragraphs?.map((p, idx) => (
          <p
            key={idx}
            className="text-[8.5pt] leading-[1.4] text-[#526071] whitespace-pre-line"
          >
            {renderHighlightedText(p, searchQuery)}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div
      className="mb-3.5 last:mb-0"
      style={sec.isSignatureBlock ? {breakInside: 'avoid'} : undefined}
    >
      {!sec.hideTitle && (
        <h3
          className="text-[11.5pt] font-bold text-[#0F3557] border-b border-[#F26A10] pb-0.5 mb-2"
          style={{breakAfter: 'avoid'}}
        >
          {renderHighlightedText(sec.title, searchQuery)}
        </h3>
      )}

      {sec.paragraphs &&
        sec.paragraphs.map((p, idx) => (
          <p
            key={idx}
            className={`text-[9.5pt] leading-[1.45] text-[#14202E] whitespace-pre-line mb-1.5 ${
              sec.isSignatureBlock && idx === 0 ? 'font-bold text-[#0F3557]' : ''
            }`}
            style={sec.isSignatureBlock ? {breakInside: 'avoid'} : undefined}
          >
            {renderHighlightedText(p, searchQuery)}
          </p>
        ))}

      {sec.bullets && (
        <ul className="space-y-1 pl-4 mb-2">
          {sec.bullets.map((b, idx) => (
            <li
              key={idx}
              className="text-[9.5pt] leading-[1.4] text-[#14202E] relative pl-2 before:content-['•'] before:absolute before:-left-2.5 before:text-[#F26A10] before:font-bold whitespace-pre-line"
              style={{breakInside: 'avoid'}}
            >
              {renderHighlightedText(b, searchQuery)}
            </li>
          ))}
        </ul>
      )}

      {sec.kvRows && sec.kvRows.length > 0 && (
        <table className="w-full border-collapse border border-[#BFC8D2] text-[9pt] mb-2">
          <tbody>
            {sec.kvRows.map((row, idx) => (
              <tr
                key={idx}
                className={idx % 2 === 0 ? 'bg-[#F4F7FA]' : 'bg-white'}
                style={{breakInside: 'avoid'}}
              >
                <td className="w-[34%] border border-[#D5DCE5] px-2.5 py-1.5 font-semibold text-[#0F3557] align-top">
                  {renderHighlightedText(row.label, searchQuery)}
                </td>
                <td className="border border-[#D5DCE5] px-2.5 py-1.5 text-[#14202E] whitespace-pre-line align-top">
                  {renderHighlightedText(row.value, searchQuery)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {sec.table && (
        <table className="w-full border-collapse border border-[#0F3557] text-[9pt] mb-2">
          <thead>
            <tr className="bg-[#0F3557] text-white" style={{breakInside: 'avoid'}}>
              {sec.table.headers.map((h, i) => {
                const isRight = sec.table?.rightAlignCols?.includes(i);
                const wPct = sec.table?.colWidthsPct?.[i];
                return (
                  <th
                    key={i}
                    style={wPct ? {width: `${wPct}%`} : undefined}
                    className={`border border-[#0F3557] px-2 py-1.5 font-semibold whitespace-pre-line ${
                      isRight ? 'text-right' : 'text-left'
                    }`}
                  >
                    {renderHighlightedText(h, searchQuery)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sec.table.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className={rIdx % 2 === 1 ? 'bg-[#F4F7FA]' : 'bg-white'}
                style={{breakInside: 'avoid'}}
              >
                {row.map((cell, cIdx) => {
                  const isRight = sec.table?.rightAlignCols?.includes(cIdx);
                  return (
                    <td
                      key={cIdx}
                      className={`border border-[#D5DCE5] px-2 py-1.5 text-[#14202E] whitespace-pre-line align-top ${
                        isRight ? 'text-right tabular-nums' : 'text-left'
                      }`}
                    >
                      {renderHighlightedText(cell, searchQuery)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/**
 * Wraps a fixed 210mm A4 sheet so responsive zoom preserves exact CSS mm coordinates
 * on phones and desktop screens without distorting letterhead or footer alignment.
 */
const ScaledA4Wrapper: React.FC<{
  scale?: number;
  baseWidthPx?: number;
  children: React.ReactNode;
}> = ({scale, baseWidthPx = A4_WIDTH_PX, children}) => {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [unscaledHeight, setUnscaledHeight] = useState<number>(A4_HEIGHT_PX);
  const effectiveScale = typeof scale === 'number' && scale > 0 ? scale : 1;
  const needsWrapper = typeof scale === 'number' && scale !== 1;

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.offsetHeight;
      if (h > 0) setUnscaledHeight(h);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [children]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    if (h > 0) setUnscaledHeight(h);
  }, [effectiveScale]);

  if (!needsWrapper) {
    return <>{children}</>;
  }

  return (
    <div
      className="a4-scale-outer mx-auto relative"
      style={{
        width: `${baseWidthPx * effectiveScale}px`,
        height: `${unscaledHeight * effectiveScale}px`,
      }}
    >
      <div
        ref={innerRef}
        className="a4-scale-inner origin-top-left"
        style={{
          width: `${baseWidthPx}px`,
          transform: `scale(${effectiveScale})`,
        }}
      >
        {children}
      </div>
    </div>
  );
};

export const DocumentPreviewSheet: React.FC<Props> = ({
  type,
  quotationDoc,
  agreementDoc,
  editedSnapshot,
  scale,
  searchQuery,
  onPageRef,
  pageGapPx = 24,
  elevatedShadow = false,
}) => {
  if (editedSnapshot && editedSnapshot.pages.length > 0) {
    const totalPages = editedSnapshot.pages.length;
    const useBnFooter = editedSnapshot.language === 'Bangla';
    return (
      <div
        className="print-only-container flex flex-col items-center"
        style={{gap: `${pageGapPx}px`}}
      >
        {editedSnapshot.pages.map((page, idx) => {
          const pageNo = idx + 1;
          const pSize = page.pageSizeOverride || editedSnapshot.pageSize;
          const pOrient = page.orientationOverride || editedSnapshot.orientation;
          const isStampFirst = Boolean(editedSnapshot.stampPaperFirstPage && idx === 0);
          const {widthMm, heightMm} = getPageDimensionsMm(pSize, pOrient, isStampFirst);
          const baseWidthPx = widthMm * MM_TO_PX;
          const padTopMm =
            isStampFirst && typeof editedSnapshot.stampTopMarginMm === 'number'
              ? editedSnapshot.stampTopMarginMm
              : editedSnapshot.marginsMm.top;
          const renderedHtml = highlightQueryInHtml(page.html, searchQuery);

          return (
            <ScaledA4Wrapper key={page.id || idx} scale={scale} baseWidthPx={baseWidthPx}>
              <div
                ref={(el) => onPageRef?.(idx, el)}
                data-page-number={pageNo}
                className={`print-sheet print-sheet-custom relative mx-auto bg-white text-[#14202E] ${
                  elevatedShadow
                    ? 'shadow-[0_14px_38px_-10px_rgba(15,23,42,0.28),0_4px_14px_-4px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/5'
                    : 'shadow-md border border-slate-200'
                } overflow-hidden`}
                style={
                  {
                    width: `${widthMm}mm`,
                    minHeight: `${heightMm}mm`,
                    '--sheet-w': `${widthMm}mm`,
                    '--sheet-h': `${heightMm}mm`,
                    paddingTop: `${padTopMm}mm`,
                    paddingBottom: `${editedSnapshot.marginsMm.bottom}mm`,
                    paddingLeft: `${editedSnapshot.marginsMm.left}mm`,
                    paddingRight: `${editedSnapshot.marginsMm.right}mm`,
                  } as React.CSSProperties
                }
              >
                {editedSnapshot.useProtectedTemplate && (
                  <>
                    <img
                      src="/templates/letterhead-bg.png"
                      alt="COLOUR CAT Official Letterhead"
                      data-letterhead-bg="true"
                      className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
                    />
                    <div
                      data-doc-header="true"
                      className="absolute left-[24mm] right-[24mm] flex items-center justify-between text-[10pt] font-medium text-[#0D0D0D] z-10"
                      style={{top: '43.4mm'}}
                    >
                      <span>
                        <strong className="font-semibold">Ref:</strong> {editedSnapshot.refNumber}
                      </span>
                      <span>
                        <strong className="font-semibold">Date:</strong> {editedSnapshot.displayDate}
                      </span>
                    </div>
                  </>
                )}

                {editedSnapshot.customHeaderNote?.trim() && (
                  <div
                    className="absolute left-[16mm] right-[16mm] text-right text-[8.5pt] text-slate-600 z-10"
                    style={{top: editedSnapshot.useProtectedTemplate ? '50.5mm' : '8mm'}}
                  >
                    {editedSnapshot.customHeaderNote}
                  </div>
                )}

                {isStampFirst && (
                  <div className="no-print-stamp-guide absolute left-4 right-4 top-3 border border-dashed border-amber-400 bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-900 rounded no-print">
                    Stamp Paper Top Clearance ({padTopMm} mm) — Keeps impressed non-judicial stamp visible.
                  </div>
                )}

                <div
                  data-doc-body="true"
                  className="relative z-10"
                  dangerouslySetInnerHTML={{__html: renderedHtml}}
                />

                {(editedSnapshot.showPageNumbers || editedSnapshot.customFooterNote?.trim()) && (
                  <div
                    data-doc-footer="true"
                    className="absolute left-[21mm] right-[21mm] flex items-center justify-between text-[9.5pt] text-[#14202E] font-medium z-10"
                    style={{bottom: editedSnapshot.useProtectedTemplate ? '18mm' : '10mm'}}
                  >
                    <span>
                      {editedSnapshot.showPageNumbers
                        ? useBnFooter
                          ? `চলমান পাতা | ${toBengaliDigits(pageNo)}`
                          : `Page No | ${pageNo} / ${totalPages}`
                        : ''}
                    </span>
                    {editedSnapshot.customFooterNote?.trim() && (
                      <span className="text-[8.5pt] text-slate-600">
                        {editedSnapshot.customFooterNote}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </ScaledA4Wrapper>
          );
        })}
      </div>
    );
  }

  if (type === 'quotation' && quotationDoc) {
    const useBnFooter = quotationDoc.language === 'Bangla';
    const totalPages = quotationDoc.pages.length;
    const fixedSheetWidth = typeof scale === 'number';

    return (
      <div
        className="print-only-container flex flex-col items-center"
        style={{gap: `${pageGapPx}px`}}
      >
        {quotationDoc.pages.map((page, idx) => {
          const pageNo = idx + 1;
          return (
            <ScaledA4Wrapper key={idx} scale={scale}>
              <div
                ref={(el) => onPageRef?.(idx, el)}
                data-page-number={pageNo}
                className={`print-sheet relative mx-auto ${
                  fixedSheetWidth ? 'w-[210mm]' : 'w-full max-w-[210mm]'
                } min-h-[297mm] bg-white text-[#14202E] ${
                  elevatedShadow
                    ? 'shadow-[0_14px_38px_-10px_rgba(15,23,42,0.28),0_4px_14px_-4px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/5'
                    : 'shadow-md border border-slate-200'
                } overflow-hidden`}
                style={{
                  paddingTop: '56mm',
                  paddingBottom: '38mm',
                  paddingLeft: '13mm',
                  paddingRight: '13mm',
                }}
              >
                {/* Official Blank Letterhead PNG (2565x3628) untouched */}
                <img
                  src="/templates/letterhead-bg.png"
                  alt="COLOUR CAT Official Letterhead"
                  data-letterhead-bg="true"
                  className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
                />

                {/* Exact Ref & Date bar inside rounded header box (41.6mm–50.2mm) */}
                <div
                  data-doc-header="true"
                  className="absolute left-[24mm] right-[24mm] flex items-center justify-between text-[10pt] font-medium text-[#0D0D0D] z-10"
                  style={{top: '43.4mm'}}
                >
                  <span>
                    <strong className="font-semibold">Ref:</strong>{' '}
                    {renderHighlightedText(quotationDoc.refNumber, searchQuery)}
                  </span>
                  <span>
                    <strong className="font-semibold">Date:</strong>{' '}
                    {renderHighlightedText(quotationDoc.displayDate, searchQuery)}
                  </span>
                </div>

                {/* Document Body Content */}
                <div data-doc-body="true" className="relative z-10">
                  {page.sections.map((sec) => (
                    <SectionBlock key={sec.id} sec={sec} searchQuery={searchQuery} />
                  ))}
                </div>

                {/* Exact Footer Page Numbering */}
                <div
                  data-doc-footer="true"
                  className="absolute left-[21mm] text-[9.5pt] text-[#14202E] font-medium z-10"
                  style={{bottom: '18mm'}}
                >
                  {useBnFooter
                    ? `চলমান পাতা | ${toBengaliDigits(pageNo)}`
                    : `Page No | ${pageNo} / ${totalPages}`}
                </div>
              </div>
            </ScaledA4Wrapper>
          );
        })}
      </div>
    );
  }

  if (type === 'agreement' && agreementDoc) {
    const isStamp = agreementDoc.pageSetup === 'stamp_paper';
    const totalPages = agreementDoc.pages.length;
    const fixedSheetWidth = typeof scale === 'number';

    return (
      <div
        className="print-only-container flex flex-col items-center"
        style={{gap: `${pageGapPx}px`}}
      >
        {agreementDoc.pages.map((page, idx) => {
          const isFirst = idx === 0;
          const pageNo = idx + 1;
          const topPadMm = isStamp
            ? isFirst
              ? agreementDoc.stampTopMarginMm || 70
              : 19
            : 56;

          return (
            <ScaledA4Wrapper key={idx} scale={scale}>
              <div
                ref={(el) => onPageRef?.(idx, el)}
                data-page-number={pageNo}
                className={`print-sheet relative mx-auto ${
                  fixedSheetWidth ? 'w-[210mm]' : 'w-full max-w-[210mm]'
                } bg-white text-[#14202E] shadow-md border border-slate-200 overflow-hidden ${
                  isStamp && isFirst ? 'print-sheet-stamp-first min-h-[337mm]' : 'min-h-[297mm]'
                }`}
                style={{
                  paddingTop: `${topPadMm}mm`,
                  paddingBottom: isStamp ? '19mm' : '38mm',
                  paddingLeft: isStamp ? '25.4mm' : '13mm',
                  paddingRight: isStamp ? '19mm' : '13mm',
                }}
              >
                {!isStamp && (
                  <>
                    <img
                      src="/templates/letterhead-bg.png"
                      alt="COLOUR CAT Official Letterhead"
                      data-letterhead-bg="true"
                      className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
                    />
                    <div
                      data-doc-header="true"
                      className="absolute left-[24mm] right-[24mm] flex items-center justify-between text-[10pt] font-medium text-[#0D0D0D] z-10"
                      style={{top: '43.4mm'}}
                    >
                      <span>
                        <strong className="font-semibold">Ref:</strong>{' '}
                        {renderHighlightedText(agreementDoc.refNumber, searchQuery)}
                      </span>
                      <span>
                        <strong className="font-semibold">Date:</strong>{' '}
                        {renderHighlightedText(agreementDoc.displayDate, searchQuery)}
                      </span>
                    </div>
                  </>
                )}

                {isStamp && isFirst && (
                  <div
                    className="no-print-stamp-guide absolute left-4 right-4 top-3 border border-dashed border-amber-400 bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-900 rounded no-print"
                  >
                    Stamp Paper Top Clearance ({agreementDoc.stampTopMarginMm || 70} mm) — Keeps impressed non-judicial stamp visible.
                  </div>
                )}

                <div data-doc-body="true" className="relative z-10">
                  {page.sections.map((sec) => (
                    <SectionBlock key={sec.id} sec={sec} searchQuery={searchQuery} />
                  ))}
                </div>

                <div
                  data-doc-footer="true"
                  className={`absolute text-[9.5pt] text-[#14202E] font-medium z-10 ${
                    isStamp ? 'right-[19mm] bottom-[10mm]' : 'left-[21mm] bottom-[18mm]'
                  }`}
                >
                  {agreementDoc.language === 'Bangla'
                    ? `পৃষ্ঠা ${toBengaliDigits(pageNo)} / ${toBengaliDigits(totalPages)}`
                    : `Page ${pageNo} / ${totalPages}`}
                </div>
              </div>
            </ScaledA4Wrapper>
          );
        })}
      </div>
    );
  }

  return null;
};
