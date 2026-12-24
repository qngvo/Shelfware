import { clamp, round3 } from './convertUtils.ts';
import type { ElementBounds, ElementBoundsEntry, ResizeHandle } from './editorUtils.ts';

/** The rules for moving and resizing objects, one or many. All in inches on the slide. */

export const MIN_ELEMENT_SIZE_IN = 0.08;
/** How much of an object must stay on the slide. Nothing outside the slide can be seen, so nothing may get lost there. */
const VISIBLE_STRIP_IN = 0.25;
const NUDGE_IN = 0.05;
const FINE_NUDGE_IN = 0.01;
const KEY_RESIZE_IN = 0.1;
const FINE_KEY_RESIZE_IN = 0.02;

interface SlideSize {
  w: number;
  h: number;
}

/** The moves in one direction that leave a strip of the object on the slide. */
function roomToMove(start: number, size: number, slideSize: number): [number, number] {
  const strip = Math.min(VISIBLE_STRIP_IN, size);
  return [strip - (start + size), slideSize - strip - start];
}

/**
 * Moves objects as one. The first one that reaches its limit stops all, so the space between them stays the same.
 * A hidden one goes along and stops nothing: nobody could see why.
 */
export function moveTogether(
  items: ElementBoundsEntry[],
  dx: number,
  dy: number,
  slide: SlideSize
): Map<string, ElementBounds> {
  const limited = (wanted: number, rooms: Array<[number, number]>) =>
    // Zero is always allowed: an object can be off the slide already
    clamp(wanted, Math.min(0, Math.max(...rooms.map(([min]) => min))), Math.max(0, Math.min(...rooms.map(([, max]) => max))));
  const shown = items.filter((item) => !item.hidden);
  const limiting = shown.length > 0 ? shown : items;
  const byX = limited(dx, limiting.map((item) => roomToMove(item.x, item.w, slide.w)));
  const byY = limited(dy, limiting.map((item) => roomToMove(item.y, item.h, slide.h)));
  return new Map(
    items.map(({ id, x, y, w, h }) => [id, { x: round3(x + byX), y: round3(y + byY), w: round3(w), h: round3(h) }])
  );
}

/**
 * The step of a key at this zoom. Zoomed in, it is less of the slide and looks the same on the screen, or an object
 * would jump. It is a full number of `unitIn`: places have three decimals, and a rest would change the space
 * between objects bit by bit.
 */
function keyStep(stepIn: number, zoom: number, unitIn: number): number {
  return round3(Math.max(1, Math.round(stepIn / Math.max(1, zoom) / unitIn)) * unitIn);
}

/** The step of an arrow key. `zoom`: 1 is 100%. */
export function nudgeBy(key: string, isFine: boolean, zoom = 1): { dx: number; dy: number } {
  const step = keyStep(isFine ? FINE_NUDGE_IN : NUDGE_IN, zoom, 0.001);
  return {
    dx: key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0,
    dy: key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0,
  };
}

export interface ResizeRules {
  /** The smallest part of the old size that is allowed. See `minScaleOf`. */
  minScale: { x: number; y: number };
  /** Corners only: width and height change by the same part. */
  keepRatio?: boolean;
  /** The middle stays where it is, in place of the opposite edge. */
  fromCenter?: boolean;
}

/** The frame after a resize square was dragged by `dx`, `dy`. */
export function resizeBox(
  start: ElementBounds,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  { minScale, keepRatio, fromCenter }: ResizeRules
): ElementBounds {
  const sideX = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sideY = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const speed = fromCenter ? 2 : 1;
  let w = Math.max(start.w * minScale.x, start.w + sideX * dx * speed);
  let h = Math.max(start.h * minScale.y, start.h + sideY * dy * speed);
  if (keepRatio && sideX && sideY && start.w > 0 && start.h > 0) {
    const scale = Math.max(w / start.w, h / start.h, minScale.x, minScale.y);
    w = start.w * scale;
    h = start.h * scale;
  }
  const fixed = (from: number, before: number, now: number, side: number) =>
    fromCenter ? from + (before - now) / 2 : side === -1 ? from + before - now : from;
  return {
    x: round3(fixed(start.x, start.w, w, sideX)),
    y: round3(fixed(start.y, start.h, h, sideY)),
    w: round3(w),
    h: round3(h),
  };
}

