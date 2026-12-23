/** Where the pointer is now, and which keys are held. */
export interface PointerNow {
  clientX: number;
  clientY: number;
  /** Screen pixels since the start. */
  dx: number;
  dy: number;
  shiftKey: boolean;
  altKey: boolean;
  /** Ctrl, or Cmd on a Mac. */
  modKey: boolean;
}

/** `click`: the pointer did not move. `cancelled`: Esc, or the browser took over a finger to scroll the page. */
export type PointerEnd = 'done' | 'click' | 'cancelled';

type Keys = Pick<MouseEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
const MODIFIERS = ['Shift', 'Alt', 'Control', 'Meta'];
const START_PX = 3;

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
  /** How far the pointer goes before it is a drag and not a click. */
  startPx = START_PX
): () => void {
  let last = { clientX: start.clientX, clientY: start.clientY };
  let hasMoved = false;
  let isOver = false;

  const tell = (keys: Keys) =>
    onMove({
      ...last,
      dx: last.clientX - start.clientX,
      dy: last.clientY - start.clientY,
      shiftKey: keys.shiftKey,
      altKey: keys.altKey,
      modKey: keys.ctrlKey || keys.metaKey,
    });
  const finish = (how: PointerEnd) => {
    if (isOver) return;
    isOver = true;
    onEnd(how);
  };

  const handleMove = (e: PointerEvent) => {
    if (isOver || e.pointerId !== start.pointerId) return;
    last = { clientX: e.clientX, clientY: e.clientY };
    if (!hasMoved && Math.hypot(last.clientX - start.clientX, last.clientY - start.clientY) < startPx) return;
    hasMoved = true;
    tell(e);
  };
  const handleUp = (e: PointerEvent) => {
    if (e.pointerId !== start.pointerId) return;
    stop();
    if (hasMoved) ignoreNextClick();
    finish(e.type === 'pointercancel' ? 'cancelled' : hasMoved ? 'done' : 'click');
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
      if (hasMoved) tell(e);
    }
  };

  // A drag must not select the words of the page on its way
  const selectBefore = document.body.style.userSelect;
  document.body.style.userSelect = 'none';
  window.addEventListener('pointermove', handleMove);
  window.addEventListener('pointerup', handleUp);
  window.addEventListener('pointercancel', handleUp);
  window.addEventListener('keydown', handleKey, true);
  window.addEventListener('keyup', handleKey, true);

  function stop() {
    window.removeEventListener('pointermove', handleMove);
    window.removeEventListener('pointerup', handleUp);
    window.removeEventListener('pointercancel', handleUp);
    window.removeEventListener('keydown', handleKey, true);
    window.removeEventListener('keyup', handleKey, true);
    document.body.style.userSelect = selectBefore;
  }
  return () => {
    stop();
    isOver = true;
  };
}
