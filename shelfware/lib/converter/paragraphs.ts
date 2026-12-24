import { round2 } from './convertUtils.ts';
import type { Bullet, BulletType, NumberStyle, ParagraphLook, TextElement, TextRun } from './types.ts';

/**
 * Paragraphs of a text box: bullets, levels, and the changes that make, join or cut paragraphs. The text itself is one
 * row of runs, and a line break in it carries the look of what starts after it. So a look cannot lose its paragraph.
 */

/** Letters `from` to `to`. A line break counts as one letter. The same number twice is a cursor. */
export interface TextPart {
  from: number;
  to: number;
}

export type BulletKind = 'sign' | 'number';

export interface Paragraph {
  look: ParagraphLook;
  /** With the breaks inside the paragraph, and the place of each run in the text box. */
  runs: Array<{ run: TextRun; index: number }>;
  from: number;
  /** After its last letter. The break to the next paragraph is not in it. */
  to: number;
  /** What stands in front of it, such as "•" or "3.". */
  sign: string | null;
}

type Text = Pick<TextElement, 'runs' | 'paragraph'>;

const lengthOf = (run: TextRun) => run.text.length + (run.breakLine ? 1 : 0);
const isNewParagraph = (run: TextRun) => Boolean(run.breakLine) && run.paragraph !== 'same';
const lookAfter = (run: TextRun): ParagraphLook => (typeof run.paragraph === 'object' ? run.paragraph : {});
const kindOf = ({ bullet }: ParagraphLook): BulletKind | null => (!bullet ? null : 'sign' in bullet ? 'sign' : 'number');

const LEVELS = 9;
const LEVEL_PT = 36;

// ---------------------------------------------------------------- reading

function numberText(count: number, style: NumberStyle): string {
  if (style === '1') return `${count}.`;
  let text = '';
  if (style.toLowerCase() === 'a') {
    for (let left = count; left > 0; left = Math.floor((left - 1) / 26)) text = String.fromCharCode(97 + ((left - 1) % 26)) + text;
  } else {
    let left = count;
    for (const [value, letters] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) {
      for (; left >= value; left -= value) text += letters;
    }
  }
  return `${style === style.toUpperCase() ? text.toUpperCase() : text}.`;
}

/** Counts as PowerPoint does: an empty paragraph is not counted, and only the same level or a higher one starts a count again. */
function addSigns(paragraphs: Paragraph[]): Paragraph[] {
  const counts = new Map<number, { list: string; count: number }>();
  return paragraphs.map((paragraph) => {
    const { bullet, level = 0 } = paragraph.look;
    for (const other of [...counts.keys()]) if (other > level) counts.delete(other);
    if (!bullet || 'sign' in bullet) {
      counts.delete(level);
      return { ...paragraph, sign: bullet?.sign ?? null };
    }
    const { numbers, startAt = 1 } = bullet;
    const list = `${numbers} ${startAt}`;
    const before = counts.get(level);
    const count = before?.list === list ? before.count + 1 : startAt;
    const isEmpty = paragraph.from === paragraph.to;
    counts.set(level, { list, count: isEmpty ? count - 1 : count });
    return { ...paragraph, sign: numberText(count, numbers) };
  });
}

export function paragraphsOf(el: Text): Paragraph[] {
  const all: Paragraph[] = [{ look: el.paragraph ?? {}, runs: [], from: 0, to: 0, sign: null }];
  let at = 0;
  el.runs.forEach((run, index) => {
    at += lengthOf(run);
    if (isNewParagraph(run)) all.push({ look: lookAfter(run), runs: [], from: at, to: at, sign: null });
    else {
      const last = all[all.length - 1];
      last.runs.push({ run, index });
      last.to = at;
    }
  });
  return addSigns(all);
}

/** The paragraphs that a part of the text is in. All of them, if there is no part. */
export function paragraphsIn(el: Text, part?: TextPart): Paragraph[] {
  return paragraphsOf(el).filter(({ from, to }) => {
    if (!part) return true;
    // A selection that ends at the start of a line does not look as if that line were selected
    const isBefore = part.from < part.to ? from >= part.to && from > part.from : from > part.to;
    return !isBefore && to >= part.from;
  });
}

