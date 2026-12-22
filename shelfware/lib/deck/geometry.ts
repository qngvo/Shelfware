import type { Bounds } from "./types.ts";

/** Pure position maths for the editor, all in inches. Slide = the area { x: 0, y: 0, w, h }. */

export interface Area {
  w: number;
  h: number;
}

export interface Placed extends Bounds {
  id: string;
}

export type BoundsById = Map<string, Bounds>;
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export type AlignEdge = "left" | "center" | "right" | "top" | "middle" | "bottom";

export const MIN_SIZE_IN = 0.08;
export const NUDGE_IN = 0.05;
export const BIG_NUDGE_IN = 0.25;
export const SNAP_IN = 0.08;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function rounded(b: Bounds): Bounds {
  return { x: round3(b.x), y: round3(b.y), w: round3(b.w), h: round3(b.h) };
}

export function unionOf(items: Bounds[]): Bounds {
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  return {
    x,
    y,
    w: Math.max(...items.map((i) => i.x + i.w)) - x,
    h: Math.max(...items.map((i) => i.y + i.h)) - y,
  };
}

/** Moves items together. They stop at the slide edge as one block, so their spacing never changes. */
export function moveBy(items: Placed[], dx: number, dy: number, slide: Area): BoundsById {
  if (items.length === 0) return new Map();
  const all = unionOf(items);
  const stepX = clamp(dx, Math.min(0, -all.x), Math.max(0, slide.w - (all.x + all.w)));
  const stepY = clamp(dy, Math.min(0, -all.y), Math.max(0, slide.h - (all.y + all.h)));
  return new Map(items.map((i) => [i.id, rounded({ x: i.x + stepX, y: i.y + stepY, w: i.w, h: i.h })]));
}

export function resizeBy(
  start: Bounds,
  handle: Handle,
  dx: number,
  dy: number,
  slide: Area,
  options: { keepRatio?: boolean; minSize?: number } = {},
): Bounds {
  const min = options.minSize ?? MIN_SIZE_IN;
  let left = start.x;
  let right = start.x + start.w;
  let top = start.y;
  let bottom = start.y + start.h;

  if (handle.includes("w")) left = clamp(left + dx, Math.min(0, start.x), right - min);
  if (handle.includes("e")) right = clamp(right + dx, left + min, Math.max(slide.w, right));
  if (handle.includes("n")) top = clamp(top + dy, Math.min(0, start.y), bottom - min);
  if (handle.includes("s")) bottom = clamp(bottom + dy, top + min, Math.max(slide.h, bottom));

  if (options.keepRatio && handle.length === 2 && start.w > 0 && start.h > 0) {
    const scale = Math.min((right - left) / start.w, (bottom - top) / start.h);
    const w = start.w * scale;
    const h = start.h * scale;
    if (handle.includes("w")) left = right - w;
    else right = left + w;
    if (handle.includes("n")) top = bottom - h;
    else bottom = top + h;
  }
  return rounded({ x: left, y: top, w: right - left, h: bottom - top });
}

/** One item aligns to the slide. Several items align to each other. */
export function align(items: Placed[], edge: AlignEdge, slide: Area): BoundsById {
  if (items.length === 0) return new Map();
  const ref = items.length === 1 ? { x: 0, y: 0, w: slide.w, h: slide.h } : unionOf(items);
  return new Map(
    items.map((i) => {
      let { x, y } = i;
      if (edge === "left") x = ref.x;
      if (edge === "center") x = ref.x + (ref.w - i.w) / 2;
      if (edge === "right") x = ref.x + ref.w - i.w;
      if (edge === "top") y = ref.y;
      if (edge === "middle") y = ref.y + (ref.h - i.h) / 2;
      if (edge === "bottom") y = ref.y + ref.h - i.h;
      return [i.id, rounded({ x, y, w: i.w, h: i.h })];
    }),
  );
}

/** Equal gaps between items. The first and last stay where they are. */
export function distribute(items: Placed[], direction: "horizontal" | "vertical"): BoundsById {
  if (items.length < 3) return new Map(items.map((i) => [i.id, rounded(i)]));
  const start = (i: Bounds) => (direction === "horizontal" ? i.x : i.y);
  const size = (i: Bounds) => (direction === "horizontal" ? i.w : i.h);
  const sorted = [...items].sort((a, b) => start(a) + size(a) / 2 - (start(b) + size(b) / 2));
  const last = sorted[sorted.length - 1];
  const span = start(last) + size(last) - start(sorted[0]);
  const gap = (span - sorted.reduce((sum, i) => sum + size(i), 0)) / (sorted.length - 1);

  let cursor = start(sorted[0]);
  return new Map(
    sorted.map((i) => {
      const at = cursor;
      cursor += size(i) + gap;
      return [i.id, rounded(direction === "horizontal" ? { ...i, x: at } : { ...i, y: at })];
    }),
  );
}

export interface SnapGuide {
  /** "x" = a vertical guide at this x; "y" = a horizontal guide at this y. */
  axis: "x" | "y";
  at: number;
}

/** How far to shift a moving block so an edge or centre lines up with the slide or another item. */
export function snap(
  moving: Bounds,
  others: Bounds[],
  slide: Area,
  threshold = SNAP_IN,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const best = (anchors: number[], targets: number[]) => {
    let found: { delta: number; at: number } | null = null;
    for (const at of targets) {
      for (const anchor of anchors) {
        const delta = at - anchor;
        if (Math.abs(delta) <= threshold && (!found || Math.abs(delta) < Math.abs(found.delta))) {
          found = { delta, at };
        }
      }
    }
    return found;
  };
  const thirds = (start: number, size: number) => [start, start + size / 2, start + size];

  const x = best(thirds(moving.x, moving.w), [
    ...thirds(0, slide.w),
    ...others.flatMap((o) => thirds(o.x, o.w)),
  ]);
  const y = best(thirds(moving.y, moving.h), [
    ...thirds(0, slide.h),
    ...others.flatMap((o) => thirds(o.y, o.h)),
  ]);
  const guides: SnapGuide[] = [];
  if (x) guides.push({ axis: "x", at: x.at });
  if (y) guides.push({ axis: "y", at: y.at });
  return { dx: x?.delta ?? 0, dy: y?.delta ?? 0, guides };
}
