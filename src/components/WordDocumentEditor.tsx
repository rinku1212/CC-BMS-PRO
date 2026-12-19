import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns,
  Copy,
  Crop,
  FileDown,
  FilePlus,
  Highlighter,
  Image as ImageIcon,
  Indent,
  Italic,
  Layout,
  Link as LinkIcon,
  List,
  ListOrdered,
  Lock,
  Maximize2,
  Merge,
  Minus,
  MoveHorizontal,
  Outdent,
  Palette,
  Printer,
  Redo2,
  RemoveFormatting,
  RotateCcw,
  Rows,
  Save,
  Scissors,
  Search,
  SeparatorHorizontal,
  ShieldCheck,
  Split,
  Square,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Type,
  Underline,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
  ClipboardPaste,
  Eye,
} from 'lucide-react';
import type {
  EditableDocumentSnapshot,
  EditableMarginsMm,
  EditablePageOrientation,
  EditablePageSize,
} from '../types';
import {
  cloneEditableSnapshot,
  findMatchesInSnapshot,
  getPageDimensionsMm,
  PLAIN_NARROW_MARGINS_MM,
  PLAIN_NORMAL_MARGINS_MM,
  PLAIN_WIDE_MARGINS_MM,
  PROTECTED_LETTERHEAD_MARGINS_MM,
  replaceAllInSnapshot,
  replaceSingleInSnapshot,
} from '../lib/editableDocModel';
import {
  applyTableBorders,
  buildHtmlTableSnippet,
  cropImageDataUrl,
  deleteTableColumn,
  deleteTableRow,
  getClosestBlockElement,
  getClosestTableCell,
  insertTableColumn,
  insertTableRow,
  mergeTableCells,
  normalizeImageFileToDataUrl,
  splitTableCell,
  toggleTableRepeatingHeader,
  type ImageCropRect,
} from '../lib/editorDomOps';
import {
  escapeHtml,
  extractPlainTextFromAst,
  parseEditorHtmlToAst,
  sanitizeEditorHtml,
} from '../lib/editorHtmlAst';

const MM_TO_PX = 3.7795275591;

const FONT_FAMILIES = [
  {label: 'Calibri (Default)', value: 'Calibri, DM Sans, sans-serif'},
  {label: 'Noto Sans Bengali (বাংলা)', value: '"Noto Sans Bengali", "Nirmala UI", sans-serif'},
  {label: 'Nirmala UI (Windows বাংলা)', value: '"Nirmala UI", "Noto Sans Bengali", sans-serif'},
  {label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif'},
  {label: 'Arial', value: 'Arial, Helvetica, sans-serif'},
  {label: 'Georgia (Serif)', value: 'Georgia, serif'},
  {label: 'Times New Roman', value: '"Times New Roman", Times, serif'},
  {label: 'JetBrains Mono', value: '"JetBrains Mono", monospace'},
];

const FONT_SIZES_PT = [8, 9, 9.5, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36];

const COLOR_PRESETS = [
  '#14202E',
  '#0F3557',
  '#F26A10',
  '#000000',
  '#475569',
  '#DC2626',
  '#16A34A',
  '#2563EB',
  '#7C3AED',
  '#D97706',
  '#FFFFFF',
];

const HIGHLIGHT_PRESETS = [
  '#FEF08A',
  '#BBF7D0',
  '#BAE6FD',
  '#FED7AA',
  '#FECDD3',
  '#E9D5FF',
  '#F4F7FA',
];

type RibbonTab = 'home' | 'insert' | 'table' | 'layout';
type ZoomMode = 'fit-width' | 'fit-page' | 'actual' | 'custom';

interface SelectedImageState {
  pageIndex: number;
  el: HTMLImageElement;
  widthPx: number;
  heightPx: number;
  aspectRatio: number;
  lockAspect: boolean;
  align: 'left' | 'center' | 'right';
  wrap: 'inline' | 'left' | 'right';
  caption: string;
}

interface Props {
  sourceType: 'quotation' | 'agreement';
  docId: string | null;
  documentTitle: string;
  initialSnapshot: EditableDocumentSnapshot;
  canRecoverOriginal: boolean;
  onRecoverOriginal: () => EditableDocumentSnapshot;
  onSaveDraft: (snapshot: EditableDocumentSnapshot, versionNote?: string) => Promise<boolean>;
  onFinalize: (snapshot: EditableDocumentSnapshot, versionNote?: string) => Promise<boolean>;
  onExportDocx: (snapshot: EditableDocumentSnapshot) => Promise<void>;
  onPrintPdf: (snapshot: EditableDocumentSnapshot) => void;
  onPreviewSnapshot: (snapshot: EditableDocumentSnapshot) => void;
  onClose: () => void;
  saving?: boolean;
}

function toBengaliDigits(num: number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num)
    .split('')
    .map((c) => digits[Number(c)] ?? c)
    .join('');
}