export const paragraphAt = (el: Text, at: number): Paragraph => paragraphsOf(el).findLast(({ from }) => from <= at)!;

/** The kind of bullet that all of these paragraphs have. null: not all, or not the same. */
export function bulletsOf(el: Text, part?: TextPart): BulletKind | null {
  const kinds = paragraphsIn(el, part).map(({ look }) => kindOf(look));
  return kinds.every((kind) => kind === kinds[0]) ? (kinds[0] ?? null) : null;
}

/** The type that all of these paragraphs have, as its first sign: "✓", or "a.". null: not all, or not the same. */
export function bulletTypeOf(el: Text, part?: TextPart): string | null {
  const types = paragraphsIn(el, part).map(({ look: { bullet } }) => (bullet ? signOfType(bullet) : null));
  return types.every((type) => type === types[0]) ? (types[0] ?? null) : null;
}
export const signOfType = (type: BulletType): string => ('sign' in type ? type.sign : numberText(1, type.numbers));

/** Signs that Arial has in the look we want. */
const IN_ARIAL = /^[•◦▪–—›»·]$/;
/** The slide and the PowerPoint file take the same font for a sign, or an arrow would look different there. */
export const signFont = (sign: string) => (IN_ARIAL.test(sign) ? 'Arial' : 'Segoe UI Symbol');

// ---------------------------------------------------------------- the look of paragraphs

const tidy = (look: ParagraphLook): ParagraphLook | undefined => {
  const kept = Object.entries(look).filter(([key, value]) => value !== undefined && !(value === 0 && key !== 'spaceBeforePt'));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
};

/** Changes looks. Gives the same object back if nothing changed. */
export function changeLooks<T extends Text>(el: T, change: (look: ParagraphLook, paragraph: Paragraph) => ParagraphLook, part?: TextPart): T {
  const touched = new Set(paragraphsIn(el, part).map(({ from }) => from));
  const looks = paragraphsOf(el).map((paragraph) => tidy(touched.has(paragraph.from) ? change(paragraph.look, paragraph) : paragraph.look));
  const next = { ...el };
  delete next.paragraph;
  if (looks[0]) next.paragraph = looks[0];
  let i = 0;
  next.runs = el.runs.map((run) => {
    if (!isNewParagraph(run)) return run;
    const next = { ...run };
    delete next.paragraph;
    const look = looks[++i];
    return look ? { ...next, paragraph: look } : next;
  });
  return JSON.stringify([next.paragraph, next.runs]) === JSON.stringify([el.paragraph, el.runs]) ? el : next;
}

// Read from desktop PowerPoint: the room for the sign, for letters up to this size
const ROOM: Record<BulletKind, Array<[upToPt: number, roomPt: number]>> = {
  sign: [[12, 13.5], [18, 22.5], [24, 27], [32, 36], [40, 45], [Infinity, 54]],
  number: [[12, 18], [18, 27], [24, 36], [32, 40.5], [40, 58.5], [Infinity, 72]],
};
const roomFor = (kind: BulletKind, sizePt: number) => ROOM[kind].find(([upTo]) => sizePt <= upTo)![1];

/** A paragraph in the same box that already has this kind of bullet on this level. A new one should look like it. */
const modelFor = (all: Paragraph[], kind: BulletKind, level: number) =>
  all.find(({ look }) => kindOf(look) === kind && (look.level ?? 0) === level)?.look;

