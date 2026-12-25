import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { ASPECT_PRESETS, rgbToCss, round2 } from '@/lib/converter/convertUtils';
import {
  computeSelectionBounds,
  SNAP_PX,
  snapEdge,
  type ElementBounds,
  type ElementBoundsEntry,
  type ResizeHandle,
  type SnapGuide,
} from '@/lib/converter/editorUtils';
import { growOneLineBox } from '@/lib/converter/editText';
import { previewFontStack } from '@/lib/converter/fonts';
import { groupEntered, selectByClick, selectedUnits } from '@/lib/converter/groups';
import type { TableNeed } from '@/lib/converter/newTable';
import { isTypingIn } from '@/lib/converter/shortcuts';
import { drawOrder } from '@/lib/converter/slideObjects';
import type { TextEdit, TextState } from '@/lib/converter/textLook';
import { CONTROL_ROOM_PX, type Box } from '@/lib/converter/zoom';
import { ChartPreview } from './ChartPreview';
import { neededColumnWidths, neededRowHeights } from './measureTable';
import { RightClickMenu, type MenuItem } from './RightClickMenu';
import { scrollAreaOf, showInArea, visibleBox } from './scrollArea';
import { SlideParagraphs } from './SlideParagraphs';
import { SlideTable, type CellsHandle } from './SlideTable';
import { StageWidth } from './SlideStage';
import { SlideTextEditor } from './SlideTextEditor';
import { TextToolbar } from './TextToolbar';
import { useBulletDrag } from './useBulletDrag';
import { useSlideText } from './useSlideText';
import { useSlidePointer } from './useSlidePointer';
import type {
  AspectRatioKey,
  SlideData,
  SlideElement,
  TextElement,
} from '@/lib/converter/types';

export interface SlideView {
  /** Draws a box to select objects. The area around the slide calls this, so that a box can start there. */
  startSelecting: (e: PointerEvent) => void;
  /** The area around the slide has the same menu. */
  openMenu: (e: MouseEvent) => void;
  /** Opens a text box for typing. All that is typed belongs to `step`, if there is one. */
  startTyping: (id: string, step?: string) => void;
  /** The place and size that a text box needs for its text. It wraps at `maxWidthIn`. */
  measureText: (id: string, maxWidthIn: number) => Partial<TextElement> | null;
  /** The room that the text of a table needs, as the browser draws it. */
  measureTable: (id: string) => TableNeed | null;
  /** The cells that are selected in a table, if there are any. */
  cells: () => CellsHandle | null;
  resizeWithKey: (key: string, isFine: boolean, step: string) => void;
  /** How large the slide is on the screen. 1 is 100%. */
  zoomNow: () => number;
  focusObject: (id: string) => void;
  /** Where the selected objects are on the screen. A text counts by its letters: its box can be much wider. */
  selectionOnScreen: () => Box | null;
  /** Scrolls until the selected objects can be seen. */
  showSelection: () => void;
  /** null: beside the slide. */
  placeAt: (clientX: number, clientY: number) => { x: number; y: number } | null;
  /** Changes the words that are selected while the user types, or all text that is selected. False: there is none. */
  changeText: (edit: TextEdit, step?: string, ids?: string[]) => boolean;
}

/** What the right-click menu is about. On a table, the commands say "table" by name: a cell can be selected too. */
export type MenuSubject = 'objects' | 'cells' | 'slide';

interface SlideRendererProps {
  ref?: Ref<SlideView>;
  slide: SlideData;
  aspectRatio: AspectRatioKey;
  selectedElementIds?: string[];
  showBoxes?: boolean;
  interactive?: boolean;
  /** `isPress`: the user pressed on an object. If not, it was a box around objects. */
  onSelect?: (ids: string[], isPress: boolean) => void;
  /** New places and sizes, for one object or many. All changes with the same `step` are one step for Undo. */
  onCommitBounds?: (updates: Map<string, ElementBounds>, step: string) => void;
  /** Copies the selected objects to these places. */
  onCopyObjects?: (places: Map<string, ElementBounds>, step: string) => void;
  /** The commands for the right-click menu. `place`: where the user clicked, in inches on the slide. */
  getMenu?: (subject: MenuSubject, place: { x: number; y: number } | null) => MenuItem[][];
  onStartTyping?: () => void;
  /** The user is done with this text box. */
  onTyped?: (id: string, step: string, isNew: boolean) => void;
  /** Runs on every key and every change of a table. All changes with the same `step` are one step for Undo. */
  onEdit?: (id: string, step: string, updater: (el: SlideElement) => SlideElement) => void;
  onHistory?: (command: 'undo' | 'redo') => void;
  /** The look of the words that are selected while the user types. null: the user does not type. */
  onWordsLook?: (look: TextState | null) => void;
  /** The colors to offer first. */
  deckColors?: string[];
  className?: string;
}

