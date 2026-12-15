import type {
  EditableDocumentPage,
  EditableDocumentSnapshot,
  EditableMarginsMm,
  EditablePageOrientation,
  EditablePageSize,
} from '../types';
import type {BuiltAgreementDoc, BuiltQuotationDoc, DocSection} from './docModel';
import {countMatchesInHtml, escapeHtml, replaceTextInHtml} from './editorHtmlAst';

export const PROTECTED_LETTERHEAD_MARGINS_MM: EditableMarginsMm = {
  top: 56,
  right: 13,
  bottom: 38,
  left: 13,
};

export const STAMP_PAPER_FIRST_MARGINS_MM = (topMm = 70): EditableMarginsMm => ({
  top: topMm,
  right: 19,
  bottom: 19,
  left: 25.4,
});

export const PLAIN_NORMAL_MARGINS_MM: EditableMarginsMm = {
  top: 25.4,
  right: 25.4,
  bottom: 25.4,
  left: 25.4,
};

export const PLAIN_NARROW_MARGINS_MM: EditableMarginsMm = {
  top: 12.7,
  right: 12.7,
  bottom: 12.7,
  left: 12.7,
};

export const PLAIN_WIDE_MARGINS_MM: EditableMarginsMm = {
  top: 25.4,
  right: 38.1,
  bottom: 25.4,
  left: 38.1,
};

export function getPageDimensionsMm(
  pageSize: EditablePageSize,
  orientation: EditablePageOrientation,
  isStampFirstPage = false,
): {widthMm: number; heightMm: number} {
  if (isStampFirstPage && orientation === 'portrait') {
    return {widthMm: 210, heightMm: 337};
  }
  const base =
    pageSize === 'A5'
      ? {w: 148, h: 210}
      : pageSize === 'Letter'
        ? {w: 215.9, h: 279.4}
        : {w: 210, h: 297};
  if (orientation === 'landscape') {
    return {widthMm: base.h, heightMm: base.w};
  }
  return {widthMm: base.w, heightMm: base.h};
}

function preserveMultilineHtml(text: string): string {
  return escapeHtml(text).replace(/\n/g, '<br />');
}