/** Gives paragraphs a sign or a number, or takes it away. */
export function setBullets(el: TextElement, kind: BulletKind | null, part?: TextPart): TextElement {
  const all = paragraphsOf(el);
  return changeLooks(el, (look, { runs }) => {
    if (kindOf(look) === kind) return look;
    const level = look.level ?? 0;
    const rest = { ...look, bullet: undefined };
    const textLeftPt = look.bullet ? (look.leftPt ?? 0) - look.bullet.hangPt : level * LEVEL_PT;
    if (!kind) return { ...rest, leftPt: Math.max(0, textLeftPt) };
    const model = modelFor(all, kind, level);
    if (model && !look.bullet) return { ...rest, bullet: model.bullet, leftPt: model.leftPt };
    const hangPt = roomFor(kind, runs[0]?.run.fontSizePt ?? el.fontSizePt);
    const bullet: Bullet = kind === 'sign' ? { sign: '•', hangPt } : { numbers: '1', hangPt };
    return { ...rest, bullet, leftPt: Math.max(0, textLeftPt) + hangPt };
  }, part);
}

/** Gives paragraphs one type of bullet. A list keeps its color, its room for the sign, and where it starts to count. */
export function setBulletType(el: TextElement, type: BulletType, part?: TextPart): TextElement {
  const kind = 'sign' in type ? 'sign' : 'number';
  return changeLooks(setBullets(el, kind, part), (look) => {
    if (!look.bullet) return look;
    const { hangPt, color } = look.bullet;
    const startAt = 'startAt' in look.bullet && look.bullet.startAt ? { startAt: look.bullet.startAt } : {};
    const own = 'sign' in type ? { sign: type.sign } : { numbers: type.numbers, ...startAt };
    return { ...look, bullet: { ...own, hangPt, ...(color ? { color } : {}) } };
  }, part);
}

/** How much further in a level is: as the user set it, or as the levels in the box are, or as in PowerPoint. */
function stepOf(el: TextElement, all: Paragraph[]): number {
  if (el.levelPt) return el.levelPt;
  const bullets = all.filter(({ look }) => look.bullet).map(({ look }) => ({ level: look.level ?? 0, leftPt: look.leftPt ?? 0 }));
  for (const deeper of bullets) {
    const above = bullets.find(({ level }) => level === deeper.level - 1);
    if (above && deeper.leftPt > above.leftPt) return deeper.leftPt - above.leftPt;
  }
  return LEVEL_PT;
}

/** The words of the deepest bullet keep this much room. */
const ROOM_FOR_WORDS_PT = 36;
/** A box that gets wider with its text can also take a wide indent. */
const WIDEST_PT = 432;

/**
 * Moves all bullets of a level to the left or right, and the deeper ones with them. Sign and words stay together. The
 * next Tab in this box uses the new space.
 */
export function moveLevel(el: TextElement, level: number, byPt: number): TextElement {
  const bullets = paragraphsOf(el).flatMap(({ look }) => (look.bullet ? [{ level: look.level ?? 0, leftPt: look.leftPt ?? 0, hangPt: look.bullet.hangPt }] : []));
  const moved = bullets.filter((each) => each.level >= level);
  const own = moved.filter((each) => each.level === level);
  if (own.length === 0) return el;
  const above = bullets.filter((each) => each.level < level).sort((a, b) => b.level - a.level)[0];
  const signAt = Math.min(...own.map((each) => each.leftPt - each.hangPt));
  const least = Math.min(0, (above ? above.leftPt - above.hangPt : 0) - signAt);
  const widest = el.noWrap ? WIDEST_PT : el.w * 72 - ROOM_FOR_WORDS_PT;
  const most = Math.max(0, widest - Math.max(...moved.map((each) => each.leftPt)));
  const by = Math.min(most, Math.max(least, byPt));
  const next = changeLooks(el, (look) => (look.bullet && (look.level ?? 0) >= level ? { ...look, leftPt: round2((look.leftPt ?? 0) + by) } : look));
  if (next === el || above?.level !== level - 1) return next;
  return { ...next, levelPt: round2(own[0].leftPt + by - above.leftPt) };
}

