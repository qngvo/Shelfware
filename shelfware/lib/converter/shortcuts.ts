/**
 * All commands of the editor, in one list. The keyboard, the right-click menu and the buttons read it, so they
 * cannot disagree. Table cells have their own keys, in SlideTable.tsx.
 */

export type Command =
  | 'save' | 'undo' | 'redo'
  | 'cut' | 'copy' | 'cutCells' | 'copyCells' | 'paste' | 'duplicate' | 'delete'
  | 'bold' | 'italic' | 'underline' | 'largerText' | 'smallerText' | 'alignLeft' | 'alignCenter' | 'alignRight' | 'deeperLevel' | 'higherLevel'
  | 'editText' | 'group' | 'ungroup' | 'toFront' | 'forward' | 'backward' | 'toBack'
  | 'addText' | 'addPicture' | 'selectAll'
  | 'move' | 'moveFine' | 'resize' | 'resizeFine' | 'clear'
  | 'nextObject' | 'previousObject' | 'nextSlide' | 'previousSlide'
  | 'zoomIn' | 'zoomOut' | 'zoomFit' | 'pan';

/**
 * Who gets the keys.
 * - `text`: the user types in a field. The keys belong to the text.
 * - `typing`: the user types on the slide. The same, but keys for the look of the text are ours.
 * - `choice`: a list, or a number field with a finished number. It needs its arrow keys, but has nothing to undo itself.
 * - `control`: a button or a color. It needs only Tab, Enter and Space.
 * - `slide`: everything else.
 */
export type Focus = 'slide' | 'control' | 'choice' | 'text' | 'typing';

const EVERYWHERE: Focus[] = ['slide', 'control', 'choice', 'text', 'typing'];
const NOT_IN_TEXT: Focus[] = ['slide', 'control', 'choice'];
const SLIDE: Focus[] = ['slide', 'control'];
const ON_SLIDE: Focus[] = ['slide', 'control', 'typing'];

interface CommandInfo {
  /** The name in the menu and on buttons. */
  label?: string;
  /** Every way to press it. The menu shows the first. `Arrow` is any arrow key, `Plus` and `Minus` are where the keyboard has them. */
  keys?: string[];
  worksIn?: Focus[];
  /** The browser hears these keys and tells us with an event, because only it can open the clipboard. */
  isClipboard?: boolean;
}

export const COMMANDS: Record<Command, CommandInfo> = {
  save: { keys: ['Ctrl+S'], worksIn: EVERYWHERE },
  undo: { keys: ['Ctrl+Z'], worksIn: NOT_IN_TEXT },
  redo: { keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], worksIn: NOT_IN_TEXT },
  cut: { label: 'Cut', keys: ['Ctrl+X'], isClipboard: true },
  copy: { label: 'Copy', keys: ['Ctrl+C'], isClipboard: true },
  // With cells of a table selected, the same keys are about the cells
  cutCells: { label: 'Cut cells', keys: ['Ctrl+X'], isClipboard: true },
  copyCells: { label: 'Copy cells', keys: ['Ctrl+C'], isClipboard: true },
  paste: { label: 'Paste', keys: ['Ctrl+V'], isClipboard: true },
  duplicate: { label: 'Duplicate', keys: ['Ctrl+D'] },
  delete: { label: 'Delete', keys: ['Delete', 'Backspace'] },
  bold: { label: 'Bold', keys: ['Ctrl+B'], worksIn: ON_SLIDE },
  italic: { label: 'Italic', keys: ['Ctrl+I'], worksIn: ON_SLIDE },
  underline: { label: 'Underline', keys: ['Ctrl+U'], worksIn: ON_SLIDE },
  largerText: { label: 'Larger text', keys: ['Ctrl+Shift+>'], worksIn: ON_SLIDE },
  smallerText: { label: 'Smaller text', keys: ['Ctrl+Shift+<'], worksIn: ON_SLIDE },
  alignLeft: { label: 'Align left', keys: ['Ctrl+L'], worksIn: ON_SLIDE },
  alignCenter: { label: 'Align center', keys: ['Ctrl+E'], worksIn: ON_SLIDE },
  alignRight: { label: 'Align right', keys: ['Ctrl+R'], worksIn: ON_SLIDE },
  deeperLevel: { keys: ['Tab'], worksIn: ['typing'] },
  higherLevel: { keys: ['Shift+Tab'], worksIn: ['typing'] },
  editText: { label: 'Edit text', keys: ['F2', 'Enter'], worksIn: ['slide'] },
  group: { label: 'Group', keys: ['Ctrl+G'] },
  ungroup: { label: 'Ungroup', keys: ['Ctrl+Shift+G'] },
  toFront: { label: 'Bring to front' },
  forward: { label: 'Bring forward', keys: ['Ctrl+Shift+]'] },
  backward: { label: 'Send backward', keys: ['Ctrl+Shift+['] },
  toBack: { label: 'Send to back' },
  addText: { label: 'Add text box' },
  addPicture: { label: 'Add picture' },
  selectAll: { label: 'Select all', keys: ['Ctrl+A'] },
  // With Alt, the arrows left and right would leave the page
  move: { keys: ['Arrow', 'Alt+Arrow'] },
  moveFine: { keys: ['Ctrl+Arrow'] },
  resize: { keys: ['Shift+Arrow'] },
  resizeFine: { keys: ['Ctrl+Shift+Arrow'] },
  clear: { keys: ['Escape'] },
  nextObject: { keys: ['Tab'], worksIn: ['slide'] },
  previousObject: { keys: ['Shift+Tab'], worksIn: ['slide'] },
  nextSlide: { keys: ['PageDown'] },
  previousSlide: { keys: ['PageUp'] },
  // In every field too, or the browser would zoom the full page
  zoomIn: { label: 'Zoom in', keys: ['Ctrl+Plus'], worksIn: EVERYWHERE },
  zoomOut: { label: 'Zoom out', keys: ['Ctrl+Minus'], worksIn: EVERYWHERE },
  zoomFit: { label: 'Fit', keys: ['Ctrl+Alt+O'], worksIn: EVERYWHERE },
  /** Held down, the mouse moves the slide in the view. */
  pan: { keys: ['Space'] },
};

