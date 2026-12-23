import { clamp, round3 } from './convertUtils.ts';
import type { SlideData, SlideElement, TableElement } from './types.ts';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface ElementBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  limit: number;
  /** Set while the last step is still growing, such as one session of typing. */
  group?: string;
}

export const MIN_ELEMENT_SIZE_IN = 0.08;
export const DEFAULT_NUDGE_IN = 0.05;
export const SHIFT_NUDGE_IN = 0.2;

export function applyDragDelta(
  start: ElementBounds,
  dxIn: number,
  dyIn: number,
  slideW: number,
  slideH: number
): ElementBounds {
  const maxX = Math.max(0, slideW - Math.min(start.w, slideW));
  const maxY = Math.max(0, slideH - Math.min(start.h, slideH));
  return {
    x: round3(clamp(start.x + dxIn, 0, maxX)),
    y: round3(clamp(start.y + dyIn, 0, maxY)),
    w: round3(start.w),
    h: round3(start.h),
  };
}

export function applyResizeHandle(
  start: ElementBounds,
  handle: ResizeHandle,
  dxIn: number,
  dyIn: number,
  slideW: number,
  slideH: number,
  options?: { minSizeIn?: number; lockAspectRatio?: boolean; isLine?: boolean }
): ElementBounds {
  const minSize = options?.minSizeIn ?? MIN_ELEMENT_SIZE_IN;
  const isLine = Boolean(options?.isLine);

  let left = start.x;
  let right = start.x + start.w;
  let top = start.y;
  let bottom = start.y + start.h;

  const movesW = handle.includes('w');
  const movesE = handle.includes('e');
  const movesN = handle.includes('n');
  const movesS = handle.includes('s');

  if (movesW) {
    const maxLeft = isLine ? right : right - minSize;
    left = clamp(start.x + dxIn, 0, maxLeft);
  }
  if (movesE) {
    const minRight = isLine ? left : left + minSize;
    right = clamp(start.x + start.w + dxIn, minRight, slideW);
  }
  if (movesN) {
    const maxTop = isLine ? bottom : bottom - minSize;
    top = clamp(start.y + dyIn, 0, maxTop);
  }
  if (movesS) {
    const minBottom = isLine ? top : top + minSize;
    bottom = clamp(start.y + start.h + dyIn, minBottom, slideH);
  }

  let x = left;
  let y = top;
  let w = isLine ? Math.max(0, right - left) : Math.max(minSize, right - left);
  let h = isLine ? Math.max(0, bottom - top) : Math.max(minSize, bottom - top);

  if (options?.lockAspectRatio && !isLine && start.w > 0 && start.h > 0 && (movesW || movesE) && (movesN || movesS)) {
    const ratio = start.w / start.h;
    const scaleX = w / start.w;
    const scaleY = h / start.h;
    if (Math.abs(scaleX - 1) >= Math.abs(scaleY - 1)) {
      const nextH = clamp(w / ratio, minSize, slideH);
      const nextW = nextH * ratio;
      if (movesN) y = clamp(bottom - nextH, 0, slideH - nextH);
      if (movesW) x = clamp(right - nextW, 0, slideW - nextW);
      w = nextW;
      h = nextH;
    } else {
      const nextW = clamp(h * ratio, minSize, slideW);
      const nextH = nextW / ratio;
      if (movesW) x = clamp(right - nextW, 0, slideW - nextW);
      if (movesN) y = clamp(bottom - nextH, 0, slideH - nextH);
      w = nextW;
      h = nextH;
    }
  }

  return {
    x: round3(clamp(x, 0, slideW)),
    y: round3(clamp(y, 0, slideH)),
    w: round3(clamp(w, isLine ? 0 : minSize, slideW)),
    h: round3(clamp(h, isLine ? 0 : minSize, slideH)),
  };
}

export function applyArrowNudge(
  el: Pick<SlideElement, 'x' | 'y' | 'w' | 'h'>,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown',
  shiftKey: boolean,
  slideW: number,
  slideH: number
): ElementBounds {
  const step = shiftKey ? SHIFT_NUDGE_IN : DEFAULT_NUDGE_IN;
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
  return applyDragDelta(el, dx, dy, slideW, slideH);
}

/**
 * The column widths and row heights that fill the box of a table. The box is the size that the user
 * sees and changes; the stored widths and heights only say how to share it.
 */
