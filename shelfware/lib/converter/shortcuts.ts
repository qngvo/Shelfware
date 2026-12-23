/** The keys of the editor, in one list. A right-click menu can show the same commands later. Table cells have their own keys, in SlideTable.tsx. */

export type Command = 'save' | 'undo' | 'redo' | 'selectAll' | 'delete' | 'nudge' | 'clear';

/**
 * Who gets the keys.
 * - `text`: the user types. The keys belong to the text.
 * - `choice`: a list, or a number field with a finished number. It needs its arrow keys, but has nothing to undo itself.
 * - `slide`: everything else, also after a click on a button or a color.
 */
export type Focus = 'slide' | 'choice' | 'text';

type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;

const isMod = (e: Keys) => e.ctrlKey || e.metaKey;
const isLetter = (e: Keys, letter: string) => isMod(e) && e.key.toLowerCase() === letter;

const SHORTCUTS: Array<{ command: Command; matches: (e: Keys) => boolean; worksIn: Focus[] }> = [
  { command: 'save', matches: (e) => isLetter(e, 's') && !e.shiftKey, worksIn: ['slide', 'choice', 'text'] },
  { command: 'undo', matches: (e) => isLetter(e, 'z') && !e.shiftKey, worksIn: ['slide', 'choice'] },
  { command: 'redo', matches: (e) => isLetter(e, 'y') || (isLetter(e, 'z') && e.shiftKey), worksIn: ['slide', 'choice'] },
  { command: 'selectAll', matches: (e) => isLetter(e, 'a') && !e.shiftKey, worksIn: ['slide'] },
  { command: 'delete', matches: (e) => e.key === 'Delete' || e.key === 'Backspace', worksIn: ['slide'] },
  { command: 'nudge', matches: (e) => /^Arrow(Left|Right|Up|Down)$/.test(e.key), worksIn: ['slide'] },
  { command: 'clear', matches: (e) => e.key === 'Escape', worksIn: ['slide'] },
];

export function commandFor(e: Keys, focus: Focus): Command | null {
  return SHORTCUTS.find(({ matches, worksIn }) => worksIn.includes(focus) && matches(e))?.command ?? null;
}

/** Inputs that hold no text. */
const NO_TEXT = ['color', 'checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file'];

export function focusOf(target: Element | null): Focus {
  if (!target) return 'slide';
  if (target.closest('textarea, [contenteditable]:not([contenteditable="false"])')) return 'text';
  if (target.closest('select')) return 'choice';
  const input = target.closest('input');
  if (!input || NO_TEXT.includes(input.type)) return 'slide';
  return input.type === 'number' && !input.dataset.typing ? 'choice' : 'text';
}
