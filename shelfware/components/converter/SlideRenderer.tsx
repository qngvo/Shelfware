import { useEffect, useRef, useState } from 'react';
import { ASPECT_PRESETS, rgbToCss, round2 } from '@/lib/converter/convertUtils';
import {
  applyDragDelta,
  applyResizeHandle,
  boundsEqual,
  computeSelectionBounds,
  computeSnapGuides,
  fitTableToBox,
  type ElementBounds,
  type ElementBoundsEntry,
  type ResizeHandle,
  type SnapGuide,
} from '@/lib/converter/editorUtils';
import { growOneLineBox, plainText, readTypedRuns, runsToTypeIn } from '@/lib/converter/editText';
import { previewFontStack } from '@/lib/converter/fonts';
import { ChartPreview } from './ChartPreview';
import { SlideTextEditor } from './SlideTextEditor';
import type {
  AspectRatioKey,
  BorderStyle,
  SlideData,
  SlideElement,
  TableCellData,
  TableElement,
  TextElement,
  TextRun,
} from '@/lib/converter/types';

interface SlideRendererProps {
  slide: SlideData;
  aspectRatio: AspectRatioKey;
  selectedElementIds?: string[];
  showBoxes?: boolean;
  interactive?: boolean;
  onSelectElement?: (id: string | null, opts?: { additive?: boolean }) => void;
  onCommitBounds?: (id: string, bounds: ElementBounds) => void;
  onStartTyping?: () => void;
  /** Runs on every key. All changes with the same `sessionId` are one step for Undo. */
  onType?: (id: string, sessionId: string, updater: (el: SlideElement) => SlideElement) => void;
  className?: string;
}

/** The text box or table cell that the user types in. */
interface TypingSession {
  id: string;
  /** The element before the first key. */
  start: TextElement | TableElement;
  cell?: { row: number; col: number };
  point?: { x: number; y: number };
}

