import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useReactToPrint} from 'react-to-print';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Edit3,
  FileDown,
  FileEdit,
  GitCompare,
  Lock,
  Maximize,
  Maximize2,
  Minimize,
  MoreHorizontal,
  MoveHorizontal,
  PanelLeft,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {BuiltQuotationDoc} from '../lib/docModel';
import {convertBuiltQuotationToEditable} from '../lib/editableDocModel';
import {validateQuotationLayout, type LayoutValidationReport} from '../lib/layoutValidator';
import {
  compareQuotationSnapshots,
  snapshotFromVersion,
  type ComparableQuotationSnapshot,
} from '../lib/versionDiff';
import type {
  BoqRow,
  DocumentFormatPref,
  DocumentLanguage,
  DocumentStatus,
  EditableDocumentSnapshot,
  FormSection,
  QuotationAnswers,
  QuotationExtraConfig,
  QuotationLengthMode,
  QuotationVersion,
} from '../types';
import {A4_HEIGHT_PX, A4_WIDTH_PX, DocumentPreviewSheet} from './DocumentPreviewSheet';
import {WordDocumentEditor} from './WordDocumentEditor';

export type ZoomMode = 'fit-width' | 'fit-page' | 'actual' | 'custom';

interface QuotationPreviewProps {
  quotationId: string | null;
  refNumber: string;
  quotationNo: string;
  quoteDate: string;
  status: DocumentStatus;
  language: DocumentLanguage;
  lengthMode: QuotationLengthMode;
  formatPref: DocumentFormatPref;
  answers: QuotationAnswers;
  boqRows: BoqRow[];
  extraConfig: QuotationExtraConfig;
  builtDoc: BuiltQuotationDoc;
  versions: QuotationVersion[];
  viewingVersion: number | null;
  formSections: FormSection[];
  saving: boolean;
  onBackToForm: () => void;
  onDownloadDocx: (snapshotOverride?: EditableDocumentSnapshot) => Promise<void>;
  onFinalize: (note?: string) => Promise<boolean>;
  onLoadVersion?: (v: QuotationVersion) => void;
  onUpdateEditedDocument?: (snap: EditableDocumentSnapshot | undefined) => void;
  onSaveEditedDocument?: (
    snap: EditableDocumentSnapshot,
    targetStatus: DocumentStatus,
    note?: string,
  ) => Promise<boolean>;
}

const MIN_SCALE = 0.3;
const MAX_SCALE = 2.0;

