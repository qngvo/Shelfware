import { limitFontSize, changeText as changeTableText, setAlign, wholeTable, type TextLook } from './editTable.ts';
import { formatRuns } from './editText.ts';
import { bulletsOf, bulletTypeOf, changeLevel, changeLooks, moveLevel, setBullets, setBulletType, type BulletKind, type TextPart } from './paragraphs.ts';
import type { Command } from './shortcuts.ts';
import type { BulletType, SlideElement, TextElement, TextRun } from './types.ts';

/** How text looks, and how the user changes it. The keys, the toolbar and the side panel all make a `TextEdit`. */

export type { TextPart };

type Align = 'left' | 'center' | 'right';

/** One change. The first three are for letters, the next four for paragraphs, the others for the full box. */
export type TextEdit =
  | { look: TextLook }
  /** Points up or down. */
  | { sizeBy: number }
  /** One step up or down in the list of PowerPoint. */
  | { sizeStep: 1 | -1 }
  /** null takes them away. */
  | { bullets: BulletKind | null }
  | { bulletType: BulletType }
  /** Bullets one level in or out. */
  | { level: 1 | -1 }
  /** All bullets of a level to the left or right, wherever they are in the box. */
  | { moveLevel: { level: number; byPt: number } }
  | { align: Align }
  | { valign: TextElement['valign'] }
  /** 1 is single spacing. */
  | { lineSpacing: number };