interface DragSession {
  mode: 'drag' | 'resize';
  elementId: string;
  handle?: ResizeHandle;
  startClientX: number;
  startClientY: number;
  startBounds: ElementBounds;
  currentBounds: ElementBounds;
  hasMoved: boolean;
  isLine: boolean;
  isImage: boolean;
  snapCandidates: ElementBoundsEntry[];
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

const BOX_COLORS: Record<SlideElement['kind'], string> = {
  text: '#1d4ed8',
  shape: '#0f766e',
  table: '#7c3aed',
  chart: '#0284c7',
  image: '#b45309',
  line: '#475569',
  blank: '#94a3b8',
};

function tableBorderCss(border: BorderStyle | undefined, ptToPx: (pt: number) => number): string {
  if (!border) return 'none';
  const style = border.dash === 'solid' ? 'solid' : 'dashed';
  return `${Math.max(1, ptToPx(border.widthPt))}px ${style} #${border.color}`;
}

export function SlideRenderer({
  slide,
  aspectRatio,
  selectedElementIds = [],
  showBoxes = false,
  interactive = false,
  onSelectElement,
  onCommitBounds,
  onStartTyping,
  onType,
  className = '',
}: SlideRendererProps) {
  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const dragSessionRef = useRef<DragSession | null>(null);
  const suppressClickRef = useRef(false);
  const [livePreview, setLivePreview] = useState<{
    elementId: string;
    bounds: ElementBounds;
    mode: 'drag' | 'resize';
    guides: SnapGuide[];
  } | null>(null);

  const [typing, setTyping] = useState<TypingSession | null>(null);

  const scaleRef = useRef(scale);
  const presetRef = useRef(preset);
  const onCommitBoundsRef = useRef(onCommitBounds);
  useEffect(() => {
    scaleRef.current = scale;
    presetRef.current = preset;
    onCommitBoundsRef.current = onCommitBounds;
  }, [scale, preset, onCommitBounds]);

  useEffect(() => {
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
  }, [preset.viewportW]);

  useEffect(() => {
    if (!interactive) return;

    const handlePointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      const dxPx = e.clientX - session.startClientX;
      const dyPx = e.clientY - session.startClientY;
      if (!session.hasMoved && Math.hypot(dxPx, dyPx) < 3) return;
      session.hasMoved = true;

      const activeScale = Math.max(0.05, scaleRef.current);
      const p = presetRef.current;
      const dxIn = (dxPx / activeScale) * (p.widthIn / p.viewportW);
      const dyIn = (dyPx / activeScale) * (p.heightIn / p.viewportH);

      const rawBounds =
        session.mode === 'drag'
          ? applyDragDelta(session.startBounds, dxIn, dyIn, p.widthIn, p.heightIn)
          : applyResizeHandle(
              session.startBounds,
              session.handle || 'se',
              dxIn,
              dyIn,
              p.widthIn,
              p.heightIn,
              {
                isLine: session.isLine,
                lockAspectRatio: session.isImage && e.shiftKey,
              }
            );

      const snapped =
        session.mode === 'drag' && !e.altKey
          ? computeSnapGuides(rawBounds, session.snapCandidates, p.widthIn, p.heightIn)
          : { bounds: rawBounds, guides: [] as SnapGuide[] };

      session.currentBounds = snapped.bounds;
      setLivePreview({
        elementId: session.elementId,
        bounds: snapped.bounds,
        mode: session.mode,
        guides: snapped.guides,
      });
    };

    const handlePointerUp = () => {
      const session = dragSessionRef.current;
      if (!session) return;
      dragSessionRef.current = null;
      setLivePreview(null);
      if (session.hasMoved && !boundsEqual(session.startBounds, session.currentBounds)) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 50);
        onCommitBoundsRef.current?.(session.elementId, session.currentBounds);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [interactive]);

  const startDrag = (e: React.PointerEvent, el: SlideElement) => {
    if (!interactive || !onCommitBounds || e.button !== 0) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      // Let click handler toggle multi-selection cleanly without starting a drag
      return;
    }
    e.stopPropagation();
    const alreadyMultiSelected = selectedElementIds.length > 1 && selectedElementIds.includes(el.id);
    if (!alreadyMultiSelected) {
      onSelectElement?.(el.id, { additive: false });
    }
    const snapCandidates: ElementBoundsEntry[] = slide.elements
      .filter((item) => !item.hidden && item.id !== el.id)
      .map((item) => ({ id: item.id, x: item.x, y: item.y, w: item.w, h: item.h }));
    dragSessionRef.current = {
      mode: 'drag',
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBounds: { x: el.x, y: el.y, w: el.w, h: el.h },
      currentBounds: { x: el.x, y: el.y, w: el.w, h: el.h },
      hasMoved: false,
      isLine: el.kind === 'line',
      isImage: el.kind === 'image',
      snapCandidates,
    };
  };

