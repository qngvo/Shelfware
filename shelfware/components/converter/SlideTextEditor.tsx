import { useEffect, useRef, useState, type ReactNode } from 'react';

interface SlideTextEditorProps {
  /** The text as it looks before editing. */
  children: ReactNode;
  label: string;
  /** Flows after a bullet on the same line. */
  inline?: boolean;
  /** Where the user double-clicked. Without it, the cursor goes to the end of the text. */
  point?: { x: number; y: number };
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

/** Text that the user edits directly on the slide. */
export function SlideTextEditor({ children, label, inline, point, onType, onDone }: SlideTextEditorProps) {
  const ref = useRef<HTMLSpanElement>(null);
  // While the user types, the browser owns this text. React draws it once and then leaves it alone.
  const [textAtStart] = useState(children);
  const [pointAtStart] = useState(point);

  useEffect(() => {
    const editor = ref.current;
    if (!editor) return;
    editor.focus({ preventScroll: true });
    if (pointAtStart && selectWordAt(editor, pointAtStart)) return;
    const selection = window.getSelection();
    selection?.selectAllChildren(editor);
    selection?.collapseToEnd();
  }, [pointAtStart]);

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
        if (document.activeElement !== e.currentTarget) onDone();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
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