/** The frame after Shift and an arrow key, as in PowerPoint: right is wider, up is taller, and the middle stays. */
export function resizeByKey(
  start: ElementBounds,
  key: string,
  isFine: boolean,
  { minScale, keepRatio, zoom = 1 }: Pick<ResizeRules, 'minScale' | 'keepRatio'> & { zoom?: number }
): ElementBounds {
  const isWide = key === 'ArrowLeft' || key === 'ArrowRight';
  const size = isWide ? start.w : start.h;
  // A flat line has no height to change
  if (size <= 0) return start;
  // Half of it goes to each side
  const by = keyStep(isFine ? FINE_KEY_RESIZE_IN : KEY_RESIZE_IN, zoom, 0.002) * (key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1);
  const part = by / size;
  const change = (length: number, isChanged: boolean) => (isChanged ? (length * part) / 2 : 0);
  return resizeBox(start, 'se', change(start.w, isWide || Boolean(keepRatio)), change(start.h, !isWide || Boolean(keepRatio)), {
    minScale,
    keepRatio,
    fromCenter: true,
  });
}

/** How small a frame can get before one of the objects in it is too small to use. */
export function minScaleOf(items: ElementBounds[]): { x: number; y: number } {
  // A line has no height, or no width: nothing to keep there
  const of = (size: number) => (size > 0 ? Math.min(1, MIN_ELEMENT_SIZE_IN / size) : 0);
  return { x: Math.max(...items.map((item) => of(item.w))), y: Math.max(...items.map((item) => of(item.h))) };
}

/** Fits objects into a new frame, places and sizes. Text keeps its size, as in PowerPoint. */
export function scaleTogether(
  items: ElementBoundsEntry[],
  from: ElementBounds,
  to: ElementBounds
): Map<string, ElementBounds> {
  const scaleX = from.w > 0 ? to.w / from.w : 1;
  const scaleY = from.h > 0 ? to.h / from.h : 1;
  return new Map(
    items.map(({ id, x, y, w, h }) => [
      id,
      {
        x: round3(to.x + (x - from.x) * scaleX),
        y: round3(to.y + (y - from.y) * scaleY),
        w: round3(w * scaleX),
        h: round3(h * scaleY),
      },
    ])
  );
}

export function staysOnSlide(box: ElementBounds, slide: SlideSize): boolean {
  const hasStrip = (start: number, size: number, slideSize: number) => {
    const [min, max] = roomToMove(start, size, slideSize);
    return min <= 0.001 && max >= -0.001;
  };
  return hasStrip(box.x, box.w, slide.w) && hasStrip(box.y, box.h, slide.h);
}

/** An object as the user sees it. */
export interface VisibleBox extends ElementBoundsEntry {
  /** A diagonal line fills only a small part of its box. `down`: from the top left to the bottom right. */
  slant?: 'down' | 'up';
}

/** The objects that a box touches. One corner is enough. */
export function itemsTouched(box: ElementBounds, items: VisibleBox[]): string[] {
  const [right, bottom] = [box.x + box.w, box.y + box.h];
  const isTouched = ({ x, y, w, h, slant }: VisibleBox) => {
    if (x >= right || x + w <= box.x || y >= bottom || y + h <= box.y) return false;
    if (!slant) return true;
    // Where the line is at the left and the right side of the box
    const heightAt = (at: number) => (slant === 'down' ? y + ((at - x) / w) * h : y + h - ((at - x) / w) * h);
    const [from, to] = [heightAt(Math.max(x, box.x)), heightAt(Math.min(x + w, right))];
    return Math.min(from, to) < bottom && Math.max(from, to) > box.y;
  };
  return items.filter(isTouched).map((item) => item.id);
}
