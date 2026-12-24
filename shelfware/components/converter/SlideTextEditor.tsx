import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { selectedPart, selectPart } from '@/lib/converter/editText';
import type { TextPart } from '@/lib/converter/textLook';
import { showInArea } from './scrollArea';

interface SlideTextEditorProps {
  /** The text as it looks before editing. */
  children: ReactNode;
  label: string;
  /** Where the user double-clicked. Without it, the cursor goes to the end of the text. */
  point?: { x: number; y: number };
  /** What to select at the start, in place of the word at `point`. */
  select?: 'all' | TextPart;
  /** Sees each key first. */
  onKey?: (e: KeyboardEvent<HTMLElement>) => void;
  /** Runs before the browser changes the text. It can do the change itself and tell the browser not to. */
  onBeforeInput?: (e: InputEvent, editor: HTMLElement) => void;
  /** `isBuilding`: some keyboards build a letter from several keys, and it is not finished yet. */
  onType: (editor: HTMLElement, isBuilding: boolean) => void;
  /** The words that are selected now, or the cursor. */
  onSelect?: (part: TextPart) => void;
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
export function SlideTextEditor({ children, label, point, select, onKey, onBeforeInput, onType, onSelect, onDone }: SlideTextEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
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

  const latest = useRef({ onSelect, onDone, onBeforeInput });
  useLayoutEffect(() => {
    latest.current = { onSelect, onDone, onBeforeInput };
  });
  useEffect(() => {
    let part: TextPart | null = null;
    const followSelection = () => {
      const selected = ref.current && selectedPart(ref.current);
      if (!selected) return;
      part = selected;
      latest.current.onSelect?.(selected);
    };
    /** The user goes on somewhere else, straight from a tool. */
    const leave = (e: FocusEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target && !ref.current?.contains(target) && !isTool(target)) latest.current.onDone();
    };
    /** A tool is done, for example after Enter or Esc. The keys belong to the text again. */
    const comeBack = (e: FocusEvent) => {
      const editor = ref.current;
      if (!editor || e.relatedTarget || !document.hasFocus() || !(e.target instanceof Element && isTool(e.target))) return;
      editor.focus({ preventScroll: true });
      if (part) selectPart(editor, part);
    };
    // React has an event with this name, but it does not tell what the browser is going to do
    const editor = ref.current;
    const beforeInput = (e: InputEvent) => {
      if (editor) latest.current.onBeforeInput?.(e, editor);
    };
    editor?.addEventListener('beforeinput', beforeInput);
    document.addEventListener('selectionchange', followSelection);
    document.addEventListener('focusin', leave);
    document.addEventListener('focusout', comeBack);
    return () => {
      editor?.removeEventListener('beforeinput', beforeInput);
      document.removeEventListener('selectionchange', followSelection);
      document.removeEventListener('focusin', leave);
      document.removeEventListener('focusout', comeBack);
    };
  }, []);

  return (
    <div
      ref={ref}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      className="cursor-text select-text outline-none"
      onInput={(e) => onType(e.currentTarget, (e.nativeEvent as InputEvent).isComposing)}
      onCompositionEnd={(e) => onType(e.currentTarget, false)}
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
      onDoubleClick={(e) => {
        e.stopPropagation();
        // The browser would take "18.4M " out of "$18.4M "
        selectWordAt(e.currentTarget, { x: e.clientX, y: e.clientY });
      }}
    >
      {textAtStart}
    </div>
  );
}