const BOX_HANDLES: Array<{ id: ResizeHandle; xPct: number; yPct: number; cursor: string; label: string }> = [
  { id: 'nw', xPct: 0, yPct: 0, cursor: 'nwse-resize', label: 'top-left' },
  { id: 'n', xPct: 50, yPct: 0, cursor: 'ns-resize', label: 'top' },
  { id: 'ne', xPct: 100, yPct: 0, cursor: 'nesw-resize', label: 'top-right' },
  { id: 'e', xPct: 100, yPct: 50, cursor: 'ew-resize', label: 'right' },
  { id: 'se', xPct: 100, yPct: 100, cursor: 'nwse-resize', label: 'bottom-right' },
  { id: 's', xPct: 50, yPct: 100, cursor: 'ns-resize', label: 'bottom' },
  { id: 'sw', xPct: 0, yPct: 100, cursor: 'nesw-resize', label: 'bottom-left' },
  { id: 'w', xPct: 0, yPct: 50, cursor: 'ew-resize', label: 'left' },
];

/** How far beside a line the mouse still hits it, in pixels of the screen. */
const LINE_HIT_PX = 4;

/** The frame around what is selected: its line, and the gap to the object, in pixels of the screen. */
const FRAME_PX = 1.5;
/** A shadow and no border: the browser would round the width of a border to full pixels. */
const FRAME_LINE = `0 0 0 ${FRAME_PX}px #1d4ed8`;

const BOX_COLORS: Record<SlideElement['kind'], string> = {
  text: '#1d4ed8',
  shape: '#0f766e',
  table: '#7c3aed',
  chart: '#0284c7',
  image: '#b45309',
  line: '#475569',
  blank: '#94a3b8',
};

