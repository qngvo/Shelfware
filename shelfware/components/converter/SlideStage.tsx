import {
  createContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { COMMANDS, keysOf, type Command } from '@/lib/converter/shortcuts';
import {
  CONTROL_ROOM_PX,
  keepPoint,
  layoutStage,
  nextZoom,
  scrollToShow,
  zoomByWheel,
  type Box,
  type Point,
  type Room,
  type Size,
} from '@/lib/converter/zoom';
import { isDragging, trackPointer } from './trackPointer';

export type ZoomCommand = Extract<Command, 'zoomIn' | 'zoomOut' | 'zoomFit'>;

/** How wide the stage draws the slide now. What is in it needs this in the same drawing, not one later. */
export const StageWidth = createContext(0);

export interface StageView {
  /** `around`: what is selected, on the screen. It stays in view. Without it, the middle of the view stays. */
  zoom: (command: ZoomCommand, around: Box | null) => void;
  /** The wheel with Ctrl, or a pinch on a trackpad. Zooms to the place under the mouse. */
  zoomWithWheel: (e: WheelEvent) => void;
  /** Space is held: from now on the mouse moves the slide in the view, until the key goes up. */
  takeHand: () => void;
}

interface SlideStageProps {
  ref?: Ref<StageView>;
  /** The slide at 100%. */
  full: Size;
  /** One slide is shown here. If not, this is a page that only scrolls. Zoom and place are kept for later. */
  isZoomable: boolean;
  /** The line above the slide. */
  head: ReactNode;
  children: ReactNode;
  onPointerDown: (e: PointerEvent) => void;
  onContextMenu: (e: MouseEvent) => void;
  onZoom: (command: ZoomCommand) => void;
}

const BACKDROP = 'stage-backdrop studio-scroll';
const PLACE = 'flex-1 p-4 md:p-6 min-h-[360px] lg:min-h-0';
const NO_ROOM: Room = { w: 0, h: 0, pad: 0, head: 0 };
/** Some browsers count the wheel in lines of text. */
const LINE_PX = 33;

/** The grey area with the slide in it: zoom, and moving around when the slide is larger than the area. */
export function SlideStage({ ref, full, isZoomable, head, children, onPointerDown, onContextMenu, onZoom }: SlideStageProps) {
  const roomRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(NO_ROOM);
  /** null: Fit. */
  const [zoom, setZoom] = useState<number | null>(null);
  const layout = useMemo(() => layoutStage(room, full, zoom), [room, full, zoom]);
  /** `place`: the point of the slide at the top left of the area. */
  const now = useRef({ scale: 1, place: { x: 0, y: 0 }, at: layout.at });

  useLayoutEffect(() => {
    const [roomEl, headEl] = [roomRef.current, headRef.current];
    if (!isZoomable || !roomEl || !headEl) return;
    const measure = () => {
      const next: Room = {
        w: roomEl.clientWidth,
        h: roomEl.clientHeight,
        pad: parseFloat(getComputedStyle(roomEl).paddingLeft) || 0,
        head: Math.ceil(headEl.getBoundingClientRect().height),
      };
      setRoom((last) => (last.w === next.w && last.h === next.h && last.pad === next.pad && last.head === next.head ? last : next));
    };
    measure();
    // At once, or the slide is drawn in its old size first
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(roomEl);
    observer.observe(headEl);
    return () => observer.disconnect();
    // On a phone the height of the area depends on the line above the slide, so a new line is measured once more
  }, [isZoomable, room.head]);

  /** Where the slide really is. The area can only scroll as far as there is something to see. */
  const readPlace = () => {
    const area = areaRef.current;
    if (!area) return;
    const { place, at } = now.current;
    const reached = { x: area.scrollLeft - at.x, y: area.scrollTop - at.y };
    // The browser scrolls full pixels. Smaller differences are kept, or they would add up
    now.current.place = {
      x: Math.abs(reached.x - place.x) >= 1 ? reached.x : place.x,
      y: Math.abs(reached.y - place.y) >= 1 ? reached.y : place.y,
    };
  };
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    now.current.scale = layout.scale;
    now.current.at = layout.at;
    area.scrollLeft = layout.at.x + now.current.place.x;
    area.scrollTop = layout.at.y + now.current.place.y;
    readPlace();
  }, [layout, isZoomable]);

  /** `point`: what stays where it is, from the top left of the area. */
  const zoomTo = (next: number | null, point: Point) => {
    const scale = next ?? layoutStage(room, full, null).scale;
    now.current.place = keepPoint(now.current.place, point, scale / now.current.scale);
    now.current.scale = scale;
    // At once: with the next turn of the wheel in the same frame, the slide would still draw itself in the last size
    flushSync(() => setZoom(next));
  };

  // ---------------------------------------------------------------- moving the slide with the mouse

  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  /** The last press moved the slide in the view. It is no click on what lies under the mouse. */
  const isPanPress = useRef(false);
  const hasPanned = useRef(false);
  const stopRef = useRef<() => void>(undefined);
  useEffect(() => () => stopRef.current?.(), []);

  const startPan = (e: PointerEvent) => {
    isPanPress.current = e.button === 1 || (e.button === 0 && isSpaceHeld);
    const area = areaRef.current;
    if (!isPanPress.current || !area) return;
    e.stopPropagation();
    hasPanned.current = true;
    const from = { x: area.scrollLeft, y: area.scrollTop };
    setIsPanning(true);
    stopRef.current?.();
    stopRef.current = trackPointer(
      e,
      ({ dx, dy }) => area.scrollTo(from.x - dx, from.y - dy),
      () => setIsPanning(false),
      { startPx: 0 }
    );
  };
  const stopIfPan = (e: MouseEvent) => {
    if (isPanPress.current) e.stopPropagation();
  };

  useEffect(() => {
    if (!isSpaceHeld) return;
    const letGo = () => setIsSpaceHeld(false);
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== ' ') return;
      letGo();
      if (!hasPanned.current) return;
      // The key was for the slide, not for the button or the object that has the focus
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', letGo);
    return () => {
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', letGo);
    };
  }, [isSpaceHeld]);

  /** A pinch on a trackpad arrives as a wheel with Ctrl, but nobody holds the key. */
  const isCtrlHeld = useRef(false);
  useEffect(() => {
    const read = (e: globalThis.PointerEvent | KeyboardEvent) => void (isCtrlHeld.current = e.ctrlKey || e.metaKey);
    const events = ['keydown', 'keyup', 'pointermove'] as const;
    for (const name of events) window.addEventListener(name, read, true);
    return () => {
      for (const name of events) window.removeEventListener(name, read, true);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    zoom: (command, around) => {
      const area = areaRef.current;
      if (!isZoomable || !area || isDragging()) return;
      const middle = { x: area.clientWidth / 2, y: area.clientHeight / 2 };
      if (command === 'zoomFit') return zoomTo(null, middle);
      const { scale } = now.current;
      const next = nextZoom(scale, command === 'zoomIn' ? 1 : -1);
      if (next === scale) return;
      if (!around) return zoomTo(next, middle);
      const { left, top } = area.getBoundingClientRect();
      const point = { x: (around.left + around.right) / 2 - left, y: (around.top + around.bottom) / 2 - top };
      zoomTo(next, point);
      const half = { x: ((around.right - around.left) / 2) * (next / scale), y: ((around.bottom - around.top) / 2) * (next / scale) };
      const by = scrollToShow(
        { left: point.x - half.x, top: point.y - half.y, right: point.x + half.x, bottom: point.y + half.y },
        { left: 0, top: 0, right: area.clientWidth, bottom: area.clientHeight }
      );
      area.scrollBy(by.x, by.y);
      // The browser tells about it later, and the next key can come first
      readPlace();
    },
    zoomWithWheel: (e) => {
      const area = areaRef.current;
      if (!isZoomable || !area || isDragging()) return;
      const { left, top, right, bottom } = area.getBoundingClientRect();
      if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) return;
      const pixels = e.deltaMode === 0 ? e.deltaY : e.deltaY * (e.deltaMode === 1 ? LINE_PX : bottom - top);
      const next = zoomByWheel(now.current.scale, pixels, !isCtrlHeld.current);
      if (next !== now.current.scale) zoomTo(next, { x: e.clientX - left, y: e.clientY - top });
    },
    takeHand: () => {
      if (!isZoomable || isSpaceHeld) return;
      hasPanned.current = false;
      setIsSpaceHeld(true);
    },
  }));

  if (!isZoomable) {
    return (
      <div className={`${BACKDROP} ${PLACE} flex overflow-auto`} onPointerDown={onPointerDown} onContextMenu={onContextMenu}>
        {children}
      </div>
    );
  }

  const { slide, sheet, margin, headWidth } = layout;
  const button = (command: ZoomCommand, face: ReactNode, isOn?: boolean) => (
    <button
      type="button"
      aria-label={COMMANDS[command].label}
      title={`${COMMANDS[command].label} (${keysOf(command)})`}
      aria-pressed={isOn}
      onClick={() => onZoom(command)}
      className="inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 hover:bg-slate-100"
    >
      {face}
    </button>
  );
  return (
    <div ref={roomRef} className={PLACE} style={{ position: 'relative', display: 'flow-root', overflow: 'clip' }}>
      {/* As tall as the slide at Fit, and a pixel for rounding. Where the page scrolls, on a phone, this gives the area its height at every zoom */}
      <div
        aria-hidden="true"
        style={{ visibility: 'hidden', aspectRatio: `${full.w} / ${full.h}`, marginTop: room.head, marginBottom: Math.max(0, CONTROL_ROOM_PX - room.pad) + 1 }}
      />
      <div
        ref={areaRef}
        data-testid="slide-stage"
        data-hand={isPanning ? 'closed' : isSpaceHeld ? 'open' : undefined}
        className={BACKDROP}
        style={{ position: 'absolute', inset: 0, overflow: 'auto', overscrollBehaviorX: 'contain', scrollPadding: CONTROL_ROOM_PX }}
        onScroll={readPlace}
        onPointerDownCapture={startPan}
        onMouseDownCapture={(e) => {
          // The typing goes on, and the browser does not start its own scrolling with the middle button
          if (isPanPress.current) e.preventDefault();
        }}
        onClickCapture={stopIfPan}
        onDoubleClickCapture={stopIfPan}
        onPointerDown={onPointerDown}
        onContextMenu={onContextMenu}
      >
        <div style={{ boxSizing: 'border-box', width: sheet.w + 2 * margin.left, padding: `${margin.top}px ${margin.left}px ${margin.bottom}px` }}>
          <div ref={headRef} className="pb-2" style={{ position: 'sticky', left: margin.left, width: headWidth }}>
            {head}
          </div>
          <div style={{ width: sheet.w, height: sheet.h, display: 'grid', placeItems: 'center' }}>
            {/* Not before the room is known, or the slide would first be drawn in a wrong size */}
            <div style={{ width: slide.w }}>{room !== NO_ROOM && <StageWidth value={slide.w}>{children}</StageWidth>}</div>
          </div>
        </div>
      </div>
      <div
        role="group"
        aria-label="Zoom"
        // A click here does not end the typing
        data-keeps-typing
        onMouseDown={(e) => e.preventDefault()}
        className="z-10 flex items-center gap-0.5 rounded-md border border-slate-200 bg-white p-0.5 text-xs font-medium text-slate-700 shadow-xs select-none"
        style={{ position: 'absolute', right: 14, bottom: 10 }}
      >
        {button('zoomOut', <Minus className="h-3.5 w-3.5" />)}
        <span data-testid="zoom-level" className="min-w-10 text-center tabular-nums">
          {Math.round(layout.scale * 100)}%
        </span>
        {button('zoomIn', <Plus className="h-3.5 w-3.5" />)}
        {button('zoomFit', COMMANDS.zoomFit.label, zoom === null)}
      </div>
    </div>
  );
}
