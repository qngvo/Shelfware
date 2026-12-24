import { edgeSpeed } from '@/lib/converter/zoom';
import { scrollAreaOf } from './scrollArea';

/** Where the pointer is now, and which keys are held. */
export interface PointerNow {
  clientX: number;
  clientY: number;
  /** Pixels since the start. With a `surface`, they count on it: when it scrolls away under a still mouse, they change too. */
  dx: number;
  dy: number;
  shiftKey: boolean;
  altKey: boolean;
  /** Ctrl, or Cmd on a Mac. */
  modKey: boolean;
}

/** `click`: the pointer did not move. `cancelled`: Esc, or the browser took over a finger to scroll the page. */
export type PointerEnd = 'done' | 'click' | 'cancelled';

interface TrackOptions {
  /** How far the pointer goes before it is a drag and not a click. */
  startPx?: number;
  /** The slide, if something on it is dragged. At the edge of the grey area it scrolls. */
  surface?: Element | null;
}

type Keys = Pick<MouseEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
const MODIFIERS = ['Shift', 'Alt', 'Control', 'Meta'];
const START_PX = 3;

let tracked = 0;
/** The user drags something now. */
export const isDragging = () => tracked > 0;

/** The click that belongs to a drag means nothing. It could deselect what was just dragged. */
function ignoreNextClick() {
  const stopClick = (e: MouseEvent) => e.stopPropagation();
  const allowClicks = () => {
    window.removeEventListener('click', stopClick, true);
    window.removeEventListener('pointerdown', allowClicks, true);
  };
  window.addEventListener('click', stopClick, true);
  // Only the click of this mouse button going up, not the next one
  window.addEventListener('pointerdown', allowClicks, true);
  window.setTimeout(allowClicks, 50);
}

/**
 * Follows one press of the mouse, a pen or a finger until it ends. Everything that is dragged on the slide uses this,
 * so it all starts after the same small move, and Esc cancels all of it.
 * Returns a function that stops without a word, for when the slide goes away.
 */
export function trackPointer(
  start: Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerId'>,
  onMove: (now: PointerNow) => void,
  onEnd: (how: PointerEnd) => void = () => {},
  { startPx = START_PX, surface }: TrackOptions = {}
): () => void {
  let last = { clientX: start.clientX, clientY: start.clientY };
  let keys: Keys = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  let hasMoved = false;
  let isOver = false;
  let frame = 0;
  const surfaceAtStart = surface?.getBoundingClientRect();

  /** How far the pointer is from the start: on the screen, or on the surface as large as it was then. */
  const distance = () => {
    const onScreen = { dx: last.clientX - start.clientX, dy: last.clientY - start.clientY };
    const now = surface?.getBoundingClientRect();
    if (!now || !surfaceAtStart || !(now.width > 0 && now.height > 0)) return onScreen;
    return {
      dx: ((last.clientX - now.left) * surfaceAtStart.width) / now.width - (start.clientX - surfaceAtStart.left),
      dy: ((last.clientY - now.top) * surfaceAtStart.height) / now.height - (start.clientY - surfaceAtStart.top),
    };
  };
  const tell = () =>
    onMove({ ...last, ...distance(), shiftKey: keys.shiftKey, altKey: keys.altKey, modKey: keys.ctrlKey || keys.metaKey });
  const finish = (how: PointerEnd) => {
    if (isOver) return;
    isOver = true;
    cancelAnimationFrame(frame);
    onEnd(how);
  };

  /** Scrolls for as long as the pointer is at the edge, also when it does not move. */
  const scrollAtEdge = () => {
    const area = surface && scrollAreaOf(surface);
    if (!area) return;
    let before = performance.now();
    const left = { x: 0, y: 0 };
    const step = (time: number) => {
      frame = requestAnimationFrame(step);
      const seconds = Math.max(0, Math.min(0.05, (time - before) / 1000));
      before = time;
      const view = area.getBoundingClientRect();
      left.x += edgeSpeed(last.clientX, view.left, view.right, last.clientX - start.clientX) * seconds;
      left.y += edgeSpeed(last.clientY, view.top, view.bottom, last.clientY - start.clientY) * seconds;
      // The browser scrolls full pixels only. The rest counts for the next time
      const [x, y] = [Math.trunc(left.x), Math.trunc(left.y)];
      left.x -= x;
      left.y -= y;
      if (x || y) area.scrollBy(x, y);
    };
    frame = requestAnimationFrame(step);
  };

  const handleMove = (e: PointerEvent) => {
    if (isOver || e.pointerId !== start.pointerId) return;
    last = { clientX: e.clientX, clientY: e.clientY };
    keys = e;
    if (!hasMoved) {
      if (Math.hypot(last.clientX - start.clientX, last.clientY - start.clientY) < startPx) return;
      hasMoved = true;
      scrollAtEdge();
    }
    tell();
  };
  const handleUp = (e: PointerEvent) => {
    if (e.pointerId !== start.pointerId) return;
    // The slide can have scrolled since the last move
    if (hasMoved && surface && e.type === 'pointerup' && !isOver) tell();
    stop();
    if (hasMoved) ignoreNextClick();
    finish(e.type === 'pointercancel' ? 'cancelled' : hasMoved ? 'done' : 'click');
  };
  /** The surface moved under the pointer: at the edge, or with the wheel. */
  const handleScroll = () => {
    if (hasMoved && !isOver) tell();
  };
  const handleKey = (e: KeyboardEvent) => {
    if (isOver) return;
    if (e.key === 'Escape' && e.type === 'keydown') {
      // Not for the slide: there, Esc would clear the selection
      e.preventDefault();
      e.stopImmediatePropagation();
      finish('cancelled');
    } else if (MODIFIERS.includes(e.key)) {
      // Alt alone would open the menu of the browser
      if (e.key === 'Alt') e.preventDefault();
      keys = e;
      if (hasMoved) tell();
    }
  };

  // A drag must not select the words of the page on its way
  const selectBefore = document.body.style.userSelect;
  document.body.style.userSelect = 'none';
  tracked += 1;
  window.addEventListener('pointermove', handleMove);
  window.addEventListener('pointerup', handleUp);
  window.addEventListener('pointercancel', handleUp);
  window.addEventListener('keydown', handleKey, true);
  window.addEventListener('keyup', handleKey, true);
  if (surface) window.addEventListener('scroll', handleScroll, true);

  let isStopped = false;
  function stop() {
    if (isStopped) return;
    isStopped = true;
    tracked -= 1;
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', handleMove);
    window.removeEventListener('pointerup', handleUp);
    window.removeEventListener('pointercancel', handleUp);
    window.removeEventListener('keydown', handleKey, true);
    window.removeEventListener('keyup', handleKey, true);
    window.removeEventListener('scroll', handleScroll, true);
    document.body.style.userSelect = selectBefore;
  }
  return () => {
    stop();
    isOver = true;
  };
}
