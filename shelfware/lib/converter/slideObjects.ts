import { round3 } from './convertUtils.ts';
import { boundsEqual, computeSelectionBounds, type ElementBounds } from './editorUtils.ts';
import { textColorOn } from './pieChart.ts';
import { moveTogether, staysOnSlide } from './transform.ts';
import type { ImageElement, SlideData, SlideElement, TextElement } from './types.ts';

/** The rules for new objects on a slide, and for which one lies on top. */

interface SlideSize {
  w: number;
  h: number;
}
interface Place {
  x: number;
  y: number;
}

/** How far a copy moves aside when the same object lies in its place already. */
export const ASIDE_IN = 0.2;
/** A picture on the screen has 96 pixels for one inch, also in PowerPoint. */
const PX_PER_IN = 96;
const NEW_TEXT_PT = 18;

export const newObjectId = () => `object-${crypto.randomUUID()}`;

// ---------------------------------------------------------------- order

/** From back to front. The slide, the layers panel and the PowerPoint file all follow this. */
export function drawOrder(elements: SlideElement[]): SlideElement[] {
  return [...elements].sort((a, b) => a.zIndex - b.zIndex);
}

export type OrderChange = 'toFront' | 'forward' | 'backward' | 'toBack';

/** Moves each chosen object past the next one that can be seen and is not chosen itself. */
function stepUp(list: SlideElement[], isChosen: (el: SlideElement) => boolean): SlideElement[] {
  const next = [...list];
  for (let i = next.length - 2; i >= 0; i--) {
    if (!isChosen(next[i])) continue;
    let to = i + 1;
    while (to < next.length && next[to].hidden && !isChosen(next[to])) to += 1;
    if (to === next.length || isChosen(next[to])) continue;
    next.splice(to, 0, ...next.splice(i, 1));
  }
  return next;
}

/** Gives the same list back when nothing changes. */
export function changeOrder(elements: SlideElement[], ids: string[], change: OrderChange): SlideElement[] {
  const before = drawOrder(elements);
  const isChosen = (el: SlideElement) => ids.includes(el.id);
  const chosen = before.filter(isChosen);
  const others = before.filter((el) => !isChosen(el));
  const after =
    change === 'toFront' ? [...others, ...chosen]
    : change === 'toBack' ? [...chosen, ...others]
    : change === 'forward' ? stepUp(before, isChosen)
    : stepUp([...before].reverse(), isChosen).reverse();
  if (after.every((el, i) => el === before[i])) return elements;

  // A chosen object takes the level of the one below it. Between equal levels the place in the list decides,
  // so the other objects keep theirs
  const result: SlideElement[] = [];
  for (const el of after) {
    result.push(isChosen(el) ? { ...el, zIndex: result.at(-1)?.zIndex ?? others[0].zIndex } : el);
  }
  return result;
}

export function addOnTop(elements: SlideElement[], objects: SlideElement[]): SlideElement[] {
  const ordered = drawOrder(elements);
  const top = ordered.at(-1)?.zIndex ?? 1;
  return [...ordered, ...objects.map((el) => ({ ...el, zIndex: top }))];
}

/** The object that Tab goes to. `by`: 1 is towards the front, -1 towards the back. */
export function nextObject(elements: SlideElement[], ids: string[], by: 1 | -1): string | null {
  const order = drawOrder(elements).filter((el) => !el.hidden);
  if (order.length === 0) return null;
  const chosen = order.flatMap((el, i) => (ids.includes(el.id) ? [i] : []));
  const from = by === 1 ? (chosen.at(-1) ?? -1) : (chosen[0] ?? 0);
  return order[(from + by + order.length) % order.length].id;
}

// ---------------------------------------------------------------- copies

export function copyOf(objects: SlideElement[]): SlideElement[] {
  return drawOrder(objects).map((el) => ({ ...el, id: newObjectId() }));
}

export function placeAt(objects: SlideElement[], places: Map<string, ElementBounds>): SlideElement[] {
  return objects.map((el) => ({ ...el, ...places.get(el.id) }));
}

/** Where new objects go: their own place, or a little aside if the same objects lie there already. */
export function freePlace(objects: SlideElement[], others: SlideElement[], slide: SlideSize): SlideElement[] {
  let placed = objects;
  const frame = computeSelectionBounds(objects);
  // From a slide of another size
  if (frame && objects.some((el) => !staysOnSlide(el, slide))) {
    const back = (start: number, size: number, slideSize: number) => Math.max(0, Math.min(start, slideSize - size)) - start;
    const [dx, dy] = [back(frame.x, frame.w, slide.w), back(frame.y, frame.h, slide.h)];
    placed = objects.map((el) => ({ ...el, x: round3(el.x + dx), y: round3(el.y + dy) }));
  }
  const isCovered = (el: SlideElement) => others.some((other) => other.kind === el.kind && boundsEqual(other, el));
  while (placed.some(isCovered)) {
    const next = placeAt(placed, moveTogether(placed, ASIDE_IN, ASIDE_IN, slide));
    if (next.every((el, i) => boundsEqual(el, placed[i]))) break;
    placed = next;
  }
  return placed;
}

