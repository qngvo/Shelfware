import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Code2,
  Columns2,
  Copy,
  CopyPlus,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Save,
  Scan,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  SquareDashedMousePointer,
  TextCursorInput,
  Trash2,
  Type,
  Undo2,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { DecksView } from '@/components/decks/DecksView';
import { ElementInspector, GROUP_ICONS, ORDER_ICONS, type GroupCommand } from './ElementInspector';
import { ExportModal } from './ExportModal';
import { GuideView } from '@/components/guide/GuideView';
import { HtmlSourcePreview } from './HtmlSourcePreview';
import { EditorChatPanel } from './EditorChatPanel';
import { readPicture } from './readPicture';
import type { MenuItem } from './RightClickMenu';
import { SlideFilmstrip } from './SlideFilmstrip';
import { SlideRenderer, type MenuSubject, type SlideView } from './SlideRenderer';
import { SlideStage, type StageView } from './SlideStage';
import { TemplatesView } from '@/components/templates/TemplatesView';
import type { CellsHandle } from './SlideTable';
import { useObjectClipboard } from './useObjectClipboard';
import { isPicture } from '@/lib/converter/clipboard';
import { HTML_TEMPLATES } from '@/lib/converter/templates';
import { ASPECT_PRESETS, computeDeckSummary, round3 } from '@/lib/converter/convertUtils';
import { extractSlidesFromHtml } from '@/lib/converter/domExtractor';
import { deckColors } from '@/lib/converter/deckColors';
import {
  alignElements,
  autoAlignAndDistribute,
  boundsEqual,
  changeElements,
  clampSidebarWidth,
  computeSelectionBounds,
  createHistory,
  createStepNamer,
  distributeElements,
  dropLastStep,
  newStep,
  placeOfChange,
  pushHistory,
  redoHistory,
  SIDEBAR_WIDTH_BOUNDS,
  undoHistory,
  type AlignAction,
  type AlignTarget,
  type DistributeAction,
  type ElementBounds,
  type HistoryState,
} from '@/lib/converter/editorUtils';
import {
  DEFAULT_EXPORT_SETTINGS,
  getTransitionSummaryLabel,
  resolveExportSlideIndices,
  sanitizeExportSettings,
  type ExportScope,
} from '@/lib/converter/exportSettings';
import { generatePptxFromSlides, triggerBlobDownload } from '@/lib/converter/pptxExporter';
import { applyQaPatchesToElements } from '@/lib/converter/qaUtils';
import {
  applySlideEditPlan,
  type EditorChatMessage,
  type SlideEditPlan,
} from '@/lib/converter/editorAiUtils';
import { blockOf } from '@/lib/converter/editTable';
import { plainText } from '@/lib/converter/editText';
import {
  arrangeUnits,
  canGroup,
  canUngroup,
  fitSelection,
  groupEntered,
  selectedUnits,
  selectInList,
  tidySlides,
  wholeGroups,
} from '@/lib/converter/groups';
import { pasteText as pasteIntoText } from '@/lib/converter/paragraphs';
import { isStillThere, pasteNote, type Pasted } from '@/lib/converter/pasteNote';
import { fitOnSlide, tableFromCells, textSizeOf } from '@/lib/converter/newTable';
import type { CellBlock } from '@/lib/converter/readCells';
import { COMMANDS, commandFor, focusOf, keysOf, type Command } from '@/lib/converter/shortcuts';
import {
  addOnTop,
  ASIDE_IN,
  changeOrder,
  copyOf,
  drawOrder,
  emptySpot,
  freePlace,
  groupObjects,
  newPicture,
  newTextBox,
  nextObjects,
  placeAt,
  renewGroups,
  takeOut,
  ungroupObjects,
  type OrderChange,
} from '@/lib/converter/slideObjects';
import { analyzeSlideWithVisionQa } from '@/lib/converter/slideSnapshot';
import { applyTextEdit, editForCommand, lookOfObjects, type TextEdit, type TextState } from '@/lib/converter/textLook';
import { moveTogether, nudgeBy } from '@/lib/converter/transform';
import { PX_PER_IN } from '@/lib/converter/zoom';
import {
  DEFAULT_OPTIONS,
  generateRecordId,
  getActiveRepository,
  type BrandKitRecord,
  type SavedDeckRecord,
  type StoredDraft,
} from '@/lib/converter/storageRepository';
import type {
  AspectRatioKey,
  ConversionOptions,
  DiagramMode,
  ExportSettings,
  ExtractionWarning,
  HtmlTemplate,
  SlideData,
  SlideElement,
  TableElement,
  UnparsedChartFallback,
} from '@/lib/converter/types';

type ActiveRoute = 'converter' | 'decks' | 'templates' | 'guide';
type PreviewMode = 'pptx' | 'compare' | 'html';

const EXPORT_SETTINGS_STORAGE_KEY = 'shelfware_export_settings_v1';
const PANEL_WIDTHS_STORAGE_KEY = 'shelfware_panel_widths_v1';
const DRAFT_SAVE_DELAY_MS = 400;

/** The icons in the right-click menu. */
const COMMAND_ICONS: Partial<Record<Command, LucideIcon>> = {
  cut: Scissors,
  copy: Copy,
  cutCells: Scissors,
  copyCells: Copy,
  paste: ClipboardPaste,
  duplicate: CopyPlus,
  delete: Trash2,
  editText: TextCursorInput,
  ...GROUP_ICONS,
  ...ORDER_ICONS,
  addText: Type,
  addPicture: ImageIcon,
  selectAll: SquareDashedMousePointer,
};

interface PanelWidths {
  left: number;
  right: number;
}

