import { clamp } from './convertUtils.ts';

/** The rules for zoom and for scrolling the slide. All in pixels of the screen. Zoom never changes the slide itself. */

/** At a zoom of 100%, as in PowerPoint. */
export const PX_PER_IN = 96;
/** 1 is the real size. */
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

/** The height at the bottom right that belongs to the zoom control. The slide can always be scrolled out from under it. */
export const CONTROL_ROOM_PX = 44;

export interface Size {
  w: number;
  h: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The grey area around the slide. */
export interface Room extends Size {
  /** The smallest margin around the slide. */
  pad: number;
  /** The height of the line above the slide. */
  head: number;
}

export interface StageLayout {
  scale: number;
  slide: Size;
  /** The place for the slide. It is never smaller than the slide at Fit, so the line above it stays where it is. */
  sheet: Size;
  /** Around the line and the sheet. The same at every zoom above Fit: then any point can stay under the mouse. */
  margin: { left: number; top: number; bottom: number };
  /** The width of the line above the slide. */
  headWidth: number;
  /** The top left corner of the slide, before any scrolling. */
  at: Point;
}

/** `full`: the slide at 100%. `zoom`: null is Fit, the full slide in the room that is there. */
export function layoutStage(room: Room, full: Size, zoom: number | null): StageLayout {
  const ratio = full.w / full.h;
  const free = { w: room.w - 2 * room.pad, h: room.h - room.head - room.pad - Math.max(room.pad, CONTROL_ROOM_PX) };
  const widest = Math.min(free.w, free.h * ratio, full.w * MAX_ZOOM);
  // An even number, so that the slide starts on a full pixel
  const fitWidth = Math.max(2, 2 * Math.floor(widest / 2 + 0.001));
  const fit = { w: fitWidth, h: fitWidth / ratio };
  const scale = zoom ?? fitWidth / full.w;
  const slide = zoom === null ? fit : { w: full.w * zoom, h: full.h * zoom };
  const sheet = { w: Math.max(fit.w, slide.w), h: Math.max(fit.h, slide.h) };

  const rest = Math.max(0, room.h - room.head - fit.h);
  const left = Math.max(0, (room.w - fit.w) / 2);
  const top = Math.floor(Math.max(0, Math.min(rest / 2, rest - CONTROL_ROOM_PX)));
  return {
    scale,
    slide,
    sheet,
    margin: { left, top, bottom: rest - top },
    headWidth: fit.w,
    at: { x: left + (sheet.w - slide.w) / 2, y: top + room.head + (sheet.h - slide.h) / 2 },
  };
}

/**
 * `place`: the point of the slide at the top left of the view. Gives back the place after a zoom by `factor` that
 * leaves the same part of the slide under `point`.
 */
export function keepPoint(place: Point, point: Point, factor: number): Point {
  return { x: (place.x + point.x) * factor - point.x, y: (place.y + point.y) * factor - point.y };
}

/** In a very small window, Fit can be under the smallest zoom. Then zooming out does nothing. */
const limitZoom = (wanted: number, now: number) => clamp(wanted, Math.min(MIN_ZOOM, now), MAX_ZOOM);

/** The next step of Ctrl + and Ctrl −. What shows as 100% counts as 100%. */
export function nextZoom(now: number, by: 1 | -1): number {
  return by === 1 ? (STEPS.find((step) => step > now * 1.005) ?? MAX_ZOOM) : (STEPS.findLast((step) => step < now * 0.995) ?? Math.min(MIN_ZOOM, now));
}

/** `pixels`: how far the wheel turned. A pinch on a trackpad arrives as a wheel too, and there it says how far the fingers went. */
export function zoomByWheel(now: number, pixels: number, isPinch: boolean): number {
  const power = isPinch ? clamp(pixels, -20, 20) / 100 : pixels * 0.0015;
  return limitZoom(now * Math.exp(-power), now);
}

/** How far to scroll so that a box can be seen. Nothing, if it can be seen already. */
export function scrollToShow(box: Box, view: Box): Point {
  const along = (from: number, to: number, start: number, end: number) => {
    const size = end - start;
    const margin = Math.min(CONTROL_ROOM_PX, size / 4);
    const [first, last] = [start + margin, end - margin];
    if (to - from <= last - first) return from < first ? from - first : to > last ? to - last : 0;
    // Larger than the view: it is enough that it fills most of it
    if (Math.min(to, end) - Math.max(from, start) >= size / 2) return 0;
    return from > start ? from - first : to - last;
  };
  return { x: along(box.left, box.right, view.left, view.right), y: along(box.top, box.bottom, view.top, view.bottom) };
}

const EDGE_PX = 32;
const FASTEST_PX = 1400;

/**
 * How fast the slide scrolls while the user drags something to the edge, in pixels for one second.
 * `moved`: how far the pointer went since the press. What starts near an edge and goes away from it does not scroll.
 */
export function edgeSpeed(at: number, start: number, end: number, moved: number): number {
  const depth = moved < 0 ? start + EDGE_PX - at : moved > 0 ? at - (end - EDGE_PX) : 0;
  return depth <= 0 ? 0 : Math.sign(moved) * FASTEST_PX * Math.min(1, depth / (3 * EDGE_PX));
}
