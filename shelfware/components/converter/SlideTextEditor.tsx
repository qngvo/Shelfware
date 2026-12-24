import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { selectPart } from '@/lib/converter/editText';
import { showInArea } from './scrollArea';

interface SlideTextEditorProps {
  /** The text as it looks before editing. */
  children: ReactNode;
  label: string;
  /** Flows after a bullet on the same line. */
  inline?: boolean;
  /** Where the user double-clicked. Without it, the cursor goes to the end of the text. */
  point?: { x: number; y: number };
  /** What to select at the start, in place of the word at `point`. */
  select?: 'all' | { from: number; to: number };
  /** Sees each key first. */
  onKey?: (e: KeyboardEvent<HTMLElement>) => void;
  onType: (editor: HTMLElement) => void;
  onDone: () => void;
}

/** Selects the word at a point on the screen. A figure such as $18.4M counts as one word. */
function selectWordAt(editor: HTMLElement, point: { x: number; y: number }): boolean {
  const caret = document.caretPositionFromPoint?.(point.x, point.y);
  const node = caret?.offsetNode;
  if (!caret || !node || node.nodeType !== Node.TEXT_NODE || !editor.contains(node)) return false;
  const text = node.textContent ?? '';
  const start = text.slice(0, caret.offset).search(/\S+$/);
  const from = start === -1 ? caret.offset : start;
  const word = text.slice(from).match(/^\S+/)?.[0].replace(/[.,;:!?]+$/, '') ?? '';
  window.getSelection()?.setBaseAndExtent(node, from, node, from + word.length);
  return true;
}

/** Scrolls to the cursor. While the user types, the browser does that itself. */
function showCursor(editor: HTMLElement) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0).cloneRange();
  // At the end of the text the browser gives no place for a cursor, but for the last letter it does
  if (range.collapsed) range.selectNodeContents(editor);
  const lines = range.getClientRects();
  const last = lines[lines.length - 1];
  if (!last) return showInArea(editor, editor.getBoundingClientRect());
  const isAll = !selection.isCollapsed;
  showInArea(editor, isAll ? range.getBoundingClientRect() : { left: last.right - 1, top: last.top, right: last.right, bottom: last.bottom });
}

/** A tool for this text, such as the font size field. Using it does not end the typing. */
const isTool = (target: Element | null) => Boolean(target?.closest('[data-keeps-typing]'));

/** Text that the user edits directly on the slide. */
export function SlideTextEditor({ children, label, inline, point, select, onKey, onType, onDone }: SlideTextEditorProps) {
  const ref = useRef<HTMLSpanElement>(null);
  // While the user types, the browser owns this text. React draws it once and then leaves it alone.
  const [textAtStart] = useState(children);
  const [atStart] = useState({ point, select });

  useEffect(() => {
    const editor = ref.current;
    if (!editor || isTool(document.activeElement)) return;
    editor.focus({ preventScroll: true });
    const { point, select } = atStart;
    if (select && select !== 'all') return selectPart(editor, select);
    if (!select && point && selectWordAt(editor, point)) return;
    const selection = window.getSelection();
    selection?.selectAllChildren(editor);
    if (select !== 'all') selection?.collapseToEnd();
    showCursor(editor);
  }, [atStart]);

  return (
    <span
      ref={ref}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      className="cursor-text select-text outline-none"
      style={{ display: inline ? 'inline' : 'block' }}
      onInput={(e) => onType(e.currentTarget)}
      onBlur={(e) => {
        // Switching to another window also blurs; the user is not done then
        if (document.activeElement !== e.currentTarget && !isTool(e.relatedTarget)) onDone();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        onKey?.(e);
        if (e.key === 'Escape') e.currentTarget.blur();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {textAtStart}
    </span>
  );
}