export function fitTableToBox(
  table: Pick<TableElement, 'w' | 'h' | 'colWidthsIn' | 'rowHeightsIn'>
): Pick<TableElement, 'colWidthsIn' | 'rowHeightsIn'> {
  const share = (sizes: number[], total: number) => {
    const sum = sizes.reduce((a, b) => a + b, 0);
    return sum > 0 ? sizes.map((size) => (size * total) / sum) : sizes;
  };
  return { colWidthsIn: share(table.colWidthsIn, table.w), rowHeightsIn: share(table.rowHeightsIn, table.h) };
}

export function createHistory<T>(initial: T, limit = 50): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
    limit: Math.max(1, limit),
  };
}

let steps = 0;

/** A name for one step of Undo. */
export function newStep(): string {
  steps += 1;
  return `step-${steps}`;
}

/**
 * Names the steps of quick changes, such as a held arrow key or a color that is still being chosen.
 * The same kind of change again within the pause belongs to the same step.
 */
export function createStepNamer(pauseMs = 1000): (kind: string, now: number) => string {
  let last = { kind: '', at: 0, step: '' };
  return (kind, now) => {
    const goesOn = last.step !== '' && kind === last.kind && now - last.at < pauseMs;
    last = { kind, at: now, step: goesOn ? last.step : newStep() };
    return last.step;
  };
}

/** Changes with the same `group`, one after the other, are one step for Undo. No change is no step. */
export function pushHistory<T>(history: HistoryState<T>, next: T, group?: string): HistoryState<T> {
  if (next === history.present) return history;
  if (group !== undefined && group === history.group) return { ...history, present: next };
  const nextPast = [...history.past, history.present];
  const trimmed = nextPast.length > history.limit ? nextPast.slice(nextPast.length - history.limit) : nextPast;
  return {
    past: trimmed,
    present: next,
    future: [],
    limit: history.limit,
    group,
  };
}

export function undoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, history.limit),
    limit: history.limit,
  };
}

export function redoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present].slice(-history.limit),
    present: next,
    future: history.future.slice(1),
    limit: history.limit,
  };
}

/** Changes objects of one slide. Gives the same deck back when no object changed. */
export function changeElements(
  slides: SlideData[],
  slideIndex: number,
  change: (el: SlideElement) => SlideElement
): SlideData[] {
  const slide = slides[slideIndex];
  if (!slide) return slides;
  const elements = slide.elements.map(change);
  if (elements.every((el, i) => el === slide.elements[i])) return slides;
  return slides.map((other) => (other === slide ? { ...slide, elements } : other));
}

function isSameSlide(a: SlideData, b: SlideData): boolean {
  // `index` only says where the slide is
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((key) => key !== 'index')) as Set<keyof SlideData>;
  return [...keys].every((key) => a[key] === b[key]);
}

/** Where the user must look to see what Undo or Redo changed. `shown`: the slide on the screen. */
export function placeOfChange(
  before: SlideData[],
  after: SlideData[],
  shown: number
): { slideIndex: number; elementIds: string[] } {
  const old = new Map(before.map((slide) => [slide.id, slide]));
  const changed = after.flatMap((slide, i) => {
    const was = old.get(slide.id);
    return was && isSameSlide(was, slide) ? [] : [i];
  });
  const shownId = before[shown]?.id;
  const shownNow = after.findIndex((slide) => slide.id === shownId);
  if (changed.length === 0) {
    // Slides were moved or removed. If the shown one is gone, the slide before it is the nearest
    return { slideIndex: shownNow >= 0 ? shownNow : Math.max(0, Math.min(shown, after.length) - 1), elementIds: [] };
  }
  if (changed.length > 1) return { slideIndex: changed.includes(shownNow) ? shownNow : changed[0], elementIds: [] };
  const was = old.get(after[changed[0]].id);
  const oldElements = new Set(was?.elements);
  return {
    slideIndex: changed[0],
    elementIds: was ? after[changed[0]].elements.filter((el) => !oldElements.has(el)).map((el) => el.id) : [],
  };
}

export function boundsEqual(a: ElementBounds, b: ElementBounds, eps = 0.001): boolean {
  return (
    Math.abs(a.x - b.x) < eps &&
    Math.abs(a.y - b.y) < eps &&
    Math.abs(a.w - b.w) < eps &&
    Math.abs(a.h - b.h) < eps
  );
}

