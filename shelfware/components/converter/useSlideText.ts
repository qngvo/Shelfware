import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { cleanText, partOf, plainText, readTypedText, selectedPart } from '@/lib/converter/editText';
import { createStepNamer, newStep } from '@/lib/converter/editorUtils';
import { joinPlace, paragraphAt, paragraphsIn, paragraphsOf, pasteText, replaceText, setBullets, splitParagraph, styleAt } from '@/lib/converter/paragraphs';
import { commandFor } from '@/lib/converter/shortcuts';
import {
  applyTextEdit,
  editForCommand,
  scopeOf,
  lookOfObjects,
  lookOfText,
  wordAround,
  type TextEdit,
  type TextPart,
  type TextState,
} from '@/lib/converter/textLook';
import type { SlideData, SlideElement, TextElement, TextRun } from '@/lib/converter/types';

/** The text box that the user types in. */
export interface TypingSession {
  /** All letters that are typed at one place are one step for Undo. */
  id: string;
  /** A new key draws the text again, for example with other bold words. */
  key: string;
  /** The text box before the first letter. */
  start: TextElement;
  point?: { x: number; y: number };
  select?: 'all' | TextPart;
  /** Letters were typed in this step. */
  hasTyped?: boolean;
}

/** Where the cursor is, and how the next letter there will look. */
interface NextLetter {
  at: number;
  look: Partial<TextRun>;
}

type TextBoxPlace = Partial<Pick<TextElement, 'x' | 'w' | 'h' | 'noWrap'>>;

interface SlideTextOptions {
  slide: SlideData;
  selectedIds: string[];
  selectedElements: SlideElement[];
  /** Text can be changed here. */
  isOn: boolean;
  /** Changes with the same `step` are one step for Undo. */
  onEdit: (id: string, step: string, change: (el: SlideElement) => SlideElement) => void;
  onHistory?: (command: 'undo' | 'redo') => void;
  onStartTyping?: () => void;
  /** The user is done with this text box. */
  onTyped?: (id: string, step: string, isNew: boolean) => void;
  /** The place and size that a text box needs for the text in `content`. */
  fit: (box: TextElement, content: HTMLElement) => TextBoxPlace;
  /** The drawn text of a box. */
  contentOf: (id: string) => HTMLElement | null;
  /** Tells that these objects got other text looks, so that tables measure their rows again. */
  onChanged: (ids: string[], step: string) => void;
}

/** The letters with one character for each, as the browser counts them in the text that is being typed. */
const lettersOf = (el: TextElement) => el.runs.map((run) => run.text + (run.breakLine ? '\n' : '')).join('');

/** Where two texts are not the same, as a part of the second one. */
function changedPart(before: string, after: string): TextPart {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start++;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from: start, to: after.length - end };
}

/** Another text in a box. All else of the box stays as it is now. */
const withText = (el: SlideElement, { runs, paragraph, lineSpacingPt, levelPt }: TextElement): SlideElement =>
  el.kind === 'text' ? { ...el, runs, paragraph, lineSpacingPt, levelPt, label: plainText(runs) === plainText(el.runs) ? el.label : labelOf(runs) } : el;

const lookOfLetters = ({ bold, italic, underline, strike, fontFace, fontSizePt, color }: TextState): Partial<TextRun> => ({
  bold, italic, underline, strike, fontFace, fontSizePt, color,
});

