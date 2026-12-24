import { useEffect, useRef, useState } from 'react';

interface NumberFieldProps {
  id: string;
  /** As it is shown, so already rounded. Missing: not the same everywhere. */
  value: number | undefined;
  step: number;
  min?: number;
  max?: number;
  className?: string;
  onCommit: (value: number) => void;
}

/**
 * A number of one object. It counts when the user is done with it: on Enter, Tab or a click somewhere else.
 * Until then nothing changes, or "24" would first make the text 2 points. Esc takes back what was typed.
 *
 * Give it a `key` with the object in it. A click on another object then removes this field, and what was typed
 * still goes to the object it was typed for. (Learned from the number fields of Excalidraw.)
 */
export function NumberField({ id, value, step, min = -Infinity, max = Infinity, className, onCommit }: NumberFieldProps) {
  const [typed, setTyped] = useState<string | null>(null);
  /** The same as `typed`, but known at once: leaving the field can follow on a key before the next drawing. */
  const draft = useRef<string | null>(null);
  const setDraft = (text: string | null) => {
    draft.current = text;
    setTyped(text);
  };

  const finish = () => {
    const text = draft.current;
    setDraft(null);
    if (!text?.trim()) return;
    const number = Number(text);
    if (Number.isFinite(number) && number !== value) onCommit(Math.min(max, Math.max(min, number)));
  };

  const finishNow = useRef(finish);
  useEffect(() => {
    finishNow.current = finish;
  });
  useEffect(() => () => finishNow.current(), []);

  return (
    <input
      id={id}
      type="number"
      step={step}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      value={typed ?? value ?? ''}
      data-typing={typed !== null || undefined}
      className={className}
      onChange={(e) => {
        setDraft(e.target.value);
        // The arrow keys and the small arrows give a finished number: no letter was typed
        const isTyped = 'inputType' in e.nativeEvent && Boolean(e.nativeEvent.inputType);
        if (!isTyped) finish();
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setDraft(null);
        if (e.key !== 'Escape' && e.key !== 'Enter') return;
        // The focus can go back to text on the slide. This key must not go there too: it would replace the selected words
        e.preventDefault();
        e.currentTarget.blur();
      }}
    />
  );
}