/** Moves bullets one level in or out. Text without a bullet stays where it is. */
export function changeLevel(el: TextElement, by: 1 | -1, part?: TextPart): TextElement {
  const all = paragraphsOf(el);
  const step = stepOf(el, all);
  return changeLooks(el, (look) => {
    const level = (look.level ?? 0) + by;
    const kind = kindOf(look);
    if (!look.bullet || !kind || level < 0 || level >= LEVELS) return look;
    const model = modelFor(all, kind, level);
    if (model) return { ...look, level, bullet: model.bullet, leftPt: model.leftPt };
    const bullet = { ...look.bullet };
    // A deeper level counts for itself
    if ('startAt' in bullet) delete bullet.startAt;
    return { ...look, level, bullet, leftPt: Math.max(bullet.hangPt, (look.leftPt ?? 0) + by * step) };
  }, part);
}

// ---------------------------------------------------------------- the text

const styleOf = (run: TextRun): TextRun => {
  const style = { ...run, text: '' };
  delete style.breakLine;
  delete style.paragraph;
  return style;
};
const isSameStyle = (a: TextRun, b: TextRun) => JSON.stringify(Object.entries(styleOf(a)).sort()) === JSON.stringify(Object.entries(styleOf(b)).sort());

/** How a letter looks that is typed here: like the one before it in the same paragraph, or the first one after it. */
export function styleAt(el: Text, at: number): TextRun {
  const paragraph = paragraphAt(el, at);
  let place = paragraph.from;
  let found: TextRun | undefined;
  for (const { run } of paragraph.runs) {
    if (!run.breakLine && (!found || place < at)) found = run;
    place += lengthOf(run);
  }
  found ??= el.runs.slice(0, paragraph.runs[0]?.index ?? 0).findLast((run) => !run.breakLine) ?? el.runs.find((run) => !run.breakLine);
  return styleOf(found ?? { text: '' });
}

/** The runs without the letters `from` to `to`, and `insert` in their place. */
function spliceRuns(runs: TextRun[], { from, to }: TextPart, insert: TextRun[]): TextRun[] {
  const [before, after]: [TextRun[], TextRun[]] = [[], []];
  const changed = { from: paragraphAt({ runs }, from).from, to: paragraphAt({ runs }, to).to };
  let at = 0;
  for (const run of runs) {
    const start = at;
    at += lengthOf(run);
    if (run.breakLine) {
      if (start < from) before.push(run);
      else if (start >= to) after.push(run);
      continue;
    }
    if (!run.text) {
      // It holds the look of an empty paragraph. Where the text changes, the next look is known better
      if (start < changed.from) before.push(run);
      else if (start > changed.to) after.push(run);
      continue;
    }
    const head = run.text.slice(0, Math.max(0, from - start));
    const tail = run.text.slice(Math.max(0, to - start));
    if (start < from && head) before.push({ ...run, text: head });
    if (at > to && tail) after.push({ ...run, text: tail });
  }
  const next: TextRun[] = [];
  for (const run of [...before, ...insert, ...after]) {
    const last = next.at(-1);
    if (last && !last.breakLine && !run.breakLine && isSameStyle(last, run)) next[next.length - 1] = { ...last, text: last.text + run.text };
    else next.push(run);
  }
  return next;
}

/**
 * Puts text in the place of other text. What is left of a paragraph joins the one above and takes its look. A paragraph
 * that gets empty remembers how its letters looked.
 */
export function replaceText(el: TextElement, part: TextPart, insert: TextRun[] = []): TextElement {
  const style = styleAt(el, part.from + (part.from < part.to && paragraphAt(el, part.from).to > part.from ? 1 : 0));
  const next = { ...el, runs: spliceRuns(el.runs, part, insert) };
  const end = part.from + insert.reduce((sum, run) => sum + lengthOf(run), 0);
  const paragraph = paragraphAt(next, end);
  if (paragraph.runs.some(({ run }) => !run.breakLine)) return next;
  // Without a run of its own, it would look like the text before it
  const index = paragraph.runs.at(-1)?.index ?? paragraphIndex(next.runs, paragraph.from);
  const isLikeBefore = next.runs.some((run) => !run.breakLine) && isSameStyle(styleAt(next, end), style);
  if (!isLikeBefore) next.runs = [...next.runs.slice(0, index + 1), style, ...next.runs.slice(index + 1)];
  return next;
}