  const startResize = (e: React.PointerEvent, el: SlideElement, handle: ResizeHandle) => {
    if (!interactive || !onCommitBounds || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragSessionRef.current = {
      mode: 'resize',
      elementId: el.id,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBounds: { x: el.x, y: el.y, w: el.w, h: el.h },
      currentBounds: { x: el.x, y: el.y, w: el.w, h: el.h },
      hasMoved: false,
      isLine: el.kind === 'line',
      isImage: el.kind === 'image',
      snapCandidates: [],
    };
  };

  const drawCellRuns = (cell: TableCellData, runs: TextRun[]) =>
    runs.map((run, runIdx) => (
      <span
        key={runIdx}
        data-run={runIdx}
        style={{
          fontWeight: run.bold ? 700 : 400,
          fontStyle: run.italic ? 'italic' : 'normal',
          textDecoration:
            [run.underline && 'underline', run.strike && 'line-through']
              .filter(Boolean)
              .join(' ') || undefined,
          color: `#${run.color ?? cell.color}`,
          fontSize: `${ptToPx(run.fontSizePt ?? cell.fontSizePt) * (run.script ? 0.66 : 1)}px`,
          verticalAlign: run.script,
          lineHeight: run.script ? 0 : undefined,
          backgroundColor: run.highlight ? `#${run.highlight}` : undefined,
          fontFamily: previewFontStack(run.fontFace ?? cell.fontFace),
        }}
      >
        {run.text}
        {run.breakLine && <br />}
      </span>
    ));

  const sorted = [...slide.elements].filter((e) => !e.hidden).sort((a, b) => a.zIndex - b.zIndex);
  const selectedIdSet = new Set(interactive ? selectedElementIds : []);
  const selectedElements = interactive ? sorted.filter((e) => selectedIdSet.has(e.id)) : [];
  const selectedEl = selectedElements.length === 1 ? selectedElements[0] : null;

  const getEffectiveBounds = (el: SlideElement): ElementBounds =>
    livePreview && livePreview.elementId === el.id
      ? livePreview.bounds
      : { x: el.x, y: el.y, w: el.w, h: el.h };

  const inToPxX = (inches: number) => (inches / preset.widthIn) * preset.viewportW;
  const inToPxY = (inches: number) => (inches / preset.heightIn) * preset.viewportH;
  const ptToPx = (pt: number) => (pt * (preset.viewportW / preset.widthIn)) / 72;

  const startTyping = (
    e: React.MouseEvent | React.KeyboardEvent,
    start: TypingSession['start'],
    cell?: TypingSession['cell']
  ) => {
    if (!interactive || !onType) return;
    e.preventDefault();
    e.stopPropagation();
    const point = 'clientX' in e ? { x: e.clientX, y: e.clientY } : undefined;
    onStartTyping?.();
    setTyping({ id: `${start.id}@${e.timeStamp}`, start, cell, point });
  };

  /** The place and size a text box needs for the text in it, so that PowerPoint shows the same lines. */
  const fitBoxToText = (start: TextElement, content: HTMLElement) => {
    const { whiteSpace, width } = content.style;
    content.style.whiteSpace = 'pre';
    content.style.width = 'max-content';
    const textWidthIn = ((content.offsetWidth + 1) / preset.viewportW) * preset.widthIn;
    const box = growOneLineBox(start, textWidthIn, preset.widthIn);
    content.style.whiteSpace = box.noWrap ? 'pre' : 'pre-wrap';
    content.style.width = `${inToPxX(box.w)}px`;
    const textHeightIn = (content.offsetHeight / preset.viewportH) * preset.heightIn;
    content.style.whiteSpace = whiteSpace;
    content.style.width = width;
    return { ...box, h: Math.max(start.h, round2(textHeightIn)) };
  };

  const typeInTextBox = (session: TypingSession, editor: HTMLElement) => {
    const { start } = session;
    const content = editor.parentElement;
    if (start.kind !== 'text' || !content) return;
    const runs = readTypedRuns(editor, start.runs);
    const box = fitBoxToText(start, content);
    const label = plainText(runs).trim().slice(0, 34) || 'Text box';
    onType?.(start.id, session.id, (el) => (el.kind === 'text' ? { ...el, ...box, runs, label } : el));
  };

  const typeInCell = (session: TypingSession, editor: HTMLElement) => {
    const { start, cell } = session;
    if (!cell || start.kind !== 'table') return;
    const runs = readTypedRuns(editor, runsToTypeIn(start, cell.row, cell.col));
    const text = plainText(runs);
    onType?.(start.id, session.id, (el) =>
      el.kind === 'table'
        ? {
            ...el,
            rows: el.rows.map((row, r) =>
              r === cell.row ? row.map((c, i) => (i === cell.col ? { ...c, text, runs } : c)) : row
            ),
          }
        : el
    );
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden select-none ${className}`}
      style={{
        aspectRatio: `${preset.viewportW} / ${preset.viewportH}`,
        backgroundColor: `#${slide.background.color || 'FFFFFF'}`,
      }}
      onClick={(e) => {
        if (interactive && e.target === e.currentTarget && onSelectElement) {
          onSelectElement(null);
        }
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
        onClick={(e) => {
          if (interactive && e.target === e.currentTarget && onSelectElement) {
            onSelectElement(null);
          }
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
          const session = interactive && typing?.start.id === el.id ? typing : null;
          const outlineColor = BOX_COLORS[el.kind];

          // While the user types, the keys and clicks belong to the text, not to the box around it
          const interactiveProps = interactive && !session
            ? {
                role: 'button' as const,
                tabIndex: 0,
                'aria-pressed': isSelected,
                'aria-label': `Select ${el.kind}: ${el.label || el.id}`,
                onPointerDown: (e: React.PointerEvent) => startDrag(e, el),
                onClick: (e: React.MouseEvent) => {
                  e.stopPropagation();
                  if (suppressClickRef.current) return;
                  onSelectElement?.(el.id, {
                    additive: e.shiftKey || e.metaKey || e.ctrlKey,
                  });
                },
                onDoubleClick: (e: React.MouseEvent) => {
                  if (el.kind === 'text') startTyping(e, el);
                },
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === 'Enter' && isSelected && el.kind === 'text') {
                    startTyping(e, el);
                  } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectElement?.(el.id, {
                      additive: e.shiftKey || e.metaKey || e.ctrlKey,
                    });
                  }
                },
              }
            : {};

          const selectionOutline = isSelected
            ? `2px solid #1d4ed8`
            : showBoxes
              ? `1px dashed ${outlineColor}`
              : undefined;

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
                  outline: selectionOutline,
                  outlineOffset: isSelected ? '2px' : '0px',
                }}
              />
            );
          }

          if (el.kind === 'line') {
            const strokePx = Math.max(1, ptToPx(el.widthPt));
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
                    outline: selectionOutline,
                    outlineOffset: '2px',
                  }}
                />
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
                  outline: selectionOutline,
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
                  outline: selectionOutline,
                  outlineOffset: isSelected ? '2px' : '0px',
                }}
              >
                <ChartPreview chart={el} />
                {isSelected && interactive && (
                  <span className="pointer-events-none absolute top-1 left-1 whitespace-nowrap rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-xs">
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
                  outline: selectionOutline,
                  outlineOffset: isSelected ? '2px' : '0px',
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
            const { colWidthsIn, rowHeightsIn } = fitTableToBox({ ...el, w: eff.w, h: eff.h });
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
                  minHeight: height,
                  outline: selectionOutline,
                  outlineOffset: isSelected ? '2px' : '0px',
                }}
              >
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    tableLayout: 'fixed',
                  }}
                >
                  <colgroup>
                    {colWidthsIn.map((cw, idx) => (
                      <col key={idx} style={{ width: `${(cw / Math.max(0.1, eff.w)) * 100}%` }} />
                    ))}
                  </colgroup>
                  <tbody>
                    {el.rows.map((row, rIdx) => (
                      <tr key={rIdx} style={{ height: `${ptToPx((rowHeightsIn[rIdx] ?? 0) * 72)}px` }}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            colSpan={cell.colspan}
                            rowSpan={cell.rowspan}
                            onDoubleClick={(e) => startTyping(e, el, { row: rIdx, col: cIdx })}
                            style={{
                              boxSizing: 'border-box',
                              padding: `${ptToPx(cell.paddingPt.top)}px ${ptToPx(cell.paddingPt.right)}px ${ptToPx(cell.paddingPt.bottom)}px ${ptToPx(cell.paddingPt.left)}px`,
                              fontSize: `${ptToPx(cell.fontSizePt)}px`,
                              fontFamily: previewFontStack(cell.fontFace),
                              fontWeight: cell.bold ? 700 : 400,
                              fontStyle: cell.italic ? 'italic' : 'normal',
                              color: `#${cell.color}`,
                              backgroundColor: cell.fill ? rgbToCss(cell.fill) : undefined,
                              writingMode: cell.textDirection
                                ? cell.textDirection === 'vert270'
                                  ? 'sideways-lr'
                                  : 'vertical-rl'
                                : undefined,
                              textAlign: cell.align,
                              verticalAlign: cell.valign,
                              borderTop: tableBorderCss(cell.borders.top, ptToPx),
                              borderRight: tableBorderCss(cell.borders.right, ptToPx),
                              borderBottom: tableBorderCss(cell.borders.bottom, ptToPx),
                              borderLeft: tableBorderCss(cell.borders.left, ptToPx),
                              lineHeight: cell.lineSpacingPt ? `${ptToPx(cell.lineSpacingPt)}px` : 1.2,
                              whiteSpace: 'pre-wrap',
                            }}
                          >
                            {session?.cell?.row === rIdx && session.cell.col === cIdx ? (
                              <SlideTextEditor
                                key={session.id}
                                label="Table cell text"
                                point={session.point}
                                onType={(editor) => typeInCell(session, editor)}
                                onDone={() => setTyping(null)}
                              >
                                {drawCellRuns(cell, runsToTypeIn(el, rIdx, cIdx))}
                              </SlideTextEditor>
                            ) : (
                              drawCellRuns(cell, cell.runs)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          // Text element
          const displayAlign = el.align === 'justify' ? 'justify' : el.align;
          const justifyContent =
            el.valign === 'middle' ? 'center' : el.valign === 'bottom' ? 'flex-end' : 'flex-start';
          const text = el.runs.map((run, idx) =>
            run.breakLine ? (
              <br key={idx} />
            ) : (
              <span
                key={idx}
                data-run={idx}
                style={{
                  fontWeight: (run.bold ?? el.bold) ? 700 : 400,
                  fontStyle: (run.italic ?? el.italic) ? 'italic' : 'normal',
                  textDecoration: [
                    run.underline ? 'underline' : '',
                    run.strike ? 'line-through' : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined,
                  color: run.color ? `#${run.color}` : `#${el.color}`,
                  fontSize: run.fontSizePt ? `${ptToPx(run.fontSizePt)}px` : undefined,
                  fontFamily: previewFontStack(run.fontFace || el.fontFace),
                  letterSpacing: run.letterSpacingPt ? `${ptToPx(run.letterSpacingPt)}px` : undefined,
                }}
              >
                {run.text}
              </span>
            )
          );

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
                outline: selectionOutline,
                outlineOffset: isSelected ? '2px' : '0px',
                backgroundColor: el.fill ? rgbToCss(el.fill) : undefined,
                wordBreak: 'normal',
                overflowWrap: el.noWrap ? 'normal' : 'break-word',
              }}
            >
              <div style={{ whiteSpace: el.noWrap ? 'pre' : 'pre-wrap' }}>
                {el.bullet === 'bullet' && (
                  <span style={{ marginRight: '8px' }} aria-hidden="true">•</span>
                )}
                {el.bullet === 'number' && (
                  <span style={{ marginRight: '8px' }} aria-hidden="true">1.</span>
                )}
                {session ? (
                  <SlideTextEditor
                    key={session.id}
                    label="Slide text"
                    inline={Boolean(el.bullet)}
                    point={session.point}
                    onType={(editor) => typeInTextBox(session, editor)}
                    onDone={() => setTyping(null)}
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

        {/* Selection Resize Handles Overlay (only when interactive + editable) */}
        {interactive && onCommitBounds && selectedEl && !typing && (() => {
          const b = getEffectiveBounds(selectedEl);
          const left = inToPxX(b.x);
          const top = inToPxY(b.y);
          const isLine = selectedEl.kind === 'line';
          const width = Math.max(isLine ? 4 : 6, inToPxX(b.w));
          const height = Math.max(isLine ? 4 : 6, inToPxY(b.h));
          const handleSizePx = Math.round(9 / Math.max(0.25, scale));
          const handles = isLine
            ? selectedEl.orientation === 'vertical'
              ? BOX_HANDLES.filter((h) => h.id === 'n' || h.id === 's')
              : BOX_HANDLES.filter((h) => h.id === 'w' || h.id === 'e')
            : BOX_HANDLES;
          const isActiveDrag = livePreview?.elementId === selectedEl.id;

          return (
            <div
              data-testid="selection-handles-overlay"
              className="pointer-events-none absolute"
              style={{
                left,
                top: isLine && selectedEl.orientation === 'horizontal' ? top - 2 : top,
                width,
                height: isLine && selectedEl.orientation === 'horizontal' ? 4 : height,
                zIndex: 9999,
              }}
            >
              {!(isActiveDrag && livePreview?.mode === 'drag') && handles.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  data-handle={h.id}
                  aria-label={`Resize ${selectedEl.label || selectedEl.kind} ${h.label}`}
                  // eslint-disable-next-line react-hooks/refs -- runs on pointer down, not while drawing
                  onPointerDown={(e) => startResize(e, selectedEl, h.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto absolute rounded-[2px] border border-blue-700 bg-white shadow-xs hover:bg-blue-50 focus:outline-none"
                  style={{
                    width: `${handleSizePx}px`,
                    height: `${handleSizePx}px`,
                    left: `${h.xPct}%`,
                    top: `${h.yPct}%`,
                    transform: 'translate(-50%, -50%)',
                    cursor: h.cursor,
                  }}
                />
              ))}

              {isActiveDrag && (
                <span
                  data-testid="live-bounds-readout"
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-0.5 font-mono text-white shadow-md tabular-nums"
                  style={{
                    bottom: `-${Math.round(28 / Math.max(0.25, scale))}px`,
                    fontSize: `${Math.round(11 / Math.max(0.25, scale))}px`,
                  }}
                >
                  {round2(b.x)}&quot;, {round2(b.y)}&quot; · {round2(b.w)} × {round2(b.h)}&quot;
                </span>
              )}
            </div>
          );
        })()}
        {/* Union bounding outline for 2+ selected elements */}
        {interactive && selectedElements.length >= 2 && (() => {
          const union = computeSelectionBounds(
            selectedElements.map((el) => ({ id: el.id, ...getEffectiveBounds(el) }))
          );
          if (!union) return null;
          return (
            <div
              data-testid="multi-selection-outline"
              className="pointer-events-none absolute"
              style={{
                left: inToPxX(union.x) - 4,
                top: inToPxY(union.y) - 4,
                width: inToPxX(union.w) + 8,
                height: inToPxY(union.h) + 8,
                border: `${Math.max(1, Math.round(1.5 / Math.max(0.25, scale)))}px dashed #1d4ed8`,
                borderRadius: '4px',
                zIndex: 9998,
              }}
            />
          );
        })()}
        {/* Smart Alignment Snap Guides Overlay */}
        {interactive && livePreview && livePreview.guides.length > 0 && (() => {
          const strokePx = 1.5 / Math.max(0.25, scale);
          const dashUnit = 5 / Math.max(0.25, scale);
          const tickPx = 4 / Math.max(0.25, scale);
          return (
            <svg
              data-testid="snap-guides-overlay"
              width={preset.viewportW}
              height={preset.viewportH}
              className="pointer-events-none absolute top-0 left-0"
              style={{ zIndex: 9997, overflow: 'visible' }}
              aria-hidden="true"
            >
              {livePreview.guides.map((g) => {
                const isSlide = g.kind === 'slide';
                const color = isSlide ? '#60a5fa' : '#38bdf8';
                const dash = isSlide ? `${dashUnit} ${dashUnit * 0.75}` : undefined;
                const key = `${g.axis}-${g.position}-${g.kind}`;
                if (g.axis === 'x') {
                  const x = inToPxX(g.position);
                  const y1 = inToPxY(g.from);
                  const y2 = inToPxY(g.to);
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
                const y = inToPxY(g.position);
                const x1 = inToPxX(g.from);
                const x2 = inToPxX(g.to);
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
    </div>
  );
}