export type AlignAction = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
export type DistributeAction = 'horizontal' | 'vertical';
export type AlignTarget = 'selection' | 'slide';

export interface ElementBoundsEntry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes the union bounding box of one or more elements.
 */
export function computeSelectionBounds(items: ElementBoundsEntry[]): ElementBounds | null {
  if (items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.w);
    maxY = Math.max(maxY, item.y + item.h);
  }
  return {
    x: round3(minX),
    y: round3(minY),
    w: round3(Math.max(0, maxX - minX)),
    h: round3(Math.max(0, maxY - minY)),
  };
}

/**
 * Aligns selected elements by edges or centers relative to either their shared
 * selection bounds or the full slide canvas. Single-element alignment always
 * aligns to the slide.
 */
export function alignElements(
  items: ElementBoundsEntry[],
  action: AlignAction,
  slideW: number,
  slideH: number,
  target: AlignTarget = 'selection'
): Map<string, ElementBounds> {
  const result = new Map<string, ElementBounds>();
  if (items.length === 0) return result;

  const useSlide = target === 'slide' || items.length === 1;
  const ref = useSlide
    ? { x: 0, y: 0, w: slideW, h: slideH }
    : computeSelectionBounds(items)!;

  for (const item of items) {
    let x = item.x;
    let y = item.y;
    const maxX = Math.max(0, slideW - Math.min(item.w, slideW));
    const maxY = Math.max(0, slideH - Math.min(item.h, slideH));

    switch (action) {
      case 'left':
        x = ref.x;
        break;
      case 'centerX':
        x = ref.x + (ref.w - item.w) / 2;
        break;
      case 'right':
        x = ref.x + ref.w - item.w;
        break;
      case 'top':
        y = ref.y;
        break;
      case 'centerY':
        y = ref.y + (ref.h - item.h) / 2;
        break;
      case 'bottom':
        y = ref.y + ref.h - item.h;
        break;
    }

    result.set(item.id, {
      x: round3(clamp(x, 0, maxX)),
      y: round3(clamp(y, 0, maxY)),
      w: round3(item.w),
      h: round3(item.h),
    });
  }

  return result;
}

/**
 * Distributes 3+ elements evenly along the horizontal or vertical axis while
 * keeping the outermost elements anchored in place.
 */
export function distributeElements(
  items: ElementBoundsEntry[],
  axis: DistributeAction,
  slideW: number,
  slideH: number
): Map<string, ElementBounds> {
  const result = new Map<string, ElementBounds>();
  if (items.length < 3) {
    for (const item of items) {
      result.set(item.id, {
        x: round3(item.x),
        y: round3(item.y),
        w: round3(item.w),
        h: round3(item.h),
      });
    }
    return result;
  }

  if (axis === 'horizontal') {
    const sorted = [...items].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const spanStart = first.x;
    const spanEnd = Math.max(spanStart, last.x + last.w);
    const totalW = sorted.reduce((sum, item) => sum + item.w, 0);
    const gap = (spanEnd - spanStart - totalW) / (sorted.length - 1);

    if (gap >= 0) {
      let cursor = spanStart;
      for (const item of sorted) {
        const maxX = Math.max(0, slideW - Math.min(item.w, slideW));
        result.set(item.id, {
          x: round3(clamp(cursor, 0, maxX)),
          y: round3(item.y),
          w: round3(item.w),
          h: round3(item.h),
        });
        cursor += item.w + gap;
      }
    } else {
      // Fallback when elements overlap: space centers evenly between first and last center
      const startCenter = first.x + first.w / 2;
      const endCenter = last.x + last.w / 2;
      const step = (endCenter - startCenter) / (sorted.length - 1);
      sorted.forEach((item, idx) => {
        const maxX = Math.max(0, slideW - Math.min(item.w, slideW));
        const targetX = startCenter + step * idx - item.w / 2;
        result.set(item.id, {
          x: round3(clamp(targetX, 0, maxX)),
          y: round3(item.y),
          w: round3(item.w),
          h: round3(item.h),
        });
      });
    }
    return result;
  }

  // Vertical distribution
  const sorted = [...items].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const spanStart = first.y;
  const spanEnd = Math.max(spanStart, last.y + last.h);
  const totalH = sorted.reduce((sum, item) => sum + item.h, 0);
  const gap = (spanEnd - spanStart - totalH) / (sorted.length - 1);

  if (gap >= 0) {
    let cursor = spanStart;
    for (const item of sorted) {
      const maxY = Math.max(0, slideH - Math.min(item.h, slideH));
      result.set(item.id, {
        x: round3(item.x),
        y: round3(clamp(cursor, 0, maxY)),
        w: round3(item.w),
        h: round3(item.h),
      });
      cursor += item.h + gap;
    }
  } else {
    const startCenter = first.y + first.h / 2;
    const endCenter = last.y + last.h / 2;
    const step = (endCenter - startCenter) / (sorted.length - 1);
    sorted.forEach((item, idx) => {
      const maxY = Math.max(0, slideH - Math.min(item.h, slideH));
      const targetY = startCenter + step * idx - item.h / 2;
      result.set(item.id, {
        x: round3(item.x),
        y: round3(clamp(targetY, 0, maxY)),
        w: round3(item.w),
        h: round3(item.h),
      });
    });
  }
  return result;
}