/** The place of the run that ends right before a letter. -1: there is none. */
function paragraphIndex(runs: TextRun[], from: number): number {
  let at = 0;
  let index = -1;
  for (const [i, run] of runs.entries()) {
    at += lengthOf(run);
    if (at <= from && lengthOf(run) > 0) index = i;
  }
  return index;
}

/** Enter: what follows is a new paragraph with the same look. `same`: only a new line in the same paragraph. */
export function splitParagraph(el: TextElement, part: TextPart, same?: 'same'): TextElement {
  const look = same ?? tidy(paragraphAt(el, part.from).look);
  return replaceText(el, part, [{ text: '', breakLine: true, ...(look ? { paragraph: look } : {}) }]);
}

/**
 * What a delete key takes at the edge of a paragraph: the break. The browser does not tell. null: nothing is there to
 * take. undefined: this is not an edge.
 */
export function joinPlace(el: Text, at: number, direction: 'back' | 'forward'): TextPart | null | undefined {
  const { from, to } = paragraphAt(el, at);
  if (direction === 'back') return at !== from ? undefined : from === 0 ? null : { from: from - 1, to: from };
  if (at !== to) return undefined;
  return to === paragraphsOf(el).at(-1)!.to ? null : { from: to, to: to + 1 };
}

/** A sign in front of a line, as Word and PowerPoint copy it. Never a number, and never a dash in a row of a table. */
const COPIED_SIGN = /^(\t*)(?:(?:[•●▪■◦○‣▸►➢✓✔·§\uf0b7\uf0a7\uf0d8]|[-–—o])\t+(?!.*\t)|[•●▪◦‣▸►]\s+)/;

/** Other words for a full text box, line by line. Each line keeps the look it had, and lines that are added look like the last one. */
export function replaceLines(el: TextElement, text: string, style: Omit<TextRun, 'text'>): Pick<TextElement, 'runs'> {
  const breaks = el.runs.filter((run) => run.breakLine);
  const last = paragraphsOf(el).at(-1)!.look;
  let isBullet = Boolean(el.paragraph?.bullet);
  return {
    runs: text.split('\n').flatMap((line, i): TextRun[] => {
      const look = i > breaks.length ? tidy(last) : breaks[i - 1]?.paragraph;
      if (i > 0 && look !== 'same') isBullet = Boolean(look?.bullet);
      const words = { ...style, text: isBullet ? line.replace(COPIED_SIGN, '') : line };
      return i === 0 ? [words] : [{ text: '', breakLine: true, ...(look ? { paragraph: look } : {}) }, words];
    }),
  };
}

/** Text from outside. New lines are paragraphs like the one they land in, and a line with a sign becomes a bullet. */
export function pasteText(el: TextElement, part: TextPart, text: string): { el: TextElement; cursor: number } {
  const lines = text.split('\n').map((line) => {
    const sign = line.match(COPIED_SIGN);
    return { text: line.slice(sign?.[0].length ?? 0), isBullet: Boolean(sign), level: sign?.[1].length ?? 0 };
  });
  const { from, to } = paragraphAt(el, part.from);
  const isEmpty = from === to || (part.from === from && part.to >= to);
  const look = tidy(paragraphAt(el, part.from).look);
  const style = styleAt(el, part.from);
  let next = replaceText(el, part, lines.flatMap((line, i): TextRun[] => [
    ...(i > 0 ? [{ text: '', breakLine: true, ...(look ? { paragraph: look } : {}) }] : []),
    ...(line.text ? [{ ...style, text: line.text }] : []),
  ]));
  let at = part.from;
  lines.forEach((line, i) => {
    if (line.isBullet && (i > 0 || isEmpty)) {
      const cursor = { from: at, to: at };
      if (!look?.bullet) next = setBullets(next, 'sign', cursor);
      for (let deeper = 0; deeper < line.level; deeper++) next = changeLevel(next, 1, cursor);
    }
    at += line.text.length + (i < lines.length - 1 ? 1 : 0);
  });
  return { el: next, cursor: at };
}