export const QuotationPreview: React.FC<QuotationPreviewProps> = ({
  quotationId,
  refNumber,
  quotationNo,
  quoteDate,
  status,
  language,
  lengthMode,
  formatPref,
  answers,
  boqRows,
  extraConfig,
  builtDoc,
  versions,
  viewingVersion,
  formSections,
  saving,
  onBackToForm,
  onDownloadDocx,
  onFinalize,
  onLoadVersion,
  onUpdateEditedDocument,
  onSaveEditedDocument,
}) => {
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const printContentRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pinchStartRef = useRef<{dist: number; scale: number} | null>(null);

  const editedDocument = extraConfig.editedDocument;
  const totalPages = editedDocument ? editedDocument.pages.length : builtDoc.pages.length;
  const [isWordEditing, setIsWordEditing] = useState(false);

  // Responsive default zoom: mobile -> fit-width, wide desktop -> 100% if fits, else fit-width
  const [zoomMode, setZoomMode] = useState<ZoomMode>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 920) return 'fit-width';
    return 'actual';
  });
  const [scale, setScale] = useState<number>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 920) {
      return Math.max(MIN_SCALE, Math.min(1, (window.innerWidth - 28) / A4_WIDTH_PX));
    }
    return 1;
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [pageJumpInput, setPageJumpInput] = useState('1');
  const [showThumbnails, setShowThumbnails] = useState<boolean>(() => {
    if (typeof window !== 'undefined') return window.innerWidth >= 1200;
    return false;
  });
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Search state
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Modals / Popovers
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [finalizeNote, setFinalizeNote] = useState('Finalized from Document Preview');
  const [finalizeError, setFinalizeError] = useState('');
  const [showValidationPanel, setShowValidationPanel] = useState(false);
  const [showMobileMore, setShowMobileMore] = useState(false);
  const [docxBusy, setDocxBusy] = useState(false);
  const [printBusy, setPrintBusy] = useState(false);

  // Version Compare selection
  const [compareLeftKey, setCompareLeftKey] = useState<string>('');
  const [compareRightKey, setCompareRightKey] = useState<string>('current');
  const [compareFilter, setCompareFilter] = useState<
    'all' | 'Financial (Manual)' | 'Client & Project' | 'Technical & Scope' | 'BOQ'
  >('all');

  // Layout Validation Report
  const [layoutReport, setLayoutReport] = useState<LayoutValidationReport | null>(null);

  const registerPageRef = useCallback((idx: number, el: HTMLDivElement | null) => {
    pageRefs.current[idx] = el;
  }, []);

  // Compute responsive Fit-to-Width / Fit-to-Page scale from canvas viewport size
  const computeAutoScale = useCallback(
    (mode: ZoomMode): number => {
      const container = canvasScrollRef.current;
      const availW = container ? container.clientWidth : window.innerWidth;
      const availH = container ? container.clientHeight : window.innerHeight - 110;
      const horizontalPad = window.innerWidth < 768 ? 20 : 64;
      const verticalPad = window.innerWidth < 768 ? 32 : 48;

      if (mode === 'fit-width') {
        const s = (availW - horizontalPad) / A4_WIDTH_PX;
        return Math.max(MIN_SCALE, Math.min(1.5, Number(s.toFixed(3))));
      }
      if (mode === 'fit-page') {
        const sW = (availW - horizontalPad) / A4_WIDTH_PX;
        const sH = (availH - verticalPad) / A4_HEIGHT_PX;
        return Math.max(MIN_SCALE, Math.min(1.5, Number(Math.min(sW, sH).toFixed(3))));
      }
      if (mode === 'actual') return 1;
      return scale;
    },
    [scale],
  );

  // Sync scale when zoomMode or viewport resizes
  useEffect(() => {
    if (zoomMode === 'custom') return;
    const updateScale = () => {
      setScale(computeAutoScale(zoomMode));
    };
    updateScale();
    const container = canvasScrollRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && container ? new ResizeObserver(updateScale) : null;
    if (container) ro?.observe(container);
    window.addEventListener('resize', updateScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, [zoomMode, showThumbnails, computeAutoScale]);

  // Track visible page via IntersectionObserver
  useEffect(() => {
    const root = canvasScrollRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;

    const ratios = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const pNo = Number((entry.target as HTMLElement).dataset.pageNumber || 1);
          ratios.set(pNo, entry.intersectionRatio);
        }
        let bestPage = currentPage;
        let bestRatio = -1;
        ratios.forEach((r, p) => {
          if (r > bestRatio) {
            bestRatio = r;
            bestPage = p;
          }
        });
        if (bestRatio > 0) {
          setCurrentPage(bestPage);
          setPageJumpInput(String(bestPage));
        }
      },
      {
        root,
        threshold: [0.1, 0.25, 0.5, 0.75, 0.95],
      },
    );

    pageRefs.current.slice(0, totalPages).forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [totalPages, scale, builtDoc]);

  // Keep pageJumpInput in sync
  useEffect(() => {
    setPageJumpInput(String(currentPage));
  }, [currentPage]);

  // Run non-destructive layout validation after render & image settling
  const runLayoutValidation = useCallback(() => {
    const report = validateQuotationLayout(builtDoc, pageRefs.current.slice(0, totalPages));
    setLayoutReport(report);
  }, [builtDoc, totalPages]);

  useEffect(() => {
    const t = setTimeout(runLayoutValidation, 250);
    return () => clearTimeout(t);
  }, [runLayoutValidation, scale]);

  // Fullscreen change listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Scroll to specific 1-based page number
  const scrollToPage = useCallback(
    (pageNo: number) => {
      const clamped = Math.max(1, Math.min(totalPages, pageNo));
      const el = pageRefs.current[clamped - 1];
      if (el) {
        el.scrollIntoView({behavior: 'smooth', block: 'start'});
        setCurrentPage(clamped);
        setPageJumpInput(String(clamped));
      }
    },
    [totalPages],
  );

  // Zoom controls
  const handleZoomIn = useCallback(() => {
    setZoomMode('custom');
    setScale((s) => Math.min(MAX_SCALE, Number((s + 0.1).toFixed(2))));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoomMode('custom');
    setScale((s) => Math.max(MIN_SCALE, Number((s - 0.1).toFixed(2))));
  }, []);

  const handleSelectZoomMode = useCallback((mode: ZoomMode) => {
    setZoomMode(mode);
    if (mode === 'actual') setScale(1);
  }, []);

  // Toggle browser Fullscreen safely
  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const target = workspaceRef.current || document.documentElement;
        if (target.requestFullscreen) {
          await target.requestFullscreen();
        }
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Safe fallback when sandbox/mobile browser restricts Fullscreen API
      setIsFullscreen((prev) => !prev);
    }
  }, []);

  // Print / Save PDF via react-to-print v3
  const safeDocTitle = useMemo(() => {
    const base = (quotationNo || refNumber || 'COLOUR_CAT_Quotation')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 60);
    return `${base}_v${viewingVersion || 1}`;
  }, [quotationNo, refNumber, viewingVersion]);

  const printPageSizeCss = useMemo(() => {
    if (!editedDocument) return 'A4 portrait';
    return `${editedDocument.pageSize} ${editedDocument.orientation}`;
  }, [editedDocument]);

  const triggerReactToPrint = useReactToPrint({
    contentRef: printContentRef,
    documentTitle: safeDocTitle,
    pageStyle: `
      @page {
        size: ${printPageSizeCss};
        margin: 0;
      }
      @media print {
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
      }
    `,
    onBeforePrint: async () => {
      setPrintBusy(true);
      try {
        if ('fonts' in document) {
          await document.fonts.ready;
        }
        const root = printContentRef.current;
        if (root) {
          const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img'));
          await Promise.all(
            imgs.map((img) => {
              if (img.complete) return Promise.resolve();
              return new Promise<void>((resolve) => {
                img.addEventListener('load', () => resolve(), {once: true});
                img.addEventListener('error', () => resolve(), {once: true});
                setTimeout(resolve, 1500);
              });
            }),
          );
        }
      } finally {
        setPrintBusy(false);
      }
    },
    onAfterPrint: () => {
      setPrintBusy(false);
    },
  });

  const handlePrintPdf = useCallback(() => {
    triggerReactToPrint();
  }, [triggerReactToPrint]);

  const handleDocxClick = useCallback(async () => {
    setDocxBusy(true);
    try {
      await onDownloadDocx();
    } finally {
      setDocxBusy(false);
    }
  }, [onDownloadDocx]);

  // Search matching + active match scrolling
  useEffect(() => {
    const root = printContentRef.current;
    if (!root) return;
    const marks = Array.from(root.querySelectorAll<HTMLElement>('mark[data-search-match="true"]'));
    marks.forEach((m) => m.classList.remove('search-match-active'));

    setMatchCount(marks.length);
    if (marks.length === 0) {
      setActiveMatchIdx(0);
      return;
    }
    const clampedIdx = activeMatchIdx >= marks.length ? 0 : activeMatchIdx < 0 ? marks.length - 1 : activeMatchIdx;
    if (clampedIdx !== activeMatchIdx) {
      setActiveMatchIdx(clampedIdx);
    }
    const activeEl = marks[clampedIdx];
    if (activeEl) {
      activeEl.classList.add('search-match-active');
      activeEl.scrollIntoView({behavior: 'smooth', block: 'center', inline: 'nearest'});
    }
  }, [searchQuery, activeMatchIdx, builtDoc]);

  const closeSearch = useCallback(() => {
    setShowSearch(false);
    setSearchQuery('');
    setMatchCount(0);
    setActiveMatchIdx(0);
  }, []);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintPdf();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowSearch(true);
        setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }

      if (e.key === 'Escape') {
        if (showCompareModal) {
          setShowCompareModal(false);
          return;
        }
        if (showFinalizeModal) {
          setShowFinalizeModal(false);
          return;
        }
        if (showValidationPanel) {
          setShowValidationPanel(false);
          return;
        }
        if (showMobileMore) {
          setShowMobileMore(false);
          return;
        }
        if (showSearch) {
          closeSearch();
          return;
        }
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        return;
      }

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        handleZoomIn();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        handleZoomOut();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        handleSelectZoomMode('actual');
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (currentPage < totalPages) scrollToPage(currentPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (currentPage > 1) scrollToPage(currentPage - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handlePrintPdf,
    handleZoomIn,
    handleZoomOut,
    handleSelectZoomMode,
    closeSearch,
    showSearch,
    showCompareModal,
    showFinalizeModal,
    showValidationPanel,
    showMobileMore,
    currentPage,
    totalPages,
    scrollToPage,
  ]);

  // Ctrl/Cmd + Wheel Zoom on canvas
  const handleWheelZoom = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoomMode('custom');
    setScale((prev) => {
      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Number((prev + delta).toFixed(2))));
    });
  }, []);

  // Touch pinch-to-zoom on Android mobile
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = {dist: Math.hypot(dx, dy), scale};
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchStartRef.current.dist > 10) {
        const nextScale = pinchStartRef.current.scale * (dist / pinchStartRef.current.dist);
        setZoomMode('custom');
        setScale(Math.max(MIN_SCALE, Math.min(MAX_SCALE, Number(nextScale.toFixed(2)))));
      }
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
  };

  // Version Comparison snapshots
  const currentSnapshot: ComparableQuotationSnapshot = useMemo(
    () => ({
      label: viewingVersion
        ? `Current Editor (from v${viewingVersion})`
        : 'Current Unsaved Draft',
      ref_number: refNumber,
      quotation_no: quotationNo,
      quote_date: quoteDate,
      status,
      language,
      length_mode: lengthMode,
      format_pref: formatPref,
      answers,
      boq_rows: boqRows,
      extra_config: extraConfig,
    }),
    [viewingVersion, refNumber, quotationNo, quoteDate, status, language, lengthMode, formatPref, answers, boqRows, extraConfig],
  );

  // Initialize compareLeftKey when versions exist
  useEffect(() => {
    if (versions.length >= 2 && !compareLeftKey) {
      setCompareLeftKey(String(versions[1].version_number));
      setCompareRightKey(String(versions[0].version_number));
    } else if (versions.length === 1 && !compareLeftKey) {
      setCompareLeftKey(String(versions[0].version_number));
      setCompareRightKey('current');
    }
  }, [versions, compareLeftKey]);

  const diffResult = useMemo(() => {
    const resolveSnap = (key: string): ComparableQuotationSnapshot | null => {
      if (key === 'current') return currentSnapshot;
      const vNum = Number(key);
      const found = versions.find((v) => v.version_number === vNum);
      return found ? snapshotFromVersion(found) : null;
    };
    const left = resolveSnap(compareLeftKey);
    const right = resolveSnap(compareRightKey);
    if (!left || !right) return null;
    return compareQuotationSnapshots(left, right, formSections);
  }, [compareLeftKey, compareRightKey, currentSnapshot, versions, formSections]);

  const isFinalLocked = status === 'Final' || status === 'Approved';
  const totalNoticesCount =
    builtDoc.warnings.length +
    (layoutReport ? layoutReport.errorCount + layoutReport.warningCount : 0);

  return (
    <div
      ref={workspaceRef}
      className="fixed inset-0 z-50 flex flex-col bg-[var(--cc-bg-2)] text-[var(--cc-text)] select-none md:select-auto"
    >
      {/* PRIMARY WORD / ACROBAT-INSPIRED DOCUMENT TOOLBAR */}
      <header className="no-print shrink-0 border-b border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-sm z-30">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-4 py-2">
          {/* Left Group: 1. Back + Title + Status + 6. Thumbnails Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToForm}
              title="Back to Quotation Form"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Back to Form</span>
            </button>

            <button
              type="button"
              onClick={() => setShowThumbnails((v) => !v)}
              title="Toggle Page Thumbnails"
              aria-label="Toggle Page Thumbnails"
              className={`inline-flex items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold min-h-[38px] min-w-[38px] transition-colors ${
                showThumbnails
                  ? 'cc-grad-blue border-transparent text-white shadow-xs'
                  : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-blue)]'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <div className="min-w-0 hidden lg:block pl-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-display font-bold text-[var(--cc-text)] truncate max-w-[200px]">
                  {quotationNo || refNumber || 'Draft Quotation'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide tabular-nums ${
                    isFinalLocked ? 'text-[var(--cc-success)]' : 'text-[var(--cc-text-muted)]'
                  }`}
                >
                  {isFinalLocked && <Lock className="w-2.5 h-2.5" />}
                  {status}
                  {viewingVersion ? ` · v${viewingVersion}` : ''}
                </span>
              </div>
              <div className="text-[11px] text-[var(--cc-text-muted)] truncate max-w-[240px]">
                {String(answers.client || 'Untitled Client')} · {language} · {lengthMode}
              </div>
            </div>
          </div>

          {/* Center Group: Page Navigation (2-5) & Zoom Controls (7-12) */}
          <div className="hidden md:flex items-center gap-1.5">
            {/* Page Prev / Jump / Total / Next */}
            <div className="flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-1.5 py-1">
              <button
                type="button"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                title="Previous Page"
                aria-label="Previous Page"
                className="rounded p-1 text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)] disabled:opacity-35"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = parseInt(pageJumpInput, 10);
                  if (!Number.isNaN(n)) scrollToPage(n);
                }}
                className="flex items-center gap-1 text-xs font-medium"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Jump to page number"
                  value={pageJumpInput}
                  onChange={(e) => setPageJumpInput(e.target.value)}
                  onBlur={() => {
                    const n = parseInt(pageJumpInput, 10);
                    if (!Number.isNaN(n)) scrollToPage(n);
                    else setPageJumpInput(String(currentPage));
                  }}
                  className="cc-input w-9 px-1 py-0.5 text-center text-xs font-semibold tabular-nums"
                />
                <span className="text-[var(--cc-text-muted)] pr-1 tabular-nums">
                  / {totalPages}
                </span>
              </form>
              <button
                type="button"
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                title="Next Page"
                aria-label="Next Page"
                className="rounded p-1 text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)] disabled:opacity-35"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            {/* Zoom Out / % / Zoom In / Fit Width / Fit Page / 100% */}
            <div className="flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-1.5 py-1">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={scale <= MIN_SCALE}
                title="Zoom Out (Ctrl+-)"
                aria-label="Zoom Out"
                className="rounded p-1 text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)] disabled:opacity-35"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="min-w-[44px] text-center text-xs font-semibold tabular-nums text-[var(--cc-text)]">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={scale >= MAX_SCALE}
                title="Zoom In (Ctrl++)"
                aria-label="Zoom In"
                className="rounded p-1 text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)] disabled:opacity-35"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              <div className="mx-0.5 h-4 w-px bg-[var(--cc-border)]" />

              <button
                type="button"
                onClick={() => handleSelectZoomMode('fit-width')}
                title="Fit to Width"
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  zoomMode === 'fit-width'
                    ? 'cc-grad-blue text-white'
                    : 'text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)]'
                }`}
              >
                <MoveHorizontal className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Fit Width</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectZoomMode('fit-page')}
                title="Fit to Page"
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  zoomMode === 'fit-page'
                    ? 'cc-grad-blue text-white'
                    : 'text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)]'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Fit Page</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectZoomMode('actual')}
                title="Actual Size (100%)"
                className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                  zoomMode === 'actual'
                    ? 'cc-grad-blue text-white'
                    : 'text-[var(--cc-text-2)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)]'
                }`}
              >
                100%
              </button>
            </div>
          </div>

          {/* Right Group: 13. Edit, 14. Search, 15. Compare, Validation, 16. Finalize, 17. DOCX, 18. Print/PDF, 19. Fullscreen */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowSearch((prev) => {
                  const next = !prev;
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 40);
                  else closeSearch();
                  return next;
                });
              }}
              title="Search Document (Ctrl+F)"
              aria-label="Search Document"
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold min-h-[38px] whitespace-nowrap transition-colors ${
                showSearch
                  ? 'border-[var(--cc-amber)] bg-[var(--cc-amber)]/15 text-[var(--cc-amber)]'
                  : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-blue)]'
              }`}
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">Search</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCompareModal(true)}
              title="Compare Versions"
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors"
            >
              <GitCompare className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">Compare</span>
            </button>

            <button
              type="button"
              onClick={() => {
                runLayoutValidation();
                setShowValidationPanel((v) => !v);
              }}
              title="Document Layout & Completeness Check"
              className={`hidden sm:inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold min-h-[38px] whitespace-nowrap transition-colors ${
                totalNoticesCount > 0
                  ? 'border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/15 text-[var(--cc-warning)]'
                  : 'border-[var(--cc-success)]/40 bg-[var(--cc-success)]/15 text-[var(--cc-success)]'
              }`}
            >
              {totalNoticesCount > 0 ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden xl:inline tabular-nums">
                {totalNoticesCount > 0 ? `Checks (${totalNoticesCount})` : 'Ready'}
              </span>
            </button>

            <button
              type="button"
              onClick={onBackToForm}
              title="Back to Questionnaire Form"
              className="hidden md:inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors"
            >
              <Edit3 className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">Form</span>
            </button>

            <button
              type="button"
              onClick={() => setIsWordEditing(true)}
              title="Open MS Word-like Document Editor"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-blue)]/50 bg-[var(--cc-blue)]/10 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-[var(--cc-blue)] hover:bg-[var(--cc-blue)]/20 min-h-[38px] whitespace-nowrap transition-colors"
            >
              <FileEdit className="w-4 h-4 shrink-0" />
              <span className="hidden min-[390px]:inline">Edit Document</span>
              <span className="min-[390px]:hidden">Edit</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFinalizeError('');
                setShowFinalizeModal(true);
              }}
              disabled={saving}
              title="Finalize Quotation"
              className="hidden sm:inline-flex items-center gap-1 rounded-lg cc-grad-blue px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 min-h-[38px] whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{isFinalLocked ? 'Finalize New' : 'Finalize'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleDocxClick()}
              disabled={docxBusy}
              title="Download Editable DOCX"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-60 min-h-[38px] whitespace-nowrap transition-colors"
            >
              <FileDown className="w-4 h-4 shrink-0 text-[var(--cc-blue)]" />
              <span className="hidden sm:inline">{docxBusy ? 'Building...' : 'DOCX'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={printBusy}
              title="Print / Save as PDF (Ctrl+P)"
              className="inline-flex items-center gap-1 rounded-lg cc-grad-amber px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 min-h-[38px] whitespace-nowrap"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{printBusy ? 'Preparing...' : 'Print / PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? 'Exit Full-Screen' : 'Full-Screen Preview'}
              aria-label="Toggle Full-Screen"
              className="hidden sm:inline-flex items-center justify-center rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1.5 text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] min-w-[38px] transition-colors"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowMobileMore((v) => !v)}
              aria-label="More preview actions"
              className="sm:hidden inline-flex items-center justify-center rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1.5 text-[var(--cc-text)] min-h-[38px] min-w-[38px]"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Search Bar (English + Bangla) */}
        {showSearch && (
          <div className="border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-2)] px-3 sm:px-4 py-2 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[180px] sm:max-w-md">
              <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)] absolute left-2.5 top-3 sm:top-2.5" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveMatchIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matchCount > 0) {
                    e.preventDefault();
                    setActiveMatchIdx((idx) => (e.shiftKey ? idx - 1 : idx + 1));
                  }
                }}
                placeholder="Search English or বাংলা text in quotation..."
                className="cc-input w-full pl-8 pr-3 py-1.5 text-xs min-h-[38px] sm:min-h-0"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs ml-auto sm:ml-0">
              <span className="min-w-[70px] text-center font-semibold text-[var(--cc-text-2)] tabular-nums">
                {searchQuery.trim()
                  ? matchCount > 0
                    ? `${activeMatchIdx + 1} / ${matchCount}`
                    : '0 matches'
                  : 'Type to find'}
              </span>
              <button
                type="button"
                disabled={matchCount === 0}
                onClick={() => setActiveMatchIdx((i) => (i - 1 + matchCount) % matchCount)}
                title="Previous match"
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-1.5 text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-40 min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={matchCount === 0}
                onClick={() => setActiveMatchIdx((i) => (i + 1) % matchCount)}
                title="Next match"
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-1.5 text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-40 min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={closeSearch}
                title="Close search and clear highlights"
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] p-1.5 text-[var(--cc-text-2)] hover:text-[var(--cc-text)] min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Non-blocking Validation & Missing Fields Drawer */}
        {showValidationPanel && (
          <div className="border-t border-[var(--cc-border-subtle)] bg-[var(--cc-surface)] px-3 sm:px-4 py-3 text-xs max-h-60 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="font-display font-bold text-[var(--cc-text)] flex flex-wrap items-center gap-2">
                <span>Document Layout &amp; Completeness Checks</span>
                {layoutReport && (
                  <span className="text-[11px] font-normal text-[var(--cc-text-muted)] tabular-nums">
                    Checked at {layoutReport.checkedAt}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={runLayoutValidation}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap min-h-[34px] sm:min-h-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  Re-check
                </button>
                <button
                  type="button"
                  onClick={() => setShowValidationPanel(false)}
                  aria-label="Close layout checks"
                  className="rounded-lg p-1 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {builtDoc.warnings.length === 0 && (!layoutReport || layoutReport.issues.length === 0) ? (
              <div className="text-[var(--cc-success)] flex items-center gap-1.5 py-1">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>All required fields, letterhead images, and A4 page margins passed validation.</span>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {builtDoc.warnings.map((w, i) => (
                  <li
                    key={`bw_${i}`}
                    className="flex items-start gap-2 rounded-lg bg-[var(--cc-warning)]/10 border border-[var(--cc-warning)]/35 px-2.5 py-1.5 text-[var(--cc-text)]"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--cc-warning)]" />
                    <span>{w}</span>
                  </li>
                ))}
                {layoutReport?.issues.map((issue) => (
                  <li
                    key={issue.id}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                      issue.severity === 'error'
                        ? 'bg-[var(--cc-danger)]/10 border-[var(--cc-danger)]/35 text-[var(--cc-danger)]'
                        : issue.severity === 'warning'
                          ? 'bg-[var(--cc-warning)]/10 border-[var(--cc-warning)]/35 text-[var(--cc-text)]'
                          : 'cc-card-2 text-[var(--cc-text-2)]'
                    }`}
                  >
                    <div>
                      <div className="font-semibold">{issue.title}</div>
                      <div className="text-[11px] opacity-90">{issue.detail}</div>
                    </div>
                    {issue.pageNumber && (
                      <button
                        type="button"
                        onClick={() => scrollToPage(issue.pageNumber!)}
                        className="shrink-0 rounded border border-current/25 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                      >
                        Go to p.{issue.pageNumber}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </header>

      {/* Immutable Status Banner when viewing Final / Approved version */}
      {isFinalLocked && (
        <div className="no-print shrink-0 border-b border-[var(--cc-success)]/30 bg-[var(--cc-success)]/10 px-4 py-1.5 text-[11px] text-[var(--cc-text)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 shrink-0 text-[var(--cc-success)]" />
            <span>
              <strong className="text-[var(--cc-success)]">{status} Snapshot{viewingVersion ? ` (v${viewingVersion})` : ''}:</strong> Prior finalized versions remain immutable. Any saved changes create a new version.
            </span>
          </div>
          {versions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCompareModal(true)}
              className="font-semibold text-[var(--cc-blue)] underline hover:no-underline whitespace-nowrap"
            >
              Compare versions
            </button>
          )}
        </div>
      )}

      {/* Customized Word-Editor Document Banner */}
      {editedDocument && (
        <div className="no-print shrink-0 border-b border-[var(--cc-warning)]/30 bg-[var(--cc-warning)]/10 px-4 py-1.5 text-[11px] text-[var(--cc-text)] flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-[var(--cc-warning)]">Custom Document Edits Active:</strong> Showing your Word-edited document ({editedDocument.pages.length} page{editedDocument.pages.length === 1 ? '' : 's'}, {editedDocument.pageSize} {editedDocument.orientation}). Original form answers remain untouched.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsWordEditing(true)}
              className="font-semibold text-[var(--cc-blue)] underline hover:no-underline whitespace-nowrap"
            >
              Continue Editing
            </button>
            {onUpdateEditedDocument && (
              <button
                type="button"
                onClick={() => onUpdateEditedDocument(undefined)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2 py-0.5 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-warning)] whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                Reset to Generated
              </button>
            )}
          </div>
        </div>
      )}

      {/* MAIN VIEWER BODY: Optional Thumbnail Sidebar + Neutral Canvas Backdrop */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Desktop Page Thumbnail Sidebar */}
        {showThumbnails && (
          <aside className="no-print hidden md:flex w-56 shrink-0 flex-col border-r border-[var(--cc-border)] bg-[var(--cc-sidebar)] overflow-y-auto p-3 gap-3">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--cc-text-muted)] px-1">
              <span>Pages ({totalPages})</span>
              <button
                type="button"
                onClick={() => setShowThumbnails(false)}
                className="rounded p-0.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                title="Hide thumbnails"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {Array.from({length: totalPages}).map((_, idx) => {
              const pNo = idx + 1;
              const isActive = currentPage === pNo;
              const page = builtDoc.pages[idx];
              return (
                <button
                  key={pNo}
                  type="button"
                  onClick={() => scrollToPage(pNo)}
                  className={`group text-left rounded-xl p-2 transition-all border ${
                    isActive
                      ? 'border-[var(--cc-amber)] bg-[var(--cc-surface)] ring-2 ring-[var(--cc-amber)]/25'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-surface-2)] hover:border-[var(--cc-blue)]'
                  }`}
                >
                  {/* Authentic proportional A4 mini thumbnail */}
                  <div className="relative mx-auto w-[126px] h-[178px] bg-white border border-slate-200 shadow-sm overflow-hidden mb-1.5">
                    {(!editedDocument || editedDocument.useProtectedTemplate) && (
                      <img
                        src="/templates/letterhead-bg.png"
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-90"
                      />
                    )}
                    <div className="relative z-10 px-2 pt-8 pb-4 space-y-1 text-[6px] leading-tight text-[#14202E] overflow-hidden h-full">
                      {editedDocument ? (
                        <div className="font-semibold text-[#0F3557]">Edited Page {pNo}</div>
                      ) : (
                        page?.sections.map((sec) => (
                          <div key={sec.id} className="truncate font-semibold text-[#0F3557] border-b border-orange-300/60 pb-0.5">
                            {sec.title}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] px-0.5">
                    <span className={`font-bold tabular-nums ${isActive ? 'text-[var(--cc-amber)]' : 'text-[var(--cc-text)]'}`}>
                      Page {pNo}
                    </span>
                    <span className="text-[10px] text-[var(--cc-text-muted)] tabular-nums">
                      {editedDocument
                        ? editedDocument.pageSize
                        : `${page?.sections.length || 0} sec${page?.sections.length === 1 ? '' : 's'}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </aside>
        )}

        {/* Continuous Scrolling Document Canvas */}
        <div
          ref={canvasScrollRef}
          onWheel={handleWheelZoom}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="flex-1 min-w-0 overflow-y-auto overflow-x-auto bg-[var(--cc-bg-2)] px-2.5 sm:px-6 md:px-8 py-5 sm:py-8 pb-8 md:pb-12"
        >
          <div ref={printContentRef} className="mx-auto w-fit min-w-full flex flex-col items-center">
            <DocumentPreviewSheet
              type="quotation"
              quotationDoc={builtDoc}
              editedSnapshot={editedDocument}
              scale={scale}
              searchQuery={searchQuery}
              onPageRef={registerPageRef}
              pageGapPx={28}
              elevatedShadow
            />
          </div>
        </div>
      </div>

      {/* Mobile Bottom Control Bar (Thumb-friendly Android Controls) */}
      <div className="no-print md:hidden shrink-0 border-t border-[var(--cc-border)] bg-[var(--cc-surface)]/95 backdrop-blur-md px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-1 z-30">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => scrollToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            aria-label="Previous Page"
            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-2 disabled:opacity-35 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-1.5 text-xs font-bold tabular-nums text-[var(--cc-text)]">
            {currentPage}/{totalPages}
          </span>
          <button
            type="button"
            onClick={() => scrollToPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
            aria-label="Next Page"
            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-2 disabled:opacity-35 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={scale <= MIN_SCALE}
            aria-label="Zoom Out"
            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-2 disabled:opacity-35 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleSelectZoomMode('fit-width')}
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold tabular-nums min-h-[40px] ${
              zoomMode === 'fit-width'
                ? 'cc-grad-blue border-transparent text-white'
                : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)]'
            }`}
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={scale >= MAX_SCALE}
            aria-label="Zoom In"
            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-2 disabled:opacity-35 min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Thumbnail Drawer (Slide-up Sheet when toggled on small screens) */}
      {showThumbnails && (
        <div className="no-print md:hidden fixed inset-x-0 bottom-[calc(3.4rem+env(safe-area-inset-bottom))] z-40 border-t border-[var(--cc-border)] bg-[var(--cc-surface)] shadow-2xl p-3 max-h-[55dvh] overflow-y-auto">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-display font-bold text-[var(--cc-text)]">
              Jump to Page ({totalPages})
            </span>
            <button
              type="button"
              onClick={() => setShowThumbnails(false)}
              aria-label="Close page list"
              className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] min-h-[36px] min-w-[36px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 min-[380px]:grid-cols-3 gap-2">
            {Array.from({length: totalPages}).map((_, idx) => {
              const pNo = idx + 1;
              const page = builtDoc.pages[idx];
              return (
                <button
                  key={pNo}
                  type="button"
                  onClick={() => {
                    scrollToPage(pNo);
                    setShowThumbnails(false);
                  }}
                  className={`rounded-xl border p-2.5 text-left transition-colors min-h-[48px] ${
                    currentPage === pNo
                      ? 'border-[var(--cc-amber)] bg-[var(--cc-amber)]/10'
                      : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)]'
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--cc-text)] tabular-nums">Page {pNo}</div>
                  <div className="text-[10px] text-[var(--cc-text-muted)] truncate">
                    {editedDocument ? editedDocument.pageSize : page?.sections[0]?.title || 'Section'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile "More Actions" Sheet */}
      {showMobileMore && (
        <div
          className="no-print sm:hidden fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end"
          onClick={() => setShowMobileMore(false)}
        >
          <div
            className="w-full max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-[var(--cc-surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-2.5 border-t border-[var(--cc-border)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--cc-border-subtle)]">
              <span className="text-sm font-display font-bold text-[var(--cc-text)]">
                Document Tools
              </span>
              <button
                type="button"
                onClick={() => setShowMobileMore(false)}
                aria-label="Close document tools"
                className="p-2 rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  handleSelectZoomMode('fit-width');
                  setShowMobileMore(false);
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--cc-text)] text-left"
              >
                Fit to Width
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSelectZoomMode('fit-page');
                  setShowMobileMore(false);
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--cc-text)] text-left"
              >
                Fit to Page
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSelectZoomMode('actual');
                  setShowMobileMore(false);
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--cc-text)] text-left"
              >
                Actual Size (100%)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  setShowCompareModal(true);
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--cc-text)] text-left"
              >
                Compare Versions
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  runLayoutValidation();
                  setShowValidationPanel(true);
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--cc-text)] text-left tabular-nums"
              >
                Layout Checks ({totalNoticesCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  handleToggleFullscreen();
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--cc-text)] text-left"
              >
                {isFullscreen ? 'Exit Full-Screen' : 'Full-Screen'}
              </button>
            </div>
            <div className="pt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  setIsWordEditing(true);
                }}
                className="col-span-2 rounded-lg border border-[var(--cc-blue)]/50 bg-[var(--cc-blue)]/10 px-3 py-2.5 text-xs font-bold text-[var(--cc-blue)]"
              >
                Edit Document (Word Editor)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  handleDocxClick();
                }}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2.5 text-xs font-bold text-[var(--cc-text)]"
              >
                Download DOCX
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  setFinalizeError('');
                  setShowFinalizeModal(true);
                }}
                className="cc-grad-blue rounded-lg px-3 py-2.5 text-xs font-bold text-white shadow-sm"
              >
                Finalize Quotation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VERSION COMPARISON MODAL (Read-only, zero calculations) */}
      {showCompareModal && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setShowCompareModal(false)}
        >
          <div
            className="cc-card w-full max-w-4xl max-h-[90dvh] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--cc-border-subtle)] px-4 sm:px-6 py-3.5">
              <div className="min-w-0">
                <h2 className="text-base font-display font-bold text-[var(--cc-text)]">
                  Compare Quotation Versions
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)]">
                  Read-only comparison of client, specification, BOQ rows, and manually entered financial values.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                aria-label="Close comparison modal"
                className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {versions.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--cc-text-muted)]">
                No saved versions exist yet for this quotation. Save a draft or finalize a version first to compare revisions.
              </div>
            ) : (
              <>
                <div className="border-b border-[var(--cc-border-subtle)] bg-[var(--cc-surface-2)] px-4 sm:px-6 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                      Base Version (Older)
                    </label>
                    <select
                      value={compareLeftKey}
                      onChange={(e) => setCompareLeftKey(e.target.value)}
                      className="cc-input w-full px-2.5 py-2 text-xs"
                    >
                      {versions.map((v) => (
                        <option key={v.id} value={String(v.version_number)}>
                          v{v.version_number} · {v.status} · {new Date(v.created_at).toLocaleDateString()}
                        </option>
                      ))}
                      <option value="current">Current Editor State</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                      Target Version (Newer)
                    </label>
                    <select
                      value={compareRightKey}
                      onChange={(e) => setCompareRightKey(e.target.value)}
                      className="cc-input w-full px-2.5 py-2 text-xs"
                    >
                      <option value="current">Current Editor State</option>
                      {versions.map((v) => (
                        <option key={v.id} value={String(v.version_number)}>
                          v{v.version_number} · {v.status} · {new Date(v.created_at).toLocaleDateString()}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-text-2)] mb-1">
                      Filter Changes
                    </label>
                    <select
                      value={compareFilter}
                      onChange={(e) => setCompareFilter(e.target.value as typeof compareFilter)}
                      className="cc-input w-full px-2.5 py-2 text-xs"
                    >
                      <option value="all">All Changes</option>
                      <option value="Financial (Manual)">Financial Fields (Manual)</option>
                      <option value="Client & Project">Client &amp; Project</option>
                      <option value="Technical & Scope">Technical &amp; Scope</option>
                      <option value="BOQ">BOQ Rows Only</option>
                    </select>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
                  {diffResult && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--cc-text-2)]">
                        <span>
                          Comparing <strong className="text-[var(--cc-text)]">{diffResult.baseLabel}</strong> →{' '}
                          <strong className="text-[var(--cc-text)]">{diffResult.targetLabel}</strong>
                        </span>
                        <span className="font-semibold text-[var(--cc-text)] tabular-nums">
                          {diffResult.totalChanges === 0
                            ? 'No differences found'
                            : `${diffResult.totalChanges} change(s): ${diffResult.addedCount} added, ${diffResult.modifiedCount} modified, ${diffResult.removedCount} removed`}
                        </span>
                      </div>

                      {diffResult.totalChanges === 0 ? (
                        <div className="rounded-xl border border-[var(--cc-success)]/35 bg-[var(--cc-success)]/10 p-4 text-xs text-[var(--cc-success)]">
                          Both selected snapshots are completely identical across all fields and BOQ rows.
                        </div>
                      ) : (
                        <>
                          {compareFilter !== 'BOQ' && (
                            <div className="space-y-2">
                              {diffResult.fieldDiffs
                                .filter((f) => compareFilter === 'all' || f.category === compareFilter)
                                .map((f) => (
                                  <div
                                    key={f.key}
                                    className="rounded-xl border border-[var(--cc-border)] overflow-hidden text-xs"
                                  >
                                    <div className="bg-[var(--cc-surface-2)] px-3 py-1.5 flex items-center justify-between gap-2">
                                      <span className="font-bold text-[var(--cc-text)]">
                                        {f.label}
                                      </span>
                                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--cc-text-muted)]">
                                        {f.category} · {f.status}
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[var(--cc-border-subtle)]">
                                      <div className="p-2.5 bg-[var(--cc-danger)]/5">
                                        <div className="text-[10px] font-semibold text-[var(--cc-danger)] mb-0.5">
                                          Base
                                        </div>
                                        <div className="whitespace-pre-line break-words text-[var(--cc-text-2)]">
                                          {f.oldValue || '— (empty)'}
                                        </div>
                                      </div>
                                      <div className="p-2.5 bg-[var(--cc-success)]/5">
                                        <div className="text-[10px] font-semibold text-[var(--cc-success)] mb-0.5">
                                          Target
                                        </div>
                                        <div className="whitespace-pre-line break-words text-[var(--cc-text-2)]">
                                          {f.newValue || '— (empty)'}
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                ))}
                            </div>
                          )}

                          {(compareFilter === 'all' || compareFilter === 'BOQ') &&
                            diffResult.boqDiffs.length > 0 && (
                              <div className="space-y-2">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--cc-text-muted)]">
                                  Structured BOQ Row Changes
                                </h3>
                                {diffResult.boqDiffs.map((b) => (
                                  <div
                                    key={`boq_diff_${b.index}`}
                                    className="cc-card-2 p-3 text-xs space-y-2"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-bold text-[var(--cc-text)]">
                                        Line #{b.index}: {b.rowLabel}
                                      </span>
                                      <span className="text-[11px] font-semibold uppercase text-[var(--cc-text-muted)]">
                                        {b.status} ({b.changedColumns.join(', ')})
                                      </span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <div className="rounded-lg border border-[var(--cc-danger)]/25 bg-[var(--cc-danger)]/5 p-2">
                                        <div className="text-[10px] font-semibold text-[var(--cc-danger)]">
                                          Base Row
                                        </div>
                                        {b.oldRow ? (
                                          <div className="mt-1 space-y-0.5 font-mono tabular-nums text-[11px] text-[var(--cc-text-2)]">
                                            <div>Desc: {b.oldRow.description || '—'}</div>
                                            <div>
                                              Unit: {b.oldRow.unit || '—'} | Qty: {b.oldRow.qty || '—'} | Rate:{' '}
                                              {b.oldRow.rate || '—'} | Amt: {b.oldRow.amount || '—'}
                                            </div>
                                          </div>
                                        ) : (
                                          <div className="text-[var(--cc-text-muted)] mt-1">Not present</div>
                                        )}
                                      </div>
                                      <div className="rounded-lg border border-[var(--cc-success)]/25 bg-[var(--cc-success)]/5 p-2">
                                        <div className="text-[10px] font-semibold text-[var(--cc-success)]">
                                          Target Row
                                        </div>
                                        {b.newRow ? (
                                          <div className="mt-1 space-y-0.5 font-mono tabular-nums text-[11px] text-[var(--cc-text-2)]">
                                            <div>Desc: {b.newRow.description || '—'}</div>
                                            <div>
                                              Unit: {b.newRow.unit || '—'} | Qty: {b.newRow.qty || '—'} | Rate:{' '}
                                              {b.newRow.rate || '—'} | Amt: {b.newRow.amount || '—'}
                                            </div>
                                          </div>
                                        ) : (
                                          <div className="text-[var(--cc-text-muted)] mt-1">Removed</div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                        </>
                      )}
                    </>
                  )}
                </div>

                {onLoadVersion && versions.length > 0 && (
                  <div className="border-t border-[var(--cc-border-subtle)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 bg-[var(--cc-surface-2)] text-xs">
                    <span className="text-[var(--cc-text-muted)]">
                      Need to revert to a saved snapshot? Loading it keeps all existing versions intact.
                    </span>
                    <div className="flex items-center gap-2">
                      {versions.slice(0, 3).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            onLoadVersion(v);
                            setShowCompareModal(false);
                          }}
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap"
                        >
                          Load v{v.version_number}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* EXPLICIT FINALIZATION CONFIRMATION MODAL */}
      {showFinalizeModal && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowFinalizeModal(false)}
        >
          <div
            className="cc-card w-full max-w-lg max-h-[90dvh] shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--cc-border-subtle)] px-4 sm:px-5 py-3.5">
              <h2 className="text-base font-display font-bold text-[var(--cc-text)] flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0 text-[var(--cc-amber)]" />
                Finalize Quotation Version
              </h2>
              <button
                type="button"
                onClick={() => setShowFinalizeModal(false)}
                aria-label="Close finalize dialog"
                className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="cc-card-2 p-3 space-y-1">
                <div>
                  <span className="text-[var(--cc-text-muted)]">Quotation No.:</span>{' '}
                  <strong className="text-[var(--cc-text)] tabular-nums">{quotationNo || '—'}</strong>
                </div>
                <div>
                  <span className="text-[var(--cc-text-muted)]">Reference No.:</span>{' '}
                  <strong className="text-[var(--cc-text)] tabular-nums">{refNumber || '—'}</strong>
                </div>
                <div>
                  <span className="text-[var(--cc-text-muted)]">Client:</span>{' '}
                  <strong className="text-[var(--cc-text)]">{String(answers.client || '—')}</strong>
                </div>
                <div>
                  <span className="text-[var(--cc-text-muted)]">Grand Total (Manual):</span>{' '}
                  <strong className="text-[var(--cc-text)] tabular-nums">{String(answers.grand || 'Not entered')}</strong>
                </div>
              </div>

              <p className="text-[var(--cc-text-2)] leading-relaxed">
                Finalizing saves a permanent, immutable <strong className="text-[var(--cc-text)]">Final</strong> version snapshot
                {quotationId ? ` (v${versions.length + 1})` : ' (v1)'}. Existing finalized versions are never overwritten; any future edits will create a new revision.
              </p>

              {builtDoc.warnings.length > 0 && (
                <div className="rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 p-3 text-[var(--cc-text)]">
                  <div className="font-bold text-[var(--cc-warning)] mb-1">Missing Information Notices:</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[var(--cc-text-2)]">
                    {builtDoc.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[var(--cc-text-2)] mb-1">
                  Version Note
                </label>
                <input
                  type="text"
                  value={finalizeNote}
                  onChange={(e) => setFinalizeNote(e.target.value)}
                  placeholder="e.g. Final client-ready quotation"
                  className="cc-input w-full px-3 py-2 text-xs"
                />
              </div>

              {finalizeError && (
                <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-[var(--cc-danger)]">
                  {finalizeError}
                </div>
              )}
            </div>

            <div className="border-t border-[var(--cc-border-subtle)] px-4 sm:px-5 py-3 flex flex-wrap items-center justify-end gap-2 bg-[var(--cc-surface-2)]">
              <button
                type="button"
                onClick={() => setShowFinalizeModal(false)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-4 py-2 text-xs font-semibold text-[var(--cc-text-2)] hover:text-[var(--cc-text)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setFinalizeError('');
                  const ok = await onFinalize(finalizeNote.trim() || 'Finalized quotation');
                  if (ok) {
                    setShowFinalizeModal(false);
                  } else {
                    setFinalizeError('Could not finalize. Please check required fields (Client Name & Project Address) in the form.');
                  }
                }}
                className="cc-grad-blue inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 whitespace-nowrap min-h-[40px]"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {saving ? 'Finalizing...' : 'Confirm & Save Final Version'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MS WORD-LIKE DOCUMENT EDITOR OVERLAY */}
      {isWordEditing && (
        <WordDocumentEditor
          sourceType="quotation"
          docId={quotationId}
          documentTitle={`${quotationNo || refNumber || 'Quotation'} · Document Editor`}
          initialSnapshot={editedDocument || convertBuiltQuotationToEditable(builtDoc)}
          canRecoverOriginal
          onRecoverOriginal={() => convertBuiltQuotationToEditable(builtDoc)}
          onSaveDraft={async (snap, note) => {
            if (onSaveEditedDocument) {
              return onSaveEditedDocument(snap, status, note);
            }
            onUpdateEditedDocument?.(snap);
            return true;
          }}
          onFinalize={async (snap, note) => {
            if (onSaveEditedDocument) {
              return onSaveEditedDocument(snap, 'Final', note);
            }
            onUpdateEditedDocument?.(snap);
            return onFinalize(note);
          }}
          onExportDocx={async (snap) => {
            await onDownloadDocx(snap);
          }}
          onPrintPdf={(snap) => {
            onUpdateEditedDocument?.(snap);
            setIsWordEditing(false);
            setTimeout(() => triggerReactToPrint(), 220);
          }}
          onPreviewSnapshot={(snap) => {
            onUpdateEditedDocument?.(snap);
            setIsWordEditing(false);
          }}
          onClose={() => setIsWordEditing(false)}
          saving={saving}
        />
      )}
    </div>
  );
};