/**
 * One-click smart layout polish: detects whether selected elements form a horizontal
 * row or a vertical stack, aligns them along their cross-axis center, and evenly
 * distributes them along their primary axis when 3+ elements are selected.
 */
export function autoAlignAndDistribute(
  items: ElementBoundsEntry[],
  slideW: number,
  slideH: number
): { updates: Map<string, ElementBounds>; orientation: 'row' | 'column' | 'slide' } {
  if (items.length === 0) {
    return { updates: new Map(), orientation: 'slide' };
  }
  if (items.length === 1) {
    const centeredX = alignElements(items, 'centerX', slideW, slideH, 'slide');
    const item = items[0];
    const cx = centeredX.get(item.id)!;
    const centeredXY = alignElements([{ id: item.id, ...cx }], 'centerY', slideW, slideH, 'slide');
    return { updates: centeredXY, orientation: 'slide' };
  }

  const centersX = items.map((i) => i.x + i.w / 2);
  const centersY = items.map((i) => i.y + i.h / 2);
  const spreadX = Math.max(...centersX) - Math.min(...centersX);
  const spreadY = Math.max(...centersY) - Math.min(...centersY);

  if (spreadX >= spreadY) {
    // Horizontal row: align middle vertically, then distribute evenly horizontally
    const aligned = alignElements(items, 'centerY', slideW, slideH, 'selection');
    const alignedItems = items.map((item) => ({ id: item.id, ...aligned.get(item.id)! }));
    const distributed =
      alignedItems.length >= 3
        ? distributeElements(alignedItems, 'horizontal', slideW, slideH)
        : aligned;
    return { updates: distributed, orientation: 'row' };
  }

  // Vertical stack: align center horizontally, then distribute evenly vertically
  const aligned = alignElements(items, 'centerX', slideW, slideH, 'selection');
  const alignedItems = items.map((item) => ({ id: item.id, ...aligned.get(item.id)! }));
  const distributed =
    alignedItems.length >= 3
      ? distributeElements(alignedItems, 'vertical', slideW, slideH)
      : aligned;
  return { updates: distributed, orientation: 'column' };
}

export interface SnapGuide {
  axis: 'x' | 'y';
  /** Position along the guide's perpendicular axis in inches (x for vertical line, y for horizontal line). */
  position: number;
  /** Start coordinate along the guide line in inches. */
  from: number;
  /** End coordinate along the guide line in inches. */
  to: number;
  kind: 'slide' | 'element';
}

export const DEFAULT_SNAP_THRESHOLD_IN = 0.12;

interface SnapTarget {
  pos: number;
  from: number;
  to: number;
  kind: 'slide' | 'element';
}

function collectBestAxisSnap(
  anchors: number[],
  targets: SnapTarget[],
  thresholdIn: number
): { delta: number; snappedPos: number } | null {
  let bestAbs = thresholdIn + 1e-6;
  let best: { delta: number; snappedPos: number } | null = null;

  for (const target of targets) {
    for (const anchor of anchors) {
      const diff = target.pos - anchor;
      const abs = Math.abs(diff);
      if (abs < bestAbs || (Math.abs(abs - bestAbs) < 1e-6 && target.kind === 'slide')) {
        bestAbs = abs;
        best = { delta: diff, snappedPos: target.pos };
      }
    }
  }
  return best;
}