export const WordDocumentEditor: React.FC<Props> = ({
  sourceType,
  docId,
  documentTitle,
  initialSnapshot,
  canRecoverOriginal,
  onRecoverOriginal,
  onSaveDraft,
  onFinalize,
  onExportDocx,
  onPrintPdf,
  onPreviewSnapshot,
  onClose,
  saving = false,
}) => {
  const draftStorageKey = `cc_doc_editor_draft_${sourceType}_${docId || 'new'}`;

  const [snapshot, setSnapshot] = useState<EditableDocumentSnapshot>(() =>
    cloneEditableSnapshot(initialSnapshot),
  );
  const [pageSyncNonce, setPageSyncNonce] = useState(1);

  // History stack for Undo / Redo
  const historyRef = useRef<EditableDocumentSnapshot[]>([cloneEditableSnapshot(initialSnapshot)]);
  const historyIndexRef = useRef<number>(0);
  const [historyMeta, setHistoryMeta] = useState({canUndo: false, canRedo: false});

  // Autosave / Dirty State
  const [isDirty, setIsDirty] = useState(false);
  const [autosaveLabel, setAutosaveLabel] = useState<string>('Ready');
  const [recoverableDraft, setRecoverableDraft] = useState<EditableDocumentSnapshot | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<{type: 'info' | 'error' | 'success'; text: string} | null>(
    null,
  );

  // Ribbon & Navigation UI State
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('home');
  const [mobileRibbonOpen, setMobileRibbonOpen] = useState(false);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [zoomMode, setZoomMode] = useState<ZoomMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 960 ? 'fit-width' : 'actual',
  );
  const [scale, setScale] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 960
      ? Math.max(0.4, Math.min(1, (window.innerWidth - 32) / (210 * MM_TO_PX)))
      : 1,
  );

  // Formatting Control States
  const [fontFamily, setFontFamily] = useState(FONT_FAMILIES[0].value);
  const [fontSizePt, setFontSizePt] = useState('10');
  const [fontColor, setFontColor] = useState('#14202E');
  const [highlightColor, setHighlightColor] = useState('#FEF08A');
  const [paraShadeColor, setParaShadeColor] = useState('#F4F7FA');
  const [lineSpacing, setLineSpacing] = useState('1.45');
  const [activeColorPopover, setActiveColorPopover] = useState<
    null | 'font' | 'highlight' | 'paraBg' | 'cellBg' | 'border'
  >(null);

  // Table Context State
  const [activeCell, setActiveCell] = useState<HTMLTableCellElement | null>(null);
  const [selectedCells, setSelectedCells] = useState<HTMLTableCellElement[]>([]);
  const [cellWidthPct, setCellWidthPct] = useState('');
  const [rowHeightPx, setRowHeightPx] = useState('');
  const [tableBorderStyle, setTableBorderStyle] = useState<'solid' | 'dashed' | 'double' | 'none'>(
    'solid',
  );
  const [tableBorderWidth, setTableBorderWidth] = useState(1);
  const [tableBorderColor, setTableBorderColor] = useState('#BFC8D2');
  const [cellBgColor, setCellBgColor] = useState('#F4F7FA');

  // Image Context & Drag Handles
  const [selectedImage, setSelectedImage] = useState<SelectedImageState | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [cropRect, setCropRect] = useState<ImageCropRect>({xPct: 0, yPct: 0, wPct: 100, hPct: 100});

  // Modals: Table Insert, Hyperlink, Find/Replace, Recover, Save/Finalize
  const [showInsertTableModal, setShowInsertTableModal] = useState(false);
  const [insertRows, setInsertRows] = useState(4);
  const [insertCols, setInsertCols] = useState(3);
  const [insertWithHeader, setInsertWithHeader] = useState(true);

  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');

  const [showFindBar, setShowFindBar] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const [showRecoverConfirm, setShowRecoverConfirm] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState<null | 'draft' | 'final'>(null);
  const [saveVersionNote, setSaveVersionNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Refs
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const pageBodyRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pageSheetRefs = useRef<Array<HTMLDivElement | null>>([]);
  const savedRangeRef = useRef<{pageIdx: number; range: Range} | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'info' | 'error' | 'success', text: string) => {
    setNoticeMsg({type, text});
  }, []);

  useEffect(() => {
    if (!noticeMsg) return;
    const t = setTimeout(() => setNoticeMsg(null), 3500);
    return () => clearTimeout(t);
  }, [noticeMsg]);

  // Check for recoverable browser autosave draft on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as EditableDocumentSnapshot;
      if (
        parsed &&
        parsed.version === 1 &&
        Array.isArray(parsed.pages) &&
        parsed.pages.length > 0 &&
        parsed.updatedAt !== initialSnapshot.updatedAt
      ) {
        setRecoverableDraft(parsed);
      }
    } catch {
      // ignore corrupted draft
    }
  }, [draftStorageKey, initialSnapshot.updatedAt]);

  // Hydrate contentEditable DOM elements ONLY when pageSyncNonce changes (Undo/Redo/Reset/Initial)
  useEffect(() => {
    snapshot.pages.forEach((p, idx) => {
      const el = pageBodyRefs.current[idx];
      if (el && el.innerHTML !== p.html) {
        el.innerHTML = sanitizeEditorHtml(p.html);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSyncNonce, snapshot.pages.length]);

  // Responsive scale computation
  const computeAutoScale = useCallback(
    (mode: ZoomMode): number => {
      const container = canvasScrollRef.current;
      const availW = container ? container.clientWidth : window.innerWidth;
      const availH = container ? container.clientHeight : window.innerHeight - 180;
      const curPage = snapshot.pages[activePageIdx];
      const pSize = curPage?.pageSizeOverride || snapshot.pageSize;
      const pOrient = curPage?.orientationOverride || snapshot.orientation;
      const {widthMm, heightMm} = getPageDimensionsMm(
        pSize,
        pOrient,
        Boolean(snapshot.stampPaperFirstPage && activePageIdx === 0),
      );
      const sheetW = widthMm * MM_TO_PX;
      const sheetH = heightMm * MM_TO_PX;
      const hPad = window.innerWidth < 768 ? 24 : 72;
      const vPad = 48;

      if (mode === 'fit-width') {
        return Math.max(0.35, Math.min(1.5, Number(((availW - hPad) / sheetW).toFixed(3))));
      }
      if (mode === 'fit-page') {
        const sW = (availW - hPad) / sheetW;
        const sH = (availH - vPad) / sheetH;
        return Math.max(0.35, Math.min(1.5, Number(Math.min(sW, sH).toFixed(3))));
      }
      if (mode === 'actual') return 1;
      return scale;
    },
    [activePageIdx, scale, snapshot.orientation, snapshot.pageSize, snapshot.pages, snapshot.stampPaperFirstPage],
  );

  useEffect(() => {
    if (zoomMode === 'custom') return;
    const update = () => setScale(computeAutoScale(zoomMode));
    update();
    const container = canvasScrollRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && container ? new ResizeObserver(update) : null;
    if (container) ro?.observe(container);
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [zoomMode, computeAutoScale]);

  // Push a snapshot into Undo/Redo history
  const commitSnapshotToHistory = useCallback(
    (next: EditableDocumentSnapshot, forceDomSync = false) => {
      const cloned = cloneEditableSnapshot(next);
      cloned.updatedAt = new Date().toISOString();
      const sliced = historyRef.current.slice(0, historyIndexRef.current + 1);
      sliced.push(cloned);
      if (sliced.length > 40) sliced.shift();
      historyRef.current = sliced;
      historyIndexRef.current = sliced.length - 1;
      setHistoryMeta({
        canUndo: historyIndexRef.current > 0,
        canRedo: historyIndexRef.current < historyRef.current.length - 1,
      });
      setSnapshot(cloned);
      setIsDirty(true);
      if (forceDomSync) {
        setPageSyncNonce((n) => n + 1);
      }
    },
    [],
  );

  // Collect live DOM HTML from all page refs into an up-to-date snapshot
  const readCurrentSnapshotFromDom = useCallback((): EditableDocumentSnapshot => {
    const pages = snapshot.pages.map((p, idx) => {
      const el = pageBodyRefs.current[idx];
      if (!el) return p;
      return {
        ...p,
        html: sanitizeEditorHtml(el.innerHTML),
      };
    });
    return {
      ...snapshot,
      pages,
      updatedAt: new Date().toISOString(),
    };
  }, [snapshot]);

  // Autosave to localStorage 1s after edits
  useEffect(() => {
    if (!isDirty) return;
    setAutosaveLabel('Saving draft...');
    const t = setTimeout(() => {
      try {
        const current = readCurrentSnapshotFromDom();
        localStorage.setItem(draftStorageKey, JSON.stringify(current));
        const timeStr = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setAutosaveLabel(`Autosaved ${timeStr}`);
      } catch {
        setAutosaveLabel('Autosave skipped (storage full)');
      }
    }, 900);
    return () => clearTimeout(t);
  }, [snapshot, isDirty, draftStorageKey, readCurrentSnapshotFromDom]);

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const restored = cloneEditableSnapshot(historyRef.current[historyIndexRef.current]);
    setSnapshot(restored);
    setPageSyncNonce((n) => n + 1);
    setSelectedImage(null);
    setHistoryMeta({
      canUndo: historyIndexRef.current > 0,
      canRedo: historyIndexRef.current < historyRef.current.length - 1,
    });
  }, []);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const restored = cloneEditableSnapshot(historyRef.current[historyIndexRef.current]);
    setSnapshot(restored);
    setPageSyncNonce((n) => n + 1);
    setSelectedImage(null);
    setHistoryMeta({
      canUndo: historyIndexRef.current > 0,
      canRedo: historyIndexRef.current < historyRef.current.length - 1,
    });
  }, []);

  // Keyboard shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
        } else if (key === 'f') {
          e.preventDefault();
          setShowFindBar(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  // Save current caret selection & inspect active table cell / block styling
  const handleSelectionChangeInPage = useCallback((pageIdx: number) => {
    const bodyEl = pageBodyRefs.current[pageIdx];
    const sel = window.getSelection();
    if (!bodyEl || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!bodyEl.contains(range.commonAncestorContainer)) return;

    setActivePageIdx(pageIdx);
    savedRangeRef.current = {pageIdx, range: range.cloneRange()};

    const cell = getClosestTableCell(range.startContainer, bodyEl);
    setActiveCell(cell);
    if (cell) {
      const wStyle = cell.style.width;
      setCellWidthPct(wStyle && wStyle.endsWith('%') ? wStyle.replace('%', '') : '');
      const tr = cell.closest('tr');
      const hStyle = tr?.style.height;
      setRowHeightPx(hStyle && hStyle.endsWith('px') ? hStyle.replace('px', '') : '');
    }
  }, []);

  const restoreSelection = useCallback((): {pageIdx: number; bodyEl: HTMLDivElement} | null => {
    const saved = savedRangeRef.current;
    const targetIdx = saved ? saved.pageIdx : activePageIdx;
    const bodyEl = pageBodyRefs.current[targetIdx] || pageBodyRefs.current[0];
    if (!bodyEl) return null;
    bodyEl.focus();
    const sel = window.getSelection();
    if (sel && saved && bodyEl.contains(saved.range.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(saved.range);
    }
    return {pageIdx: targetIdx, bodyEl};
  }, [activePageIdx]);

  const syncDomPageToHistory = useCallback(
    (pageIdx: number, immediate = true) => {
      const bodyEl = pageBodyRefs.current[pageIdx];
      if (!bodyEl) return;
      const html = sanitizeEditorHtml(bodyEl.innerHTML);
      const next = cloneEditableSnapshot(snapshot);
      if (next.pages[pageIdx]) {
        next.pages[pageIdx].html = html;
      }
      if (immediate) {
        commitSnapshotToHistory(next, false);
      } else {
        setSnapshot(next);
        setIsDirty(true);
        if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
        typingDebounceRef.current = setTimeout(() => {
          commitSnapshotToHistory(next, false);
        }, 450);
      }
    },
    [snapshot, commitSnapshotToHistory],
  );

  // Execute formatting command cleanly
  const execFormat = useCallback(
    (cmd: string, value?: string) => {
      const ctx = restoreSelection();
      if (!ctx) return;
      try {
        document.execCommand('styleWithCSS', false, 'true');
        document.execCommand(cmd, false, value);
      } catch {
        // Fallback ignore
      }
      syncDomPageToHistory(ctx.pageIdx, true);
      handleSelectionChangeInPage(ctx.pageIdx);
    },
    [restoreSelection, syncDomPageToHistory, handleSelectionChangeInPage],
  );

  // Apply custom span inline CSS (for exact pt font sizes, font families, colors, highlights)
  const applyInlineStyleToSelection = useCallback(
    (styleProp: keyof CSSStyleDeclaration, cssValue: string) => {
      const ctx = restoreSelection();
      if (!ctx) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);

      if (range.collapsed) {
        const block = getClosestBlockElement(range.startContainer, ctx.bodyEl);
        if (block) {
          (block.style as unknown as Record<string, string>)[styleProp as string] = cssValue;
          syncDomPageToHistory(ctx.pageIdx, true);
        }
        return;
      }

      const span = document.createElement('span');
      (span.style as unknown as Record<string, string>)[styleProp as string] = cssValue;
      try {
        span.appendChild(range.extractContents());
        range.insertNode(span);
        const newRange = document.createRange();
        newRange.selectNodeContents(span);
        sel.removeAllRanges();
        sel.addRange(newRange);
        savedRangeRef.current = {pageIdx: ctx.pageIdx, range: newRange.cloneRange()};
      } catch {
        document.execCommand('styleWithCSS', false, 'true');
        if (styleProp === 'color') document.execCommand('foreColor', false, cssValue);
        else if (styleProp === 'backgroundColor') document.execCommand('hiliteColor', false, cssValue);
      }
      syncDomPageToHistory(ctx.pageIdx, true);
    },
    [restoreSelection, syncDomPageToHistory],
  );

  // Apply block-level CSS (indentation, line height, paragraph shading, alignment)
  const applyBlockStyle = useCallback(
    (updater: (el: HTMLElement) => void) => {
      const ctx = restoreSelection();
      if (!ctx) return;
      const sel = window.getSelection();
      const anchor = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer : ctx.bodyEl.firstChild;
      const block = getClosestBlockElement(anchor, ctx.bodyEl) || (ctx.bodyEl.firstElementChild as HTMLElement | null);
      if (block && ctx.bodyEl.contains(block)) {
        updater(block);
        syncDomPageToHistory(ctx.pageIdx, true);
      }
    },
    [restoreSelection, syncDomPageToHistory],
  );

  const insertHtmlAtCursor = useCallback(
    (htmlSnippet: string) => {
      const ctx = restoreSelection();
      if (!ctx) return;
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && ctx.bodyEl.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const frag = range.createContextualFragment(htmlSnippet);
        const lastNode = frag.lastChild;
        range.insertNode(frag);
        if (lastNode) {
          const nextRange = document.createRange();
          nextRange.setStartAfter(lastNode);
          nextRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          savedRangeRef.current = {pageIdx: ctx.pageIdx, range: nextRange.cloneRange()};
        }
      } else {
        ctx.bodyEl.insertAdjacentHTML('beforeend', htmlSnippet);
      }
      syncDomPageToHistory(ctx.pageIdx, true);
    },
    [restoreSelection, syncDomPageToHistory],
  );

  // Clipboard Actions
  const handleClipboard = async (mode: 'cut' | 'copy' | 'paste') => {
    const ctx = restoreSelection();
    if (!ctx) return;
    if (mode === 'cut' || mode === 'copy') {
      const text = window.getSelection()?.toString() || '';
      if (!text) {
        showToast('info', 'Select text first to ' + mode + '.');
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        if (mode === 'cut') {
          document.execCommand('delete');
          syncDomPageToHistory(ctx.pageIdx, true);
        }
        showToast('success', mode === 'cut' ? 'Cut selection.' : 'Copied to clipboard.');
      } catch {
        document.execCommand(mode);
        if (mode === 'cut') syncDomPageToHistory(ctx.pageIdx, true);
      }
    } else {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          insertHtmlAtCursor(escapeHtml(text).replace(/\n/g, '<br />'));
        }
      } catch {
        showToast('info', 'Use Ctrl+V / Cmd+V (or mobile long-press Paste) inside the document.');
      }
    }
  };

  // Image Upload -> Normalize -> Insert
  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const {dataUrl, naturalWidth, naturalHeight} = await normalizeImageFileToDataUrl(file);
      const initW = Math.min(420, naturalWidth);
      const initH = Math.round((initW * naturalHeight) / naturalWidth);
      const imgId = `img_${Date.now().toString(36)}`;
      const snippet = `<figure data-img-wrap="inline" style="margin: 10px 0; text-align: center;"><img id="${imgId}" src="${dataUrl}" data-wrap="inline" data-aspect-locked="true" style="width: ${initW}px; height: ${initH}px; max-width: 100%; display: inline-block; border-radius: 4px;" alt="${escapeHtml(
        file.name,
      )}" /><figcaption style="font-size: 8.5pt; color: #475569; margin-top: 4px; font-style: italic;"></figcaption></figure><p style="margin: 0 0 8px 0; font-size: 10pt;"><br /></p>`;
      insertHtmlAtCursor(snippet);
      showToast('success', 'Image inserted. Click the image anytime to resize, wrap, crop, or add a caption.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to insert image.');
    }
  };

  const selectImageElement = (pageIdx: number, img: HTMLImageElement) => {
    const rect = img.getBoundingClientRect();
    const w = Math.round(parseFloat(img.style.width) || rect.width / scale || img.naturalWidth || 240);
    const h = Math.round(parseFloat(img.style.height) || rect.height / scale || img.naturalHeight || 160);
    const fig = img.closest('figure');
    const figCap = fig?.querySelector('figcaption')?.textContent || img.getAttribute('data-caption') || '';
    const alignRaw = fig?.style.textAlign || img.style.textAlign || 'center';
    const align: 'left' | 'center' | 'right' =
      alignRaw === 'left' ? 'left' : alignRaw === 'right' ? 'right' : 'center';
    const wrapRaw = img.getAttribute('data-wrap') || img.style.float || 'inline';
    const wrap: 'inline' | 'left' | 'right' =
      wrapRaw === 'left' ? 'left' : wrapRaw === 'right' ? 'right' : 'inline';

    setSelectedImage({
      pageIndex: pageIdx,
      el: img,
      widthPx: w,
      heightPx: h,
      aspectRatio: h > 0 ? w / h : 1.5,
      lockAspect: img.getAttribute('data-aspect-locked') !== 'false',
      align,
      wrap,
      caption: figCap,
    });
    setMobileRibbonOpen(true);
  };

  const updateSelectedImageStyles = (patch: Partial<SelectedImageState>) => {
    if (!selectedImage) return;
    const next = {...selectedImage, ...patch};
    const {el} = next;
    el.style.width = `${Math.max(24, Math.round(next.widthPx))}px`;
    el.style.height = `${Math.max(24, Math.round(next.heightPx))}px`;
    el.setAttribute('data-aspect-locked', String(next.lockAspect));
    el.setAttribute('data-wrap', next.wrap);
    el.setAttribute('data-caption', next.caption);

    const fig = el.closest('figure');
    if (next.wrap === 'left') {
      if (fig) {
        fig.style.float = 'left';
        fig.style.margin = '4px 14px 8px 0';
        fig.style.textAlign = 'left';
      } else {
        el.style.float = 'left';
        el.style.margin = '4px 14px 8px 0';
      }
    } else if (next.wrap === 'right') {
      if (fig) {
        fig.style.float = 'right';
        fig.style.margin = '4px 0 8px 14px';
        fig.style.textAlign = 'right';
      } else {
        el.style.float = 'right';
        el.style.margin = '4px 0 8px 14px';
      }
    } else {
      if (fig) {
        fig.style.float = 'none';
        fig.style.margin = '10px 0';
        fig.style.textAlign = next.align;
      } else {
        el.style.float = 'none';
        el.style.display = 'block';
        el.style.margin =
          next.align === 'left'
            ? '8px auto 8px 0'
            : next.align === 'right'
              ? '8px 0 8px auto'
              : '8px auto';
      }
    }

    if (fig) {
      let fc = fig.querySelector('figcaption');
      if (!fc && next.caption) {
        fc = document.createElement('figcaption');
        fc.style.fontSize = '8.5pt';
        fc.style.color = '#475569';
        fc.style.marginTop = '4px';
        fc.style.fontStyle = 'italic';
        fig.appendChild(fc);
      }
      if (fc) fc.textContent = next.caption;
    }

    setSelectedImage(next);
    syncDomPageToHistory(next.pageIndex, true);
  };

  // Start interactive drag-handle resize on selected image
  const startImageDragResize = (
    e: React.MouseEvent,
    handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w',
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedImage) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = selectedImage.widthPx;
    const startH = selectedImage.heightPx;
    const ratio = selectedImage.aspectRatio || 1;
    const locked = selectedImage.lockAspect;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      let nextW = startW;
      let nextH = startH;

      if (handle.includes('e')) nextW = Math.max(32, startW + dx);
      if (handle.includes('w')) nextW = Math.max(32, startW - dx);
      if (handle.includes('s')) nextH = Math.max(32, startH + dy);
      if (handle.includes('n')) nextH = Math.max(32, startH - dy);

      if (locked) {
        if (handle === 'n' || handle === 's') {
          nextW = Math.max(32, Math.round(nextH * ratio));
        } else {
          nextH = Math.max(32, Math.round(nextW / ratio));
        }
      }
      selectedImage.el.style.width = `${Math.round(nextW)}px`;
      selectedImage.el.style.height = `${Math.round(nextH)}px`;
      setSelectedImage((prev) =>
        prev ? {...prev, widthPx: Math.round(nextW), heightPx: Math.round(nextH)} : null,
      );
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      syncDomPageToHistory(selectedImage.pageIndex, true);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleApplyCrop = async () => {
    if (!selectedImage) return;
    try {
      const {dataUrl, naturalWidth, naturalHeight} = await cropImageDataUrl(
        selectedImage.el.src,
        cropRect,
      );
      selectedImage.el.src = dataUrl;
      const targetW = Math.min(selectedImage.widthPx, naturalWidth);
      const targetH = Math.round((targetW * naturalHeight) / naturalWidth);
      selectedImage.el.style.width = `${targetW}px`;
      selectedImage.el.style.height = `${targetH}px`;
      setSelectedImage({
        ...selectedImage,
        widthPx: targetW,
        heightPx: targetH,
        aspectRatio: naturalWidth / Math.max(1, naturalHeight),
      });
      setCropModalOpen(false);
      syncDomPageToHistory(selectedImage.pageIndex, true);
      showToast('success', 'Image cropped.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Crop failed.');
    }
  };

  // Multi-cell Shift+Click tracking for Merge Cells
  const handlePageMouseDown = (pageIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName.toLowerCase() === 'img') {
      selectImageElement(pageIdx, target as HTMLImageElement);
      return;
    }
    if (!target.closest('[data-image-overlay="true"]')) {
      setSelectedImage(null);
    }

    const cell = target.closest('td, th') as HTMLTableCellElement | null;
    if (cell && e.shiftKey) {
      e.preventDefault();
      setRibbonTab('table');
      setSelectedCells((prev) => {
        if (prev.length > 0 && prev[0].closest('table') !== cell.closest('table')) {
          return [cell];
        }
        return prev.includes(cell) ? prev : [...prev, cell];
      });
    } else if (cell) {
      setSelectedCells([cell]);
      setActiveCell(cell);
    } else {
      setSelectedCells([]);
    }
  };

  // Table action wrapper
  const runTableOp = (op: (cell: HTMLTableCellElement, table: HTMLTableElement) => void) => {
    const cell = activeCell;
    const table = cell?.closest('table') as HTMLTableElement | null;
    if (!cell || !table) {
      showToast('info', 'Click inside a table cell first.');
      return;
    }
    op(cell, table);
    const pageBody = table.closest('[data-editor-page-body="true"]');
    const idx = pageBodyRefs.current.findIndex((b) => b === pageBody);
    syncDomPageToHistory(idx >= 0 ? idx : activePageIdx, true);
  };

  // Page & Section Breaks
  const handleInsertPageOrSectionBreak = (isSectionBreak: boolean) => {
    const current = readCurrentSnapshotFromDom();
    const curPage = current.pages[activePageIdx];
    if (!curPage) return;

    const newPage = {
      id: `page_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      html: '<p style="margin: 0 0 8px 0; font-size: 10pt; color: #14202E;"><br /></p>',
    };

    const nextPages = [...current.pages];
    nextPages[activePageIdx] = {
      ...curPage,
      sectionBreakAfter: isSectionBreak ? true : curPage.sectionBreakAfter,
    };
    nextPages.splice(activePageIdx + 1, 0, newPage);

    commitSnapshotToHistory({...current, pages: nextPages}, true);
    setActivePageIdx(activePageIdx + 1);
    showToast(
      'success',
      isSectionBreak
        ? `Inserted section break & Page ${activePageIdx + 2}.`
        : `Added Page ${activePageIdx + 2}.`,
    );
  };

  const handleDeleteCurrentPage = () => {
    if (snapshot.pages.length <= 1) {
      showToast('info', 'Document must have at least one page.');
      return;
    }
    const current = readCurrentSnapshotFromDom();
    const nextPages = current.pages.filter((_, i) => i !== activePageIdx);
    const nextIdx = Math.max(0, activePageIdx - 1);
    commitSnapshotToHistory({...current, pages: nextPages}, true);
    setActivePageIdx(nextIdx);
    showToast('info', 'Removed page.');
  };

  // Layout settings updater (Page size, orientation, margins, protected template, notes)
  const updateLayout = (
    updater: (prev: EditableDocumentSnapshot) => EditableDocumentSnapshot,
    syncDom = false,
  ) => {
    const current = readCurrentSnapshotFromDom();
    const updated = updater(current);
    commitSnapshotToHistory(updated, syncDom);
  };

  // Find & Replace Matches
  const findStats = useMemo(
    () => findMatchesInSnapshot(snapshot, findQuery, findCaseSensitive),
    [snapshot, findQuery, findCaseSensitive],
  );

  const handleReplaceOne = () => {
    if (!findQuery || findStats.total === 0) return;
    const current = readCurrentSnapshotFromDom();
    const idx = Math.min(activeMatchIndex, Math.max(0, findStats.total - 1));
    const res = replaceSingleInSnapshot(current, findQuery, replaceText, idx, findCaseSensitive);
    if (res.replaced) {
      commitSnapshotToHistory(res.snapshot, true);
      showToast('success', 'Replaced 1 occurrence.');
    }
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const current = readCurrentSnapshotFromDom();
    const res = replaceAllInSnapshot(current, findQuery, replaceText, findCaseSensitive);
    if (res.replacedCount > 0) {
      commitSnapshotToHistory(res.snapshot, true);
      setActiveMatchIndex(0);
      showToast('success', `Replaced ${res.replacedCount} occurrence(s).`);
    } else {
      showToast('info', 'No matches found.');
    }
  };

  // Word & Character count across all pages
  const docStats = useMemo(() => {
    const fullText = snapshot.pages
      .map((p) => extractPlainTextFromAst(parseEditorHtmlToAst(p.html)))
      .join(' ')
      .trim();
    const words = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
    return {words, chars: fullText.length};
  }, [snapshot.pages]);

  const scrollToPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(snapshot.pages.length - 1, idx));
    setActivePageIdx(clamped);
    pageSheetRefs.current[clamped]?.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  const handleSaveConfirm = async () => {
    if (!showSaveModal) return;
    const current = readCurrentSnapshotFromDom();
    const note =
      saveVersionNote.trim() ||
      (showSaveModal === 'final'
        ? 'Finalized edited document'
        : 'Saved edited document draft');
    current.lastSavedVersionNote = note;
    setBusyAction(showSaveModal);
    try {
      const ok =
        showSaveModal === 'final'
          ? await onFinalize(current, note)
          : await onSaveDraft(current, note);
      if (ok) {
        localStorage.removeItem(draftStorageKey);
        setIsDirty(false);
        setAutosaveLabel('Saved to version history');
        setShowSaveModal(null);
        setSaveVersionNote('');
        showToast(
          'success',
          showSaveModal === 'final'
            ? 'Finalized and saved new immutable version.'
            : 'Saved new draft version.',
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const curPageObj = snapshot.pages[activePageIdx];
  const activePageSize = curPageObj?.pageSizeOverride || snapshot.pageSize;
  const activeOrientation = curPageObj?.orientationOverride || snapshot.orientation;

  return (
    <div className="no-print fixed inset-0 z-50 flex flex-col bg-[var(--cc-bg-2)] text-[var(--cc-text)]">
      {/* TOP BAR: Title, Autosave, Undo/Redo, Recover, Save, Preview, Finalize, DOCX, Print */}
      <header className="shrink-0 border-b border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Back to Preview</span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-display font-bold text-[var(--cc-text)] truncate max-w-[150px] sm:max-w-xs">
                {documentTitle}
              </h1>
              <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--cc-success)] whitespace-nowrap">
                <ShieldCheck className="w-3 h-3 shrink-0" />
                {snapshot.useProtectedTemplate ? 'Protected Letterhead' : 'Clean / Stamp'}
              </span>
            </div>
            <div className="text-[11px] text-[var(--cc-text-muted)] flex items-center gap-2">
              <span>{autosaveLabel}</span>
              <span>·</span>
              <span>Form answers stay untouched</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!historyMeta.canUndo}
            title="Undo (Ctrl+Z)"
            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2 text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-35 min-h-[38px] transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!historyMeta.canRedo}
            title="Redo (Ctrl+Y)"
            className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-2 text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-35 min-h-[38px] transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowFindBar((v) => !v)}
            title="Find & Replace (Ctrl+F)"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold min-h-[38px] whitespace-nowrap transition-colors ${
              showFindBar
                ? 'border-[var(--cc-amber)] bg-[var(--cc-amber)]/15 text-[var(--cc-amber)]'
                : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] hover:border-[var(--cc-blue)]'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Find &amp; Replace</span>
          </button>

          {canRecoverOriginal && (
            <button
              type="button"
              onClick={() => setShowRecoverConfirm(true)}
              title="Discard document edits and regenerate from form answers"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-warning)] hover:bg-[var(--cc-warning)]/15 min-h-[38px] whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Recover Original</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onPreviewSnapshot(readCurrentSnapshotFromDom())}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Preview</span>
          </button>

          <button
            type="button"
            disabled={saving || busyAction !== null}
            onClick={() => {
              setSaveVersionNote('Saved edited document draft');
              setShowSaveModal('draft');
            }}
            className="cc-grad-amber inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 min-h-[38px] whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            disabled={saving || busyAction !== null}
            onClick={() => {
              setSaveVersionNote('Finalized edited document');
              setShowSaveModal('final');
            }}
            className="cc-grad-blue inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 min-h-[38px] whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Finalize</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={async () => {
              setBusyAction('docx');
              try {
                await onExportDocx(readCurrentSnapshotFromDom());
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-blue)]" />
            <span className="hidden sm:inline">{busyAction === 'docx' ? 'Exporting...' : 'DOCX'}</span>
          </button>

          <button
            type="button"
            onClick={() => onPrintPdf(readCurrentSnapshotFromDom())}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap transition-colors"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Print / PDF</span>
          </button>
        </div>
      </header>

      {/* WORD-STYLE RIBBON TABS + TOOLSTRIP */}
      <div className="shrink-0 border-b border-[var(--cc-border)] bg-[var(--cc-bg-2)] px-2.5 sm:px-4 pt-1.5 pb-2 space-y-2">
        <div className="flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1">
            {(
              [
                {id: 'home', label: 'Home & Text'},
                {id: 'insert', label: 'Insert (Images, Shapes, Links)'},
                {id: 'table', label: activeCell ? 'Table Tools (Active)' : 'Table Tools'},
                {id: 'layout', label: 'Page Layout & Headers'},
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setRibbonTab(tab.id);
                  setActiveColorPopover(null);
                  setMobileRibbonOpen(true);
                }}
                className={`whitespace-nowrap rounded-t-lg px-3 py-1.5 text-xs font-semibold min-h-[34px] md:min-h-0 transition-colors ${
                  ribbonTab === tab.id
                    ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] border border-b-0 border-[var(--cc-border)] shadow-2xs'
                    : tab.id === 'table' && activeCell
                      ? 'text-[var(--cc-amber)] hover:bg-[var(--cc-surface)]/60'
                      : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface)]/60'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setMobileRibbonOpen((v) => !v)}
            className="md:hidden shrink-0 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cc-text)] min-h-[34px] whitespace-nowrap"
          >
            {mobileRibbonOpen ? 'Hide Tools' : 'Tools'}
          </button>

          <div className="hidden lg:flex items-center gap-2 text-[11px] text-[var(--cc-text-muted)]">
            <span>{activePageSize} · {activeOrientation}</span>
            <span>·</span>
            <span>Zero auto-calculations</span>
          </div>
        </div>

        {/* RIBBON BODY */}
        <div
          className={`${
            mobileRibbonOpen ? 'flex' : 'hidden md:flex'
          } rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-2 flex-wrap items-center gap-1.5`}
        >
          {ribbonTab === 'home' && (
            <>
              {/* Clipboard */}
              <div className="flex items-center gap-0.5 pr-2 border-r border-[var(--cc-border-subtle)]">
                <button
                  type="button"
                  onClick={() => handleClipboard('cut')}
                  title="Cut"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Scissors className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleClipboard('copy')}
                  title="Copy"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleClipboard('paste')}
                  title="Paste"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <ClipboardPaste className="w-4 h-4" />
                </button>
              </div>

              {/* Font Family & Size */}
              <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-[var(--cc-border-subtle)]">
                <select
                  aria-label="Font Family"
                  value={fontFamily}
                  onChange={(e) => {
                    setFontFamily(e.target.value);
                    applyInlineStyleToSelection('fontFamily', e.target.value);
                  }}
                  className="cc-input px-2 py-1 text-xs max-w-full sm:max-w-[165px] min-h-[32px]"
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Font Size Preset"
                  value={FONT_SIZES_PT.includes(Number(fontSizePt)) ? fontSizePt : ''}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setFontSizePt(e.target.value);
                    applyInlineStyleToSelection('fontSize', `${e.target.value}pt`);
                  }}
                  className="cc-input px-1.5 py-1 text-xs min-h-[32px]"
                >
                  {FONT_SIZES_PT.map((sz) => (
                    <option key={sz} value={String(sz)}>
                      {sz} pt
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={6}
                  max={72}
                  step={0.5}
                  aria-label="Custom Font Size (pt)"
                  value={fontSizePt}
                  onChange={(e) => setFontSizePt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      applyInlineStyleToSelection('fontSize', `${Number(fontSizePt) || 10}pt`);
                    }
                  }}
                  onBlur={() =>
                    applyInlineStyleToSelection('fontSize', `${Number(fontSizePt) || 10}pt`)
                  }
                  className="cc-input w-12 px-1.5 py-1 text-xs text-center tabular-nums min-h-[32px]"
                  title="Custom font size (pt)"
                />
              </div>

              {/* Bold / Italic / Underline / Strike */}
              <div className="flex items-center gap-0.5 pr-2 border-r border-[var(--cc-border-subtle)]">
                <button
                  type="button"
                  onClick={() => execFormat('bold')}
                  title="Bold (Ctrl+B)"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('italic')}
                  title="Italic (Ctrl+I)"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Italic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('underline')}
                  title="Underline (Ctrl+U)"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Underline className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('strikeThrough')}
                  title="Strikethrough"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Strikethrough className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('removeFormat')}
                  title="Clear Inline Formatting"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <RemoveFormatting className="w-4 h-4" />
                </button>
              </div>

              {/* Font Color, Highlight Color, Paragraph Shading */}
              <div className="relative flex items-center gap-1 pr-2 border-r border-[var(--cc-border-subtle)]">
                <button
                  type="button"
                  onClick={() =>
                    setActiveColorPopover((p) => (p === 'font' ? null : 'font'))
                  }
                  title="Font Color"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[32px]"
                >
                  <Type className="w-3.5 h-3.5" />
                  <span
                    className="w-3.5 h-2 rounded-xs border border-[var(--cc-border)]"
                    style={{backgroundColor: fontColor}}
                  />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveColorPopover((p) => (p === 'highlight' ? null : 'highlight'))
                  }
                  title="Text Highlight Color"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[32px]"
                >
                  <Highlighter className="w-3.5 h-3.5" />
                  <span
                    className="w-3.5 h-2 rounded-xs border border-[var(--cc-border)]"
                    style={{backgroundColor: highlightColor}}
                  />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveColorPopover((p) => (p === 'paraBg' ? null : 'paraBg'))
                  }
                  title="Paragraph Background Color"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[32px] whitespace-nowrap"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Para Bg</span>
                </button>

                {/* Color Picker Popover */}
                {(activeColorPopover === 'font' ||
                  activeColorPopover === 'highlight' ||
                  activeColorPopover === 'paraBg') && (
                  <div className="cc-card absolute left-0 top-10 z-50 w-60 max-w-[calc(100vw-2rem)] p-3 shadow-xl space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-display font-bold text-[var(--cc-text)]">
                      <span>
                        {activeColorPopover === 'font'
                          ? 'Font Color'
                          : activeColorPopover === 'highlight'
                            ? 'Text Highlight'
                            : 'Paragraph Shading'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveColorPopover(null)}
                        className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(activeColorPopover === 'font' ? COLOR_PRESETS : HIGHLIGHT_PRESETS).map(
                        (hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => {
                              if (activeColorPopover === 'font') {
                                setFontColor(hex);
                                applyInlineStyleToSelection('color', hex);
                              } else if (activeColorPopover === 'highlight') {
                                setHighlightColor(hex);
                                applyInlineStyleToSelection('backgroundColor', hex);
                              } else {
                                setParaShadeColor(hex);
                                applyBlockStyle((el) => {
                                  el.style.backgroundColor = hex;
                                  el.style.padding = el.style.padding || '6px 10px';
                                });
                              }
                              setActiveColorPopover(null);
                            }}
                            className="w-6 h-6 rounded border border-[var(--cc-border)] shadow-2xs hover:scale-110 transition-transform"
                            style={{backgroundColor: hex}}
                            title={hex}
                          />
                        ),
                      )}
                    </div>
                    <div className="flex items-center gap-2 pt-1 border-t border-[var(--cc-border-subtle)]">
                      <input
                        type="color"
                        value={
                          activeColorPopover === 'font'
                            ? fontColor
                            : activeColorPopover === 'highlight'
                              ? highlightColor
                              : paraShadeColor
                        }
                        onChange={(e) => {
                          const hex = e.target.value;
                          if (activeColorPopover === 'font') {
                            setFontColor(hex);
                            applyInlineStyleToSelection('color', hex);
                          } else if (activeColorPopover === 'highlight') {
                            setHighlightColor(hex);
                            applyInlineStyleToSelection('backgroundColor', hex);
                          } else {
                            setParaShadeColor(hex);
                            applyBlockStyle((el) => {
                              el.style.backgroundColor = hex;
                              el.style.padding = el.style.padding || '6px 10px';
                            });
                          }
                        }}
                        className="w-8 h-8 rounded border border-[var(--cc-border)] cursor-pointer"
                      />
                      <input
                        type="text"
                        placeholder="#HEX"
                        value={
                          activeColorPopover === 'font'
                            ? fontColor
                            : activeColorPopover === 'highlight'
                              ? highlightColor
                              : paraShadeColor
                        }
                        onChange={(e) => {
                          const hex = e.target.value;
                          if (activeColorPopover === 'font') setFontColor(hex);
                          else if (activeColorPopover === 'highlight') setHighlightColor(hex);
                          else setParaShadeColor(hex);
                        }}
                        onBlur={(e) => {
                          const hex = e.target.value.trim();
                          if (!/^#[0-9a-f]{3,6}$/i.test(hex)) return;
                          if (activeColorPopover === 'font') applyInlineStyleToSelection('color', hex);
                          else if (activeColorPopover === 'highlight')
                            applyInlineStyleToSelection('backgroundColor', hex);
                          else
                            applyBlockStyle((el) => {
                              el.style.backgroundColor = hex;
                            });
                        }}
                        className="cc-input flex-1 px-2 py-1 text-xs font-mono"
                      />
                      {activeColorPopover !== 'font' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (activeColorPopover === 'highlight') {
                              applyInlineStyleToSelection('backgroundColor', 'transparent');
                            } else {
                              applyBlockStyle((el) => {
                                el.style.backgroundColor = '';
                              });
                            }
                            setActiveColorPopover(null);
                          }}
                          className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-[11px] text-[var(--cc-text-2)] hover:text-[var(--cc-text)]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Alignment, Indent, Line Spacing, Lists */}
              <div className="flex items-center gap-0.5 pr-2 border-r border-[var(--cc-border-subtle)]">
                <button
                  type="button"
                  onClick={() => execFormat('justifyLeft')}
                  title="Align Left"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <AlignLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('justifyCenter')}
                  title="Align Center"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <AlignCenter className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('justifyRight')}
                  title="Align Right"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <AlignRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('justifyFull')}
                  title="Justify"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <AlignJustify className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    applyBlockStyle((el) => {
                      const cur = parseFloat(el.style.marginLeft) || 0;
                      el.style.marginLeft = `${Math.max(0, cur - 20)}px`;
                    })
                  }
                  title="Decrease Indent"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Outdent className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyBlockStyle((el) => {
                      const cur = parseFloat(el.style.marginLeft) || 0;
                      el.style.marginLeft = `${Math.min(200, cur + 20)}px`;
                    })
                  }
                  title="Increase Indent"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <Indent className="w-4 h-4" />
                </button>

                <select
                  aria-label="Line Spacing"
                  value={lineSpacing}
                  onChange={(e) => {
                    setLineSpacing(e.target.value);
                    applyBlockStyle((el) => {
                      el.style.lineHeight = e.target.value;
                    });
                  }}
                  title="Line Spacing"
                  className="cc-input px-1.5 py-1 text-xs min-h-[32px]"
                >
                  <option value="1.0">Spacing 1.0</option>
                  <option value="1.15">Spacing 1.15</option>
                  <option value="1.45">Spacing 1.45</option>
                  <option value="1.5">Spacing 1.5</option>
                  <option value="2.0">Spacing 2.0</option>
                </select>

                <button
                  type="button"
                  onClick={() => execFormat('insertUnorderedList')}
                  title="Bulleted List"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => execFormat('insertOrderedList')}
                  title="Numbered List"
                  className="rounded p-1.5 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                >
                  <ListOrdered className="w-4 h-4" />
                </button>
              </div>
            </>
          )}

          {ribbonTab === 'insert' && (
            <>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleImageFileSelected}
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4 text-[var(--cc-blue)]" />
                Insert Image
              </button>

              <button
                type="button"
                onClick={() => setShowInsertTableModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <TableIcon className="w-4 h-4 text-[var(--cc-blue)]" />
                Insert Table
              </button>

              <button
                type="button"
                onClick={() => {
                  const selText = window.getSelection()?.toString() || '';
                  setLinkText(selText);
                  setLinkUrl('https://');
                  setShowLinkModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <LinkIcon className="w-4 h-4 text-[var(--cc-blue)]" />
                Hyperlink
              </button>

              <div className="h-5 w-px bg-[var(--cc-border)] mx-0.5" />

              <button
                type="button"
                onClick={() =>
                  insertHtmlAtCursor(
                    '<hr style="border: none; border-top: 2px solid #0F3557; margin: 12px 0;" /><p style="margin: 0 0 8px 0; font-size: 10pt;"><br /></p>',
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <Minus className="w-4 h-4" />
                Divider Line
              </button>

              <button
                type="button"
                onClick={() =>
                  insertHtmlAtCursor(
                    '<div data-box-kind="textbox" data-border-color="#0F3557" data-border-width="1.5" style="border: 1.5px solid #0F3557; background-color: #FFFFFF; padding: 10px 14px; margin: 10px 0; border-radius: 4px;"><p style="margin: 0; font-size: 9.5pt; color: #14202E;"><strong>Text Box:</strong> Click here to edit text box content...</p></div><p style="margin: 0 0 8px 0; font-size: 10pt;"><br /></p>',
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <Square className="w-4 h-4" />
                Text Box
              </button>

              <button
                type="button"
                onClick={() =>
                  insertHtmlAtCursor(
                    '<div data-box-kind="callout" data-border-color="#F26A10" data-border-width="2" style="border: 1px solid #FED7AA; border-left: 4px solid #F26A10; background-color: #FFF7ED; padding: 10px 14px; margin: 10px 0;"><p style="margin: 0; font-size: 9.5pt; color: #14202E;"><strong style="color: #0F3557;">Important Note:</strong> Click to type highlighted notice or terms...</p></div><p style="margin: 0 0 8px 0; font-size: 10pt;"><br /></p>',
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-amber)] min-h-[34px] whitespace-nowrap"
              >
                <Square className="w-4 h-4 text-[var(--cc-amber)]" />
                Callout Box
              </button>

              <div className="h-5 w-px bg-[var(--cc-border)] mx-0.5" />

              <button
                type="button"
                onClick={() => handleInsertPageOrSectionBreak(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <FilePlus className="w-4 h-4" />
                Add Page / Break
              </button>

              <button
                type="button"
                onClick={() => handleInsertPageOrSectionBreak(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[34px] whitespace-nowrap"
              >
                <SeparatorHorizontal className="w-4 h-4" />
                Section Break
              </button>

              {snapshot.pages.length > 1 && (
                <button
                  type="button"
                  onClick={handleDeleteCurrentPage}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-danger)]/35 bg-[var(--cc-danger)]/10 px-2.5 py-1.5 text-xs font-semibold text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/15 min-h-[34px] whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Page {activePageIdx + 1}
                </button>
              )}
            </>
          )}

          {ribbonTab === 'table' && (
            <>
              <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-[var(--cc-border)]">
                <button
                  type="button"
                  onClick={() => runTableOp((c) => insertTableRow(c, 'above'))}
                  className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Rows className="w-3.5 h-3.5" /> +Row Above
                </button>
                <button
                  type="button"
                  onClick={() => runTableOp((c) => insertTableRow(c, 'below'))}
                  className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Rows className="w-3.5 h-3.5" /> +Row Below
                </button>
                <button
                  type="button"
                  onClick={() => runTableOp((c) => deleteTableRow(c))}
                  className="rounded border border-[var(--cc-danger)]/35 bg-[var(--cc-danger)]/10 px-2 py-1 text-xs font-medium text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/15"
                >
                  -Row
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-[var(--cc-border)]">
                <button
                  type="button"
                  onClick={() => runTableOp((c) => insertTableColumn(c, 'left'))}
                  className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Columns className="w-3.5 h-3.5" /> +Col Left
                </button>
                <button
                  type="button"
                  onClick={() => runTableOp((c) => insertTableColumn(c, 'right'))}
                  className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Columns className="w-3.5 h-3.5" /> +Col Right
                </button>
                <button
                  type="button"
                  onClick={() => runTableOp((c) => deleteTableColumn(c))}
                  className="rounded border border-[var(--cc-danger)]/35 bg-[var(--cc-danger)]/10 px-2 py-1 text-xs font-medium text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/15"
                >
                  -Col
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-[var(--cc-border)]">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedCells.length < 2) {
                      showToast('info', 'Hold Shift and click 2 or more cells in the same table, then click Merge.');
                      return;
                    }
                    const merged = mergeTableCells(selectedCells);
                    if (merged) {
                      setActiveCell(merged);
                      setSelectedCells([merged]);
                      const body = merged.closest('[data-editor-page-body="true"]');
                      const idx = pageBodyRefs.current.findIndex((b) => b === body);
                      syncDomPageToHistory(idx >= 0 ? idx : activePageIdx, true);
                    }
                  }}
                  title="Hold Shift + Click multiple cells to select, then Merge"
                  className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Merge className="w-3.5 h-3.5" /> Merge ({selectedCells.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runTableOp((c) => {
                      if (!splitTableCell(c)) {
                        showToast('info', 'Select a merged cell (spanning multiple rows or columns) to split.');
                      }
                    })
                  }
                  className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  <Split className="w-3.5 h-3.5" /> Split Cell
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runTableOp((_c, tbl) => {
                      const on = toggleTableRepeatingHeader(tbl);
                      showToast('info', on ? 'Header row will repeat across Word pages.' : 'Repeating header turned off.');
                    })
                  }
                  className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-1 text-xs font-medium text-[var(--cc-text)] hover:border-[var(--cc-blue)]"
                >
                  Repeat Header
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <label className="inline-flex items-center gap-1">
                  <span className="text-[var(--cc-text-muted)]">Col%:</span>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={cellWidthPct}
                    onChange={(e) => setCellWidthPct(e.target.value)}
                    onBlur={() => {
                      const n = parseFloat(cellWidthPct);
                      if (!Number.isFinite(n)) return;
                      runTableOp((c) => {
                        c.style.width = `${Math.max(5, Math.min(100, n))}%`;
                      });
                    }}
                    className="cc-input w-12 px-1 py-0.5 text-xs tabular-nums"
                  />
                </label>

                <label className="inline-flex items-center gap-1">
                  <span className="text-[var(--cc-text-muted)]">RowH:</span>
                  <input
                    type="number"
                    min={16}
                    max={400}
                    value={rowHeightPx}
                    onChange={(e) => setRowHeightPx(e.target.value)}
                    onBlur={() => {
                      const n = parseFloat(rowHeightPx);
                      if (!Number.isFinite(n)) return;
                      runTableOp((c) => {
                        const tr = c.closest('tr');
                        if (tr) tr.style.height = `${Math.max(16, Math.min(400, n))}px`;
                      });
                    }}
                    className="cc-input w-12 px-1 py-0.5 text-xs tabular-nums"
                  />
                </label>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => runTableOp((c) => { c.style.textAlign = 'left'; })}
                    title="Cell Align Left"
                    className="rounded p-1 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => runTableOp((c) => { c.style.textAlign = 'center'; })}
                    title="Cell Align Center"
                    className="rounded p-1 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => runTableOp((c) => { c.style.textAlign = 'right'; })}
                    title="Cell Align Right"
                    className="rounded p-1 text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)]"
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <label className="inline-flex items-center gap-1" title="Cell Shading">
                  <span className="text-[var(--cc-text-muted)]">Fill:</span>
                  <input
                    type="color"
                    value={cellBgColor}
                    onChange={(e) => {
                      const hex = e.target.value;
                      setCellBgColor(hex);
                      runTableOp((c) => {
                        const targets = selectedCells.length > 0 ? selectedCells : [c];
                        targets.forEach((tc) => {
                          tc.style.backgroundColor = hex;
                        });
                      });
                    }}
                    className="w-6 h-6 rounded border border-[var(--cc-border)] bg-transparent cursor-pointer"
                  />
                </label>

                <div className="flex items-center gap-1">
                  <select
                    value={tableBorderStyle}
                    onChange={(e) => {
                      const st = e.target.value as 'solid' | 'dashed' | 'double' | 'none';
                      setTableBorderStyle(st);
                      runTableOp((_c, tbl) =>
                        applyTableBorders(tbl, st, tableBorderWidth, tableBorderColor),
                      );
                    }}
                    className="cc-input px-1.5 py-0.5 text-xs"
                  >
                    <option value="solid">Solid Border</option>
                    <option value="dashed">Dashed</option>
                    <option value="double">Double</option>
                    <option value="none">No Border</option>
                  </select>
                  <select
                    value={tableBorderWidth}
                    onChange={(e) => {
                      const w = Number(e.target.value) || 1;
                      setTableBorderWidth(w);
                      runTableOp((_c, tbl) =>
                        applyTableBorders(tbl, tableBorderStyle, w, tableBorderColor),
                      );
                    }}
                    className="cc-input px-1 py-0.5 text-xs"
                  >
                    <option value={1}>1px</option>
                    <option value={2}>2px</option>
                    <option value={3}>3px</option>
                  </select>
                  <input
                    type="color"
                    value={tableBorderColor}
                    title="Table Border Color"
                    onChange={(e) => {
                      const col = e.target.value;
                      setTableBorderColor(col);
                      runTableOp((_c, tbl) =>
                        applyTableBorders(tbl, tableBorderStyle, tableBorderWidth, col),
                      );
                    }}
                    className="w-6 h-6 rounded border border-[var(--cc-border)] bg-transparent cursor-pointer"
                  />
                </div>
              </div>
            </>
          )}

          {ribbonTab === 'layout' && (
            <div className="flex flex-wrap items-center gap-3 text-xs w-full">
              <div className="flex items-center gap-1.5">
                <Layout className="w-3.5 h-3.5 text-[var(--cc-blue)]" />
                <span className="font-semibold text-[var(--cc-text)]">Page Size:</span>
                <select
                  value={activePageSize}
                  onChange={(e) => {
                    const size = e.target.value as EditablePageSize;
                    updateLayout((prev) => ({...prev, pageSize: size}));
                  }}
                  className="cc-input px-2 py-1 text-xs"
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="A5">A5 (148 × 210 mm)</option>
                  <option value="Letter">Letter (216 × 279 mm)</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--cc-text)]">Orientation:</span>
                <select
                  value={activeOrientation}
                  onChange={(e) => {
                    const orient = e.target.value as EditablePageOrientation;
                    updateLayout((prev) => ({...prev, orientation: orient}));
                  }}
                  className="cc-input px-2 py-1 text-xs"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--cc-text)]">Margins:</span>
                <select
                  value="custom"
                  onChange={(e) => {
                    const v = e.target.value;
                    let m: EditableMarginsMm | null = null;
                    if (v === 'protected') m = {...PROTECTED_LETTERHEAD_MARGINS_MM};
                    else if (v === 'normal') m = {...PLAIN_NORMAL_MARGINS_MM};
                    else if (v === 'narrow') m = {...PLAIN_NARROW_MARGINS_MM};
                    else if (v === 'wide') m = {...PLAIN_WIDE_MARGINS_MM};
                    if (m) updateLayout((prev) => ({...prev, marginsMm: m!}));
                  }}
                  className="cc-input px-2 py-1 text-xs"
                >
                  <option value="custom">Preset...</option>
                  <option value="protected">Official Letterhead (56/13/38/13mm)</option>
                  <option value="normal">Normal (25.4mm)</option>
                  <option value="narrow">Narrow (12.7mm)</option>
                  <option value="wide">Wide (25.4/38.1mm)</option>
                </select>
                {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                  <label key={side} className="inline-flex items-center gap-0.5 text-[11px]">
                    <span className="uppercase text-[var(--cc-text-muted)]">{side[0]}:</span>
                    <input
                      type="number"
                      min={5}
                      max={140}
                      value={snapshot.marginsMm[side]}
                      onChange={(e) => {
                        const val = Math.max(5, Math.min(140, Number(e.target.value) || 13));
                        updateLayout((prev) => ({
                          ...prev,
                          marginsMm: {...prev.marginsMm, [side]: val},
                        }));
                      }}
                      className="cc-input w-11 px-1 py-0.5 text-xs tabular-nums"
                    />
                  </label>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[var(--cc-text)]">
                <input
                  type="checkbox"
                  checked={snapshot.useProtectedTemplate}
                  onChange={(e) =>
                    updateLayout((prev) => ({
                      ...prev,
                      useProtectedTemplate: e.target.checked,
                      marginsMm: e.target.checked
                        ? {...PROTECTED_LETTERHEAD_MARGINS_MM}
                        : prev.marginsMm,
                    }))
                  }
                />
                <span>Official COLOUR CAT Letterhead</span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-text-2)]">
                <input
                  type="checkbox"
                  checked={snapshot.showPageNumbers}
                  onChange={(e) =>
                    updateLayout((prev) => ({...prev, showPageNumbers: e.target.checked}))
                  }
                />
                <span>Page Numbers</span>
              </label>

              <div className="flex flex-wrap items-center gap-2 w-full pt-1 border-t border-[var(--cc-border-subtle)]">
                <input
                  type="text"
                  value={snapshot.customHeaderNote}
                  onChange={(e) =>
                    updateLayout((prev) => ({...prev, customHeaderNote: e.target.value}))
                  }
                  placeholder="Optional custom header note (keeps official Ref/Date & logo intact)"
                  className="cc-input w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-h-[38px] sm:min-h-0 px-2.5 py-1 text-xs"
                />
                <input
                  type="text"
                  value={snapshot.customFooterNote}
                  onChange={(e) =>
                    updateLayout((prev) => ({...prev, customFooterNote: e.target.value}))
                  }
                  placeholder="Optional custom footer note (alongside page number)"
                  className="cc-input w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-h-[38px] sm:min-h-0 px-2.5 py-1 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* Selected Image Floating Bar (shows automatically when an image is clicked) */}
        {selectedImage && (
          <div className="cc-card-2 border-[var(--cc-blue)]/35 bg-[var(--cc-blue)]/10 px-3 py-2 flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-bold text-[var(--cc-blue)]">Image Tools:</span>
            <label className="inline-flex items-center gap-1">
              <span className="text-[var(--cc-text-2)]">W:</span>
              <input
                type="number"
                min={24}
                max={1200}
                value={selectedImage.widthPx}
                onChange={(e) => {
                  const w = Math.max(24, Number(e.target.value) || 24);
                  const h = selectedImage.lockAspect
                    ? Math.round(w / (selectedImage.aspectRatio || 1))
                    : selectedImage.heightPx;
                  updateSelectedImageStyles({widthPx: w, heightPx: h});
                }}
                className="cc-input w-16 px-1.5 py-0.5 text-xs tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1">
              <span className="text-[var(--cc-text-2)]">H:</span>
              <input
                type="number"
                min={24}
                max={1200}
                value={selectedImage.heightPx}
                onChange={(e) => {
                  const h = Math.max(24, Number(e.target.value) || 24);
                  const w = selectedImage.lockAspect
                    ? Math.round(h * (selectedImage.aspectRatio || 1))
                    : selectedImage.widthPx;
                  updateSelectedImageStyles({widthPx: w, heightPx: h});
                }}
                className="cc-input w-16 px-1.5 py-0.5 text-xs tabular-nums"
              />
            </label>
            <button
              type="button"
              onClick={() =>
                updateSelectedImageStyles({lockAspect: !selectedImage.lockAspect})
              }
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold whitespace-nowrap ${
                selectedImage.lockAspect
                  ? 'border-transparent cc-grad-blue text-white'
                  : 'border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)]'
              }`}
            >
              {selectedImage.lockAspect ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              Lock Ratio
            </button>

            <select
              value={selectedImage.wrap}
              onChange={(e) =>
                updateSelectedImageStyles({wrap: e.target.value as 'inline' | 'left' | 'right'})
              }
              className="cc-input px-2 py-0.5 text-xs"
            >
              <option value="inline">Inline Block</option>
              <option value="left">Wrap Text Left</option>
              <option value="right">Wrap Text Right</option>
            </select>

            {selectedImage.wrap === 'inline' && (
              <div className="flex items-center gap-0.5">
                {(['left', 'center', 'right'] as const).map((al) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => updateSelectedImageStyles({align: al})}
                    className={`rounded px-2 py-0.5 capitalize ${
                      selectedImage.align === al
                        ? 'cc-grad-blue text-white'
                        : 'bg-[var(--cc-surface-2)] text-[var(--cc-text)] border border-[var(--cc-border)]'
                    }`}
                  >
                    {al}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setCropRect({xPct: 0, yPct: 0, wPct: 100, hPct: 100});
                setCropModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2 py-0.5 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap"
            >
              <Crop className="w-3 h-3" /> Crop
            </button>

            <input
              type="text"
              placeholder="Image caption..."
              value={selectedImage.caption}
              onChange={(e) => updateSelectedImageStyles({caption: e.target.value})}
              className="cc-input w-40 px-2 py-0.5 text-xs"
            />

            <button
              type="button"
              onClick={() => {
                const fig = selectedImage.el.closest('figure');
                const pIdx = selectedImage.pageIndex;
                if (fig) fig.remove();
                else selectedImage.el.remove();
                setSelectedImage(null);
                syncDomPageToHistory(pIdx, true);
              }}
              className="inline-flex items-center gap-1 rounded border border-[var(--cc-danger)]/35 bg-[var(--cc-danger)]/10 px-2 py-0.5 text-[var(--cc-danger)] hover:bg-[var(--cc-danger)]/15 whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" /> Remove
            </button>
          </div>
        )}

        {/* Find & Replace Bar (Bangla & English) */}
        {showFindBar && (
          <div className="cc-card-2 px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveMatchIndex(0);
              }}
              placeholder="Find English or বাংলা text..."
              className="cc-input w-full sm:w-48 min-h-[38px] sm:min-h-0 px-2.5 py-1 text-xs"
            />
            <input
              type="text"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="Replace with..."
              className="cc-input w-full sm:w-44 min-h-[38px] sm:min-h-0 px-2.5 py-1 text-xs"
            />
            <label className="inline-flex items-center gap-1 cursor-pointer text-[var(--cc-text-2)]">
              <input
                type="checkbox"
                checked={findCaseSensitive}
                onChange={(e) => setFindCaseSensitive(e.target.checked)}
              />
              <span>Case</span>
            </label>
            <span className="tabular-nums text-[var(--cc-text-muted)]">
              {findQuery
                ? findStats.total > 0
                  ? `${(activeMatchIndex % findStats.total) + 1} of ${findStats.total}`
                  : '0 matches'
                : 'Type to search'}
            </span>
            <button
              type="button"
              disabled={findStats.total === 0}
              onClick={() => {
                const nextIdx = (activeMatchIndex + 1) % Math.max(1, findStats.total);
                setActiveMatchIndex(nextIdx);
                const pageMatch = findStats.perPage.find(
                  (pm) =>
                    nextIdx >= pm.cumulativeStart &&
                    nextIdx < pm.cumulativeStart + pm.pageMatchCount,
                );
                if (pageMatch) scrollToPage(pageMatch.pageIndex);
              }}
              className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2 py-1 text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-40"
            >
              Next
            </button>
            <button
              type="button"
              disabled={findStats.total === 0}
              onClick={handleReplaceOne}
              className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2 py-1 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] disabled:opacity-40"
            >
              Replace
            </button>
            <button
              type="button"
              disabled={findStats.total === 0}
              onClick={handleReplaceAll}
              className="cc-grad-blue rounded px-2.5 py-1 font-semibold text-white disabled:opacity-40 whitespace-nowrap"
            >
              Replace All
            </button>
            <button
              type="button"
              onClick={() => setShowFindBar(false)}
              className="ml-auto rounded p-1 text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Unsaved Draft Recovery Banner */}
        {recoverableDraft && (
          <div className="rounded-lg border border-[var(--cc-info)]/35 bg-[var(--cc-info)]/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--cc-text)]">
            <span>
              An unsaved local editor draft from{' '}
              <strong>{new Date(recoverableDraft.updatedAt).toLocaleString()}</strong> was found.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  commitSnapshotToHistory(recoverableDraft, true);
                  setRecoverableDraft(null);
                  showToast('success', 'Restored unsaved browser draft.');
                }}
                className="cc-grad-blue rounded px-2.5 py-1 font-semibold text-white whitespace-nowrap"
              >
                Restore Draft
              </button>
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(draftStorageKey);
                  setRecoverableDraft(null);
                }}
                className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2.5 py-1 font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] whitespace-nowrap"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {noticeMsg && (
          <div
            className={`rounded-lg px-3 py-1.5 text-xs font-medium flex items-center justify-between border ${
              noticeMsg.type === 'error'
                ? 'bg-[var(--cc-danger)]/10 text-[var(--cc-danger)] border-[var(--cc-danger)]/35'
                : noticeMsg.type === 'success'
                  ? 'bg-[var(--cc-success)]/10 text-[var(--cc-success)] border-[var(--cc-success)]/35'
                  : 'bg-[var(--cc-surface-2)] text-[var(--cc-text)] border-[var(--cc-border)]'
            }`}
          >
            <span>{noticeMsg.text}</span>
            <button type="button" onClick={() => setNoticeMsg(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* DOCUMENT WORKSPACE CANVAS */}
      <div
        ref={canvasScrollRef}
        className="flex-1 overflow-auto bg-[var(--cc-bg-2)] px-3 sm:px-6 py-6 flex flex-col items-center gap-6"
      >
        {snapshot.pages.map((page, idx) => {
          const pageNo = idx + 1;
          const pSize = page.pageSizeOverride || snapshot.pageSize;
          const pOrient = page.orientationOverride || snapshot.orientation;
          const isStampFirst = Boolean(snapshot.stampPaperFirstPage && idx === 0);
          const {widthMm, heightMm} = getPageDimensionsMm(pSize, pOrient, isStampFirst);
          const sheetWPx = widthMm * MM_TO_PX;
          const sheetHPx = heightMm * MM_TO_PX;
          const padTopMm =
            isStampFirst && typeof snapshot.stampTopMarginMm === 'number'
              ? snapshot.stampTopMarginMm
              : snapshot.marginsMm.top;

          return (
            <div
              key={page.id}
              ref={(el) => {
                pageSheetRefs.current[idx] = el;
              }}
              className="relative mx-auto"
              style={{
                width: `${sheetWPx * scale}px`,
                minHeight: `${sheetHPx * scale}px`,
              }}
            >
              <div
                onClick={() => setActivePageIdx(idx)}
                className={`relative origin-top-left bg-white text-[#14202E] shadow-[0_14px_38px_-10px_rgba(15,23,42,0.28)] ring-1 ${
                  activePageIdx === idx ? 'ring-[#0F3557]/40' : 'ring-slate-900/10'
                } overflow-hidden`}
                style={{
                  width: `${sheetWPx}px`,
                  minHeight: `${sheetHPx}px`,
                  transform: `scale(${scale})`,
                  paddingTop: `${padTopMm}mm`,
                  paddingRight: `${snapshot.marginsMm.right}mm`,
                  paddingBottom: `${snapshot.marginsMm.bottom}mm`,
                  paddingLeft: `${snapshot.marginsMm.left}mm`,
                }}
              >
                {/* Protected Official COLOUR CAT Letterhead Background */}
                {snapshot.useProtectedTemplate && (
                  <>
                    <img
                      src="/templates/letterhead-bg.png"
                      alt="COLOUR CAT Protected Letterhead"
                      className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
                    />
                    <div
                      className="pointer-events-none select-none absolute left-[24mm] right-[24mm] flex items-center justify-between text-[10pt] font-medium text-[#0D0D0D] z-10"
                      style={{top: '43.4mm'}}
                    >
                      <span>
                        <strong className="font-semibold">Ref:</strong> {snapshot.refNumber}
                      </span>
                      <span>
                        <strong className="font-semibold">Date:</strong> {snapshot.displayDate}
                      </span>
                    </div>
                  </>
                )}

                {snapshot.customHeaderNote.trim() && (
                  <div
                    className="pointer-events-none select-none absolute left-[16mm] right-[16mm] text-right text-[8.5pt] text-slate-600 z-10"
                    style={{top: snapshot.useProtectedTemplate ? '50.5mm' : '8mm'}}
                  >
                    {snapshot.customHeaderNote}
                  </div>
                )}

                {isStampFirst && (
                  <div className="pointer-events-none select-none absolute left-4 right-4 top-3 border border-dashed border-amber-400 bg-amber-50/75 px-3 py-1 text-[10px] text-amber-900 rounded z-10">
                    Stamp Paper Top Clearance ({padTopMm}mm)
                  </div>
                )}

                {/* DIRECT WORD-LIKE CONTENTEDITABLE DOCUMENT BODY */}
                <div
                  ref={(el) => {
                    pageBodyRefs.current[idx] = el;
                  }}
                  data-editor-page-body="true"
                  contentEditable
                  suppressContentEditableWarning
                  onFocus={() => setActivePageIdx(idx)}
                  onMouseDown={(e) => handlePageMouseDown(idx, e)}
                  onInput={() => syncDomPageToHistory(idx, false)}
                  onKeyUp={() => handleSelectionChangeInPage(idx)}
                  onMouseUp={() => handleSelectionChangeInPage(idx)}
                  className="relative z-10 outline-none min-h-[140mm] focus:ring-1 focus:ring-[#0F3557]/20 rounded-xs"
                  style={{fontFamily: 'var(--font-sans)'}}
                />

                {/* 8-Point Interactive Resize Handles Overlay when an Image on this Page is Selected */}
                {selectedImage &&
                  selectedImage.pageIndex === idx &&
                  (() => {
                    const sheetEl = pageSheetRefs.current[idx]?.firstElementChild as HTMLElement | null;
                    if (!sheetEl) return null;
                    const sRect = sheetEl.getBoundingClientRect();
                    const iRect = selectedImage.el.getBoundingClientRect();
                    const left = (iRect.left - sRect.left) / scale;
                    const top = (iRect.top - sRect.top) / scale;
                    const width = iRect.width / scale;
                    const height = iRect.height / scale;
                    const handles: Array<{
                      pos: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
                      style: React.CSSProperties;
                    }> = [
                      {pos: 'nw', style: {left: -5, top: -5, cursor: 'nwse-resize'}},
                      {pos: 'n', style: {left: '50%', marginLeft: -5, top: -5, cursor: 'ns-resize'}},
                      {pos: 'ne', style: {right: -5, top: -5, cursor: 'nesw-resize'}},
                      {pos: 'e', style: {right: -5, top: '50%', marginTop: -5, cursor: 'ew-resize'}},
                      {pos: 'se', style: {right: -5, bottom: -5, cursor: 'nwse-resize'}},
                      {pos: 's', style: {left: '50%', marginLeft: -5, bottom: -5, cursor: 'ns-resize'}},
                      {pos: 'sw', style: {left: -5, bottom: -5, cursor: 'nesw-resize'}},
                      {pos: 'w', style: {left: -5, top: '50%', marginTop: -5, cursor: 'ew-resize'}},
                    ];
                    return (
                      <div
                        data-image-overlay="true"
                        className="pointer-events-none absolute z-30 border-2 border-[#0F3557]"
                        style={{left, top, width, height}}
                      >
                        {handles.map((h) => (
                          <div
                            key={h.pos}
                            onMouseDown={(ev) => startImageDragResize(ev, h.pos)}
                            className="pointer-events-auto absolute w-2.5 h-2.5 bg-white border-2 border-[#F26A10] rounded-xs"
                            style={h.style}
                          />
                        ))}
                      </div>
                    );
                  })()}

                {/* Protected Footer / Page Numbering */}
                {(snapshot.showPageNumbers || snapshot.customFooterNote.trim()) && (
                  <div
                    className="pointer-events-none select-none absolute left-[21mm] right-[21mm] flex items-center justify-between text-[9.5pt] text-[#14202E] font-medium z-10"
                    style={{bottom: snapshot.useProtectedTemplate ? '18mm' : '10mm'}}
                  >
                    <span>
                      {snapshot.showPageNumbers
                        ? snapshot.language === 'Bangla'
                          ? `চলমান পাতা | ${toBengaliDigits(pageNo)}`
                          : `Page No | ${pageNo} / ${snapshot.pages.length}`
                        : ''}
                    </span>
                    {snapshot.customFooterNote.trim() && (
                      <span className="text-[8.5pt] text-slate-600">{snapshot.customFooterNote}</span>
                    )}
                  </div>
                )}

                {page.sectionBreakAfter && (
                  <div className="pointer-events-none select-none absolute bottom-1 inset-x-0 text-center text-[10px] font-semibold text-[#F26A10] z-10">
                    — Section Break —
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* MOBILE QUICK FORMATTING BAR (Touch-friendly compact <= 44px) */}
      <div className="md:hidden shrink-0 border-t border-[var(--cc-border)] bg-[var(--cc-surface)] px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => execFormat('bold')}
          aria-label="Bold"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('italic')}
          aria-label="Italic"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('underline')}
          aria-label="Underline"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            const nextPt = Math.max(7, (Number(fontSizePt) || 10) - 1);
            setFontSizePt(String(nextPt));
            applyInlineStyleToSelection('fontSize', `${nextPt}pt`);
          }}
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] px-2.5 py-1 text-[11px] font-bold min-h-[38px] shrink-0"
        >
          A-
        </button>
        <button
          type="button"
          onClick={() => {
            const nextPt = Math.min(36, (Number(fontSizePt) || 10) + 1);
            setFontSizePt(String(nextPt));
            applyInlineStyleToSelection('fontSize', `${nextPt}pt`);
          }}
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] px-2.5 py-1 text-[11px] font-bold min-h-[38px] shrink-0"
        >
          A+
        </button>
        <button
          type="button"
          onClick={() => execFormat('justifyLeft')}
          aria-label="Align Left"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('justifyCenter')}
          aria-label="Align Center"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('insertUnorderedList')}
          aria-label="Bullet List"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('insertOrderedList')}
          aria-label="Numbered List"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleUndo}
          disabled={!historyMeta.canUndo}
          aria-label="Undo"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center disabled:opacity-40 shrink-0"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleRedo}
          disabled={!historyMeta.canRedo}
          aria-label="Redo"
          className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1.5 min-w-[38px] min-h-[38px] flex items-center justify-center disabled:opacity-40 shrink-0"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={saving || busyAction !== null}
          onClick={() => {
            setSaveVersionNote('Saved edited document draft');
            setShowSaveModal('draft');
          }}
          className="cc-grad-amber rounded text-white px-3 py-1 text-[11px] font-semibold min-h-[38px] shrink-0 whitespace-nowrap"
        >
          Save
        </button>
      </div>

      {/* BOTTOM STATUS BAR: Page Navigation, Word Count, Zoom Controls */}
      <footer className="shrink-0 border-t border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 sm:px-4 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={activePageIdx <= 0}
            onClick={() => scrollToPage(activePageIdx - 1)}
            className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1 disabled:opacity-35"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-semibold text-[var(--cc-text)] tabular-nums">
            Page {activePageIdx + 1} of {snapshot.pages.length}
          </span>
          <button
            type="button"
            disabled={activePageIdx >= snapshot.pages.length - 1}
            onClick={() => scrollToPage(activePageIdx + 1)}
            className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1 disabled:opacity-35"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="hidden sm:inline text-[var(--cc-text-muted)]">·</span>
          <span className="hidden sm:inline text-[var(--cc-text-2)] tabular-nums">
            {docStats.words} words · {docStats.chars} chars
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setZoomMode('custom');
              setScale((s) => Math.max(0.35, Number((s - 0.1).toFixed(2))));
            }}
            className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1 hover:border-[var(--cc-blue)]"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-11 text-center font-semibold text-[var(--cc-text)] tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              setZoomMode('custom');
              setScale((s) => Math.min(1.8, Number((s + 0.1).toFixed(2))));
            }}
            className="rounded border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)] p-1 hover:border-[var(--cc-blue)]"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomMode('fit-width')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
              zoomMode === 'fit-width'
                ? 'cc-grad-blue text-white'
                : 'border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)]'
            }`}
          >
            <MoveHorizontal className="w-3 h-3" /> Fit Width
          </button>
          <button
            type="button"
            onClick={() => setZoomMode('fit-page')}
            className={`hidden sm:inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
              zoomMode === 'fit-page'
                ? 'cc-grad-blue text-white'
                : 'border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)]'
            }`}
          >
            <Maximize2 className="w-3 h-3" /> Fit Page
          </button>
          <button
            type="button"
            onClick={() => setZoomMode('actual')}
            className={`rounded px-2 py-1 text-[11px] font-semibold tabular-nums whitespace-nowrap ${
              zoomMode === 'actual'
                ? 'cc-grad-blue text-white'
                : 'border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text)]'
            }`}
          >
            100%
          </button>
        </div>
      </footer>

      {/* INSERT TABLE MODAL */}
      {showInsertTableModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowInsertTableModal(false)}
        >
          <div
            className="cc-card w-full max-w-sm max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-sm font-bold text-[var(--cc-text)]">Insert Table</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>
                <span className="block font-semibold text-[var(--cc-text-2)] mb-1">Rows</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={insertRows}
                  onChange={(e) => setInsertRows(Number(e.target.value) || 2)}
                  className="cc-input w-full px-3 py-2 text-xs tabular-nums min-h-[40px] sm:min-h-0"
                />
              </label>
              <label>
                <span className="block font-semibold text-[var(--cc-text-2)] mb-1">Columns</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={insertCols}
                  onChange={(e) => setInsertCols(Number(e.target.value) || 2)}
                  className="cc-input w-full px-3 py-2 text-xs tabular-nums min-h-[40px] sm:min-h-0"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--cc-text-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={insertWithHeader}
                onChange={(e) => setInsertWithHeader(e.target.checked)}
              />
              <span>Include COLOUR CAT Navy Header Row</span>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowInsertTableModal(false)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  insertHtmlAtCursor(buildHtmlTableSnippet(insertRows, insertCols, insertWithHeader));
                  setShowInsertTableModal(false);
                  setRibbonTab('table');
                }}
                className="cc-grad-blue rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap min-h-[40px]"
              >
                Insert Table
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INSERT HYPERLINK MODAL */}
      {showLinkModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowLinkModal(false)}
        >
          <div
            className="cc-card w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-sm font-bold text-[var(--cc-text)]">Insert Hyperlink</h2>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="block font-semibold text-[var(--cc-text-2)] mb-1">Display Text</span>
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="e.g. Visit COLOUR CAT Website"
                  className="cc-input w-full px-3 py-2 text-xs min-h-[40px] sm:min-h-0"
                />
              </label>
              <label className="block">
                <span className="block font-semibold text-[var(--cc-text-2)] mb-1">URL (https:// or mailto:)</span>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="cc-input w-full px-3 py-2 text-xs min-h-[40px] sm:min-h-0"
                />
              </label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleanUrl = linkUrl.trim();
                  if (!/^(https?:\/\/|mailto:)/i.test(cleanUrl)) {
                    showToast('error', 'Please enter a valid http://, https://, or mailto: URL.');
                    return;
                  }
                  const label = escapeHtml(linkText.trim() || cleanUrl);
                  insertHtmlAtCursor(
                    `<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer" style="color: #2563EB; text-decoration: underline;">${label}</a>`,
                  );
                  setShowLinkModal(false);
                }}
                className="cc-grad-blue rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap min-h-[40px]"
              >
                Insert Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMAGE CROP MODAL */}
      {cropModalOpen && selectedImage && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setCropModalOpen(false)}
        >
          <div
            className="cc-card w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-sm font-bold text-[var(--cc-text)]">Crop Image</h2>
            <div className="relative bg-[var(--cc-bg)] rounded-lg overflow-hidden flex items-center justify-center max-h-64 border border-[var(--cc-border)]">
              <img
                src={selectedImage.el.src}
                alt="Crop preview"
                className="max-h-60 object-contain opacity-45"
              />
              <div
                className="absolute border-2 border-[var(--cc-amber)] bg-transparent pointer-events-none"
                style={{
                  left: `${cropRect.xPct}%`,
                  top: `${cropRect.yPct}%`,
                  width: `${cropRect.wPct}%`,
                  height: `${cropRect.hPct}%`,
                }}
              />
            </div>
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 text-xs text-[var(--cc-text-2)]">
              <label>
                <span className="tabular-nums">Left Trim ({cropRect.xPct}%)</span>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={cropRect.xPct}
                  onChange={(e) => {
                    const x = Number(e.target.value);
                    setCropRect((r) => ({...r, xPct: x, wPct: Math.min(r.wPct, 100 - x)}));
                  }}
                  className="w-full"
                />
              </label>
              <label>
                <span className="tabular-nums">Top Trim ({cropRect.yPct}%)</span>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={cropRect.yPct}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setCropRect((r) => ({...r, yPct: y, hPct: Math.min(r.hPct, 100 - y)}));
                  }}
                  className="w-full"
                />
              </label>
              <label>
                <span className="tabular-nums">Width ({cropRect.wPct}%)</span>
                <input
                  type="range"
                  min={10}
                  max={100 - cropRect.xPct}
                  value={cropRect.wPct}
                  onChange={(e) => setCropRect((r) => ({...r, wPct: Number(e.target.value)}))}
                  className="w-full"
                />
              </label>
              <label>
                <span className="tabular-nums">Height ({cropRect.hPct}%)</span>
                <input
                  type="range"
                  min={10}
                  max={100 - cropRect.yPct}
                  value={cropRect.hPct}
                  onChange={(e) => setCropRect((r) => ({...r, hPct: Number(e.target.value)}))}
                  className="w-full"
                />
              </label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setCropModalOpen(false)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyCrop}
                className="cc-grad-blue rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap min-h-[40px]"
              >
                Apply Crop
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECOVER ORIGINAL CONFIRMATION */}
      {showRecoverConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowRecoverConfirm(false)}
        >
          <div
            className="cc-card w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              Recover Original Generated Document?
            </h2>
            <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">
              This restores the clean document generated directly from your saved form answers and clears unsaved custom text/layout edits in the current editor view. Previously saved versions in Version History remain safe.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRecoverConfirm(false)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] whitespace-nowrap min-h-[40px]"
              >
                Keep Edits
              </button>
              <button
                type="button"
                onClick={() => {
                  const fresh = onRecoverOriginal();
                  commitSnapshotToHistory(fresh, true);
                  localStorage.removeItem(draftStorageKey);
                  setShowRecoverConfirm(false);
                  showToast('success', 'Recovered original generated document.');
                }}
                className="cc-grad-amber rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap min-h-[40px]"
              >
                Recover Original
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SAVE DRAFT / FINALIZE MODAL */}
      {showSaveModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowSaveModal(null)}
        >
          <div
            className="cc-card w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              {showSaveModal === 'final' ? 'Finalize Edited Document' : 'Save Edited Draft Version'}
            </h2>
            <p className="text-xs text-[var(--cc-text-2)] leading-relaxed">
              Saving creates a new immutable version snapshot without overwriting prior saved versions or modifying your original questionnaire answers.
            </p>
            <label className="block text-xs">
              <span className="block font-semibold text-[var(--cc-text-2)] mb-1">Version Note</span>
              <input
                type="text"
                value={saveVersionNote}
                onChange={(e) => setSaveVersionNote(e.target.value)}
                placeholder="Describe changes made in this document..."
                className="cc-input w-full px-3 py-2 text-xs min-h-[40px] sm:min-h-0"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSaveModal(null)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] whitespace-nowrap min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleSaveConfirm}
                className={`rounded-lg px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap min-h-[40px] ${
                  showSaveModal === 'final' ? 'cc-grad-blue' : 'cc-grad-amber'
                }`}
              >
                {busyAction ? 'Saving...' : showSaveModal === 'final' ? 'Confirm & Finalize' : 'Save New Draft Version'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
