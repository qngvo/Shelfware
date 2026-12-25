import { round3 } from './convertUtils.ts';
import { boundsEqual, computeSelectionBounds, type ElementBounds } from './editorUtils.ts';
import { groupEntered, inGroups, unitsOf } from './groups.ts';
import { textColorOn } from './pieChart.ts';
import { moveTogether, staysOnSlide } from './transform.ts';
import type { ImageElement, SlideData, SlideElement, TextElement } from './types.ts';

/** The rules for new objects on a slide, and for which one lies on top. */

export interface SlideSize {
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
const newGroupId = () => `group-${crypto.randomUUID()}`;

// ---------------------------------------------------------------- order

/** From back to front. The slide, the layers panel and the PowerPoint file all follow this. */
export function drawOrder(elements: SlideElement[]): SlideElement[] {
  return [...elements].sort((a, b) => a.zIndex - b.zIndex);
}

export type OrderChange = 'toFront' | 'forward' | 'backward' | 'toBack';

/** An object, or all objects of a group. */
type Unit = SlideElement[];

/** Moves each chosen unit past the next one that can be seen and is not chosen itself. */
function stepUp(list: Unit[], isChosen: (unit: Unit) => boolean): Unit[] {
  const next = [...list];
  for (let i = next.length - 2; i >= 0; i--) {
    if (!isChosen(next[i])) continue;
    let to = i + 1;
    while (to < next.length && next[to].every((el) => el.hidden) && !isChosen(next[to])) to += 1;
    if (to === next.length || isChosen(next[to])) continue;
    next.splice(to, 0, ...next.splice(i, 1));
  }
  return next;
}

/** A group moves as one. If only a part of it is chosen, that part moves inside the group. */
function reorder(ordered: SlideElement[], ids: string[], change: OrderChange, depth = 0): SlideElement[] {
  const isPicked = (el: SlideElement) => ids.includes(el.id);
  const isChosen = (unit: Unit) => unit.every(isPicked);
  const units = unitsOf(ordered, depth).map((unit) =>
    unit.some(isPicked) && !isChosen(unit) ? reorder(unit, ids, change, depth + 1) : unit
  );
  const chosen = units.filter(isChosen);
  const others = units.filter((unit) => !isChosen(unit));
  const after =
    change === 'toFront' ? [...others, ...chosen]
    : change === 'toBack' ? [...chosen, ...others]
    : change === 'forward' ? stepUp(units, isChosen)
    : stepUp(units.reverse(), isChosen).reverse();
  return after.flat();
}

/** Gives the same list back when nothing changes. */
export function changeOrder(elements: SlideElement[], ids: string[], change: OrderChange): SlideElement[] {
  const before = drawOrder(elements);
  const after = reorder(before, ids, change);
  if (after.every((el, i) => el === before[i])) return elements;
  const isChosen = (el: SlideElement) => ids.includes(el.id);
  const lowest = before.find((el) => !isChosen(el))?.zIndex ?? 1;

  // A chosen object takes the level of the one below it. Between equal levels the place in the list decides,
  // so the other objects keep theirs
  const result: SlideElement[] = [];
  for (const el of after) {
    result.push(isChosen(el) ? { ...el, zIndex: result.at(-1)?.zIndex ?? lowest } : el);
  }
  return result;
}

/** Puts new objects on top of all others. One that is in a group already goes on top there. */
export function addOnTop(elements: SlideElement[], objects: SlideElement[]): SlideElement[] {
  const list = drawOrder(elements);
  for (const el of objects) {
    const isIn = (group: string) => (other: SlideElement) => Boolean(other.groups?.includes(group));
    const home = el.groups?.findLast((group) => list.some(isIn(group)));
    const at = home ? list.findLastIndex(isIn(home)) + 1 : list.length;
    list.splice(at, 0, { ...el, zIndex: list[at - 1]?.zIndex ?? 1 });
  }
  return list;
}

/** What Tab goes to: an object, or all objects of a group. `by`: 1 is towards the front, -1 towards the back. */
export function nextObjects(elements: SlideElement[], ids: string[], by: 1 | -1): string[] | null {
  const group = groupEntered(elements, ids);
  const ordered = drawOrder(elements);
  const units = group ? ordered.filter((el) => el.groups?.[0] === group).map((el) => [el]) : unitsOf(ordered);
  const order = units.filter((unit) => unit.some((el) => !el.hidden));
  if (order.length === 0) return null;
  const chosen = order.flatMap((unit, i) => (unit.some((el) => ids.includes(el.id)) ? [i] : []));
  const from = by === 1 ? (chosen.at(-1) ?? -1) : (chosen[0] ?? 0);
  return order[(from + by + order.length) % order.length].map((el) => el.id);
}

// ---------------------------------------------------------------- groups

/** Makes one group of objects and groups. It lies where the topmost of them was, as in PowerPoint. */
export function groupObjects(elements: SlideElement[], ids: string[]): SlideElement[] {
  const before = drawOrder(elements);
  const isChosen = (el: SlideElement) => ids.includes(el.id);
  const top = before.findLastIndex(isChosen);
  if (top < 0) return elements;
  const group = newGroupId();
  const grouped = before.filter(isChosen).map((el) => ({ ...inGroups(el, [group, ...(el.groups ?? [])]), zIndex: before[top].zIndex }));
  return [...before.slice(0, top).filter((el) => !isChosen(el)), ...grouped, ...before.slice(top + 1)];
}

/** Opens the outermost group of each chosen object. Groups in it stay. Gives the same list back when there is none. */
export function ungroupObjects(elements: SlideElement[], ids: string[]): SlideElement[] {
  const opened = new Set(elements.flatMap((el) => (el.groups && ids.includes(el.id) ? [el.groups[0]] : [])));
  if (opened.size === 0) return elements;
  return elements.map((el) => (el.groups && opened.has(el.groups[0]) ? inGroups(el, el.groups.slice(1)) : el));
}

// ---------------------------------------------------------------- copies

/** Is all of a group in `ids`? */
const isWholeIn = (elements: SlideElement[], ids: string[]) => (group: string) =>
  elements.every((el) => !el.groups?.includes(group) || ids.includes(el.id));

/** The same groups with new names, so that a copy never joins its original. `isNew`: only these. */
export function renewGroups(objects: SlideElement[], isNew: (group: string) => boolean = () => true): SlideElement[] {
  const names = new Map<string, string>();
  const nameOf = (group: string) => {
    if (!isNew(group)) return group;
    if (!names.has(group)) names.set(group, newGroupId());
    return names.get(group)!;
  };
  return objects.map((el) => (el.groups ? { ...el, groups: el.groups.map(nameOf) } : el));
}

/**
 * New objects that look the same. A group that is copied whole becomes a new group. A copy of only a part of a group
 * stays in it, as in PowerPoint. `elements`: all objects on the slide of the originals.
 */
export function copyOf(objects: SlideElement[], elements: SlideElement[] = objects): SlideElement[] {
  const isWhole = isWholeIn(elements, objects.map((el) => el.id));
  return renewGroups(drawOrder(objects), isWhole).map((el) => ({ ...el, id: newObjectId() }));
}

/** What stays when an object becomes another kind, such as a chart that becomes a picture. */
export function placeOf({ id, x, y, w, h, zIndex, groups, fallbackPngDataUrl }: SlideElement) {
  return { id, x, y, w, h, zIndex, ...(groups ? { groups } : {}), fallbackPngDataUrl };
}

/** Objects for the clipboard. A part of a group comes without the group. */
export function takeOut(elements: SlideElement[], ids: string[]): SlideElement[] {
  const isWhole = isWholeIn(elements, ids);
  return elements.filter((el) => ids.includes(el.id)).map((el) => (el.groups ? inGroups(el, el.groups.filter(isWhole)) : el));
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
export function colorAt(slide: SlideData, { x, y }: Place): string {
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