export function SlideRenderer({
  ref,
  slide,
  aspectRatio,
  selectedElementIds = [],
  showBoxes = false,
  interactive = false,
  onSelect,
  onCommitBounds,
  onCopyObjects,
  getMenu,
  onStartTyping,
  onTyped,
  onEdit,
  onHistory,
  onWordsLook,
  deckColors = [],
  className = '',
}: SlideRendererProps) {
  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const containerRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  /** The place and size of what is dragged. */
  const readoutRef = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(0.5);
  const stageWidth = useContext(StageWidth);
  const [isTableBusy, setIsTableBusy] = useState(false);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; subject: MenuSubject; place: { x: number; y: number } | null } | null>(null);
  /** Where a table puts its rows and columns in the menu. */
  const [rowsSlot, setRowsSlot] = useState<HTMLElement | null>(null);
  /** Guides for a line inside a table that the user drags. */
  const [lineGuides, setLineGuides] = useState<SnapGuide[]>([]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / preset.viewportW);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [preset.viewportW, stageWidth]);

  const { live, selecting, resized, setResized, visibleBoxes, startMove, startResize, startSelecting, resizeWithKey, zoomNow, placeAt, neighborsOf } = useSlidePointer({
    slide,
    preset,
    slideRef: containerRef,
    selectedIds: selectedElementIds,
    isOn: interactive && Boolean(onCommitBounds),
    onSelect: (ids, isPress) => onSelect?.(ids, isPress),
    onCommit: (updates, step) => onCommitBounds?.(updates, step),
    onCopy: onCopyObjects,
  });

  const visible = drawOrder(slide.elements).filter((e) => !e.hidden);
  /** Copies on their way with the mouse. Only pictures of the objects, until the user lets go. */
  const copies = live?.isCopy ? visible.filter((el) => live.bounds.has(el.id)).map((el) => ({ ...el, ...live.bounds.get(el.id), id: `${el.id} copy` })) : [];
  const sorted: SlideElement[] = [...visible, ...copies];
  const selectedIdSet = new Set(!interactive ? [] : copies.length > 0 ? copies.map((el) => el.id) : (selecting?.ids ?? selectedElementIds));
  const selectedElements = interactive ? sorted.filter((e) => selectedIdSet.has(e.id)) : [];
  const selectedEl = selectedElements.length === 1 && !selecting ? selectedElements[0] : null;

  const cellsRef = useRef<CellsHandle>(null);
  const contentOf = (id: string) => {
    const content = containerRef.current?.querySelector(`[data-text="${CSS.escape(id)}"]`)?.firstElementChild;
    return content instanceof HTMLElement ? content : null;
  };
  const words = useSlideText({
    slide,
    selectedIds: selectedElementIds,
    selectedElements,
    isOn: interactive && Boolean(onEdit),
    onEdit: (id, step, change) => onEdit?.(id, step, change),
    onHistory,
    onStartTyping,
    onTyped,
    fit: (box, content) => fitBoxToText(box, content),
    contentOf,
    onChanged: (ids, step) => setResized({ ids, step }),
  });
  const { typing } = words;
  // The side panel shows the same look as the toolbar
  const wordsLook = typing ? JSON.stringify(words.look) : null;
  const tellLook = useRef(onWordsLook);
  useLayoutEffect(() => {
    tellLook.current = onWordsLook;
  });
  useEffect(() => tellLook.current?.(wordsLook && JSON.parse(wordsLook)), [wordsLook]);

  const getEffectiveBounds = (el: SlideElement): ElementBounds =>
    (!live?.isCopy && live?.bounds.get(el.id)) || { x: el.x, y: el.y, w: el.w, h: el.h };

  const guides = live?.guides ?? lineGuides;
  const frameAround = (elements: SlideElement[]) => computeSelectionBounds(elements.map((el) => ({ id: el.id, ...getEffectiveBounds(el) })));
  /** The frame around all that is selected. */
  const selectionFrame = frameAround(selectedElements);
  /** The group that the user works in. Only a part of it is selected. */
  const entered = interactive ? groupEntered(slide.elements, selecting?.ids ?? selectedElementIds) : null;
  const units = entered ? selectedElements.map((el) => [el]) : selectedUnits(selectedElements, selectedElements.map((el) => el.id));
  /** A selected group looks like one selected object: one frame around it, and none around the objects in it. */
  const isInGroupFrame = (el: SlideElement) => Boolean(el.groups) && !entered;

  const inToPxX = (inches: number) => (inches / preset.widthIn) * preset.viewportW;
  const inToPxY = (inches: number) => (inches / preset.heightIn) * preset.viewportH;
  const ptToPx = (pt: number) => (pt * (preset.viewportW / preset.widthIn)) / 72;
  /** One pixel of the screen, for the few tools that are drawn in the slide. */
  const unit = 1 / Math.max(0.25, scale);
  /** From inches to pixels of the screen, for the tools that are drawn over the slide. */
  const onScreenX = (inches: number) => inToPxX(inches) * scale;
  const onScreenY = (inches: number) => inToPxY(inches) * scale;

  /** Measures what is around an object. The answer snaps a line or a bullet in it to that. All in inches on the slide. */
  const getSnap = (id: string, more: ElementBoundsEntry[] = []) => {
    const neighbors = [...neighborsOf([id]), ...more];
    const thresholdIn = (SNAP_PX * unit * preset.widthIn) / preset.viewportW;
    return (axis: 'x' | 'y', position: number, cross: { from: number; to: number }) =>
      snapEdge(axis, position, cross, neighbors, preset.widthIn, preset.heightIn, { onlyObjects: true, thresholdIn });
  };
  const startBulletDrag = useBulletDrag({
    slideRef: containerRef,
    slideWidthIn: preset.widthIn,
    ptToPx,
    getSnap,
    onGuides: setLineGuides,
    onEdit: (id, edit) => words.change(edit, undefined, [id]),
  });

  /** Each selected object has a frame, and with the wireframe all others too. */
  const framed = sorted
    .map((el) => ({ el, isSelected: interactive && selectedIdSet.has(el.id) && !isInGroupFrame(el) }))
    .filter(({ isSelected }) => isSelected || showBoxes);
  // Around the object as it is drawn: a text can be taller than its box
  useLayoutEffect(() => {
    const slideBox = containerRef.current?.getBoundingClientRect();
    for (const frame of toolsRef.current?.querySelectorAll<HTMLElement>('[data-frame-of]') ?? []) {
      const object = containerRef.current?.querySelector(`[data-drawn="${CSS.escape(frame.dataset.frameOf ?? '')}"]`);
      if (!object || !slideBox) continue;
      const box = object.getBoundingClientRect();
      const gap = frame.dataset.gap ? FRAME_PX : 0;
      const radius = parseFloat(getComputedStyle(object).borderTopLeftRadius) * scale;
      Object.assign(frame.style, {
        left: `${box.left - slideBox.left - gap}px`,
        top: `${box.top - slideBox.top - gap}px`,
        width: `${box.width + 2 * gap}px`,
        height: `${box.height + 2 * gap}px`,
        borderRadius: radius > 0 ? `${radius + gap}px` : '',
      });
    }
    // Under the object, but never out of view: zoomed in, an object can be larger than what is shown
    const label = readoutRef.current;
    const object = label?.parentElement?.getBoundingClientRect();
    if (!label || !object || !containerRef.current) return;
    const view = visibleBox(scrollAreaOf(containerRef.current));
    const [from, to] = [Math.max(object.left, view.left), Math.min(object.right, view.right)];
    label.style.left = `${(from + to - label.offsetWidth) / 2 - object.left}px`;
    label.style.top = `${Math.min(object.bottom + 10, view.bottom - CONTROL_ROOM_PX - label.offsetHeight) - object.top}px`;
  });

  const startTyping = (
    e: React.MouseEvent | React.KeyboardEvent,
    start: TextElement
  ) => {
    if (!interactive || !onEdit) return;
    e.preventDefault();
    e.stopPropagation();
    words.begin(start, { point: 'clientX' in e ? { x: e.clientX, y: e.clientY } : undefined });
  };

  /** The place and size a text box needs for the text in it, so that PowerPoint shows the same lines. */
  const fitBoxToText = (start: TextElement, content: HTMLElement, rightEdgeIn = preset.widthIn) => {
    const { whiteSpace, width } = content.style;
    content.style.whiteSpace = 'pre';
    content.style.width = 'max-content';
    const textWidthIn = ((content.offsetWidth + 1) / preset.viewportW) * preset.widthIn;
    const box = growOneLineBox(start, textWidthIn, rightEdgeIn);
    content.style.whiteSpace = box.noWrap ? 'pre' : 'pre-wrap';
    content.style.width = `${inToPxX(box.w)}px`;
    const textHeightIn = (content.offsetHeight / preset.viewportH) * preset.heightIn;
    content.style.whiteSpace = whiteSpace;
    content.style.width = width;
    return { ...box, h: Math.max(start.h, round2(textHeightIn)) };
  };

  /** What was selected when the mouse went down. The press selects at once, and the click after it must know if that was new. */
  const beforePress = useRef(selectedElementIds);
  const clickOn = (e: React.MouseEvent | React.KeyboardEvent, el: SlideElement) => {
    // Only a real click has a press before it
    const before = e.detail > 0 ? beforePress.current : selectedElementIds;
    onSelect?.(selectByClick(slide.elements, before, el.id, e.shiftKey || e.metaKey || e.ctrlKey), true);
  };

  /** A right-click also selects: the object under the mouse, or nothing on the empty slide. */
  const openMenu = (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    // While the user types, the menu of the browser has the spelling and its own paste
    if (!interactive || !onCommitBounds || isTypingIn(target)) return;
    e.preventDefault();
    // A resize square lies on top of the object it belongs to
    const isOnSquare = Boolean(target?.closest('[data-handle]'));
    const id = target?.closest<HTMLElement>('[data-id]')?.dataset.id;
    const isSelected = isOnSquare || (id !== undefined && selectedElementIds.includes(id));
    if (!isSelected) onSelect?.(id === undefined ? [] : selectByClick(slide.elements, selectedElementIds, id), true);
    const isOnTable = Boolean(onEdit && target?.closest('[data-object=table]')) && !(isSelected && selectedElementIds.length > 1);
    setMenu({
      at: { x: e.clientX, y: e.clientY },
      subject: isOnTable ? 'cells' : isSelected || id ? 'objects' : 'slide',
      place: placeAt(e.clientX, e.clientY),
    });
  };
  const closeMenu = () => setMenu(null);

  const selectionOnScreen = (): Box | null => {
    const rect = containerRef.current?.getBoundingClientRect();
    const frame = computeSelectionBounds(visibleBoxes().filter((box) => selectedElementIds.includes(box.id)));
    if (!rect || !frame) return null;
    const { x, y, w, h } = frame;
    const [perX, perY] = [rect.width / preset.widthIn, rect.height / preset.heightIn];
    return { left: rect.left + x * perX, top: rect.top + y * perY, right: rect.left + (x + w) * perX, bottom: rect.top + (y + h) * perY };
  };

  /** What the text tools belong to, on the screen: the text as it is drawn, or the frame around several objects. */
  const boxOfSelection = (): Box | null => {
    const drawn = selectedEl && containerRef.current?.querySelector(`[data-drawn="${CSS.escape(selectedEl.id)}"]`);
    if (drawn) return drawn.getBoundingClientRect();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || !selectionFrame) return null;
    const { x, y, w, h } = selectionFrame;
    return { left: rect.left + onScreenX(x), top: rect.top + onScreenY(y), right: rect.left + onScreenX(x + w), bottom: rect.top + onScreenY(y + h) };
  };

  const findText = (id: string) => slide.elements.find((el): el is TextElement => el.id === id && el.kind === 'text' && !el.hidden);
  useImperativeHandle(ref, () => ({
    startSelecting,
    openMenu,
    startTyping: (id, step) => {
      const start = findText(id);
      if (start) words.begin(start, { step });
    },
    measureText: (id, maxWidthIn) => {
      const start = findText(id);
      const content = contentOf(id);
      return start && content ? fitBoxToText(start, content, start.x + maxWidthIn) : null;
    },
    measureTable: (id) => {
      const table = containerRef.current?.querySelector(`[data-drawn="${CSS.escape(id)}"] table`);
      if (!containerRef.current || !(table instanceof HTMLTableElement)) return null;
      const pxPerIn = containerRef.current.getBoundingClientRect().width / preset.widthIn;
      const [wordsIn, textIn] = [neededColumnWidths(table, pxPerIn, 'word'), neededColumnWidths(table, pxPerIn, 'text')];
      return { wordsIn, textIn, rowsIn: neededRowHeights(table, pxPerIn) };
    },
    cells: () => cellsRef.current,
    changeText: words.change,
    resizeWithKey,
    zoomNow,
    focusObject: (id) => containerRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus(),
    selectionOnScreen,
    showSelection: () => {
      const box = selectionOnScreen();
      if (box && containerRef.current) showInArea(containerRef.current, box);
    },
    placeAt,
  }));

  return (
    <div
      ref={containerRef}
      data-slide-surface
      className={`w-full select-none ${className}`}
      style={{
        position: 'relative',
        // Not hidden: a hidden part can still scroll, and an object over the edge would then shift the slide in its frame
        overflow: 'clip',
        aspectRatio: `${preset.viewportW} / ${preset.viewportH}`,
        backgroundColor: `#${slide.background.color || 'FFFFFF'}`,
      }}
      onPointerDown={startSelecting}
      onContextMenu={(e) => {
        // The small slides in the list are only pictures. There, the list has the menu
        if (!interactive) return;
        e.stopPropagation();
        openMenu(e);
      }}
    >
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: `${preset.viewportW}px`,
          height: `${preset.viewportH}px`,
          transform: `scale(${scale})`,
          backgroundColor: `#${slide.background.color || 'FFFFFF'}`,
        }}
      >
        {slide.background.gradientDataUrl && (
          <img
            src={slide.background.gradientDataUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
          />
        )}

        {sorted.map((el) => {
          const eff = getEffectiveBounds(el);
          const left = inToPxX(eff.x);
          const top = inToPxY(eff.y);
          const width = Math.max(el.kind === 'line' ? 1 : 2, inToPxX(eff.w));
          const height = Math.max(el.kind === 'line' ? 1 : 2, inToPxY(eff.h));
          const isSelected = interactive && selectedIdSet.has(el.id);
          const isCopy = copies.includes(el);
          const session = interactive && typing?.start.id === el.id ? typing : null;

          // While the user types, the keys and clicks belong to the text, not to the box around it
          const interactiveProps = session
            ? { 'data-drawn': el.id, onPointerDown: (e: PointerEvent) => e.stopPropagation() }
            : !interactive
              ? {}
              : isCopy
              ? { 'data-drawn': el.id, 'data-copy': el.kind }
              : {
                  'data-drawn': el.id,
                  role: 'button' as const,
                  tabIndex: 0,
                  'data-object': el.kind,
                  'data-id': el.id,
                  'aria-pressed': isSelected,
                  'aria-label': `Select ${el.kind}: ${el.label || el.id}`,
                  onPointerDown: (e: PointerEvent) => {
                    beforePress.current = selectedElementIds;
                    startMove(e, el);
                  },
                  onClick: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    clickOn(e, el);
                  },
                  onDoubleClick: (e: React.MouseEvent) => {
                    if (el.kind === 'text') startTyping(e, el);
                  },
                  onKeyDown: (e: React.KeyboardEvent) => {
                    // As with the mouse: first into the group, then into the text
                    if (e.key === 'Enter' && isSelected && el.kind === 'text' && !isInGroupFrame(el)) {
                      startTyping(e, el);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      clickOn(e, el);
                    }
                  },
                  // Space selects when it goes up, as on a button. Held down, it lets the mouse move the slide in the view
                  onKeyUp: (e: React.KeyboardEvent) => {
                    if (e.key === ' ') clickOn(e, el);
                  },
                };

          if (el.kind === 'shape') {
            const minSide = Math.min(width, height);
            const borderRadius =
              el.shapeType === 'oval'
                ? '9999px'
                : el.shapeType === 'roundRect'
                  ? `${Math.round((el.rectRadius ?? 0.1) * minSide)}px`
                  : '0px';
            return (
              <div
                key={el.id}
                {...interactiveProps}
                className={
                  interactive
                    ? `${onCommitBounds && isSelected ? 'cursor-move' : 'cursor-pointer'} focus:outline-none`
                    : 'pointer-events-none'
                }
                style={{
                  position: 'absolute',
                  left,
                  top,
                  width,
                  height,
                  borderRadius,
                  backgroundColor: el.gradientDataUrl ? undefined : rgbToCss(el.fill),
                  backgroundImage: el.gradientDataUrl ? `url("${el.gradientDataUrl}")` : undefined,
                  backgroundSize: el.gradientDataUrl ? '100% 100%' : undefined,
                  border: el.border
                    ? `${Math.max(1, ptToPx(el.border.widthPt))}px ${el.border.dash === 'sysDot' ? 'dotted' : el.border.dash === 'dash' ? 'dashed' : 'solid'} ${rgbToCss({ hex: el.border.color, alpha: el.border.alpha })}`
                    : undefined,
                  boxShadow: el.shadow
                    ? `${el.shadow.offsetPt * Math.cos((el.shadow.angleDeg * Math.PI) / 180)}px ${el.shadow.offsetPt * Math.sin((el.shadow.angleDeg * Math.PI) / 180)}px ${el.shadow.blurPt * 1.4}px rgba(${parseInt(el.shadow.color.slice(0, 2), 16)},${parseInt(el.shadow.color.slice(2, 4), 16)},${parseInt(el.shadow.color.slice(4, 6), 16)},${el.shadow.opacity})`
                    : undefined,
                }}
              />
            );
          }

          if (el.kind === 'line') {
            const strokePx = Math.max(1, ptToPx(el.widthPt));
            // A line is thin. The mouse can hit it a little beside it too
            const hitPx = LINE_HIT_PX * unit;
            const isHoriz = el.orientation === 'horizontal';
            const isVert = el.orientation === 'vertical';
            const colorCss = rgbToCss({ hex: el.color, alpha: el.alpha });
            const hasArrows = (el.arrowStart && el.arrowStart !== 'none') || (el.arrowEnd && el.arrowEnd !== 'none');
            const isDashed = el.dash === 'dash' || el.dash === 'sysDot';

            if (!hasArrows && !isDashed && (isHoriz || isVert)) {
              return (
                <div
                  key={el.id}
                  {...interactiveProps}
                  className={interactive ? 'cursor-pointer focus:outline-none' : 'pointer-events-none'}
                  style={{
                    position: 'absolute',
                    left,
                    top: isHoriz ? top - strokePx / 2 : top,
                    width: isHoriz ? Math.max(4, width) : strokePx,
                    height: isHoriz ? strokePx : Math.max(4, height),
                    backgroundColor: colorCss,
                  }}
                >
                  {interactive && <span style={{ position: 'absolute', inset: -hitPx }} />}
                </div>
              );
            }

            const pad = 8;
            const boxW = Math.max(strokePx, isVert ? 0 : width);
            const boxH = Math.max(strokePx, isHoriz ? 0 : height);
            const x1 = isVert ? pad : pad;
            const y1 = isHoriz ? pad : el.flipV ? pad + boxH : pad;
            const x2 = isVert ? pad : pad + boxW;
            const y2 = isHoriz ? pad : el.flipV ? pad : pad + boxH;
            const markerStartId = `ms-${el.id}`;
            const markerEndId = `me-${el.id}`;
            const dashAttr = el.dash === 'sysDot' ? `${strokePx * 1.4} ${strokePx * 2}` : el.dash === 'dash' ? `${strokePx * 4} ${strokePx * 2.5}` : undefined;

            return (
              <div
                key={el.id}
                {...interactiveProps}
                className={interactive ? 'cursor-pointer focus:outline-none' : 'pointer-events-none'}
                style={{
                  position: 'absolute',
                  left: left - pad,
                  top: top - pad,
                  width: boxW + pad * 2,
                  height: boxH + pad * 2,
                  // Only the line itself takes the mouse, not the empty corners of its box
                  pointerEvents: 'none',
                }}
              >
                <svg width="100%" height="100%" style={{ overflow: 'visible', display: 'block' }}>
                  <defs>
                    {el.arrowEnd === 'triangle' && (
                      <marker id={markerEndId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill={colorCss} />
                      </marker>
                    )}
                    {el.arrowStart === 'triangle' && (
                      <marker id={markerStartId} viewBox="0 0 10 10" refX="2" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill={colorCss} />
                      </marker>
                    )}
                  </defs>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={colorCss}
                    strokeWidth={strokePx}
                    strokeDasharray={dashAttr}
                    markerStart={el.arrowStart === 'triangle' ? `url(#${markerStartId})` : undefined}
                    markerEnd={el.arrowEnd === 'triangle' ? `url(#${markerEndId})` : undefined}
                  />
                  {interactive && (
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={strokePx + 2 * hitPx} style={{ pointerEvents: 'stroke' }} />
                  )}
                </svg>
              </div>
            );
          }

          if (el.kind === 'chart') {
            return (
              <div
                key={el.id}
                {...interactiveProps}
                className={interactive ? 'cursor-pointer overflow-hidden focus:outline-none' : 'pointer-events-none overflow-hidden'}
                style={{
                  position: 'absolute',
                  left,
                  top,
                  width,
                  height,
                }}
              >
                <ChartPreview chart={{ ...el, ...eff }} />
                {isSelected && interactive && (
                  <span
                    className="pointer-events-none absolute whitespace-nowrap rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-xs"
                    style={{ top: 3 * unit, left: 3 * unit, transform: `scale(${0.72 * unit})`, transformOrigin: 'top left' }}
                  >
                    Native chart · editable
                  </span>
                )}
              </div>
            );
          }

          if (el.kind === 'blank') {
            return (
              <div
                key={el.id}
                {...interactiveProps}
                className={interactive ? 'cursor-pointer focus:outline-none' : 'pointer-events-none'}
                style={{
                  position: 'absolute',
                  left,
                  top,
                  width,
                  height,
                  border: `2px dashed ${isSelected ? '#1d4ed8' : '#94a3b8'}`,
                  borderRadius: '8px',
                  backgroundColor: 'rgba(241, 245, 249, 0.55)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px',
                  textAlign: 'center',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#334155' }}>
                  Unparsed {el.originalKind} — left blank on export
                </span>
                <span style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                  {el.reason}
                </span>
              </div>
            );
          }

          if (el.kind === 'image') {
            return (
              <div
                key={el.id}
                {...interactiveProps}
                className={interactive ? 'cursor-pointer overflow-hidden focus:outline-none' : 'pointer-events-none overflow-hidden'}
                style={{
                  position: 'absolute',
                  left,
                  top,
                  width,
                  height,
                  borderRadius: el.rectRadius
                    ? el.rectRadius >= 0.45
                      ? '9999px'
                      : `${Math.round(el.rectRadius * Math.min(width, height))}px`
                    : undefined,
                }}
              >
                <img
                  src={el.dataUrl}
                  alt={el.alt}
                  // The browser would start its own drag of the picture and end ours
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="h-full w-full"
                  style={{
                    objectFit: el.objectFit || 'contain',
                  }}
                />
              </div>
            );
          }

          if (el.kind === 'table') {
            return (
              <SlideTable
                key={el.id}
                table={{ ...el, ...eff }}
                preset={preset}
                scale={scale}
                hasTools={interactive && Boolean(onEdit) && !isCopy}
                isSelected={selectedEl?.id === el.id}
                isOneOfSeveral={selectedElements.length > 1 && isSelected}
                isMoving={Boolean(live?.bounds.has(el.id))}
                frameProps={interactiveProps}
                className={interactive ? 'cursor-pointer focus:outline-none' : 'pointer-events-none'}
                deckColors={deckColors}
                onSelect={() => onSelect?.([el.id], true)}
                onEdit={(step, change) => onEdit?.(el.id, step, (now) => (now.kind === 'table' ? change(now) : now))}
                onUndo={() => onHistory?.('undo')}
                onStartTyping={onStartTyping}
                onBusy={setIsTableBusy}
                resized={resized?.ids.includes(el.id) ? resized : null}
                menuSlot={menu?.subject === 'cells' && selectedEl?.id === el.id ? rowsSlot : null}
                onCloseMenu={closeMenu}
                cellsRef={interactive && isSelected && selectedElements.length === 1 ? cellsRef : undefined}
                getSnap={() => getSnap(el.id)}
                onGuides={setLineGuides}
              />
            );
          }

          // Text element
          const displayAlign = el.align === 'justify' ? 'justify' : el.align;
          const justifyContent =
            el.valign === 'middle' ? 'center' : el.valign === 'bottom' ? 'flex-end' : 'flex-start';
          // Centered text has no left edge to set
          const canMoveBullets = Boolean(onEdit) && (session || (selectedEl?.id === el.id && !isCopy)) && (el.align === 'left' || el.align === 'justify');
          const text = <SlideParagraphs el={session ? session.start : el} ptToPx={ptToPx} isTyping={Boolean(session)} />;

          return (
            <div
              key={el.id}
              data-text={el.id}
              data-bullets-move={canMoveBullets || undefined}
              {...interactiveProps}
              // Before the text or the box gets the press. A click that follows works as on every other place of the box
              onPointerDownCapture={(e) => {
                if (!canMoveBullets || !startBulletDrag(e, el)) return;
                beforePress.current = selectedElementIds;
                e.stopPropagation();
                // The text that the user types in keeps its cursor
                if (session) e.preventDefault();
              }}
              className={
                interactive
                  ? `${onCommitBounds && isSelected ? 'cursor-move' : 'cursor-pointer'} focus:outline-none`
                  : 'pointer-events-none'
              }
              style={{
                position: 'absolute',
                left,
                top,
                width,
                minHeight: height,
                display: 'flex',
                flexDirection: 'column',
                justifyContent,
                textAlign: displayAlign,
                fontFamily: previewFontStack(el.fontFace),
                fontSize: `${ptToPx(el.fontSizePt)}px`,
                color: `#${el.color}`,
                fontWeight: el.bold ? 700 : 400,
                fontStyle: el.italic ? 'italic' : 'normal',
                lineHeight: el.lineSpacingPt ? `${ptToPx(el.lineSpacingPt)}px` : 1.25,
                backgroundColor: el.fill ? rgbToCss(el.fill) : undefined,
                wordBreak: 'normal',
                overflowWrap: el.noWrap ? 'normal' : 'break-word',
                ...({ '--screen-px': `${unit}px` } as CSSProperties),
              }}
            >
              <div style={{ whiteSpace: el.noWrap ? 'pre' : 'pre-wrap' }}>
                {session ? (
                  <SlideTextEditor
                    key={session.key}
                    label="Slide text"
                    point={session.point}
                    select={session.select}
                    onKey={words.onKey}
                    onBeforeInput={words.beforeInput}
                    onType={(editor, isBuilding) => words.type(session, editor, isBuilding)}
                    onSelect={words.select}
                    onDone={() => words.done(session)}
                  >
                    {text}
                  </SlideTextEditor>
                ) : (
                  text
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* The tools lie over the slide and are not scaled with it, so they keep their size at every zoom */}
      <div ref={toolsRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {framed.map(({ el, isSelected }) => (
          <div
            key={el.id}
            data-testid="object-frame"
            data-frame-of={el.id}
            data-gap={isSelected || undefined}
            style={{
              position: 'absolute',
              boxSizing: 'border-box',
              boxShadow: isSelected ? FRAME_LINE : undefined,
              border: isSelected ? undefined : `0.7px dashed ${BOX_COLORS[el.kind]}`,
            }}
          />
        ))}
        {/* Selection Resize Handles Overlay (only when interactive + editable) */}
        {interactive && onCommitBounds && selectionFrame && !selecting && !typing && !isTableBusy && (() => {
          const b = selectionFrame;
          const left = onScreenX(b.x);
          const top = onScreenY(b.y);
          const line = selectedEl?.kind === 'line' ? selectedEl : null;
          const isLine = line !== null;
          const name = selectedEl ? selectedEl.label || selectedEl.kind : units.length === 1 ? 'the group' : 'the selection';
          const width = Math.max(isLine ? 4 : 6, onScreenX(b.w));
          const height = Math.max(isLine ? 4 : 6, onScreenY(b.h));
          const handles = line
            ? line.orientation === 'vertical'
              ? BOX_HANDLES.filter((h) => h.id === 'n' || h.id === 's')
              : BOX_HANDLES.filter((h) => h.id === 'w' || h.id === 'e')
            : BOX_HANDLES;

          return (
            <div
              data-testid="selection-handles-overlay"
              style={{
                position: 'absolute',
                left,
                top: line?.orientation === 'horizontal' ? top - 2 : top,
                width,
                height: line?.orientation === 'horizontal' ? 4 : height,
                zIndex: 3,
              }}
            >
              {live?.mode !== 'move' && handles.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  data-handle={h.id}
                  aria-label={`Resize ${name} ${h.label}`}
                  onPointerDown={(e) => startResize(e, h.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="rounded-[1.5px] border-[0.7px] border-blue-700 bg-white shadow-xs hover:bg-blue-50 focus:outline-none"
                  style={{
                    position: 'absolute',
                    pointerEvents: 'auto',
                    width: 9,
                    height: 9,
                    left: `${h.xPct}%`,
                    top: `${h.yPct}%`,
                    transform: 'translate(-50%, -50%)',
                    cursor: h.cursor,
                  }}
                />
              ))}

              {live && (
                <span
                  ref={readoutRef}
                  data-testid="live-bounds-readout"
                  className="whitespace-nowrap rounded-[3px] bg-slate-900 px-1.5 py-px font-mono text-[11px] text-white shadow-md tabular-nums"
                  style={{ position: 'absolute' }}
                >
                  {round2(b.x)}&quot;, {round2(b.y)}&quot; · {round2(b.w)} × {round2(b.h)}&quot;
                </span>
              )}
            </div>
          );
        })()}
        {/* The frame of each selected group, as around one selected object */}
        {units.filter(([el]) => isInGroupFrame(el)).map((unit) => {
          const frame = frameAround(unit);
          return frame && (
            <div
              key={unit[0].id}
              data-testid="group-frame"
              style={{
                position: 'absolute',
                left: onScreenX(frame.x) - FRAME_PX,
                top: onScreenY(frame.y) - FRAME_PX,
                width: onScreenX(frame.w) + 2 * FRAME_PX,
                height: onScreenY(frame.h) + 2 * FRAME_PX,
                boxShadow: FRAME_LINE,
                zIndex: 2,
              }}
            />
          );
        })}
        {/* A dashed outline around 2+ selected objects or groups, and around the group that the user works in */}
        {([
          ['multi-selection-outline', units.length >= 2 && !selecting ? selectionFrame : null],
          ['entered-group-frame', entered ? frameAround(visible.filter((el) => el.groups?.[0] === entered)) : null],
        ] as const).map(([name, union]) =>
          union && (
            <div
              key={name}
              data-testid={name}
              style={{
                position: 'absolute',
                left: onScreenX(union.x) - 3,
                top: onScreenY(union.y) - 3,
                width: onScreenX(union.w) + 6,
                height: onScreenY(union.h) + 6,
                border: '1.5px dashed #1d4ed8',
                borderRadius: 3,
                zIndex: 2,
              }}
            />
          )
        )}
        {/* Smart Alignment Snap Guides Overlay */}
        {interactive && guides.length > 0 && (() => {
          const strokePx = 1.5;
          const dashUnit = 5;
          const tickPx = 4;
          return (
            <svg
              data-testid="snap-guides-overlay"
              width={preset.viewportW * scale}
              height={preset.viewportH * scale}
              style={{ position: 'absolute', left: 0, top: 0, zIndex: 1, overflow: 'visible' }}
              aria-hidden="true"
            >
              {guides.map((g) => {
                const isSlide = g.kind === 'slide';
                const color = isSlide ? '#60a5fa' : '#38bdf8';
                const dash = isSlide ? `${dashUnit} ${dashUnit * 0.75}` : undefined;
                const key = `${g.axis}-${g.position}-${g.kind}`;
                if (g.axis === 'x') {
                  const x = onScreenX(g.position);
                  const y1 = onScreenY(g.from);
                  const y2 = onScreenY(g.to);
                  return (
                    <g key={key} data-snap-axis="x" data-snap-kind={g.kind}>
                      <line
                        x1={x}
                        y1={y1}
                        x2={x}
                        y2={y2}
                        stroke={color}
                        strokeWidth={strokePx}
                        strokeDasharray={dash}
                      />
                      {!isSlide && (
                        <>
                          <line x1={x - tickPx} y1={y1} x2={x + tickPx} y2={y1} stroke={color} strokeWidth={strokePx} />
                          <line x1={x - tickPx} y1={y2} x2={x + tickPx} y2={y2} stroke={color} strokeWidth={strokePx} />
                        </>
                      )}
                    </g>
                  );
                }
                const y = onScreenY(g.position);
                const x1 = onScreenX(g.from);
                const x2 = onScreenX(g.to);
                return (
                  <g key={key} data-snap-axis="y" data-snap-kind={g.kind}>
                    <line
                      x1={x1}
                      y1={y}
                      x2={x2}
                      y2={y}
                      stroke={color}
                      strokeWidth={strokePx}
                      strokeDasharray={dash}
                    />
                    {!isSlide && (
                      <>
                        <line x1={x1} y1={y - tickPx} x2={x1} y2={y + tickPx} stroke={color} strokeWidth={strokePx} />
                        <line x1={x2} y1={y - tickPx} x2={x2} y2={y + tickPx} stroke={color} strokeWidth={strokePx} />
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          );
        })()}
      </div>
      {menu && (menu.subject === 'cells' || getMenu) && (
        <RightClickMenu at={menu.at} groups={getMenu?.(menu.subject, menu.place) ?? []} onClose={closeMenu}>
          {menu.subject === 'cells' && <div ref={setRowsSlot} />}
        </RightClickMenu>
      )}
      {/* On top of the page, because it can start beside the slide */}
      {selecting &&
        createPortal(
          <div
            data-testid="selection-box"
            style={{
              position: 'fixed',
              left: selecting.left,
              top: selecting.top,
              width: selecting.width,
              height: selecting.height,
              border: '1px solid #1d4ed8',
              backgroundColor: 'rgba(29, 78, 216, 0.1)',
              pointerEvents: 'none',
              zIndex: 40,
            }}
          />,
          document.body
        )}
      {/* Not for one text box that is only selected: it would cover the neighbors, and the side panel has the same tools */}
      {interactive && onEdit && words.look && (typing || selectedElements.length > 1) && !live && !selecting && !menu && (
        <TextToolbar
          look={words.look}
          deckColors={deckColors}
          getBox={boxOfSelection}
          getArea={() => containerRef.current && scrollAreaOf(containerRef.current)}
          onEdit={words.change}
        />
      )}
    </div>
  );
}
