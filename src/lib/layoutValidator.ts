import type {BuiltQuotationDoc} from './docModel';

export type LayoutCheckSeverity = 'error' | 'warning' | 'info';

export interface LayoutIssue {
  id: string;
  severity: LayoutCheckSeverity;
  pageNumber?: number;
  title: string;
  detail: string;
}

export interface LayoutValidationReport {
  checkedAt: string;
  issues: LayoutIssue[];
  errorCount: number;
  warningCount: number;
  isPrintReady: boolean;
}

/**
 * Non-destructive document layout & print-readiness validator.
 * Inspects both BuiltQuotationDoc structure and rendered .print-sheet DOM elements.
 * Never truncates, edits, or calculates user-entered values.
 */
export function validateQuotationLayout(
  doc: BuiltQuotationDoc,
  pageElements: Array<HTMLDivElement | null>,
): LayoutValidationReport {
  const issues: LayoutIssue[] = [];

  // 1. Structural model checks
  if (doc.pages.length === 0) {
    issues.push({
      id: 'no_pages',
      severity: 'error',
      title: 'No pages generated',
      detail: 'The document model currently contains zero pages.',
    });
  }

  doc.pages.forEach((page, idx) => {
    const pageNo = idx + 1;
    if (page.sections.length === 0) {
      issues.push({
        id: `blank_page_${pageNo}`,
        severity: 'warning',
        pageNumber: pageNo,
        title: `Page ${pageNo} is empty`,
        detail: `Page ${pageNo} has no visible sections and would print as a blank letterhead page.`,
      });
    }

    for (const sec of page.sections) {
      if (sec.table && sec.table.rows.length > 14) {
        issues.push({
          id: `long_table_${pageNo}_${sec.id}`,
          severity: 'warning',
          pageNumber: pageNo,
          title: `Long BOQ / table on Page ${pageNo} (${sec.table.rows.length} rows)`,
          detail: 'This table may extend past the single A4 page bottom margin on print or require multi-page pagination.',
        });
      }
    }
  });

  // 2. DOM-level layout checks on rendered A4 sheets
  pageElements.forEach((el, idx) => {
    if (!el) return;
    const pageNo = idx + 1;

    // Check letterhead artwork loaded
    const bgImg = el.querySelector<HTMLImageElement>('img[data-letterhead-bg="true"]');
    if (!bgImg) {
      issues.push({
        id: `missing_letterhead_${pageNo}`,
        severity: 'error',
        pageNumber: pageNo,
        title: `Letterhead missing on Page ${pageNo}`,
        detail: 'Official COLOUR CAT letterhead artwork element was not found.',
      });
    } else if (bgImg.complete && bgImg.naturalWidth === 0) {
      issues.push({
        id: `broken_letterhead_${pageNo}`,
        severity: 'error',
        pageNumber: pageNo,
        title: `Letterhead image failed to load (Page ${pageNo})`,
        detail: 'Verify /templates/letterhead-bg.png is reachable before exporting PDF.',
      });
    }

    // Check Ref / Date header box and Footer page number
    const headerBar = el.querySelector('[data-doc-header="true"]');
    const footerBar = el.querySelector('[data-doc-footer="true"]');
    if (!headerBar || !footerBar) {
      issues.push({
        id: `missing_chrome_${pageNo}`,
        severity: 'warning',
        pageNumber: pageNo,
        title: `Header/Footer check failed on Page ${pageNo}`,
        detail: 'Expected Ref/Date header bar or Page No. footer element is missing.',
      });
    }

    // Check horizontal overflow (note: inspect inner body & unscaled sheet dimensions)
    const bodyContainer = el.querySelector<HTMLElement>('[data-doc-body="true"]');
    if (bodyContainer && bodyContainer.scrollWidth > bodyContainer.clientWidth + 3) {
      issues.push({
        id: `horiz_overflow_${pageNo}`,
        severity: 'warning',
        pageNumber: pageNo,
        title: `Horizontal overflow detected on Page ${pageNo}`,
        detail: 'A wide table or unbreakable text string exceeds the A4 printable content width.',
      });
    }

    // Check vertical collision with 38mm footer zone
    if (bodyContainer) {
      const sheetHeight = el.offsetHeight;
      const footerTopThreshold = sheetHeight * ((297 - 38) / 297);
      const bodyBottom = bodyContainer.offsetTop + bodyContainer.offsetHeight;
      if (sheetHeight > 0 && bodyBottom > footerTopThreshold + 4) {
        const overflowPx = Math.round(bodyBottom - footerTopThreshold);
        issues.push({
          id: `footer_overlap_${pageNo}`,
          severity: 'warning',
          pageNumber: pageNo,
          title: `Page ${pageNo} content approaches or exceeds footer margin (+${overflowPx}px)`,
          detail: 'Consider switching to Short mode, splitting work into Separate Quotation Parts, or reviewing via Editable DOCX.',
        });
      }
    }
  });

  // 3. Surface font readiness check
  if (typeof document !== 'undefined' && 'fonts' in document) {
    if (document.fonts.status !== 'loaded') {
      issues.push({
        id: 'fonts_loading',
        severity: 'info',
        title: 'Document fonts still loading',
        detail: 'Fonts will finish loading automatically before printing.',
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    checkedAt: new Date().toLocaleTimeString(),
    issues,
    errorCount,
    warningCount,
    isPrintReady: errorCount === 0,
  };
}
