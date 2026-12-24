import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import {
  computeSelectionBounds,
  computeSnapGuides,
  newStep,
  SNAP_PX,
  snapInRatio,
  snapResize,
  type ElementBounds,
  type ElementBoundsEntry,
  type ResizeHandle,
  type SnapGuide,
} from '@/lib/converter/editorUtils';
import { selectByClick, wholeGroups } from '@/lib/converter/groups';
import { itemsTouched, minScaleOf, moveTogether, resizeBox, resizeByKey, scaleTogether, staysOnSlide, type VisibleBox } from '@/lib/converter/transform';
import type { AspectPreset, SlideData, SlideElement } from '@/lib/converter/types';
import { PX_PER_IN } from '@/lib/converter/zoom';
import { visibleText } from './measureText';
import { scrollAreaOf, visibleBox } from './scrollArea';
import { trackPointer, type PointerEnd, type PointerNow } from './trackPointer';

interface SlidePointerOptions {
  slide: SlideData;
  preset: AspectPreset;
  /** The slide on the screen. */
  slideRef: RefObject<HTMLDivElement | null>;
  selectedIds: string[];
  /** Objects can be selected and changed here. If not, the slide is only a picture. */
  isOn: boolean;
  /** `isPress`: the user pressed on an object. If not, it was a box around objects. */
  onSelect: (ids: string[], isPress: boolean) => void;
  /** All changes with the same `step` are one step for Undo. */
  onCommit: (updates: Map<string, ElementBounds>, step: string) => void;
  /** Copies objects to these places. Without it, Ctrl does nothing while dragging. */
  onCopy?: (places: Map<string, ElementBounds>, step: string) => void;
}

/** What the user sees while the pointer is down. The slide itself changes when it goes up. */
export interface LiveChange {
  mode: 'move' | 'resize';
  bounds: Map<string, ElementBounds>;
  guides: SnapGuide[];
  /** The objects stay, and copies of them go to `bounds`. */
  isCopy?: boolean;
}

/** The last change of size. */
export interface Resized {
  ids: string[];
  /** The Undo step in which it happened. */
  step: string;
  /** The middle stayed where it was, not the top left corner. */
  fromMiddle?: boolean;
}

/** Ctrl also adds and removes with a click. A shaky click must not leave a copy that nobody sees. */
const COPY_START_PX = 8;

const boxOf = ({ id, x, y, w, h, hidden }: SlideElement): ElementBoundsEntry => ({ id, x, y, w, h, hidden });