function loadPanelWidths(): PanelWidths {
  try {
    const raw = window.localStorage.getItem(PANEL_WIDTHS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PanelWidths>;
      return {
        left: clampSidebarWidth(
          parsed.left ?? SIDEBAR_WIDTH_BOUNDS.left.default,
          SIDEBAR_WIDTH_BOUNDS.left.min,
          SIDEBAR_WIDTH_BOUNDS.left.max
        ),
        right: clampSidebarWidth(
          parsed.right ?? SIDEBAR_WIDTH_BOUNDS.right.default,
          SIDEBAR_WIDTH_BOUNDS.right.min,
          SIDEBAR_WIDTH_BOUNDS.right.max
        ),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    left: SIDEBAR_WIDTH_BOUNDS.left.default,
    right: SIDEBAR_WIDTH_BOUNDS.right.default,
  };
}

function loadExportSettings(): ExportSettings {
  try {
    const raw = window.localStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY);
    if (raw) return sanitizeExportSettings(JSON.parse(raw));
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_EXPORT_SETTINGS;
}

const FIRST_DRAFT: StoredDraft = {
  html: HTML_TEMPLATES[0].html,
  deckTitle: HTML_TEMPLATES[0].name,
  options: { ...DEFAULT_OPTIONS, aspectRatio: HTML_TEMPLATES[0].aspectRatio },
  activeDeckId: null,
};

/** The file and options a set of slides was converted from. */
interface Conversion {
  html: string;
  options: string;
}

/** Options that do not change the slides, such as speaker notes, are left out on purpose. */
function conversionOf(html: string, options: ConversionOptions): Conversion {
  const { aspectRatio, splitMode, preserveSvgs, convertDivTables, diagramMode, unparsedChartFallback, skipHidden, scaleText } = options;
  return {
    html,
    options: [aspectRatio, splitMode, preserveSvgs, convertDivTables, diagramMode, unparsedChartFallback, skipHidden, scaleText].join('|'),
  };
}

function isSameConversion(a: Conversion | null, b: Conversion): boolean {
  return a !== null && a.html === b.html && a.options === b.options;
}

/** Opens the work saved in this browser, then starts the converter with it. */
export default function ConverterApp() {
  const [draft, setDraft] = useState<StoredDraft | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getActiveRepository()
      .loadDraft()
      .catch(() => null)
      .then((saved) => {
        if (!cancelled) setDraft(saved ?? FIRST_DRAFT);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return draft ? <Converter initial={draft} /> : null;
}

function Converter({ initial }: { initial: StoredDraft }) {
  const [route, setRoute] = useState<ActiveRoute>('converter');
  const [html, setHtml] = useState<string>(initial.html);
  const [deckTitle, setDeckTitle] = useState<string>(initial.deckTitle);
  const [options, setOptions] = useState<ConversionOptions>(initial.options);

  const repository = useMemo(() => getActiveRepository(), []);
  const [slideHistory, setSlideHistory] = useState<HistoryState<SlideData[]>>(() =>
    createHistory(initial.work?.slides ?? [], 50)
  );
  const slides = slideHistory.present;
  const canUndo = slideHistory.past.length > 0;
  const canRedo = slideHistory.future.length > 0;
  const [stepFor] = useState(() => createStepNamer());

  const [warnings, setWarnings] = useState<ExtractionWarning[]>(initial.work?.warnings ?? []);
  const [detectedSlideSize, setDetectedSlideSize] = useState<{ width: number; height: number } | null>(
    initial.work?.detectedSlideSize ?? null
  );
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('pptx');
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);
  const [showWireframe, setShowWireframe] = useState<boolean>(false);
  const [showSlidesPanel, setShowSlidesPanel] = useState<boolean>(true);
  const [showInspector, setShowInspector] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<'layers' | 'editor'>('layers');
  const [editorMessages, setEditorMessages] = useState<EditorChatMessage[]>([]);
  const [panelWidths, setPanelWidths] = useState<PanelWidths>(() => loadPanelWidths());
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const resizeDragRef = useRef<{ side: 'left' | 'right'; startX: number; startWidth: number } | null>(null);
  /** A file that the user holds over the window. */
  const [draggedFile, setDraggedFile] = useState<'picture' | 'other' | null>(null);

  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [exportSettings, setExportSettings] = useState<ExportSettings>(() => loadExportSettings());
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  /** Why a command did nothing, such as Paste with nothing to paste. Goes away on its own. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The last paste of cells. `about`: the object that has them now. */
  const [pasted, setPasted] = useState<(Pasted & { about: string }) | null>(null);

  const [savedDecks, setSavedDecks] = useState<SavedDeckRecord[]>([]);
  const [activeDeckId, setActiveDeckId] = useState<string | null>(initial.activeDeckId);
  /** The same, but known at once: a second save can start before the first one is done. */
  const openDeckIdRef = useRef<string | null>(initial.activeDeckId);
  const setOpenDeck = useCallback((id: string | null) => {
    openDeckIdRef.current = id;
    setActiveDeckId(id);
  }, []);
  const [brandKits, setBrandKits] = useState<BrandKitRecord[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const optionsMenuRef = useRef<HTMLDivElement>(null);
  const slideViewRef = useRef<SlideView>(null);
  const stageRef = useRef<StageView>(null);
  const parseRunIdRef = useRef<number>(0);
  const qaRunIdRef = useRef<number>(0);
  const autoDetectNextRef = useRef<boolean>(false);
  /** The conversion the slides on screen came from. While it still matches, converting again would only wipe edits. */
  const convertedRef = useRef<Conversion | null>(
    initial.work ? conversionOf(initial.html, initial.options) : null
  );

  // Hydrate saved decks and brand kits via repository adapter
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [decks, kits] = await Promise.all([
        repository.listDecks(),
        repository.listBrandKits(),
      ]);
      if (cancelled) return;
      setSavedDecks(decks);
      setBrandKits(kits);
    })();
    return () => {
      cancelled = true;
    };
  }, [repository]);

  // Keep the active draft, with its edits, so a refresh continues where the user stopped
  useEffect(() => {
    let pending = true;
    const save = () => {
      if (!pending) return;
      pending = false;
      // While a new file is being converted, the slides on screen still belong to the old one.
      const isCurrent = isSameConversion(convertedRef.current, conversionOf(html, options));
      const work = isCurrent && slides.length > 0 ? { slides, warnings, detectedSlideSize } : undefined;
      repository.saveDraft({ html, deckTitle, options, activeDeckId, work }).catch(() => {
        // Ignore storage errors: the deck stays open and can still be exported
      });
    };
    const timer = window.setTimeout(save, DRAFT_SAVE_DELAY_MS);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', save);
    };
  }, [repository, html, deckTitle, options, activeDeckId, slides, warnings, detectedSlideSize]);

  // Persist batch export settings separately so branding survives deck changes
  useEffect(() => {
    try {
      window.localStorage.setItem(EXPORT_SETTINGS_STORAGE_KEY, JSON.stringify(exportSettings));
    } catch {
      // Ignore quota errors
    }
  }, [exportSettings]);

  // Persist dragged sidebar widths
  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_WIDTHS_STORAGE_KEY, JSON.stringify(panelWidths));
    } catch {
      // Ignore quota errors
    }
  }, [panelWidths]);

  // Handle pointer dragging of left/right column resize dividers
  useEffect(() => {
    if (!resizingSide) return;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMove = (e: PointerEvent) => {
      const drag = resizeDragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      if (drag.side === 'left') {
        const nextW = clampSidebarWidth(
          drag.startWidth + dx,
          SIDEBAR_WIDTH_BOUNDS.left.min,
          SIDEBAR_WIDTH_BOUNDS.left.max
        );
        setPanelWidths((prev) => (prev.left === nextW ? prev : { ...prev, left: nextW }));
      } else {
        const nextW = clampSidebarWidth(
          drag.startWidth - dx,
          SIDEBAR_WIDTH_BOUNDS.right.min,
          SIDEBAR_WIDTH_BOUNDS.right.max
        );
        setPanelWidths((prev) => (prev.right === nextW ? prev : { ...prev, right: nextW }));
      }
    };

    const handleUp = () => {
      resizeDragRef.current = null;
      setResizingSide(null);
      // The mouse is done with the edge of the panel, so the arrow keys belong to the slide again
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [resizingSide]);

  const startPanelResize = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      resizeDragRef.current = {
        side,
        startX: e.clientX,
        startWidth: side === 'left' ? panelWidths.left : panelWidths.right,
      };
      setResizingSide(side);
    },
    [panelWidths.left, panelWidths.right]
  );

  // Close Options dropdown on outside click or Escape
  useEffect(() => {
    if (!showOptionsMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setShowOptionsMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowOptionsMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showOptionsMenu]);

  // Silent background Vision AI QA/QC pass — applies fixes automatically with zero UI indicators.
  // Cancelled immediately if the user manually edits any slide element so it never overrides user edits.
  const runSilentBackgroundQa = useCallback(
    async (targetSlides: SlideData[], sourceHtml: string, aspectRatio: AspectRatioKey) => {
      const qaRunId = ++qaRunIdRef.current;
      if (targetSlides.length === 0) return;

      const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];

      for (let i = 0; i < targetSlides.length; i++) {
        if (qaRunId !== qaRunIdRef.current) return;
        const slide = targetSlides[i];
        try {
          const result = await analyzeSlideWithVisionQa(slide, sourceHtml, aspectRatio);
          if (qaRunId !== qaRunIdRef.current) return;

          if (result.patches.length > 0) {
            const applied = applyQaPatchesToElements(
              slide.elements,
              result.patches,
              preset.widthIn,
              preset.heightIn
            );
            if (applied.appliedCount > 0) {
              setSlideHistory((prev) => ({
                ...prev,
                present: prev.present.map((s) =>
                  s.id === slide.id ? { ...s, elements: applied.elements } : s
                ),
              }));
            }
          }
        } catch {
          // Run silently: ignore transient background QA errors without cluttering UI
          return;
        }
      }
    },
    []
  );

  const runExtraction = useCallback(
    async (sourceHtml: string, opts: ConversionOptions, autoDetectAspectRatio = false) => {
      const runId = ++parseRunIdRef.current;
      qaRunIdRef.current += 1;
      setParseError(null);

      if (!sourceHtml.trim()) {
        convertedRef.current = conversionOf(sourceHtml, opts);
        setSlideHistory(createHistory([], 50));
        setWarnings([]);
        setDetectedSlideSize(null);
        setSelectedElementIds([]);
        setActiveSlideIndex(0);
        setIsParsing(false);
        return;
      }

      setIsParsing(true);
      try {
        const result = await extractSlidesFromHtml(sourceHtml, opts, {
          autoDetectAspectRatio,
        });
        if (runId !== parseRunIdRef.current) return;
        // Same file, other option: the new slides replace the edited ones, so Undo must be able to bring them back
        const isSameFile = convertedRef.current?.html === sourceHtml;
        convertedRef.current = conversionOf(sourceHtml, { ...opts, aspectRatio: result.resolvedAspectRatio });
        setSlideHistory((prev) =>
          isSameFile && prev.present.length > 0
            ? pushHistory(prev, result.slides)
            : createHistory(result.slides, 50)
        );
        setWarnings(result.warnings);
        setDetectedSlideSize(result.detectedSlideSize || null);
        if (autoDetectAspectRatio && result.resolvedAspectRatio !== opts.aspectRatio) {
          setOptions((prev) => ({
            ...prev,
            aspectRatio: result.resolvedAspectRatio,
          }));
        }
        setActiveSlideIndex((prev) =>
          result.slides.length === 0 ? 0 : Math.min(prev, result.slides.length - 1)
        );
        setSelectedElementIds([]);

        if (opts.autoQaQc && result.slides.length > 0) {
          void runSilentBackgroundQa(result.slides, sourceHtml, result.resolvedAspectRatio);
        }
      } catch (err) {
        if (runId !== parseRunIdRef.current) return;
        setParseError(
          err instanceof Error ? err.message : 'Unable to parse HTML content.'
        );
      } finally {
        if (runId === parseRunIdRef.current) {
          setIsParsing(false);
        }
      }
    },
    [runSilentBackgroundQa]
  );

  // Extract whenever HTML or conversion options change
  useEffect(() => {
    if (isSameConversion(convertedRef.current, conversionOf(html, options))) return;
    const shouldAutoDetect = autoDetectNextRef.current;
    autoDetectNextRef.current = false;
    const timer = window.setTimeout(() => {
      void runExtraction(html, options, shouldAutoDetect);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [html, options, runExtraction]);

  // Auto-dismiss export confirmation banner after 4.5s
  useEffect(() => {
    if (!exportNotice) return;
    const t = window.setTimeout(() => setExportNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [exportNotice]);
  useEffect(() => {
    if (!refusal) return;
    const t = window.setTimeout(() => setRefusal(null), 7000);
    return () => window.clearTimeout(t);
  }, [refusal]);
  useEffect(() => {
    if (!pasted || pasteNote(pasted)?.isRisk) return;
    const t = window.setTimeout(() => setPasted(null), 7000);
    return () => window.clearTimeout(t);
  }, [pasted]);

  const activeSlide = slides[activeSlideIndex] || null;
  const summary = useMemo(() => computeDeckSummary(slides), [slides]);
  const colors = useMemo(() => deckColors(slides), [slides]);

  const commitSlidesChange = useCallback((updater: (prev: SlideData[]) => SlideData[], undoGroup?: string) => {
    qaRunIdRef.current += 1; // Cancel any silent background QA once the user edits
    setSlideHistory((prev) => pushHistory(prev, tidySlides(updater(prev.present)), undoGroup));
  }, []);

  /** Zoomed in, an object can be out of view. Together with a change, this scrolls the slide to what is then selected. */
  const [showCount, setShowCount] = useState(0);
  const showSelection = useCallback(() => setShowCount((count) => count + 1), []);
  useLayoutEffect(() => {
    if (showCount > 0) slideViewRef.current?.showSelection();
  }, [showCount]);

  /** Undo or Redo. Shows what it changed: the user must never lose or get something on a slide they do not see. */
  const goThroughHistory = useCallback(
    (go: typeof undoHistory) => {
      const next = go(slideHistory);
      if (next === slideHistory) return;
      qaRunIdRef.current += 1;
      setSlideHistory(next);
      const { slideIndex, elementIds } = placeOfChange(slideHistory.present, next.present, activeSlideIndex);
      setActiveSlideIndex(slideIndex);
      setSelectedElementIds(fitSelection(next.present[slideIndex]?.elements ?? [], elementIds));
      showSelection();
    },
    [slideHistory, activeSlideIndex, showSelection]
  );
  const handleUndo = useCallback(() => goThroughHistory(undoHistory), [goThroughHistory]);
  const handleRedo = useCallback(() => goThroughHistory(redoHistory), [goThroughHistory]);

  const handleUpdateElement = useCallback(
    (elementId: string, updater: (el: SlideElement) => SlideElement, undoGroup?: string) => {
      commitSlidesChange(
        (prev) => changeElements(prev, activeSlideIndex, (el) => (el.id === elementId ? updater(el) : el)),
        undoGroup
      );
    },
    [activeSlideIndex, commitSlidesChange]
  );

  const handleApplyEditPlan = useCallback(
    (plan: SlideEditPlan): string[] => {
      if (!activeSlide) return [];
      const preset = ASPECT_PRESETS[options.aspectRatio] || ASPECT_PRESETS['16:9'];
      const result = applySlideEditPlan(activeSlide, plan, preset.widthIn, preset.heightIn);
      if (result.appliedCount === 0 && !result.changedBackground) return [];
      commitSlidesChange((prev) =>
        prev.map((slide, idx) => (idx === activeSlideIndex ? result.slide : slide))
      );
      if (result.deletedIds.length > 0) {
        const deletedSet = new Set(result.deletedIds);
        setSelectedElementIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      }
      return result.summaryLabels;
    },
    [activeSlide, activeSlideIndex, options.aspectRatio, commitSlidesChange]
  );

  /** A click in the layers list. */
  const handleSelectElement = useCallback(
    (id: string | null, opts?: { additive?: boolean }) => {
      setSelectedElementIds((prev) =>
        id === null || !activeSlide ? [] : selectInList(activeSlide.elements, prev, id, Boolean(opts?.additive))
      );
      showSelection();
    },
    [activeSlide, showSelection]
  );

  /** A box around several objects leaves a closed panel closed. */
  const opensPanel = (ids: string[], isPress: boolean) => ids.length === 1 || (isPress && ids.length > 0);
  // Opening the panel moves the slide. Wait, so that the second click of a double-click still hits the text.
  const inspectorTimerRef = useRef<number | undefined>(undefined);
  const openInspectorSoon = () => {
    window.clearTimeout(inspectorTimerRef.current);
    if (showInspector) return;
    inspectorTimerRef.current = window.setTimeout(() => {
      setShowInspector(true);
      // The panel takes room from the slide, maybe just where the object is
      showSelection();
    }, 500);
  };

  const handleApplyBatchBounds = useCallback(
    (updates: Map<string, ElementBounds>, undoGroup?: string) => {
      commitSlidesChange(
        (prev) =>
          changeElements(prev, activeSlideIndex, (el) => {
            const next = updates.get(el.id);
            return next && !boundsEqual(el, next) ? { ...el, x: next.x, y: next.y, w: next.w, h: next.h } : el;
          }),
        undoGroup
      );
    },
    [activeSlideIndex, commitSlidesChange]
  );

  const handleDeleteElement = useCallback(
    (elementId: string) => {
      commitSlidesChange((prev) =>
        prev.map((slide, idx) =>
          idx === activeSlideIndex
            ? {
                ...slide,
                elements: slide.elements.filter((el) => el.id !== elementId),
              }
            : slide
        )
      );
      setSelectedElementIds((prev) => prev.filter((id) => id !== elementId));
    },
    [activeSlideIndex, commitSlidesChange]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedElementIds.length === 0) return;
    const removeSet = new Set(selectedElementIds);
    commitSlidesChange((prev) =>
      prev.map((slide, idx) =>
        idx === activeSlideIndex
          ? {
              ...slide,
              elements: slide.elements.filter((el) => !removeSet.has(el.id)),
            }
          : slide
      )
    );
    setSelectedElementIds([]);
  }, [activeSlideIndex, selectedElementIds, commitSlidesChange]);

  const handleMoveSlide = useCallback(
    (index: number, direction: -1 | 1) => {
      commitSlidesChange((prev) => {
        const target = index + direction;
        if (target < 0 || target >= prev.length) return prev;
        const next = [...prev];
        const [moved] = next.splice(index, 1);
        next.splice(target, 0, moved);
        return next.map((s, i) => ({ ...s, index: i }));
      });
      setActiveSlideIndex((prev) => {
        if (prev === index) return index + direction;
        if (prev === index + direction) return index;
        return prev;
      });
    },
    [commitSlidesChange]
  );

  const handleDuplicateSlide = useCallback(
    (index: number) => {
      commitSlidesChange((prev) => {
        const source = prev[index];
        if (!source) return prev;
        const copy: SlideData = {
          ...source,
          id: `${source.id}-copy-${Date.now()}`,
          title: `${source.title} (Copy)`,
          elements: renewGroups(source.elements).map((el) => ({
            ...el,
            id: `${el.id}-c${Math.random().toString(36).slice(2, 6)}`,
          })),
        };
        const next = [...prev];
        next.splice(index + 1, 0, copy);
        return next.map((s, i) => ({ ...s, index: i }));
      });
      setActiveSlideIndex(index + 1);
    },
    [commitSlidesChange]
  );

  const handleToggleExclude = useCallback(
    (index: number) => {
      commitSlidesChange((prev) =>
        prev.map((s, i) => (i === index ? { ...s, excluded: !s.excluded } : s))
      );
    },
    [commitSlidesChange]
  );

  const activePreset = ASPECT_PRESETS[options.aspectRatio] || ASPECT_PRESETS['16:9'];
  const fullSize = useMemo(() => {
    const w = Math.round(activePreset.widthIn * PX_PER_IN);
    return { w, h: (w * activePreset.viewportH) / activePreset.viewportW };
  }, [activePreset]);

  /** Aligns what is selected. A group counts as one object. */
  const arrangeSelected = (rule: Parameters<typeof arrangeUnits>[1]) => {
    handleApplyBatchBounds(arrangeUnits(selectedUnits(activeSlide?.elements ?? [], selectedElementIds), rule));
  };
  const handleAlignSelected = (action: AlignAction, target: AlignTarget) =>
    arrangeSelected((frames) => alignElements(frames, action, activePreset.widthIn, activePreset.heightIn, target));
  const handleDistributeSelected = (axis: DistributeAction) =>
    arrangeSelected((frames) => distributeElements(frames, axis, activePreset.widthIn, activePreset.heightIn));
  const handleAutoAlignAndDistribute = () =>
    arrangeSelected((frames) => autoAlignAndDistribute(frames, activePreset.widthIn, activePreset.heightIn).updates);

  // ---------------------------------------------------------------- new objects, copies and order

  const slideSize = { w: activePreset.widthIn, h: activePreset.heightIn };
  const middleOfSlide = { x: slideSize.w / 2, y: slideSize.h / 2 };
  const selectedObjects = activeSlide?.elements.filter((el) => selectedElementIds.includes(el.id)) ?? [];
  const isSlideVisible = Boolean(activeSlide) && previewMode !== 'html';
  /** The user looks at the slide and nothing lies over it. */
  const canEditSlide = route === 'converter' && !showExportModal && !showOptionsMenu && isSlideVisible;
  /** In all three views. There, zoom is for the slide and not for the full page. */
  const isSlideShown = route === 'converter' && !showExportModal && Boolean(activeSlide);

  /** The slide on the screen now. A picture can take a moment to read, and the user can be on another slide by then. */
  const shownSlideId = useRef(activeSlide?.id);
  useLayoutEffect(() => {
    shownSlideId.current = activeSlide?.id;
  });

  const selectAll = () => {
    const elements = activeSlide?.elements ?? [];
    setSelectedElementIds(wholeGroups(elements, elements.filter((el) => !el.hidden).map((el) => el.id)));
  };

  const changeActiveObjects = (change: (elements: SlideElement[]) => SlideElement[], step?: string) => {
    const slideId = activeSlide?.id;
    commitSlidesChange((prev) => {
      const slide = prev.find((each) => each.id === slideId);
      const elements = slide && change(slide.elements);
      if (!slide || !elements || elements === slide.elements) return prev;
      return prev.map((each) => (each === slide ? { ...slide, elements } : each));
    }, step);
    return () => shownSlideId.current === slideId;
  };

  /** Puts new objects on top and selects them. */
  const addObjects = (objects: SlideElement[], step?: string) => {
    const isStillShown = changeActiveObjects(
      (elements) => addOnTop(elements, freePlace(objects, elements.filter((el) => !el.hidden), slideSize)),
      step
    );
    if (!isStillShown()) return;
    setSelectedElementIds(objects.map((el) => el.id));
    showSelection();
  };

  /** The last copies, and where their originals were: Ctrl+D again keeps the same distance, as in PowerPoint. */
  const lastCopies = useRef<{ ids: string[]; from: ElementBounds } | null>(null);
  const copySelected = (places: Map<string, ElementBounds>, step?: string) => {
    const originals = drawOrder(selectedObjects.filter((el) => places.has(el.id)));
    const from = computeSelectionBounds(originals);
    // Exactly on top of its original, nobody would see that there are two
    if (!from || originals.every((el) => boundsEqual(el, places.get(el.id)!))) return;
    const copies = copyOf(placeAt(originals, places), activeSlide?.elements);
    lastCopies.current = { ids: copies.map((el) => el.id), from };
    changeActiveObjects((elements) => addOnTop(elements, copies), step);
    setSelectedElementIds(copies.map((el) => el.id));
  };
  const duplicateSelected = () => {
    const now = computeSelectionBounds(selectedObjects);
    const last = lastCopies.current;
    const isAgain = last?.ids.length === selectedObjects.length && selectedObjects.every((el) => last.ids.includes(el.id));
    const by = now && last && isAgain ? { x: now.x - last.from.x, y: now.y - last.from.y } : { x: ASIDE_IN, y: ASIDE_IN };
    copySelected(moveTogether(selectedObjects, by.x, by.y, slideSize));
    showSelection();
  };

  /** Without a place, a new text box goes to an empty spot. The user can type in it at once. */
  const addTextBox = (place?: { x: number; y: number } | null) => {
    const step = newStep();
    const box = newTextBox(slides, activeSlideIndex, place ?? emptySpot(activeSlide?.elements ?? [], slideSize), slideSize);
    flushSync(() => addObjects([box], step));
    slideViewRef.current?.startTyping(box.id, step);
  };
  /** As in PowerPoint, a new text box that stays empty goes away. */
  const forgetEmptyTextBox = (id: string, step: string, isNew: boolean) => {
    setSlideHistory((prev) => {
      const find = (deck: SlideData[] | undefined) => deck?.flatMap((slide) => slide.elements).find((el) => el.id === id);
      const box = find(prev.present);
      const isEmpty = box?.kind === 'text' && !plainText(box.runs).trim();
      if (!isEmpty || !isNew) return prev;
      if (prev.group === step && !find(prev.past.at(-1))) return dropLastStep(prev);
      // Something was typed in it and taken away again. Undo can bring that back
      const without = prev.present.map((slide) => ({ ...slide, elements: slide.elements.filter((el) => el.id !== id) }));
      return pushHistory(prev, without, newStep());
    });
  };

  const pasteText = (text: string, color?: string) => {
    const step = newStep();
    const plain = newTextBox(slides, activeSlideIndex, middleOfSlide, slideSize);
    const start = { ...plain, color: color ?? plain.color };
    const box: SlideElement = { ...pasteIntoText(start, { from: 0, to: 0 }, text).el, x: 1, y: 1, w: 0.3, label: text.replace(/\s+/g, ' ').slice(0, 34) };
    // Only the browser knows how much room the words need, so the box is drawn first and then fitted
    flushSync(() => addObjects([box], step));
    const fitted = { ...box, ...slideViewRef.current?.measureText(box.id, slideSize.w * 0.6) };
    const placed = { ...fitted, x: round3((slideSize.w - fitted.w) / 2), y: round3(Math.max(0, (slideSize.h - fitted.h) / 2)) };
    changeActiveObjects((elements) => {
      const others = elements.filter((el) => el.id !== box.id);
      return addOnTop(others, freePlace([placed], others.filter((el) => !el.hidden), slideSize));
    }, step);
    return box.id;
  };

  const refusePaste = (message: string) => {
    setPasted(null);
    setRefusal(message);
  };
  /** The note comes before older messages: the user must see it now. */
  const notePaste = (paste: Pasted, about: string) => {
    setRefusal(null);
    setParseError(null);
    setExportError(null);
    setPasted({ ...paste, about });
  };
  const pasteInto = (cells: CellsHandle, block: CellBlock, kind?: 'own') => {
    const done = cells.put(block);
    if ('refused' in done) refusePaste(done.refused);
    else notePaste({ block, kind, ...done }, selectedElementIds[0]);
  };
  const pasteOwnCells = (table: TableElement, into: CellsHandle | null) => {
    if (into) return pasteInto(into, blockOf(table), 'own');
    setPasted(null);
    addObjects(copyOf([{ ...table, x: table.x + ASIDE_IN, y: table.y + ASIDE_IN }]));
  };
  const pasteCells = (block: CellBlock, into: CellsHandle | null) => {
    if (into) return pasteInto(into, block);
    // One number alone is no table
    if (block.cells.length === 1) {
      const [{ runs }] = block.cells;
      return notePaste({ block, kind: 'words' }, pasteText(plainText(runs), runs[0].color));
    }
    const step = newStep();
    const start = tableFromCells(block, slides, activeSlideIndex, slideSize);
    const { id } = start;
    const put = (table: SlideElement, others: SlideElement[]) => addOnTop(others.filter((el) => el.id !== id), [table]);
    // Only the browser knows how much room the text needs, so the table is drawn first and then fitted, all in one step
    const fitted = fitOnSlide(start, slideSize, (table) => {
      flushSync(() => changeActiveObjects((elements) => put(table, elements), step));
      return slideViewRef.current?.measureTable(id) ?? { wordsIn: table.colWidthsIn, textIn: table.colWidthsIn, rowsIn: table.rowHeightsIn };
    });
    changeActiveObjects((elements) => {
      const others = elements.filter((el) => el.id !== id && !el.hidden);
      return put(freePlace([fitted], others, slideSize)[0], elements);
    }, step);
    setSelectedElementIds([id]);
    showSelection();
    const sizePt = textSizeOf(fitted);
    notePaste({ block, change: { textPt: sizePt < textSizeOf(start) ? sizePt : undefined } }, id);
  };

  const addPictures = async (files: File[], middle?: { x: number; y: number } | null) => {
    const read = await Promise.all(files.map((file) => readPicture(file).catch(() => null)));
    const broken = files.filter((_, i) => !read[i]).map((file) => file.name);
    if (broken.length > 0) setRefusal(`${broken.join(', ')} cannot be read as a picture. Use a PNG or JPG file.`);
    const pictures = read.filter((file) => file !== null).map((file) => newPicture(file, middle ?? middleOfSlide, slideSize));
    // Several at once lie a little aside of each other, so that each one can be seen
    const spread = pictures.flatMap((picture, i) => placeAt([picture], moveTogether([picture], i * ASIDE_IN, i * ASIDE_IN, slideSize)));
    if (spread.length > 0) addObjects(spread);
  };

  const clipboard = useObjectClipboard({
    isOn: canEditSlide,
    objects: takeOut(activeSlide?.elements ?? [], selectedElementIds),
    onCut: handleDeleteSelected,
    onPaste: (objects) => addObjects(copyOf(objects)),
    onPasteText: pasteText,
    getCells: () => slideViewRef.current?.cells() ?? null,
    onPasteCells: pasteCells,
    onPasteOwnCells: pasteOwnCells,
    onTypeCell: (block) => notePaste({ block, kind: 'words' }, selectedElementIds[0]),
    // The browser calls every screenshot "image.png"
    onPastePictures: (files) => void addPictures(files.map((file) => (file.name === 'image.png' ? new File([file], '', { type: file.type }) : file))),
    onRefuse: refusePaste,
  });

  const changeSelectedOrder = (change: OrderChange) => {
    changeActiveObjects((elements) => changeOrder(elements, selectedElementIds, change));
  };

  /** The look of the words that are selected while the user types. */
  const [wordsLook, setWordsLook] = useState<TextState | null>(null);
  const changeText = (edit: TextEdit, step?: string) => {
    if (slideViewRef.current?.changeText(edit, step, selectedElementIds)) return;
    // Next to the original the slide has no text tools, a hidden object is not drawn, and another slide can be shown by now
    const own = step ?? newStep();
    for (const { id } of selectedObjects) handleUpdateElement(id, (el) => applyTextEdit(el, edit), own);
  };

  const changeGroups = (command: GroupCommand) => {
    if (!activeSlide) return;
    if (command === 'ungroup') {
      changeActiveObjects((elements) => ungroupObjects(elements, selectedElementIds));
      // One object of a group is enough to open it. Then all of them are selected
      setSelectedElementIds(wholeGroups(activeSlide.elements, selectedElementIds));
    } else if (canGroup(activeSlide.elements, selectedElementIds)) {
      if (selectedObjects.some((el) => el.kind === 'table')) {
        setRefusal('Nothing was grouped. A table cannot be in a group, in PowerPoint either. Select the objects without the table.');
      } else changeActiveObjects((elements) => groupObjects(elements, selectedElementIds));
    }
  };

  const goToSlide = (index: number) => {
    if (!slides[index]) return;
    setActiveSlideIndex(index);
    setSelectedElementIds([]);
  };

  const pictureInputRef = useRef<HTMLInputElement>(null);
  /** Where the picture goes that the user is choosing now. */
  const picturePlaceRef = useRef<{ x: number; y: number } | null>(null);

  /**
   * Does one command, for the keyboard, the menu and the buttons. Gives back false if there was nothing to do it
   * with: then the key stays with the browser. `place`: where the user right-clicked.
   */
  const run = (command: Command, { key = '', place }: { key?: string; place?: { x: number; y: number } | null } = {}): boolean => {
    const selectedText = selectedObjects.length === 1 && selectedObjects[0].kind === 'text' ? selectedObjects[0] : null;
    switch (command) {
      case 'undo':
        handleUndo();
        return true;
      case 'redo':
        handleRedo();
        return true;
      case 'nextSlide':
      case 'previousSlide':
        goToSlide(activeSlideIndex + (command === 'nextSlide' ? 1 : -1));
        return Boolean(activeSlide);
      case 'zoomIn':
      case 'zoomOut':
      case 'zoomFit':
        stageRef.current?.zoom(command, slideViewRef.current?.selectionOnScreen() ?? null);
        return true;
      case 'pan':
        stageRef.current?.takeHand();
        return Boolean(activeSlide);
    }
    // Behind the original HTML the slide cannot be seen, so nothing may change it there
    if (!activeSlide || !isSlideVisible) return false;
    switch (command) {
      case 'selectAll':
        selectAll();
        return true;
      // Also with nothing selected: the browser would open its own search with this key
      case 'group':
      case 'ungroup':
        changeGroups(command);
        return true;
      case 'paste':
        clipboard.paste();
        return true;
      case 'addText':
        addTextBox(place);
        return true;
      case 'addPicture':
        picturePlaceRef.current = place ?? null;
        pictureInputRef.current?.click();
        return true;
    }
    if (selectedObjects.length === 0) return false;
    // A held key, or some quick presses, are one step for Undo
    const held = (kind: string) => stepFor(`${kind} ${selectedElementIds.join(' ')}`, performance.now());
    const textLook = lookOfObjects(selectedObjects);
    const edit = textLook && editForCommand(command, textLook);
    if (edit) {
      changeText(edit, 'sizeStep' in edit ? held('size') : undefined);
      return true;
    }
    switch (command) {
      case 'copy':
        clipboard.copy();
        return true;
      case 'cut':
        clipboard.cut();
        return true;
      case 'copyCells':
        clipboard.copyCells();
        return true;
      case 'cutCells':
        clipboard.cutCells();
        return true;
      case 'duplicate':
        duplicateSelected();
        return true;
      case 'delete':
        handleDeleteSelected();
        return true;
      case 'toFront':
      case 'forward':
      case 'backward':
      case 'toBack':
        changeSelectedOrder(command);
        return true;
      case 'move':
      case 'moveFine': {
        const { dx, dy } = nudgeBy(key, command === 'moveFine', slideViewRef.current?.zoomNow());
        handleApplyBatchBounds(moveTogether(selectedObjects, dx, dy, slideSize), held('move'));
        showSelection();
        return true;
      }
      case 'resize':
      case 'resizeFine':
        slideViewRef.current?.resizeWithKey(key, command === 'resizeFine', held('resize'));
        showSelection();
        return true;
      case 'nextObject':
      case 'previousObject': {
        const next = nextObjects(activeSlide.elements, selectedElementIds, command === 'nextObject' ? 1 : -1);
        const shown = activeSlide.elements.find((el) => next?.includes(el.id) && !el.hidden);
        if (!next || !shown) return false;
        setSelectedElementIds(next);
        slideViewRef.current?.focusObject(shown.id);
        showSelection();
        return true;
      }
      case 'editText':
        // Text is typed only where the slide has its tools, not next to the original
        if (!selectedText || previewMode !== 'pptx') return false;
        slideViewRef.current?.startTyping(selectedText.id);
        return true;
      case 'clear':
        // Out of the group first, then out of everything
        setSelectedElementIds(groupEntered(activeSlide.elements, selectedElementIds) ? wholeGroups(activeSlide.elements, selectedElementIds) : []);
        return true;
    }
    return false;
  };

  const menuFor = (subject: MenuSubject, place: { x: number; y: number } | null): MenuItem[][] => {
    const isTable = subject === 'cells';
    /** With cells selected, some keys are about the cells. So the menu says "table" and shows no keys. */
    const item = (command: Command, ofTable = false): MenuItem => ({
      label: `${COMMANDS[command].label}${isTable && ofTable ? ' table' : ''}`,
      Icon: COMMAND_ICONS[command] ?? Type,
      keys: isTable && ofTable ? undefined : keysOf(command),
      run: () => void run(command, { place }),
    });
    if (subject === 'slide') {
      return [[item('paste')], [...(previewMode === 'pptx' ? [item('addText')] : []), item('addPicture')], [item('selectAll')]];
    }
    const isText = selectedObjects.length === 1 && selectedObjects[0].kind === 'text';
    const elements = activeSlide?.elements ?? [];
    const groupItems = [
      ...(canGroup(elements, selectedElementIds) ? [item('group')] : []),
      ...(canUngroup(elements, selectedElementIds) ? [item('ungroup')] : []),
    ];
    return [
      [...(isTable ? [item('cutCells'), item('copyCells')] : []), item('cut', true), item('copy', true), item('paste')],
      [item('duplicate', true), item('delete', true)],
      ...(isText && previewMode === 'pptx' ? [[item('editText')]] : []),
      ...(groupItems.length > 0 ? [groupItems] : []),
      [item('toFront'), item('forward'), item('backward'), item('toBack')],
    ];
  };

  // The keys. The list of them is in shortcuts.ts. Every drawing can change what they work on
  useEffect(() => {
    if (route !== 'converter' || showExportModal || showOptionsMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // The part with the focus already used this key, such as the edge of a panel
      if (e.defaultPrevented) return;
      const focus = focusOf(e.target instanceof Element ? e.target : null);
      const command = commandFor(e, focus);
      if (!command || !run(command, { key: e.key })) return;
      // Space also presses the button that has the focus. That stays with the browser
      if (command !== 'pan' || focus !== 'control') e.preventDefault();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Zoom, before everything else hears it: text that is being typed keeps its keys to itself
  useEffect(() => {
    if (!isSlideShown) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const command = commandFor(e, focusOf(target));
      if (command !== 'zoomIn' && command !== 'zoomOut' && command !== 'zoomFit') return;
      e.preventDefault();
      // The menu belongs to a place on the slide
      if (!target?.closest('[data-right-click-menu]')) run(command);
    };
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      stageRef.current?.zoomWithWheel(e);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    // Only a listener that says so may stop the browser
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('wheel', handleWheel);
    };
  });

  const handleFileRead = useCallback((file: File | undefined) => {
    if (!file) return;
    if (
      !/\.html?$/i.test(file.name) &&
      file.type &&
      !file.type.includes('html') &&
      !file.type.includes('text')
    ) {
      setParseError('Please upload an .html or .htm file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      autoDetectNextRef.current = true;
      convertedRef.current = null;
      setHtml(content);
      setOptions((prev) => ({ ...prev }));
      setOpenDeck(null);
      setDeckTitle(file.name.replace(/\.html?$/i, '').replace(/[-_]+/g, ' '));
      setRoute('converter');
      setActiveSlideIndex(0);
      setSelectedElementIds([]);
      setExportError(null);
      // The place where the user worked means nothing in another file
      stageRef.current?.zoom('zoomFit', null);
    };
    reader.onerror = () => setParseError('Could not read the selected file.');
    reader.readAsText(file);
  }, [setOpenDeck]);

  const handleUseTemplate = useCallback((tpl: HtmlTemplate) => {
    autoDetectNextRef.current = false;
    convertedRef.current = null;
    setHtml(tpl.html);
    setOpenDeck(null);
    setDeckTitle(tpl.name);
    setOptions((prev) => ({
      ...prev,
      aspectRatio: tpl.aspectRatio,
      splitMode: 'auto',
    }));
    setActiveSlideIndex(0);
    setSelectedElementIds([]);
    setRoute('converter');
    setExportError(null);
  }, [setOpenDeck]);

  const handleSaveCurrentDeck = useCallback(async () => {
    if (!html.trim()) return;
    try {
      const now = Date.now();
      // The deck has its id before the first save starts, so saving again is the same deck and not a copy
      const id = openDeckIdRef.current ?? generateRecordId('deck');
      openDeckIdRef.current = id;
      const existing = savedDecks.find((d) => d.id === id);
      // While a new file is being read, the slides on screen are still those of the old file. A changed option
      // is different: until the new slides are there, the edits on screen are the work of the user
      const isFromThisFile = convertedRef.current?.html === html;
      const record: SavedDeckRecord = {
        id,
        title: deckTitle.trim() || 'Untitled presentation',
        html,
        aspectRatio: options.aspectRatio,
        slideCount: slides.length,
        options,
        work: isFromThisFile ? { slides, warnings, detectedSlideSize } : undefined,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const saved = await repository.saveDeck(record);
      // Another file can be open by now
      if (openDeckIdRef.current === id) setActiveDeckId(id);
      setSavedDecks(await repository.listDecks());
      setExportNotice(`Saved "${saved.title}" locally.`);
    } catch {
      setExportError('Could not save deck — browser storage may be full.');
    }
  }, [savedDecks, deckTitle, html, options, slides, warnings, detectedSlideSize, repository]);

  // Ctrl+S works on every page of the app, also while the user types
  const saveRef = useRef(handleSaveCurrentDeck);
  useLayoutEffect(() => {
    saveRef.current = handleSaveCurrentDeck;
  }, [handleSaveCurrentDeck]);
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (commandFor(e, focusOf(e.target instanceof Element ? e.target : null)) !== 'save') return;
      e.preventDefault();
      if (e.repeat) return;
      // A number that is still being typed counts too. It must be in the slides before they are saved
      const field = document.activeElement;
      if (field instanceof HTMLElement && field.dataset.typing) flushSync(() => field.blur());
      void saveRef.current();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const handleOpenSavedDeck = useCallback((deck: SavedDeckRecord) => {
    autoDetectNextRef.current = false;
    parseRunIdRef.current += 1; // Stop a conversion that is still running for the deck being left
    qaRunIdRef.current += 1;
    setIsParsing(false);
    convertedRef.current = deck.work ? conversionOf(deck.html, deck.options) : null;
    setSlideHistory(createHistory(deck.work?.slides ?? [], 50));
    setWarnings(deck.work?.warnings ?? []);
    setDetectedSlideSize(deck.work?.detectedSlideSize ?? null);
    setOpenDeck(deck.id);
    setDeckTitle(deck.title);
    setHtml(deck.html);
    setOptions(deck.options);
    setActiveSlideIndex(0);
    setSelectedElementIds([]);
    setRoute('converter');
    setExportError(null);
  }, [setOpenDeck]);

  const handleDuplicateSavedDeck = useCallback(
    async (deck: SavedDeckRecord) => {
      const now = Date.now();
      await repository.saveDeck({
        ...deck,
        id: generateRecordId('deck'),
        title: `${deck.title} (Copy)`,
        createdAt: now,
        updatedAt: now,
      });
      setSavedDecks(await repository.listDecks());
    },
    [repository]
  );

  const handleDeleteSavedDeck = useCallback(
    async (id: string) => {
      const title = savedDecks.find((d) => d.id === id)?.title ?? 'this deck';
      if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
      await repository.deleteDeck(id);
      if (openDeckIdRef.current === id) setOpenDeck(null);
      setSavedDecks(await repository.listDecks());
    },
    [repository, savedDecks, setOpenDeck]
  );

  const handleSaveBrandKit = useCallback(
    async (name: string, nextSettings: ExportSettings): Promise<string> => {
      const now = Date.now();
      const record: BrandKitRecord = {
        id: generateRecordId('kit'),
        name,
        settings: nextSettings,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await repository.saveBrandKit(record);
      setBrandKits(await repository.listBrandKits());
      setExportNotice(`Saved brand kit "${name}".`);
      return saved.id;
    },
    [repository]
  );

  const handleDeleteBrandKit = useCallback(
    async (id: string) => {
      await repository.deleteBrandKit(id);
      setBrandKits(await repository.listBrandKits());
    },
    [repository]
  );

  const handleExport = useCallback(
    async (scope: ExportScope, rangeInput: string) => {
      setExportError(null);
      setExportNotice(null);
      if (slides.length === 0) {
        setExportError('Upload an HTML file first before exporting.');
        return;
      }
      const resolved = resolveExportSlideIndices(slides, scope, activeSlideIndex, rangeInput);
      if (resolved.error || resolved.indices.length === 0) {
        setExportError(resolved.error || 'No slides selected for export.');
        return;
      }
      // Explicitly picked slides via Current or Range should always export even if marked excluded
      const exportSlides = resolved.indices.map((idx) => ({
        ...slides[idx],
        excluded: false,
      }));
      setIsExporting(true);
      try {
        const result = await generatePptxFromSlides(
          exportSlides,
          deckTitle,
          options.aspectRatio,
          options.includeNotes,
          exportSettings
        );
        triggerBlobDownload(result.blob, result.filename);
        const extras: string[] = [];
        if (result.appliedTransition) {
          extras.push(getTransitionSummaryLabel(exportSettings.transition));
        }
        if (result.appliedFooter) {
          extras.push('master footer applied');
        }
        setExportNotice(
          `Exported ${result.filename} (${result.slideCount} ${result.slideCount === 1 ? 'slide' : 'slides'}, ${result.elementCount} editable objects${extras.length > 0 ? ` · ${extras.join(' · ')}` : ''})`
        );
        setShowExportModal(false);
      } catch (err) {
        setExportError(err instanceof Error ? err.message : 'Failed to generate PPTX file.');
      } finally {
        setIsExporting(false);
      }
    },
    [slides, activeSlideIndex, deckTitle, options.aspectRatio, options.includeNotes, exportSettings]
  );

  /** The line above the slide. */
  const slideHead = previewMode === 'html' ? (
    <div className="flex items-center justify-between text-xs text-slate-600">
      <span>Slide {activeSlideIndex + 1} · Original HTML render</span>
      <span className="tabular-nums">
        {activePreset.viewportW} × {activePreset.viewportH}px
      </span>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
      <span className="truncate">
        Slide {activeSlideIndex + 1} of {slides.length}
        <span className="hidden sm:inline">
          {' '}
          · Double-click text to edit · Drag, resize, or use arrow keys to adjust
        </span>
      </span>
      {/* Taller than the line of text, so they reach over it and nothing below moves */}
      <span className="-my-1.5 flex shrink-0 items-center gap-1.5">
        {(['addText', 'addPicture'] as const).map((command) => {
          const Icon = COMMAND_ICONS[command] ?? Type;
          return (
            <button
              key={command}
              type="button"
              onClick={() => run(command)}
              aria-label={COMMANDS[command].label}
              title={COMMANDS[command].label}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Icon className="h-3.5 w-3.5 text-slate-600" />
              <span className="hidden sm:inline">{COMMANDS[command].label}</span>
            </button>
          );
        })}
      </span>
      <span className="tabular-nums whitespace-nowrap shrink-0">
        {activePreset.key} · {activePreset.widthIn}&quot; × {activePreset.heightIn}&quot;
      </span>
    </div>
  );

  const pastedInto = pasted && slides.flatMap((slide) => slide.elements).find((el) => el.id === pasted.about);
  const isPastSlide = pastedInto?.kind === 'table' && (pastedInto.x + pastedInto.w > slideSize.w + 0.01 || pastedInto.y + pastedInto.h > slideSize.h + 0.01);
  const pastedNote = pasted && isStillThere(pastedInto ?? undefined, pasted.block) ? pasteNote({ ...pasted, change: { ...pasted.change, isPastSlide } }) : null;
  const problem = exportError || parseError || refusal || (pastedNote?.isRisk && pastedNote.text);
  /** Only what the user has read goes away. What it covered comes up then. */
  const dismissMessage = () => {
    if (exportError) setExportError(null);
    else if (parseError) setParseError(null);
    else if (refusal) setRefusal(null);
    else if (pastedNote) setPasted(null);
    else setExportNotice(null);
  };

  return (
    <div
      className="flex min-h-screen flex-col overflow-x-hidden bg-[#f4f6f9] text-slate-900 lg:h-screen lg:overflow-hidden"
      onDragOver={(e) => {
        if (route !== 'converter') return;
        e.preventDefault();
        const hasPicture = [...e.dataTransfer.items].some((item) => item.kind === 'file' && isPicture(item));
        setDraggedFile(hasPicture && activeSlide ? 'picture' : 'other');
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDraggedFile(null);
      }}
      onDrop={(e) => {
        if (route !== 'converter') return;
        e.preventDefault();
        setDraggedFile(null);
        const pictures = [...e.dataTransfer.files].filter(isPicture);
        if (pictures.length === 0 || !activeSlide) handleFileRead(e.dataTransfer.files?.[0]);
        else if (canEditSlide) void addPictures(pictures, slideViewRef.current?.placeAt(e.clientX, e.clientY));
        else if (previewMode === 'html') setRefusal('Open the PPTX Preview to add a picture to the slide.');
      }}
    >
      {/* Hidden file input shared by Upload buttons */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".html,.htm,text/html"
        className="hidden"
        onChange={(e) => {
          handleFileRead(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <input
        ref={pictureInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        aria-label="Picture file"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) void addPictures(files, picturePlaceRef.current);
        }}
      />

      {/* Top Bar Contract: 3 clean zones */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 sm:gap-6 sm:px-6">
        <button
          type="button"
          onClick={() => setRoute('converter')}
          className="font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
        >
          Shelfware
        </button>

        <nav
          aria-label="Main navigation"
          className="flex items-center gap-2.5 text-[11px] font-medium sm:gap-6 sm:text-sm"
        >
          {(
            [
              { id: 'converter', label: 'Converter' },
              { id: 'decks', label: 'Decks' },
              { id: 'templates', label: 'Templates' },
              { id: 'guide', label: 'Guide' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRoute(item.id)}
              className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                route === item.id
                  ? 'text-slate-900 font-semibold'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.label}
              {route === item.id && (
                <span className="absolute right-0 -bottom-[17px] left-0 h-0.5 bg-blue-700" />
              )}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isExporting || summary.includedSlides === 0}
            onClick={() => {
              setExportError(null);
              setShowExportModal(true);
            }}
            aria-label="Export PPTX"
            className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-4 sm:py-2 sm:text-xs"
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span className="sm:hidden">{isExporting ? '…' : 'Export'}</span>
            <span className="hidden sm:inline">{isExporting ? 'Exporting…' : 'Export PPTX'}</span>
          </button>
        </div>
      </header>

      {/* Inline feedback banner for export or errors */}
      {(problem || pastedNote || exportNotice) && (
        <div
          role={problem ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-4 border-b px-5 py-2 text-xs font-medium ${
            problem
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {problem ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
            )}
            <span className="whitespace-pre-line">{problem || pastedNote?.text || exportNotice}</span>
          </div>
          <button
            type="button"
            onClick={dismissMessage}
            className="text-current underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {route === 'decks' && (
        <DecksView
          decks={savedDecks}
          activeDeckId={activeDeckId}
          currentDeckTitle={deckTitle}
          hasActiveSlides={slides.length > 0}
          onSaveCurrentDeck={() => void handleSaveCurrentDeck()}
          onOpenDeck={handleOpenSavedDeck}
          onDuplicateDeck={(deck) => void handleDuplicateSavedDeck(deck)}
          onDeleteDeck={(id) => void handleDeleteSavedDeck(id)}
          onUploadNew={() => fileInputRef.current?.click()}
        />
      )}
      {route === 'templates' && <TemplatesView onUseTemplate={handleUseTemplate} />}
      {route === 'guide' && <GuideView onBackToConverter={() => setRoute('converter')} />}

      {route === 'converter' && (
        <div
          className={`relative flex flex-1 flex-col lg:overflow-hidden ${
            draggedFile ? 'ring-2 ring-inset ring-blue-600' : ''
          }`}
        >
          {/* Not for a picture: the user must see where on the slide it will land */}
          {draggedFile === 'other' && (
            <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-blue-50/85 backdrop-blur-[1px]">
              <div className="rounded-xl border-2 border-dashed border-blue-600 bg-white px-8 py-6 text-center shadow-sm">
                <Upload className="mx-auto h-6 w-6 text-blue-700" />
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  Drop your .html file to convert
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Slide aspect ratio is detected automatically
                </p>
              </div>
            </div>
          )}

          {/* Full-width Workspace Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 md:px-5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5 text-blue-700" />
                  <span>Upload HTML</span>
                </button>

                <span className="h-4 w-px bg-slate-200 shrink-0" aria-hidden="true" />

                <label htmlFor="deck-title-input" className="sr-only">
                  Presentation title
                </label>
                <input
                  id="deck-title-input"
                  type="text"
                  value={deckTitle}
                  onChange={(e) => setDeckTitle(e.target.value)}
                  placeholder="Untitled presentation"
                  className="w-36 sm:w-44 lg:w-48 rounded-md border border-transparent bg-transparent px-2 py-1 font-display text-sm font-semibold text-slate-900 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none truncate"
                />

                <button
                  type="button"
                  disabled={!html.trim()}
                  onClick={() => void handleSaveCurrentDeck()}
                  aria-label="Save deck locally"
                  title="Save deck to Decks library"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Save className="h-3.5 w-3.5 text-slate-600" />
                  <span className="hidden xl:inline">Save</span>
                </button>

                {isParsing ? (
                  <span className="hidden lg:inline-flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Converting…
                  </span>
                ) : (
                  <span className="hidden 2xl:inline text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {summary.includedSlides}{' '}
                    {summary.includedSlides === 1 ? 'slide' : 'slides'} · {summary.textCount}{' '}
                    text · {summary.shapeCount} shapes
                    {summary.chartCount > 0
                      ? ` · ${summary.chartCount} chart${summary.chartCount > 1 ? 's' : ''}`
                      : ''}
                    {summary.tableCount > 0
                      ? ` · ${summary.tableCount} table${summary.tableCount > 1 ? 's' : ''}`
                      : ''}
                    {summary.blankCount > 0 ? ` · ${summary.blankCount} blank` : ''}
                  </span>
                )}

                {warnings.some((w) => w.level === 'warning') && (
                  <button
                    type="button"
                    onClick={() => setShowOptionsMenu(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap shrink-0"
                  >
                    <AlertCircle className="h-3 w-3" />
                    <span className="tabular-nums">
                      {warnings.filter((w) => w.level === 'warning').length}{' '}
                      {warnings.filter((w) => w.level === 'warning').length === 1 ? 'note' : 'notes'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div
                  className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5"
                  role="tablist"
                  aria-label="Preview view mode"
                >
                  {(
                    [
                      { id: 'pptx', label: 'PPTX Preview', icon: Scan },
                      { id: 'compare', label: 'Compare', icon: Columns2 },
                      { id: 'html', label: 'Original', icon: Code2 },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        role="tab"
                        aria-selected={previewMode === mode.id}
                        onClick={() => setPreviewMode(mode.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          previewMode === mode.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-0.5 rounded-md border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={handleUndo}
                    aria-label="Undo"
                    title="Undo (Ctrl/Cmd+Z)"
                    className="rounded p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!canRedo}
                    onClick={handleRedo}
                    aria-label="Redo"
                    title="Redo (Ctrl/Cmd+Shift+Z)"
                    className="rounded p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {previewMode !== 'html' && (
                  <button
                    type="button"
                    aria-pressed={showWireframe}
                    onClick={() => setShowWireframe((v) => !v)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      showWireframe
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Wireframe
                  </button>
                )}

                {/* Options Dropdown right next to Layers */}
                <div ref={optionsMenuRef} className="relative">
                  <button
                    type="button"
                    aria-expanded={showOptionsMenu}
                    aria-haspopup="dialog"
                    onClick={() => setShowOptionsMenu((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      showOptionsMenu
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Options</span>
                  </button>

                  {showOptionsMenu && (
                    <div
                      role="dialog"
                      aria-label="Conversion options"
                      className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-lg space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                        <span className="text-xs font-semibold text-slate-900">
                          Conversion options
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          Auto · {activePreset.key}
                          {detectedSlideSize
                            ? ` (${detectedSlideSize.width}×${detectedSlideSize.height})`
                            : ''}
                        </span>
                      </div>

                      <div className="space-y-3">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={options.preserveSvgs}
                            onChange={(e) =>
                              setOptions((prev) => ({
                                ...prev,
                                preserveSvgs: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-700"
                          />
                          <span className="text-xs text-slate-700">
                            <span className="block font-semibold text-slate-900">
                              Convert inline SVG visuals
                            </span>
                            <span className="text-slate-500 leading-snug">
                              Splits charts into native PowerPoint charts and diagrams into editable shapes or clean 2× PNGs.
                            </span>
                          </span>
                        </label>

                        {options.preserveSvgs && (
                          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
                            <div>
                              <label
                                htmlFor="opt-diagram-mode"
                                className="mb-1 block text-[11px] font-medium text-slate-700"
                              >
                                Diagram conversion
                              </label>
                              <select
                                id="opt-diagram-mode"
                                value={options.diagramMode}
                                onChange={(e) =>
                                  setOptions((prev) => ({
                                    ...prev,
                                    diagramMode: e.target.value as DiagramMode,
                                  }))
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                              >
                                <option value="auto">Auto: editable shapes + PNG fallback</option>
                                <option value="png">Always embed as crisp 2× PNG</option>
                              </select>
                            </div>

                            <div>
                              <label
                                htmlFor="opt-unparsed-chart"
                                className="mb-1 block text-[11px] font-medium text-slate-700"
                              >
                                When chart data cannot be parsed
                              </label>
                              <select
                                id="opt-unparsed-chart"
                                value={options.unparsedChartFallback}
                                onChange={(e) =>
                                  setOptions((prev) => ({
                                    ...prev,
                                    unparsedChartFallback: e.target.value as UnparsedChartFallback,
                                  }))
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                              >
                                <option value="blank">Leave blank (with warning)</option>
                                <option value="png">Embed as crisp 2× PNG reference</option>
                              </select>
                            </div>
                          </div>
                        )}

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={options.convertDivTables}
                            onChange={(e) =>
                              setOptions((prev) => ({
                                ...prev,
                                convertDivTables: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-700"
                          />
                          <span className="text-xs text-slate-700">
                            <span className="block font-semibold text-slate-900">
                              Convert layout tables
                            </span>
                            <span className="text-slate-500 leading-snug">
                              Turns tables built from <code className="font-mono text-[10px]">&lt;div&gt;</code> blocks into real tables. Turn off if a layout is taken for a table.
                            </span>
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={options.includeNotes}
                            onChange={(e) =>
                              setOptions((prev) => ({
                                ...prev,
                                includeNotes: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-700"
                          />
                          <span className="text-xs text-slate-700">
                            <span className="block font-semibold text-slate-900">
                              Include speaker notes
                            </span>
                            <span className="text-slate-500 leading-snug">
                              Reads <code className="font-mono text-[10px]">data-notes</code> attributes and <code className="font-mono text-[10px]">&lt;aside class=&quot;notes&quot;&gt;</code>.
                            </span>
                          </span>
                        </label>

                      </div>

                      {warnings.length > 0 && (
                        <div className="border-t border-slate-100 pt-3 space-y-1.5">
                          <h3 className="text-[11px] font-semibold text-slate-800">
                            Conversion notes
                          </h3>
                          <ul className="studio-scroll max-h-36 space-y-1.5 overflow-y-auto text-[11px] text-slate-600">
                            {warnings.map((w, i) => (
                              <li key={i} className="leading-relaxed">
                                {w.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  aria-pressed={showInspector}
                  aria-label="Toggle layers inspector"
                  onClick={() => setShowInspector((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    showInspector
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Layers</span>
                </button>
              </div>
          </div>

          {/* 3-Column Studio Body: Retractable Slides | Canvas | Retractable Layers */}
          <div className="flex flex-1 flex-col min-h-0 lg:flex-row lg:overflow-hidden">
            {/* Left Column: Retractable & Resizable Slide Thumbnails */}
            {slides.length > 0 &&
              (showSlidesPanel ? (
                <>
                  <aside
                    aria-label="Slides sidebar"
                    data-testid="slides-sidebar"
                    style={{ ['--left-panel-w' as string]: `${panelWidths.left}px` }}
                    className="flex w-full flex-col border-b border-slate-200 bg-white lg:w-[var(--left-panel-w)] lg:shrink-0 lg:border-b-0 lg:border-r"
                  >
                    <SlideFilmstrip
                      slides={slides}
                      activeSlideIndex={activeSlideIndex}
                      aspectRatio={options.aspectRatio}
                      onSelectSlide={goToSlide}
                      onMoveSlide={handleMoveSlide}
                      onDuplicateSlide={handleDuplicateSlide}
                      onToggleExclude={handleToggleExclude}
                      onCollapse={() => setShowSlidesPanel(false)}
                    />
                  </aside>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize slides panel"
                    aria-valuemin={SIDEBAR_WIDTH_BOUNDS.left.min}
                    aria-valuemax={SIDEBAR_WIDTH_BOUNDS.left.max}
                    aria-valuenow={panelWidths.left}
                    tabIndex={0}
                    title="Drag to resize · Double-click to reset"
                    data-testid="resize-left-handle"
                    onPointerDown={(e) => startPanelResize('left', e)}
                    onDoubleClick={() =>
                      setPanelWidths((prev) => ({
                        ...prev,
                        left: SIDEBAR_WIDTH_BOUNDS.left.default,
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                        e.preventDefault();
                        const delta = e.key === 'ArrowRight' ? 16 : -16;
                        setPanelWidths((prev) => ({
                          ...prev,
                          left: clampSidebarWidth(
                            prev.left + delta,
                            SIDEBAR_WIDTH_BOUNDS.left.min,
                            SIDEBAR_WIDTH_BOUNDS.left.max
                          ),
                        }));
                      } else if (e.key === 'Home') {
                        e.preventDefault();
                        setPanelWidths((prev) => ({
                          ...prev,
                          left: SIDEBAR_WIDTH_BOUNDS.left.default,
                        }));
                      }
                    }}
                    className={`hidden lg:flex relative z-20 -mx-[3px] w-[6px] shrink-0 cursor-col-resize items-center justify-center group focus:outline-none`}
                  >
                    <span
                      className={`h-full w-[2px] rounded-full transition-colors ${
                        resizingSide === 'left'
                          ? 'bg-blue-500'
                          : 'bg-transparent group-hover:bg-blue-400/70 group-focus-visible:bg-blue-500'
                      }`}
                    />
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5 lg:w-10 lg:shrink-0 lg:flex-col lg:items-center lg:justify-start lg:gap-3 lg:border-b-0 lg:border-r lg:px-0 lg:py-3">
                  <button
                    type="button"
                    onClick={() => setShowSlidesPanel(true)}
                    aria-label="Expand slides panel"
                    title="Expand slides panel"
                    className="inline-flex items-center gap-1.5 rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                  >
                    <PanelLeftOpen className="h-4 w-4" />
                    <span className="text-xs font-medium lg:hidden">
                      Slides ({slides.length})
                    </span>
                  </button>
                </div>
              ))}

            {/* Center Preview Stage */}
            <main className="flex flex-1 flex-col min-w-0 lg:overflow-hidden">
              {/* Canvas Stage */}
              <SlideStage
                ref={stageRef}
                full={fullSize}
                isZoomable={activeSlide !== null && previewMode !== 'compare'}
                head={slideHead}
                onPointerDown={(e) => slideViewRef.current?.startSelecting(e)}
                onContextMenu={(e) => slideViewRef.current?.openMenu(e)}
                onZoom={(command) => void run(command)}
              >
              {!activeSlide ? (
                <div className="m-auto max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <Upload className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-slate-900">
                    Upload an HTML slide deck
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Choose or drag an <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">.html</code> file anywhere on this window. Slide aspect ratio is detected automatically.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload HTML</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoute('templates')}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      Browse Templates
                    </button>
                  </div>
                </div>
              ) : previewMode === 'compare' ? (
                <div className="m-auto grid w-full max-w-6xl grid-cols-1 gap-5 xl:grid-cols-2 items-start">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-medium text-slate-800">Original HTML</span>
                      <span>Sandboxed render</span>
                    </div>
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                      <HtmlSourcePreview
                        rawHtml={html}
                        slideSourceHtml={activeSlide.sourceHtml}
                        aspectRatio={options.aspectRatio}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-medium text-slate-800">Editable PPTX output</span>
                      <span className="tabular-nums">
                        {activeSlide.elements.filter((e) => !e.hidden).length} editable objects
                      </span>
                    </div>
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                      <SlideRenderer
                        ref={slideViewRef}
                        slide={activeSlide}
                        aspectRatio={options.aspectRatio}
                        selectedElementIds={selectedElementIds}
                        showBoxes={showWireframe}
                        interactive
                        onSelect={(ids, isPress) => {
                          setSelectedElementIds(ids);
                          if (opensPanel(ids, isPress)) setShowInspector(true);
                        }}
                        onCommitBounds={handleApplyBatchBounds}
                        onCopyObjects={copySelected}
                        getMenu={menuFor}
                      />
                    </div>
                  </div>
                </div>
              ) : previewMode === 'html' ? (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
                  <HtmlSourcePreview
                    rawHtml={html}
                    slideSourceHtml={activeSlide.sourceHtml}
                    aspectRatio={options.aspectRatio}
                  />
                </div>
              ) : (
                <div
                  data-testid="pptx-slide-canvas"
                  className="overflow-clip rounded-lg border border-slate-200 bg-white shadow-md"
                >
                  <SlideRenderer
                    ref={slideViewRef}
                    slide={activeSlide}
                    aspectRatio={options.aspectRatio}
                    selectedElementIds={selectedElementIds}
                    showBoxes={showWireframe}
                    interactive
                    onSelect={(ids, isPress) => {
                      setSelectedElementIds(ids);
                      if (opensPanel(ids, isPress)) openInspectorSoon();
                    }}
                    onCommitBounds={handleApplyBatchBounds}
                    onCopyObjects={copySelected}
                    getMenu={menuFor}
                    onStartTyping={() => window.clearTimeout(inspectorTimerRef.current)}
                    onTyped={forgetEmptyTextBox}
                    onEdit={(id, step, updater) => handleUpdateElement(id, updater, step)}
                    onHistory={(command) => (command === 'undo' ? handleUndo() : handleRedo())}
                    onWordsLook={setWordsLook}
                    deckColors={colors}
                  />
                </div>
              )}
              </SlideStage>
          </main>

          {/* Right Pane: Retractable & Resizable Element Inspector / Layer List */}
          {activeSlide &&
            (showInspector ? (
              <>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize layers panel"
                  aria-valuemin={SIDEBAR_WIDTH_BOUNDS.right.min}
                  aria-valuemax={SIDEBAR_WIDTH_BOUNDS.right.max}
                  aria-valuenow={panelWidths.right}
                  tabIndex={0}
                  title="Drag to resize · Double-click to reset"
                  data-testid="resize-right-handle"
                  onPointerDown={(e) => startPanelResize('right', e)}
                  onDoubleClick={() =>
                    setPanelWidths((prev) => ({
                      ...prev,
                      right: SIDEBAR_WIDTH_BOUNDS.right.default,
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      const delta = e.key === 'ArrowLeft' ? 16 : -16;
                      setPanelWidths((prev) => ({
                        ...prev,
                        right: clampSidebarWidth(
                          prev.right + delta,
                          SIDEBAR_WIDTH_BOUNDS.right.min,
                          SIDEBAR_WIDTH_BOUNDS.right.max
                        ),
                      }));
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      setPanelWidths((prev) => ({
                        ...prev,
                        right: SIDEBAR_WIDTH_BOUNDS.right.default,
                      }));
                    }
                  }}
                  className="hidden lg:flex relative z-20 -mx-[3px] w-[6px] shrink-0 cursor-col-resize items-center justify-center group focus:outline-none"
                >
                  <span
                    className={`h-full w-[2px] rounded-full transition-colors ${
                      resizingSide === 'right'
                        ? 'bg-blue-500'
                        : 'bg-transparent group-hover:bg-blue-400/70 group-focus-visible:bg-blue-500'
                    }`}
                  />
                </div>
                <aside
                  aria-label="Layers and AI editor sidebar"
                  data-testid="layers-sidebar"
                  style={{ ['--right-panel-w' as string]: `${panelWidths.right}px` }}
                  className="flex w-full flex-col border-t border-slate-200 bg-white overflow-hidden lg:w-[var(--right-panel-w)] lg:shrink-0 lg:border-t-0 lg:border-l"
                >
                  <div className="flex shrink-0 items-center justify-between gap-1 border-b border-slate-200 bg-white px-2 py-2">
                    <div
                      role="tablist"
                      aria-label="Right sidebar mode"
                      className="flex flex-1 min-w-0 items-center gap-0.5 rounded-lg bg-slate-100 p-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={rightTab === 'layers'}
                        onClick={() => setRightTab('layers')}
                        className={`flex flex-auto min-w-0 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          rightTab === 'layers'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Layers className="h-3 w-3 shrink-0" />
                        <span>Layers</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={rightTab === 'editor'}
                        onClick={() => setRightTab('editor')}
                        className={`flex flex-auto min-w-0 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          rightTab === 'editor'
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Sparkles className="h-3 w-3 shrink-0" />
                        <span>Edit AI</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInspector(false)}
                      aria-label="Collapse layers panel"
                      title="Collapse panel"
                      className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 shrink-0"
                    >
                      <PanelRightClose className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-hidden">
                    {rightTab === 'layers' ? (
                      <ElementInspector
                        slide={activeSlide}
                        selectedElementIds={selectedElementIds}
                        onSelectElement={handleSelectElement}
                        onSelectAll={selectAll}
                        onUpdateElement={(id, updater, field) =>
                          handleUpdateElement(id, updater, field && stepFor(`${field} ${id}`, performance.now()))
                        }
                        textLook={wordsLook ?? lookOfObjects(selectedObjects)}
                        onTextEdit={(edit, field) =>
                          changeText(edit, field && stepFor(`${field} ${selectedElementIds.join(' ')}`, performance.now()))
                        }
                        onDeleteElement={handleDeleteElement}
                        onDeleteSelected={handleDeleteSelected}
                        onAlignSelected={handleAlignSelected}
                        onDistributeSelected={handleDistributeSelected}
                        onAutoAlignAndDistribute={handleAutoAlignAndDistribute}
                        onChangeOrder={changeSelectedOrder}
                        onGroup={(command) => void run(command)}
                      />
                    ) : (
                      <EditorChatPanel
                        slide={activeSlide}
                        selectedElementIds={selectedElementIds}
                        widthIn={activePreset.widthIn}
                        heightIn={activePreset.heightIn}
                        messages={editorMessages}
                        onMessagesChange={setEditorMessages}
                        onApplyPlan={handleApplyEditPlan}
                        onUndo={handleUndo}
                        canUndo={canUndo}
                      />
                    )}
                  </div>
                </aside>
              </>
            ) : (
              <div className="hidden lg:flex lg:w-10 lg:shrink-0 lg:flex-col lg:items-center lg:border-l lg:border-slate-200 lg:bg-white lg:py-3">
                <button
                  type="button"
                  onClick={() => setShowInspector(true)}
                  aria-label="Expand layers panel"
                  title="Expand layers panel"
                  className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  <PanelRightOpen className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <ExportModal
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        onConfirmExport={(scope, rangeInput) => void handleExport(scope, rangeInput)}
        isExporting={isExporting}
        deckTitle={deckTitle}
        onChangeDeckTitle={setDeckTitle}
        aspectRatio={options.aspectRatio}
        slides={slides}
        activeSlideIndex={activeSlideIndex}
        includeNotes={options.includeNotes}
        onChangeIncludeNotes={(includeNotes) =>
          setOptions((prev) => ({ ...prev, includeNotes }))
        }
        settings={exportSettings}
        onChangeSettings={setExportSettings}
        brandKits={brandKits}
        onSaveBrandKit={handleSaveBrandKit}
        onDeleteBrandKit={handleDeleteBrandKit}
        exportError={exportError}
      />
    </div>
  );
}