/** What the text has in common. A value that is missing is not the same everywhere. */
export interface TextState {
  /** Bold and the like go by the first letter, as in PowerPoint. */
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  fontFace?: string;
  fontSizePt?: number;
  color?: string;
  /** What all paragraphs have. null: none, or not the same. */
  bullets?: BulletKind | null;
  /** The type that all of them have, such as "✓" or "a.". null: none, or not the same. */
  bulletType?: string | null;
  align?: TextElement['align'];
  valign?: TextElement['valign'];
  /** 1 is single spacing. A text box without a spacing of its own is single. */
  lineSpacing?: number;
  /** The same in points, as PowerPoint shows it. Missing if single is all that the text says. */
  lineSpacingPt?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Read from desktop PowerPoint. Above 96 each step is a fifth more
const SIZES = [5, 6, 7, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96, 115, 138, 166];

export function nextFontSize(sizePt: number, direction: 1 | -1): number {
  const next = direction === 1 ? SIZES.find((size) => size > sizePt) : SIZES.findLast((size) => size < sizePt);
  return limitFontSize(next ?? sizePt);
}

/** The full look of a letter: what the run does not say, the box says. */
function lookOfRun(run: TextRun, el: TextElement) {
  return {
    bold: Boolean(run.bold ?? el.bold),
    italic: Boolean(run.italic ?? el.italic),
    underline: Boolean(run.underline),
    strike: Boolean(run.strike),
    fontFace: run.fontFace ?? el.fontFace,
    fontSizePt: run.fontSizePt ?? el.fontSizePt,
    color: run.color ?? el.color,
  };
}

const biggest = (el: TextElement) => Math.max(...el.runs.filter((run) => run.text || el.runs.length === 1).map((run) => run.fontSizePt ?? el.fontSizePt), 0) || el.fontSizePt;

// The limit of PowerPoint, and below a half the lines cannot be read
const LINE_SPACING = { min: 0.5, max: 9.99 };
const limitLineSpacing = (lineSpacing: number) => Math.min(LINE_SPACING.max, Math.max(LINE_SPACING.min, lineSpacing));

/** Single spacing is 1.2 times the size of the letters. */
const spacingFor = (el: TextElement, lineSpacing: number) => round2(biggest(el) * 1.2 * limitLineSpacing(lineSpacing));

/** Neighbors that look the same become one piece, so that a text does not fall apart with every change. */
function joinRuns(runs: TextRun[], el: TextElement): TextRun[] {
  const rest = ({ letterSpacingPt, hyperlink, highlight, script }: TextRun) => [letterSpacingPt, hyperlink, highlight, script];
  const lookOf = (run: TextRun) => JSON.stringify([lookOfRun(run, el), rest(run)]);
  return runs.reduce<TextRun[]>((joined, run) => {
    const last = joined.at(-1);
    if (last && !last.breakLine && !run.breakLine && lookOf(last) === lookOf(run)) joined[joined.length - 1] = { ...last, text: last.text + run.text };
    else joined.push(run);
    return joined;
  }, []);
}

/** What a change does to one run. null: the change is for the full box. */
export function changeOfRun(edit: TextEdit): ((run: TextRun, base: { fontSizePt: number }) => TextRun) | null {
  if ('look' in edit) return (run) => ({ ...run, ...edit.look });
  if ('sizeBy' in edit) return (run, base) => ({ ...run, fontSizePt: limitFontSize((run.fontSizePt ?? base.fontSizePt) + edit.sizeBy) });
  if ('sizeStep' in edit) return (run, base) => ({ ...run, fontSizePt: nextFontSize(run.fontSizePt ?? base.fontSizePt, edit.sizeStep) });
  return null;
}

/** What a change works on. */
export const scopeOf = (edit: TextEdit) => (changeOfRun(edit) ? 'letters' : ['bullets', 'bulletType', 'level', 'moveLevel'].some((name) => name in edit) ? 'paragraphs' : 'box');

function changeTextBox(el: TextElement, edit: TextEdit, part?: TextPart): TextElement {
  if ('align' in edit) return { ...el, align: edit.align };
  if ('valign' in edit) return { ...el, valign: edit.valign };
  if ('lineSpacing' in edit) return changeLooks({ ...el, lineSpacingPt: spacingFor(el, edit.lineSpacing) }, (look) => ({ ...look, lineSpacingPt: undefined }));
  if ('bullets' in edit) return setBullets(el, edit.bullets, part);
  if ('bulletType' in edit) return setBulletType(el, edit.bulletType, part);
  if ('level' in edit) return changeLevel(el, edit.level, part);
  if ('moveLevel' in edit) return moveLevel(el, edit.moveLevel.level, edit.moveLevel.byPt);
  const change = changeOfRun(edit)!;
  const next = { ...el };
  if (part) next.runs = formatRuns(el.runs, part.from, part.to, (run) => change(run, el));
  else {
    const { bold, italic, color, fontSizePt, fontFace } = el;
    const own = change({ text: '', bold, italic, color, fontSizePt, fontFace }, el);
    Object.assign(next, { bold: own.bold, italic: own.italic, color: own.color ?? color, fontSizePt: own.fontSizePt ?? fontSizePt, fontFace: own.fontFace ?? fontFace });
    next.runs = el.runs.map((run) => change(run, el));
  }
  next.runs = joinRuns(next.runs, next);
  // With the old fixed spacing, bigger letters would lie over the line above them
  const growth = biggest(next) / biggest(el);
  if (el.lineSpacingPt) next.lineSpacingPt = round2(el.lineSpacingPt * growth);
  return changeLooks(next, (look) => (look.lineSpacingPt ? { ...look, lineSpacingPt: round2(look.lineSpacingPt * growth) } : look));
}

/** Does one change on a text box, on some letters of it, or on all cells of a table. Gives the same object back if nothing changed. */
export function applyTextEdit(el: SlideElement, edit: TextEdit, part?: TextPart): SlideElement {
  if (el.kind === 'text') {
    const next = changeTextBox(el, edit, part);
    return JSON.stringify(next) === JSON.stringify(el) ? el : next;
  }
  if (el.kind !== 'table') return el;
  const change = changeOfRun(edit);
  if (change) return changeTableText(el, wholeTable(el), change);
  return 'align' in edit || 'valign' in edit ? setAlign(el, wholeTable(el), edit) : el;
}

function inCommon<T>(values: T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

/** The runs in a part of the text. For a cursor, the letter before it, or the first one. */
function runsIn(runs: TextRun[], part?: TextPart): TextRun[] {
  if (!part) return runs;
  const { from, to } = part.from < part.to ? part : { from: Math.max(0, part.from - 1), to: Math.max(1, part.from) };
  const inside: TextRun[] = [];
  formatRuns(runs, from, to, (run) => {
    inside.push(run);
    return run;
  });
  return inside.length > 0 ? inside : runs.slice(0, 1);
}

function stateOf(letters: Array<ReturnType<typeof lookOfRun>>): Omit<TextState, 'bullets' | 'bulletType' | 'align' | 'valign' | 'lineSpacing' | 'lineSpacingPt'> {
  const [{ bold, italic, underline, strike }] = letters;
  return {
    bold, italic, underline, strike,
    fontFace: inCommon(letters.map((look) => look.fontFace)),
    fontSizePt: inCommon(letters.map((look) => look.fontSizePt)),
    color: inCommon(letters.map((look) => look.color)),
  };
}

const withWords = (runs: TextRun[]) => {
  const words = runs.filter((run) => run.text.trim());
  return words.length > 0 ? words : runs.length > 0 ? runs : [{ text: '' }];
};
const lettersOf = (el: TextElement, part?: TextPart) => withWords(runsIn(el.runs, part)).map((run) => lookOfRun(run, el));

export function lookOfText(el: TextElement, part?: TextPart): TextState {
  return {
    ...stateOf(lettersOf(el, part)),
    bullets: bulletsOf(el, part),
    bulletType: bulletTypeOf(el, part),
    align: el.align,
    valign: el.valign,
    lineSpacing: el.lineSpacingPt ? round2(el.lineSpacingPt / (biggest(el) * 1.2)) : 1,
    lineSpacingPt: el.lineSpacingPt,
  };
}

/** The look of all text in some objects. null: there is no text in them. */
export function lookOfObjects(elements: SlideElement[]): TextState | null {
  const boxes = elements.filter((el) => el.kind === 'text');
  const cells = elements.filter((el) => el.kind === 'table').flatMap((el) => el.rows.flat());
  if (boxes.length + cells.length === 0) return null;
  const letters = [
    ...boxes.flatMap((el) => lettersOf(el)),
    // A cell says the same things about its letters as a text box does
    ...cells.flatMap((cell) => withWords(cell.runs).map((run) => lookOfRun(run, cell as unknown as TextElement))),
  ];
  return {
    ...stateOf(letters),
    bullets: inCommon(boxes.map((el) => bulletsOf(el))) ?? null,
    bulletType: inCommon(boxes.map((el) => bulletTypeOf(el))) ?? null,
    align: inCommon([...boxes, ...cells].map((each) => each.align)),
    valign: inCommon([...boxes, ...cells].map((each) => each.valign)),
    lineSpacing: inCommon(boxes.map((el) => lookOfText(el).lineSpacing)),
    lineSpacingPt: inCommon(boxes.map((el) => el.lineSpacingPt)),
  };
}

/** The word that a cursor is in. A figure such as $18.4M is one word. null at the start or the end of a word. */
export function wordAround(text: string, at: number): TextPart | null {
  const from = at - (text.slice(0, at).match(/\S+$/)?.[0].length ?? 0);
  const word = text.slice(from).match(/^\S+/)?.[0].replace(/[.,;:!?]+$/, '') ?? '';
  return at > from && at < from + word.length ? { from, to: from + word.length } : null;
}

const COMMAND_EDITS: Partial<Record<Command, (look: TextState) => TextEdit>> = {
  bold: ({ bold }) => ({ look: { bold: !bold } }),
  italic: ({ italic }) => ({ look: { italic: !italic } }),
  underline: ({ underline }) => ({ look: { underline: !underline } }),
  largerText: () => ({ sizeStep: 1 }),
  smallerText: () => ({ sizeStep: -1 }),
  alignLeft: () => ({ align: 'left' }),
  alignCenter: () => ({ align: 'center' }),
  alignRight: () => ({ align: 'right' }),
  deeperLevel: () => ({ level: 1 }),
  higherLevel: () => ({ level: -1 }),
};

/** The change that a command makes. null: the command is not about how text looks. */
export function editForCommand(command: Command | null, look: TextState): TextEdit | null {
  return (command && COMMAND_EDITS[command]?.(look)) ?? null;
}