// ---------------------------------------------------------------- new objects

/** The font of most of the text. */
function mainFont(slides: SlideData[]): string | undefined {
  const letters = new Map<string, number>();
  for (const el of slides.flatMap((slide) => slide.elements)) {
    if (el.kind !== 'text') continue;
    const count = el.runs.reduce((sum, run) => sum + run.text.length, 0);
    letters.set(el.fontFace, (letters.get(el.fontFace) ?? 0) + count);
  }
  return [...letters].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The color that lies at a place on the slide. */
function colorAt(slide: SlideData, { x, y }: Place): string {
  const under = drawOrder(slide.elements).findLast(
    (el) => !el.hidden && (el.kind === 'shape' || el.kind === 'text') && (el.fill?.alpha ?? 0) > 0.5 && x >= el.x && x <= el.x + el.w && y >= el.y && y <= el.y + el.h
  );
  return ((under?.kind === 'shape' || under?.kind === 'text') && under.fill?.hex) || slide.background.color || 'FFFFFF';
}

const NEW_TEXT_BOX = { w: 2, h: round3((NEW_TEXT_PT * 1.25) / 72) };

/** Where a new text box covers nothing, as near to the middle of the slide as possible. A panel may lie behind it. */
export function emptySpot(elements: SlideElement[], slide: SlideSize): Place {
  const { w, h } = NEW_TEXT_BOX;
  const middle = { x: round3((slide.w - w) / 2), y: round3((slide.h - h) / 2) };
  const isEmpty = ({ x, y }: Place) =>
    !elements.some((el) => {
      const isBehind = el.kind === 'shape' && el.x <= x && el.y <= y && el.x + el.w >= x + w && el.y + el.h >= y + h;
      return !el.hidden && !isBehind && el.x < x + w && el.x + el.w > x && el.y < y + h && el.y + el.h > y;
    });
  const spots: Place[] = [];
  const step = 0.25;
  for (let i = -Math.floor(middle.x / step); i <= middle.x / step; i++) {
    for (let j = -Math.floor(middle.y / step); j <= middle.y / step; j++) spots.push({ x: round3(middle.x + i * step), y: round3(middle.y + j * step) });
  }
  const distance = (spot: Place) => Math.hypot(spot.x - middle.x, spot.y - middle.y);
  return spots.sort((a, b) => distance(a) - distance(b)).find(isEmpty) ?? middle;
}

/** An empty text box. `at`: its top left corner. It gets wider while the user types, as in PowerPoint. */
export function newTextBox(slides: SlideData[], slideIndex: number, at: Place, size: SlideSize): TextElement {
  const { w, h } = NEW_TEXT_BOX;
  const x = Math.max(0, Math.min(at.x, size.w - w));
  const y = Math.max(0, Math.min(at.y, size.h - h));
  const slide = slides[slideIndex];
  return {
    id: newObjectId(), kind: 'text', label: 'Text box',
    x: round3(x), y: round3(y), w, h, zIndex: 1,
    runs: [{ text: '' }], align: 'left', valign: 'top', noWrap: true,
    fontFace: mainFont([slide]) ?? mainFont(slides) ?? 'Arial',
    fontSizePt: NEW_TEXT_PT,
    color: textColorOn(colorAt(slide, { x: x + w / 2, y: y + h / 2 })),
  };
}

export interface PictureFile {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  name: string;
}

/** `middle`: where the middle of the picture goes. */
export function newPicture({ dataUrl, widthPx, heightPx, name }: PictureFile, middle: Place, size: SlideSize): ImageElement {
  const scale = Math.min(1 / PX_PER_IN, size.w / widthPx, size.h / heightPx);
  const [w, h] = [round3(widthPx * scale), round3(heightPx * scale)];
  const label = name.replace(/\.[a-z0-9]+$/i, '') || 'Picture';
  return {
    id: newObjectId(), kind: 'image', dataUrl, alt: label, label, objectFit: 'fill', zIndex: 1,
    x: round3(Math.max(0, Math.min(middle.x - w / 2, size.w - w))),
    y: round3(Math.max(0, Math.min(middle.y - h / 2, size.h - h))),
    w, h,
  };
}