function sectionToHtml(sec: DocSection): string {
  if (sec.isCoverLetter && sec.coverLetter) {
    const cl = sec.coverLetter;
    const toHtml = cl.toLines
      .map((line, i) =>
        i === 0
          ? `<p style="margin: 0 0 2px 0; font-weight: bold; color: #0F3557; font-size: 10pt;">${escapeHtml(line)}</p>`
          : `<p style="margin: 0 0 2px 0; color: #14202E; font-size: 10pt;">${escapeHtml(line)}</p>`,
      )
      .join('');
    const bulletsHtml = cl.summaryBullets
      .map(
        (b) =>
          `<li style="margin: 0 0 4px 0; font-size: 10pt; line-height: 1.5; color: #14202E;">${preserveMultilineHtml(b)}</li>`,
      )
      .join('');

    return `
      <div data-section-id="${escapeHtml(sec.id)}" style="margin-bottom: 12px;">
        <p style="margin: 0 0 10px 0; padding-bottom: 6px; border-bottom: 1px solid #D5DCE5; font-weight: bold; color: #0F3557; font-size: 10pt;">${escapeHtml(cl.quotationNoLine)}</p>
        ${toHtml}
        <p style="margin: 10px 0 10px 0; padding-bottom: 6px; border-bottom: 2px solid #F26A10; font-weight: bold; color: #0F3557; font-size: 10.5pt;">${escapeHtml(cl.subjectLine)}</p>
        <p style="margin: 4px 0 8px 0; font-weight: bold; color: #14202E; font-size: 10pt;">${escapeHtml(cl.salutation)}</p>
        <p style="margin: 0 0 8px 0; color: #14202E; font-size: 10pt; line-height: 1.55;">${preserveMultilineHtml(cl.introParagraph)}</p>
        <p style="margin: 6px 0 4px 0; font-weight: 600; color: #0F3557; font-size: 10pt;">${escapeHtml(cl.summaryIntro)}</p>
        <ul style="margin: 0 0 10px 0; padding-left: 20px;">${bulletsHtml}</ul>
        <p style="margin: 0 0 14px 0; color: #14202E; font-size: 10pt; line-height: 1.55;">${preserveMultilineHtml(cl.closingParagraph)}</p>
        <p style="margin: 14px 0 18px 0; color: #14202E; font-size: 10pt;">${escapeHtml(cl.signOffGreeting)}</p>
        <p style="margin: 0 0 2px 0; font-weight: bold; color: #0F3557; font-size: 10.5pt;">${escapeHtml(cl.signerName)}</p>
        <p style="margin: 0 0 2px 0; color: #14202E; font-size: 9.5pt;">${escapeHtml(cl.signerTitle)}</p>
        <p style="margin: 0 0 4px 0; color: #14202E; font-size: 9.5pt;">${escapeHtml(cl.signerContact)}</p>
        <p style="margin: 4px 0 0 0; font-weight: bold; color: #F26A10; font-size: 10pt;">${escapeHtml(cl.companyIdentityLine)}</p>
      </div>
    `.trim();
  }

  if (sec.isDraftNotice) {
    const noteParts: string[] = [];
    if (!sec.hideTitle && sec.title) {
      noteParts.push(
        `<p style="margin: 0 0 2px 0; font-size: 8.5pt; font-weight: bold; color: #4A5568;">${escapeHtml(sec.title)}</p>`,
      );
    }
    if (sec.paragraphs) {
      sec.paragraphs.forEach((p) => {
        noteParts.push(
          `<p style="margin: 0 0 4px 0; font-size: 8.5pt; line-height: 1.4; color: #526071;">${preserveMultilineHtml(p)}</p>`,
        );
      });
    }
    return `<div data-section-id="${escapeHtml(sec.id)}" style="margin-top: 10px; margin-bottom: 10px; padding-top: 6px; border-top: 1px solid #D5DCE5;">${noteParts.join('')}</div>`;
  }

  const parts: string[] = [];
  if (!sec.hideTitle && sec.title) {
    parts.push(
      `<h3 style="margin: 0 0 8px 0; padding-bottom: 3px; border-bottom: 1.5px solid #F26A10; font-size: 11.5pt; font-weight: bold; color: #0F3557;">${escapeHtml(sec.title)}</h3>`,
    );
  }

  if (sec.paragraphs) {
    sec.paragraphs.forEach((p, idx) => {
      const isSigHeading = sec.isSignatureBlock && idx === 0;
      parts.push(
        `<p style="margin: 0 0 6px 0; font-size: 9.5pt; line-height: 1.45; color: ${
          isSigHeading ? '#0F3557' : '#14202E'
        }; ${isSigHeading ? 'font-weight: bold;' : ''}">${preserveMultilineHtml(p)}</p>`,
      );
    });
  }

  if (sec.bullets && sec.bullets.length > 0) {
    const lis = sec.bullets
      .map(
        (b) =>
          `<li style="margin: 0 0 4px 0; font-size: 9.5pt; line-height: 1.4; color: #14202E;">${preserveMultilineHtml(b)}</li>`,
      )
      .join('');
    parts.push(`<ul style="margin: 0 0 8px 0; padding-left: 20px;">${lis}</ul>`);
  }

  if (sec.kvRows && sec.kvRows.length > 0) {
    const trs = sec.kvRows
      .map((row, idx) => {
        const bg = idx % 2 === 0 ? '#F4F7FA' : '#FFFFFF';
        return `<tr style="background-color: ${bg};">
          <td style="width: 34%; border: 1px solid #D5DCE5; padding: 5px 8px; font-weight: 600; color: #0F3557; font-size: 9pt; vertical-align: top;">${preserveMultilineHtml(row.label)}</td>
          <td style="width: 66%; border: 1px solid #D5DCE5; padding: 5px 8px; color: #14202E; font-size: 9pt; vertical-align: top;">${preserveMultilineHtml(row.value)}</td>
        </tr>`;
      })
      .join('');
    parts.push(
      `<table data-table-kind="kv" data-border-style="solid" data-border-width="1" data-border-color="#BFC8D2" style="width: 100%; border-collapse: collapse; border: 1px solid #BFC8D2; margin: 0 0 10px 0;"><tbody>${trs}</tbody></table>`,
    );
  }

  if (sec.table) {
    const rightSet = new Set(sec.table.rightAlignCols || []);
    const ths = sec.table.headers
      .map((h, i) => {
        const w = sec.table?.colWidthsPct?.[i];
        const align = rightSet.has(i) ? 'right' : 'left';
        return `<th style="${w ? `width: ${w}%; ` : ''}border: 1px solid #0F3557; background-color: #0F3557; color: #FFFFFF; padding: 6px 8px; font-weight: 600; font-size: 9pt; text-align: ${align};">${preserveMultilineHtml(h)}</th>`;
      })
      .join('');
    const trs = sec.table.rows
      .map((row, rIdx) => {
        const bg = rIdx % 2 === 1 ? '#F4F7FA' : '#FFFFFF';
        const tds = row
          .map((cell, cIdx) => {
            const align = rightSet.has(cIdx) ? 'right' : 'left';
            return `<td style="border: 1px solid #D5DCE5; background-color: ${bg}; color: #14202E; padding: 5px 8px; font-size: 9pt; text-align: ${align}; vertical-align: top;">${preserveMultilineHtml(cell)}</td>`;
          })
          .join('');
        return `<tr>${tds}</tr>`;
      })
      .join('');

    parts.push(
      `<table data-table-kind="data" data-repeat-header="true" data-border-style="solid" data-border-width="1" data-border-color="#0F3557" style="width: 100%; border-collapse: collapse; border: 1px solid #0F3557; margin: 0 0 10px 0;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`,
    );
  }

  return `<div data-section-id="${escapeHtml(sec.id)}" style="margin-bottom: 12px;">${parts.join('')}</div>`;
}