type Keys = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** With Shift, these keys write another letter. */
const PLACES: Record<string, string> = { ']': 'BracketRight', '[': 'BracketLeft', '>': 'Period', '<': 'Comma' };
/** What these keys write. Some keyboards need Shift for it and others do not, so Shift is part of the sign. */
const SIGNS: Record<string, (e: Keys) => boolean> = {
  Plus: (e) => e.key === '+' || (e.key === '=' && !e.shiftKey),
  Minus: (e) => e.key === '-' || e.key === '_',
  Space: (e) => e.key === ' ' && !e.shiftKey,
};

function isPressed(keys: string, e: Keys): boolean {
  const parts = keys.split('+');
  const key = parts[parts.length - 1];
  if ((e.ctrlKey || e.metaKey) !== parts.includes('Ctrl') || e.altKey !== parts.includes('Alt')) return false;
  if (SIGNS[key]) return SIGNS[key](e);
  if (e.shiftKey !== parts.includes('Shift')) return false;
  // On a Mac, Alt writes another letter
  if (e.metaKey && e.altKey && e.code === `Key${key}`) return true;
  if (key === 'Arrow') return /^Arrow(Left|Right|Up|Down)$/.test(e.key);
  return PLACES[key] ? e.code === PLACES[key] : e.key.toLowerCase() === key.toLowerCase();
}

export function commandFor(e: Keys, focus: Focus): Command | null {
  const names = Object.keys(COMMANDS) as Command[];
  return (
    names.find((name) => {
      const { keys = [], worksIn = SLIDE, isClipboard } = COMMANDS[name];
      return !isClipboard && worksIn.includes(focus) && keys.some((each) => isPressed(each, e));
    }) ?? null
  );
}

const isThisMac = () => /Mac/.test(globalThis.navigator?.userAgent ?? '');

/** The keys of a command, to show in a menu. */
export function keysOf(command: Command, isMac = isThisMac()): string | undefined {
  const keys = COMMANDS[command].keys?.[0];
  return isMac ? keys?.replace('Ctrl', 'Cmd') : keys;
}

/** The user types, in a field or on the slide. */
export const isTypingIn = (target: Element | null) => ['text', 'typing'].includes(focusOf(target));

/** Inputs that hold no text. */
const NO_TEXT = ['color', 'checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file'];

export function focusOf(target: Element | null): Focus {
  if (!target) return 'slide';
  if (target.closest('[contenteditable]:not([contenteditable="false"])')) return 'typing';
  if (target.closest('textarea')) return 'text';
  if (target.closest('select')) return 'choice';
  const input = target.closest('input');
  if (input && !NO_TEXT.includes(input.type)) return input.type === 'number' && !input.dataset.typing ? 'choice' : 'text';
  // The resize squares are buttons too, but they belong to the object
  return input || target.closest('button:not([data-handle]), a, [role=separator]') ? 'control' : 'slide';
}