function buildGuidesForSnappedAxis(
  axis: 'x' | 'y',
  snappedAnchors: number[],
  crossFrom: number,
  crossTo: number,
  targets: SnapTarget[],
  slideCrossSpan: number,
  matchEps = 0.004
): SnapGuide[] {
  const byPos = new Map<string, SnapGuide>();

  for (const anchor of snappedAnchors) {
    for (const target of targets) {
      if (Math.abs(target.pos - anchor) > matchEps) continue;
      const pos = round3(target.pos);
      const key = String(pos);
      const nextFrom = target.kind === 'slide' ? 0 : Math.min(crossFrom, target.from);
      const nextTo = target.kind === 'slide' ? slideCrossSpan : Math.max(crossTo, target.to);
      const existing = byPos.get(key);
      if (existing) {
        existing.from = round3(Math.min(existing.from, nextFrom));
        existing.to = round3(Math.max(existing.to, nextTo));
        if (target.kind === 'slide') existing.kind = 'slide';
      } else {
        byPos.set(key, {
          axis,
          position: pos,
          from: round3(nextFrom),
          to: round3(nextTo),
          kind: target.kind,
        });
      }
    }
  }

  return Array.from(byPos.values());
}

/** Lines to snap to: the edges and the middle of the slide, and the edges of the other objects. */
function snapTargets(axis: 'x' | 'y', candidates: ElementBoundsEntry[], slideW: number, slideH: number): SnapTarget[] {
  const [size, across] = axis === 'x' ? [slideW, slideH] : [slideH, slideW];
  return [
    ...[0, size / 2, size].map((pos): SnapTarget => ({ pos, from: 0, to: across, kind: 'slide' })),
    ...candidates.flatMap((c) => {
      const [start, length, from, to] = axis === 'x' ? [c.x, c.w, c.y, c.y + c.h] : [c.y, c.h, c.x, c.x + c.w];
      return [start, start + length].map((pos): SnapTarget => ({ pos, from, to, kind: 'element' }));
    }),
  ];
}

export interface EdgeSnap {
  position: number;
  /** Empty when nothing is near. */
  guides: SnapGuide[];
}

/**
 * Snaps one edge or line that the user drags, while the rest of the object stays.
 * `cross`: from where to where the edge runs. `sameMargin`: a place that leaves equal margins on the slide.
 * `onlyObjects`: for a line inside an object. The middle of the slide means nothing to it.
 */
export function snapEdge(
  axis: 'x' | 'y',
  position: number,
  cross: { from: number; to: number },
  candidates: ElementBoundsEntry[],
  slideW: number,
  slideH: number,
  { sameMargin, onlyObjects }: { sameMargin?: number; onlyObjects?: boolean } = {}
): EdgeSnap {
  const across = axis === 'x' ? slideH : slideW;
  const targets = snapTargets(axis, candidates, slideW, slideH).filter((target) => !onlyObjects || target.kind === 'element');
  if (sameMargin !== undefined) targets.push({ pos: sameMargin, from: 0, to: across, kind: 'slide' });
  const snap = collectBestAxisSnap([position], targets, DEFAULT_SNAP_THRESHOLD_IN);
  if (!snap) return { position, guides: [] };
  return {
    position: snap.snappedPos,
    guides: buildGuidesForSnappedAxis(axis, [snap.snappedPos], cross.from, cross.to, targets, across),
  };
}

/** Snaps the edges that a resize handle moves. */
export function snapResize(
  bounds: ElementBounds,
  handle: ResizeHandle,
  candidates: ElementBoundsEntry[],
  slideW: number,
  slideH: number
): { bounds: ElementBounds; guides: SnapGuide[] } {
  const edge = { w: bounds.x, e: bounds.x + bounds.w, n: bounds.y, s: bounds.y + bounds.h };
  const moved = (['w', 'e', 'n', 's'] as const).filter((side) => handle.includes(side));
  const snapOf = (side: 'n' | 's' | 'w' | 'e') =>
    side === 'w' || side === 'e'
      ? snapEdge('x', edge[side], { from: edge.n, to: edge.s }, candidates, slideW, slideH, { sameMargin: slideW - edge[side === 'w' ? 'e' : 'w'] })
      : snapEdge('y', edge[side], { from: edge.w, to: edge.e }, candidates, slideW, slideH);

  for (const side of moved) {
    const before = edge[side];
    edge[side] = snapOf(side).position;
    const length = side === 'w' || side === 'e' ? edge.e - edge.w : edge.s - edge.n;
    if (length < MIN_ELEMENT_SIZE_IN) edge[side] = before;
  }
  return {
    bounds: { x: round3(edge.w), y: round3(edge.n), w: round3(edge.e - edge.w), h: round3(edge.s - edge.n) },
    guides: moved.flatMap((side) => {
      const { position, guides } = snapOf(side);
      return position === edge[side] ? guides : [];
    }),
  };
}