/** The one place that knows which text the user types in, which words are selected, and how to change their look. */
export function useSlideText({
  slide,
  selectedIds,
  selectedElements,
  isOn,
  onEdit,
  onHistory,
  onStartTyping,
  onTyped,
  fit,
  contentOf,
  onChanged,
}: SlideTextOptions) {
  const [typing, setTyping] = useState<TypingSession | null>(null);
  /** The words that are selected in it, or the cursor. */
  const [part, setPart] = useState<TextPart | null>(null);
  const [next, setNext] = useState<NextLetter | null>(null);
  const [toFit, setToFit] = useState<{ ids: string[]; step: string } | null>(null);
  const [stepFor] = useState(() => createStepNamer());
  const isComposing = useRef(false);
  const isShift = useRef(false);
  /** The text box was made for this typing. */
  const isNew = useRef(false);
  /** Where the last letter left the cursor. If it is somewhere else now, the next letters are a new step for Undo. */
  const typedAt = useRef<TextPart | null>(null);

  // The same, but known at once: one key can follow on another before the next drawing
  const now = useRef<{ slide: SlideData; session: TypingSession | null; part: TextPart | null; next: NextLetter | null }>({
    slide, session: null, part: null, next: null,
  });
  useLayoutEffect(() => {
    now.current.slide = slide;
  });
  const setNextLetter = (letter: NextLetter | null) => {
    now.current.next = letter;
    setNext(letter);
  };
  const openSession = (session: TypingSession | null) => {
    now.current.session = session;
    setTyping(session);
    setNextLetter(null);
  };
  const findText = (id: string) =>
    now.current.slide.elements.find((el): el is TextElement => el.id === id && el.kind === 'text' && !el.hidden);

  const begin = (start: TextElement, at: { step?: string; point?: TypingSession['point']; select?: TypingSession['select'] } = {}) => {
    if (!isOn) return;
    onStartTyping?.();
    now.current.part = null;
    isNew.current = Boolean(at.step);
    setPart(null);
    openSession({ id: at.step ?? newStep(), key: newStep(), start, point: at.point, select: at.select });
  };

  const done = (session: TypingSession) => {
    // The text can be drawn anew in the meantime
    if (now.current.session?.key !== session.key) return;
    openSession(null);
    onTyped?.(session.start.id, session.id, isNew.current);
  };
  // Something else is selected, so the user is done. Often the text has the focus then, but not after a tool was used
  useEffect(() => {
    const { session } = now.current;
    if (session && !(selectedIds.length === 1 && selectedIds[0] === session.start.id)) done(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another selection ends the typing
  }, [selectedIds]);

  // After another look, the text needs another place. Only the browser knows how much, so this follows the drawing
  useLayoutEffect(() => {
    if (!toFit) return;
    for (const id of toFit.ids) {
      const el = findText(id);
      const content = contentOf(id);
      if (!el || !content) continue;
      const place = fit(el, content);
      const isSame = (Object.keys(place) as Array<keyof TextBoxPlace>).every((key) => place[key] === el[key]);
      if (!isSame) onEdit(id, toFit.step, (current) => (current.kind === 'text' ? { ...current, ...place } : current));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each change of a look
  }, [toFit]);

  const type = (session: TypingSession, editor: HTMLElement, isBuilding: boolean) => {
    isComposing.current = isBuilding;
    const content = editor.parentElement;
    const current = now.current.session;
    if (!content || current?.key !== session.key) return;
    const { start } = current;
    const read = readTypedText(editor, start);
    const letter = now.current.next;
    const cursor = selectedPart(editor);
    if (letter && cursor && cursor.to > letter.at && !isBuilding) {
      // The first letter in the look that was chosen for it. The rest of the typing goes on in there
      const typed = applyTextEdit(read, { look: letter.look }, { from: letter.at, to: cursor.to });
      if (typed.kind !== 'text') return;
      const step = newStep();
      onEdit(start.id, step, (el) => withText(el, typed));
      openSession({ id: step, key: newStep(), start: typed, select: { from: cursor.to, to: cursor.to } });
      setToFit({ ids: [start.id], step });
      return;
    }
    now.current.session = { ...current, hasTyped: true };
    typedAt.current = cursor;
    // The browser joined paragraphs by itself, while a letter was built from several keys
    const isJoined = !isBuilding && paragraphsOf(read).length !== paragraphsOf(start).length;
    if (isJoined) return redraw(read, cursor ?? { from: 0, to: 0 }, current.id);
    const place = fit(start, content);
    onEdit(start.id, current.id, (el) => ({ ...withText(el, read), ...place }));
    // The browser draws the letters, but not the numbers after them
    for (const [i, { sign, from, to }] of paragraphsOf(read).entries()) {
      const block = editor.querySelector<HTMLElement>(`[data-paragraph="${i}"]`);
      if (!block) continue;
      if (sign) block.dataset.sign = sign;
      block.toggleAttribute('data-empty', from === to);
    }
  };

  /** Puts a changed text into the box and draws it anew, with the cursor in its place. */
  const redraw = (changed: TextElement, select: TextPart, step: string) => {
    flushSync(() => {
      onEdit(changed.id, step, (el) => withText(el, changed));
      openSession({ id: newStep(), key: newStep(), start: changed, select });
      setToFit({ ids: [changed.id], step });
    });
  };

  /**
   * What makes, joins or cuts paragraphs is done here, on the data. The browser does not know our paragraphs. All other
   * typing is left to it.
   */
  const beforeInput = (e: InputEvent, editor: HTMLElement) => {
    const { session } = now.current;
    if (!session || !findText(session.start.id)) return;
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      return goBack(e.inputType === 'historyUndo' ? 'undo' : 'redo');
    }
    // These cannot be stopped. What comes out of them is read afterwards
    if (e.isComposing || e.inputType.includes('Composition')) return;
    const selected = selectedPart(editor);
    const range = e.getTargetRanges()[0];
    const part = (range && partOf(editor, range)) ?? selected;
    if (!selected || !part) return;

    const el = { ...readTypedText(editor, session.start), lineSpacingPt: findText(session.start.id)?.lineSpacingPt };
    const change = (changed: TextElement, cursor: number) => {
      e.preventDefault();
      if (changed === el) return;
      // A new text box and its first change are one step
      redraw(changed, { from: cursor, to: cursor }, isNew.current && !lettersOf(el).trim() ? session.id : newStep());
    };
    const paragraph = paragraphAt(el, part.from);
    const isInOne = part.to <= paragraph.to;

    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
      return change(splitParagraph(el, part, isShift.current ? 'same' : undefined), part.from + 1);
    }
    if (e.inputType.startsWith('delete')) {
      const isBack = e.inputType.endsWith('Backward');
      if (selected.from === selected.to && (isBack || e.inputType.endsWith('Forward'))) {
        const at = selected.from;
        const isAtSign = isBack && paragraphAt(el, at).from === at && paragraphAt(el, at).look.bullet;
        if (isAtSign) return change(setBullets(el, null, { from: at, to: at }), at);
        const join = joinPlace(el, at, isBack ? 'back' : 'forward');
        if (join !== undefined) return join ? change(replaceText(el, join), join.from) : e.preventDefault();
      }
      if (isInOne && part.to - part.from < paragraph.to - paragraph.from) return;
      // The text goes on to the place where it is dropped, and would get lost if it were taken away first
      if (e.inputType === 'deleteByDrag') return e.preventDefault();
      if (part.from < part.to) change(replaceText(el, part), part.from);
      return;
    }
    if (e.inputType.startsWith('insert')) {
      const isTyped = e.inputType === 'insertText';
      const text = cleanText(e.data ?? e.dataTransfer?.getData('text/plain') ?? '').replace(isTyped ? '' : /\n$/, '');
      if (!text) return;
      const pasted = isTyped ? null : pasteText(el, part, text);
      // One line without a sign, in one paragraph: the browser does that well
      if (isInOne && (isTyped || !/\n/.test(text)) && (!pasted || pasted.cursor === part.from + text.length)) return;
      if (pasted) return change(pasted.el, pasted.cursor);
      const style = styleAt(el, part.from < paragraph.to ? part.from + 1 : part.from);
      change(replaceText(el, part, [{ ...style, text }]), part.from + text.length);
    }
  };

  const select = (selected: TextPart) => {
    now.current.part = selected;
    setPart(selected);
    const { session } = now.current;
    const last = typedAt.current;
    if (session?.hasTyped && !isComposing.current && last && (selected.from !== last.from || selected.to !== last.to)) {
      now.current.session = { ...session, id: newStep(), hasTyped: false };
    }
    const letter = now.current.next;
    if (letter && !isComposing.current && (selected.from !== letter.at || selected.to !== letter.at)) setNextLetter(null);
  };

  /** The browser tells about another selection a moment late. A key that follows at once must not work on the old words. */
  const selectedNow = (): TextPart | null => {
    const editor = document.activeElement;
    const isEditor = editor instanceof HTMLElement && now.current.session && contentOf(now.current.session.start.id)?.contains(editor);
    const selected = isEditor ? selectedPart(editor) : null;
    if (selected) select(selected);
    return now.current.part;
  };

  const typed = typing && (slide.elements.find((el): el is TextElement => el.id === typing.start.id && el.kind === 'text') ?? null);
  const hasTextBox = selectedElements.some((el) => el.kind === 'text') || selectedElements.length > 1;
  /** The look of what a change would work on. null: there is no text. */
  const look: TextState | null = typed ? { ...lookOfText(typed, part ?? undefined), ...next?.look } : hasTextBox ? lookOfObjects(selectedElements) : null;

  /**
   * Changes the selected words, the word around the cursor, or all text that is selected. False: there is no text here to change.
   * `ids`: the objects that the change was made for. A number in the side panel can arrive when something else is selected already.
   */
  const change = (edit: TextEdit, step?: string, ids = selectedIds): boolean => {
    if (!isOn) return false;
    const isSize = 'sizeBy' in edit || 'sizeStep' in edit;
    // A held key is one step
    const stepNow = step ?? (isSize ? stepFor(`size ${ids.join(' ')}`, performance.now()) : newStep());
    const { session } = now.current;
    const el = session && ids.length === 1 && ids[0] === session.start.id ? findText(session.start.id) : null;
    if (!session || !el) {
      const targets = now.current.slide.elements.filter(({ id, kind, hidden }) => ids.includes(id) && !hidden && (kind === 'text' || kind === 'table'));
      const changed = targets.filter((each) => applyTextEdit(each, edit) !== each).map((each) => each.id);
      for (const id of changed) onEdit(id, stepNow, (each) => applyTextEdit(each, edit));
      if (changed.length > 0) {
        setToFit({ ids: changed, step: stepNow });
        onChanged(changed, stepNow);
      }
      return targets.length > 0;
    }

    const text = lettersOf(el);
    // Nothing is typed yet: all that comes gets the look. It stays one step with the new text box
    const isEmpty = !text.trim();
    if (scopeOf(edit) === 'paragraphs') {
      const cursor = selectedNow() ?? { from: text.length, to: text.length };
      const changed = applyTextEdit(el, edit, cursor);
      if (changed !== el && changed.kind === 'text') redraw(changed, cursor, isEmpty ? session.id : stepNow);
      return true;
    }
    if (scopeOf(edit) === 'box') {
      const own = isEmpty ? session.id : stepNow;
      const changed = applyTextEdit(el, edit);
      if (changed === el || changed.kind !== 'text') return true;
      onEdit(el.id, own, (each) => applyTextEdit(each, edit));
      const { align, valign, lineSpacingPt } = changed;
      now.current.session = { ...session, start: { ...session.start, align, valign, lineSpacingPt } };
      setTyping(now.current.session);
      setToFit({ ids: [el.id], step: own });
      return true;
    }
    const cursor = selectedNow() ?? { from: text.length, to: text.length };
    const words = isEmpty ? undefined : cursor.from < cursor.to ? cursor : wordAround(text, cursor.from);
    if (words === null) {
      const before = { ...lookOfLetters(lookOfText(el, cursor)), ...now.current.next?.look };
      const sample = applyTextEdit({ ...el, runs: [{ ...before, text: 'x' }] }, edit, { from: 0, to: 1 });
      if (sample.kind === 'text') setNextLetter({ at: cursor.from, look: lookOfLetters(lookOfText(sample)) });
      return true;
    }
    const changed = applyTextEdit(el, edit, words);
    if (changed === el || changed.kind !== 'text') return true;
    const own = isEmpty ? session.id : stepNow;
    onEdit(el.id, own, (each) => applyTextEdit(each, edit, words));
    openSession({ id: isEmpty ? own : newStep(), key: newStep(), start: changed, select: cursor });
    setToFit({ ids: [el.id], step: own });
    return true;
  };

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    isShift.current = e.shiftKey;
    const selected = selectedNow();
    const el = now.current.session && findText(now.current.session.start.id);
    const lookNow = el && { ...lookOfText(el, selected ?? undefined), ...now.current.next?.look };
    const edit = lookNow && editForCommand(commandFor(e.nativeEvent, 'typing'), lookNow);
    if (edit) {
      // In text without a bullet, Tab goes on to the next tool of the page
      if ('level' in edit && !paragraphsIn(el, selected ?? undefined).some(({ look }) => look.bullet)) return;
      e.preventDefault();
      change(edit);
      return;
    }
    const command = commandFor(e.nativeEvent, 'slide');
    if ((command !== 'undo' && command !== 'redo') || !now.current.session || !onHistory) return;
    e.preventDefault();
    goBack(command);
  };

  /** Undo and Redo while the user types. The browser can take back letters, but no bullets. */
  const goBack = (command: 'undo' | 'redo') => {
    const { session, part: selected } = now.current;
    const before = session && findText(session.start.id);
    if (!session || !before || !onHistory) return;
    flushSync(() => onHistory(command));
    const after = findText(session.start.id);
    if (!after) return openSession(null);
    // Only the look changed: the same words stay selected
    const [was, is] = [lettersOf(before), lettersOf(after)];
    openSession({ id: newStep(), key: newStep(), start: after, select: was === is ? (selected ?? undefined) : changedPart(was, is) });
  };

  return { typing, look, begin, change, type, select, done, onKey, beforeInput };
}

const labelOf = (runs: TextRun[]) => plainText(runs).trim().slice(0, 34) || 'Text box';