/** The one place that turns the mouse, a pen or a finger into selecting, moving and resizing objects. */
export function useSlidePointer({ slide, preset, slideRef, selectedIds, isOn, onSelect, onCommit, onCopy }: SlidePointerOptions) {
  const [live, setLive] = useState<LiveChange | null>(null);
  /** The box that the user draws to select objects, in pixels of the screen, and what it touches. */
  const [selecting, setSelecting] = useState<{ left: number; top: number; width: number; height: number; ids: string[] } | null>(null);
  const [resized, setResized] = useState<Resized | null>(null);
  const stopRef = useRef<() => void>(undefined);
  useEffect(() => () => stopRef.current?.(), []);

  /**
   * The slide at the first move, not at the press. The press also takes the focus from the side panel, and a number
   * that was half typed there then changes the object. A drag must not put the old number back.
   */
  const slideNow = useRef(slide);
  /** The newest too: the object that a drag starts on can join the selection at the first move. */
  const copyNow = useRef(onCopy);
  useLayoutEffect(() => {
    slideNow.current = slide;
    copyNow.current = onCopy;
  });
  const visibleElements = () => slideNow.current.elements.filter((el) => !el.hidden);
  /** The objects that change. A hidden one goes along with its group, but only `shown` ones set the frame and the limits. */
  const objectsToChange = (ids: string[]) => {
    const chosen = slideNow.current.elements.filter((el) => ids.includes(el.id));
    const shown = chosen.filter((el) => !el.hidden);
    return { items: chosen.map(boxOf), shown: shown.map(boxOf), hasPicture: shown.some((el) => el.kind === 'image') };
  };

  const size = { w: preset.widthIn, h: preset.heightIn };

  /** Inches on the slide for one pixel of the screen, and where the slide starts. */
  const measureSlide = () => {
    const rect = slideRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left, top: rect.top, perX: size.w / rect.width, perY: size.h / rect.height }
      : { left: 0, top: 0, perX: 0, perY: 0 };
  };

  /** How large the slide is on the screen. 1 is 100%. */
  const zoomNow = () => {
    const { perX } = measureSlide();
    return perX > 0 ? 1 / (perX * PX_PER_IN) : 1;
  };

  /** The objects as the user sees them. A text without a box around it is only its letters. */
  const visibleBoxes = (): VisibleBox[] => {
    const { left, top, perX, perY } = measureSlide();
    return visibleElements().map((el) => {
      if (el.kind === 'line' && el.orientation === 'diagonal') return { ...boxOf(el), slant: el.flipV ? 'up' : 'down' };
      if (el.kind !== 'text' || el.fill || el.border) return boxOf(el);
      const drawn = slideRef.current?.querySelector(`[data-text="${CSS.escape(el.id)}"]`);
      const letters = drawn && visibleText(drawn);
      if (!letters) return boxOf(el);
      return {
        id: el.id,
        x: (letters.left - left) * perX,
        y: (letters.top - top) * perY,
        w: (letters.right - letters.left) * perX,
        h: (letters.bottom - letters.top) * perY,
      };
    });
  };
  /** The part of the screen where the slide can be seen. Zoomed in, it goes on under the panels. */
  const viewOfSlide = () => visibleBox(slideRef.current && scrollAreaOf(slideRef.current));
  /** Where a point on the screen is on the slide, in inches. null: beside the slide. */
  const placeAt = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const view = viewOfSlide();
    if (clientX < view.left || clientX > view.right || clientY < view.top || clientY > view.bottom) return null;
    const { left, top, perX, perY } = measureSlide();
    const place = { x: (clientX - left) * perX, y: (clientY - top) * perY };
    return place.x >= 0 && place.y >= 0 && place.x <= size.w && place.y <= size.h ? place : null;
  };
  const neighborsOf = (ids: string[]) => visibleBoxes().filter((box) => !ids.includes(box.id));

  const follow = (e: PointerEvent, onMove: (now: PointerNow) => void, onEnd: (how: PointerEnd) => void, startPx?: number) => {
    stopRef.current?.();
    window.getSelection()?.removeAllRanges();
    stopRef.current = trackPointer(e, onMove, onEnd, { startPx, surface: slideRef.current });
  };

  /** Shows a change while the pointer is down. Keeps it when the pointer goes up, and forgets it on Esc. */
  const followChange = (
    e: PointerEvent,
    mode: LiveChange['mode'],
    ids: string[],
    /** Runs at the first move. Gives back what the pointer changes from then on. */
    begin: () => (now: PointerNow) => Omit<LiveChange, 'mode'> | null,
    startPx?: number
  ) => {
    let change: ReturnType<typeof begin> | null = null;
    let latest: LiveChange | null = null;
    follow(
      e,
      (now) => {
        change ??= begin();
        const next = change(now);
        if (!next) return;
        latest = { mode, ...next };
        setLive(latest);
      },
      (how) => {
        setLive(null);
        if (how !== 'done' || !latest) return;
        const step = newStep();
        if (mode === 'resize') setResized({ ids, step });
        if (latest.isCopy) copyNow.current?.(latest.bounds, step);
        else onCommit(latest.bounds, step);
      },
      startPx
    );
  };

  const startMove = (e: PointerEvent, el: SlideElement) => {
    if (!isOn || e.button !== 0) return;
    e.stopPropagation();
    // With Ctrl, a click adds or removes, and a drag copies
    const isCtrl = e.ctrlKey || e.metaKey;
    if (isCtrl && !onCopy) return;
    const isSelected = selectedIds.includes(el.id);
    // A finger that starts here can be a swipe that scrolls. Only a tap selects, and that arrives as a click
    if (e.pointerType === 'touch' && !isSelected) return;
    const isAdded = !isSelected && (e.shiftKey || isCtrl);
    // A press on a selected group can be the start of a drag, so only a click goes into the group
    const ids = isSelected ? selectedIds : selectByClick(slide.elements, selectedIds, el.id, isAdded);
    if (!isSelected && !isAdded) onSelect(ids, true);

    followChange(e, 'move', ids, () => {
      if (isAdded) onSelect(ids, true);
      const { items, shown } = objectsToChange(ids);
      const boxes = visibleBoxes();
      const frame = computeSelectionBounds(ids.length > 1 ? boxes.filter((box) => ids.includes(box.id)) : shown);
      const neighbors = boxes.filter((box) => !ids.includes(box.id));
      const { perX, perY } = measureSlide();

      return (now) => {
        if (!frame) return null;
        // As in PowerPoint, Ctrl counts until the pointer goes up
        const isCopy = now.modKey && Boolean(onCopy);
        // Shift: a straight line, along the longer way
        const line = !now.shiftKey ? undefined : Math.abs(now.dx) >= Math.abs(now.dy) ? 'x' : 'y';
        const place = {
          ...frame,
          x: frame.x + (line === 'y' ? 0 : now.dx * perX),
          y: frame.y + (line === 'x' ? 0 : now.dy * perY),
        };
        const { bounds, guides } = now.altKey
          ? { bounds: place, guides: [] }
          : // A copy also lines up with its original
            computeSnapGuides(place, isCopy ? boxes : neighbors, size.w, size.h, SNAP_PX * perX, line);
        const byX = line === 'y' ? 0 : bounds.x - frame.x;
        const byY = line === 'x' ? 0 : bounds.y - frame.y;
        return { bounds: moveTogether(items, byX, byY, size), guides, isCopy };
      };
    }, isCtrl ? COPY_START_PX : undefined);
  };

  const startResize = (e: PointerEvent, handle: ResizeHandle) => {
    if (!isOn || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    followChange(e, 'resize', selectedIds, () => {
      const { items, shown, hasPicture } = objectsToChange(selectedIds);
      const frame = computeSelectionBounds(shown);
      const minScale = minScaleOf(shown);
      const isCorner = handle.length === 2;
      const neighbors = neighborsOf(selectedIds);
      const { perX, perY } = measureSlide();

      return (now) => {
        if (!frame) return null;
        // A logo must never get stretched by accident. The side squares stretch it on purpose
        const keepRatio = isCorner && (hasPicture || now.shiftKey);
        const wanted = resizeBox(frame, handle, now.dx * perX, now.dy * perY, { minScale, keepRatio, fromCenter: now.modKey });
        const snap = keepRatio ? snapInRatio : snapResize;
        const { bounds: box, guides } =
          now.altKey || now.modKey ? { bounds: wanted, guides: [] } : snap(wanted, handle, neighbors, size.w, size.h, SNAP_PX * perX);
        const bounds = scaleTogether(items, frame, box);
        const isLost = shown.some((item) => staysOnSlide(item, size) && !staysOnSlide(bounds.get(item.id) ?? item, size));
        return isLost ? null : { bounds, guides };
      };
    });
  };

  /** Shift and an arrow key. A held key is one step. */
  const resizeWithKey = (key: string, isFine: boolean, step: string) => {
    const { items, shown, hasPicture } = objectsToChange(selectedIds);
    const frame = computeSelectionBounds(shown);
    if (!isOn || !frame) return;
    const bounds = scaleTogether(items, frame, resizeByKey(frame, key, isFine, { minScale: minScaleOf(shown), keepRatio: hasPicture, zoom: zoomNow() }));
    if (shown.some((item) => staysOnSlide(item, size) && !staysOnSlide(bounds.get(item.id) ?? item, size))) return;
    setResized({ ids: selectedIds, step, fromMiddle: true });
    onCommit(bounds, step);
  };

  /** Draws a box to select what it touches. A click only clears the selection. */
  const startSelecting = (e: PointerEvent) => {
    if (!isOn || e.button !== 0) return;
    e.stopPropagation();
    const area = e.currentTarget;
    const isScrollbar = e.target === area && (e.nativeEvent.offsetX > area.clientWidth || e.nativeEvent.offsetY > area.clientHeight);
    if (isScrollbar) return;
    const before = e.shiftKey || e.ctrlKey || e.metaKey ? selectedIds : [];
    let ids: string[] = before;
    let boxes: VisibleBox[] | null = null;
    const { left, top, perX, perY } = measureSlide();
    // The corner where the box starts: it stays on the slide, also when that scrolls
    const start = { x: (e.clientX - left) * perX, y: (e.clientY - top) * perY };
    const { clientX, clientY } = e;
    follow(
      e,
      (now) => {
        boxes ??= visibleBoxes();
        const [w, h] = [now.dx * perX, now.dy * perY];
        const touched = itemsTouched({ x: Math.min(start.x, start.x + w), y: Math.min(start.y, start.y + h), w: Math.abs(w), h: Math.abs(h) }, boxes);
        ids = touched.length > 0 ? wholeGroups(slideNow.current.elements, [...before, ...touched]) : before;
        const here = measureSlide();
        const from = { x: here.left + clientX - left, y: here.top + clientY - top };
        const view = viewOfSlide();
        // Drawn only where the slide can be seen, not over the panels
        const within = (at: number, first: number, last: number) => Math.max(first, Math.min(last, at));
        const [x1, x2] = [from.x, now.clientX].map((x) => within(x, view.left, view.right)).sort((a, b) => a - b);
        const [y1, y2] = [from.y, now.clientY].map((y) => within(y, view.top, view.bottom)).sort((a, b) => a - b);
        setSelecting({ left: x1, top: y1, width: x2 - x1, height: y2 - y1, ids });
      },
      (how) => {
        setSelecting(null);
        if (how !== 'cancelled') onSelect(ids, false);
      }
    );
  };

  return { live, selecting, resized, setResized, visibleBoxes, startMove, startResize, startSelecting, resizeWithKey, zoomNow, placeAt, neighborsOf };
}