/**
 * Computes snapped element bounds and active alignment guide lines for a dragged
 * element against slide edges/centers and other visible slide elements.
 */
export function computeSnapGuides(
  proposed: ElementBounds,
  candidates: ElementBoundsEntry[],
  slideW: number,
  slideH: number,
  thresholdIn = DEFAULT_SNAP_THRESHOLD_IN
): { bounds: ElementBounds; guides: SnapGuide[] } {
  const xTargets: SnapTarget[] = [
    { pos: 0, from: 0, to: slideH, kind: 'slide' },
    { pos: slideW / 2, from: 0, to: slideH, kind: 'slide' },
    { pos: slideW, from: 0, to: slideH, kind: 'slide' },
  ];
  const yTargets: SnapTarget[] = [
    { pos: 0, from: 0, to: slideW, kind: 'slide' },
    { pos: slideH / 2, from: 0, to: slideW, kind: 'slide' },
    { pos: slideH, from: 0, to: slideW, kind: 'slide' },
  ];

  for (const c of candidates) {
    const cRight = c.x + c.w;
    const cBottom = c.y + c.h;
    xTargets.push(
      { pos: c.x, from: c.y, to: cBottom, kind: 'element' },
      { pos: c.x + c.w / 2, from: c.y, to: cBottom, kind: 'element' },
      { pos: cRight, from: c.y, to: cBottom, kind: 'element' }
    );
    yTargets.push(
      { pos: c.y, from: c.x, to: cRight, kind: 'element' },
      { pos: c.y + c.h / 2, from: c.x, to: cRight, kind: 'element' },
      { pos: cBottom, from: c.x, to: cRight, kind: 'element' }
    );
  }

  const maxX = Math.max(0, slideW - Math.min(proposed.w, slideW));
  const maxY = Math.max(0, slideH - Math.min(proposed.h, slideH));

  const xAnchors = [proposed.x, proposed.x + proposed.w / 2, proposed.x + proposed.w];
  const yAnchors = [proposed.y, proposed.y + proposed.h / 2, proposed.y + proposed.h];

  const xSnap = collectBestAxisSnap(xAnchors, xTargets, thresholdIn);
  const ySnap = collectBestAxisSnap(yAnchors, yTargets, thresholdIn);

  const snappedX = round3(clamp(proposed.x + (xSnap?.delta ?? 0), 0, maxX));
  const snappedY = round3(clamp(proposed.y + (ySnap?.delta ?? 0), 0, maxY));

  const snappedBounds: ElementBounds = {
    x: snappedX,
    y: snappedY,
    w: round3(proposed.w),
    h: round3(proposed.h),
  };

  const guides: SnapGuide[] = [];
  if (xSnap) {
    guides.push(
      ...buildGuidesForSnappedAxis(
        'x',
        [snappedBounds.x, snappedBounds.x + snappedBounds.w / 2, snappedBounds.x + snappedBounds.w],
        snappedBounds.y,
        snappedBounds.y + snappedBounds.h,
        xTargets,
        slideH
      )
    );
  }
  if (ySnap) {
    guides.push(
      ...buildGuidesForSnappedAxis(
        'y',
        [snappedBounds.y, snappedBounds.y + snappedBounds.h / 2, snappedBounds.y + snappedBounds.h],
        snappedBounds.x,
        snappedBounds.x + snappedBounds.w,
        yTargets,
        slideW
      )
    );
  }

  return { bounds: snappedBounds, guides };
}

export const SIDEBAR_WIDTH_BOUNDS = {
  left: { default: 220, min: 150, max: 420 },
  right: { default: 296, min: 220, max: 520 },
} as const;

/**
 * Clamps a sidebar panel width to safe drag-resize bounds rounded to whole pixels.
 */
export function clampSidebarWidth(widthPx: number, minPx: number, maxPx: number): number {
  if (!Number.isFinite(widthPx)) return minPx;
  return Math.round(clamp(widthPx, minPx, maxPx));
}