export function convertBuiltQuotationToEditable(doc: BuiltQuotationDoc): EditableDocumentSnapshot {
  const pages: EditableDocumentPage[] = doc.pages.map((p, idx) => ({
    id: `page_${idx + 1}_${Date.now().toString(36)}`,
    html:
      p.sections.map((sec) => sectionToHtml(sec)).join('') ||
      '<p style="margin: 0 0 8px 0; font-size: 10pt; color: #14202E;"><br /></p>',
  }));

  if (pages.length === 0) {
    pages.push({
      id: `page_1_${Date.now().toString(36)}`,
      html: '<p style="margin: 0 0 8px 0; font-size: 10pt; color: #14202E;"><br /></p>',
    });
  }

  return {
    version: 1,
    sourceType: 'quotation',
    refNumber: doc.refNumber,
    displayDate: doc.displayDate,
    language: doc.language,
    useProtectedTemplate: true,
    pageSize: 'A4',
    orientation: 'portrait',
    marginsMm: {...PROTECTED_LETTERHEAD_MARGINS_MM},
    showPageNumbers: true,
    customHeaderNote: '',
    customFooterNote: '',
    pages,
    updatedAt: new Date().toISOString(),
  };
}

export function convertBuiltAgreementToEditable(doc: BuiltAgreementDoc): EditableDocumentSnapshot {
  const isStamp = doc.pageSetup === 'stamp_paper';
  const pages: EditableDocumentPage[] = doc.pages.map((p, idx) => ({
    id: `page_${idx + 1}_${Date.now().toString(36)}`,
    html:
      p.sections.map((sec) => sectionToHtml(sec)).join('') ||
      '<p style="margin: 0 0 8px 0; font-size: 10pt; color: #14202E;"><br /></p>',
    sectionBreakAfter: isStamp && idx === 0 ? true : undefined,
  }));

  if (pages.length === 0) {
    pages.push({
      id: `page_1_${Date.now().toString(36)}`,
      html: '<p style="margin: 0 0 8px 0; font-size: 10pt; color: #14202E;"><br /></p>',
    });
  }

  return {
    version: 1,
    sourceType: 'agreement',
    refNumber: doc.refNumber,
    displayDate: doc.displayDate,
    language: doc.language,
    useProtectedTemplate: !isStamp,
    stampPaperFirstPage: isStamp,
    stampTopMarginMm: doc.stampTopMarginMm || 70,
    pageSize: 'A4',
    orientation: 'portrait',
    marginsMm: isStamp
      ? {top: 19, right: 19, bottom: 19, left: 25.4}
      : {...PROTECTED_LETTERHEAD_MARGINS_MM},
    showPageNumbers: true,
    customHeaderNote: '',
    customFooterNote: '',
    pages,
    updatedAt: new Date().toISOString(),
  };
}

export function cloneEditableSnapshot(snapshot: EditableDocumentSnapshot): EditableDocumentSnapshot {
  return {
    ...snapshot,
    marginsMm: {...snapshot.marginsMm},
    pages: snapshot.pages.map((p) => ({...p})),
  };
}

export interface SnapshotFindMatch {
  pageIndex: number;
  pageMatchCount: number;
  cumulativeStart: number;
}

export function findMatchesInSnapshot(
  snapshot: EditableDocumentSnapshot,
  query: string,
  caseSensitive = false,
): {total: number; perPage: SnapshotFindMatch[]} {
  const q = query;
  if (!q) return {total: 0, perPage: []};
  let cumulative = 0;
  const perPage: SnapshotFindMatch[] = [];
  snapshot.pages.forEach((p, idx) => {
    const cnt = countMatchesInHtml(p.html, q, caseSensitive);
    if (cnt > 0) {
      perPage.push({pageIndex: idx, pageMatchCount: cnt, cumulativeStart: cumulative});
      cumulative += cnt;
    }
  });
  return {total: cumulative, perPage};
}

export function replaceAllInSnapshot(
  snapshot: EditableDocumentSnapshot,
  query: string,
  replacement: string,
  caseSensitive = false,
): {snapshot: EditableDocumentSnapshot; replacedCount: number} {
  if (!query) return {snapshot, replacedCount: 0};
  let totalReplaced = 0;
  const nextPages = snapshot.pages.map((page) => {
    const res = replaceTextInHtml(page.html, query, replacement, {caseSensitive});
    totalReplaced += res.replacedCount;
    return res.replacedCount > 0 ? {...page, html: res.html} : page;
  });
  if (totalReplaced === 0) return {snapshot, replacedCount: 0};
  return {
    snapshot: {
      ...snapshot,
      pages: nextPages,
      updatedAt: new Date().toISOString(),
    },
    replacedCount: totalReplaced,
  };
}

export function replaceSingleInSnapshot(
  snapshot: EditableDocumentSnapshot,
  query: string,
  replacement: string,
  globalMatchIndex: number,
  caseSensitive = false,
): {snapshot: EditableDocumentSnapshot; replaced: boolean} {
  if (!query) return {snapshot, replaced: false};
  let runningOffset = 0;
  for (let i = 0; i < snapshot.pages.length; i++) {
    const page = snapshot.pages[i];
    const cnt = countMatchesInHtml(page.html, query, caseSensitive);
    if (globalMatchIndex >= runningOffset && globalMatchIndex < runningOffset + cnt) {
      const localIdx = globalMatchIndex - runningOffset;
      const res = replaceTextInHtml(page.html, query, replacement, {
        caseSensitive,
        occurrenceIndex: localIdx,
      });
      if (res.replacedCount > 0) {
        const nextPages = [...snapshot.pages];
        nextPages[i] = {...page, html: res.html};
        return {
          snapshot: {
            ...snapshot,
            pages: nextPages,
            updatedAt: new Date().toISOString(),
          },
          replaced: true,
        };
      }
    }
    runningOffset += cnt;
  }
  return {snapshot, replaced: false};
}
