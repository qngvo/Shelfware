import type { BoundsById } from "./geometry.ts";
import {
  newId,
  type Bounds,
  type BoxElement,
  type Deck,
  type ImportNote,
  type Paragraph,
  type Slide,
  type SlideElement,
  type TableElement,
  type TextRun,
  type TextStyle,
  type UnreadChartElement,
} from "./types.ts";

/** Every change a user can make to a deck. Each function returns a new deck and never changes its input. */

export function updateSlide(deck: Deck, slideId: string, change: (slide: Slide) => Slide): Deck {
  return { ...deck, slides: deck.slides.map((slide) => (slide.id === slideId ? change(slide) : slide)) };
}

export function updateElements(
  deck: Deck,
  slideId: string,
  ids: string[],
  change: (element: SlideElement) => SlideElement,
): Deck {
  const chosen = new Set(ids);
  return updateSlide(deck, slideId, (slide) => ({
    ...slide,
    elements: slide.elements.map((el) => (chosen.has(el.id) ? change(el) : el)),
  }));
}

function placeTable(table: TableElement, bounds: Bounds): TableElement {
  const scaleW = table.w > 0 ? bounds.w / table.w : 1;
  const scaleH = table.h > 0 ? bounds.h / table.h : 1;
  return {
    ...table,
    ...bounds,
    colWidthsIn: table.colWidthsIn.map((w) => w * scaleW),
    rowHeightsIn: table.rowHeightsIn.map((h) => h * scaleH),
  };
}

export function setBounds(deck: Deck, slideId: string, bounds: BoundsById): Deck {
  return updateElements(deck, slideId, [...bounds.keys()], (el) => {
    const next = bounds.get(el.id);
    if (!next) return el;
    return el.kind === "table" ? placeTable(el, next) : { ...el, ...next };
  });
}

export function deleteElements(deck: Deck, slideId: string, ids: string[]): Deck {
  const gone = new Set(ids);
  return updateSlide(deck, slideId, (slide) => ({
    ...slide,
    elements: slide.elements.filter((el) => !gone.has(el.id)),
  }));
}

export function restack(deck: Deck, slideId: string, ids: string[], to: "front" | "back"): Deck {
  const chosen = new Set(ids);
  return updateSlide(deck, slideId, (slide) => {
    const moving = slide.elements.filter((el) => chosen.has(el.id));
    const rest = slide.elements.filter((el) => !chosen.has(el.id));
    return { ...slide, elements: to === "front" ? [...rest, ...moving] : [...moving, ...rest] };
  });
}

export function moveSlide(deck: Deck, slideId: string, step: -1 | 1): Deck {
  const from = deck.slides.findIndex((slide) => slide.id === slideId);
  const to = from + step;
  if (from < 0 || to < 0 || to >= deck.slides.length) return deck;
  const slides = [...deck.slides];
  [slides[from], slides[to]] = [slides[to], slides[from]];
  return { ...deck, slides };
}

/** Copies a slide, with its open notes, and puts the copy right after it. */
export function duplicateSlide(deck: Deck, slideId: string, copyId = newId()): Deck {
  const index = deck.slides.findIndex((slide) => slide.id === slideId);
  if (index < 0) return deck;
  const source = deck.slides[index];
  const elementIds = new Map(source.elements.map((el) => [el.id, newId()]));
  const copy: Slide = {
    ...source,
    id: copyId,
    elements: source.elements.map((el) => ({ ...el, id: elementIds.get(el.id) ?? newId() })),
  };
  const notes: ImportNote[] = deck.notes
    .filter((note) => note.slideId === slideId)
    .map((note) => ({
      ...note,
      id: newId(),
      slideId: copyId,
      elementId: note.elementId ? (elementIds.get(note.elementId) ?? null) : null,
    }));
  return { ...deck, slides: deck.slides.toSpliced(index + 1, 0, copy), notes: [...deck.notes, ...notes] };
}

export function setNoteDone(deck: Deck, noteId: string, done: boolean): Deck {
  return { ...deck, notes: deck.notes.map((note) => (note.id === noteId ? { ...note, done } : note)) };
}

// --- Text ---

export function textOf(paragraphs: Paragraph[]): string {
  return paragraphs.map((p) => p.runs.map((run) => run.text).join("")).join("\n");
}

export const DEFAULT_STYLE: TextStyle = {
  font: "Arial",
  sizePt: 14,
  color: "1B2A27",
  alpha: 1,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  script: "normal",
  letterSpacingPt: 0,
  link: null,
};

const DEFAULT_PARAGRAPH: Paragraph = {
  runs: [{ text: "", ...DEFAULT_STYLE }],
  align: "left",
  bullet: "none",
  level: 0,
  lineSpacingPt: null,
  spaceAfterPt: 0,
};

function commonStart(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function commonEnd(a: string, b: string, limit: number): number {
  let i = 0;
  while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/** Changes a line of text and keeps the look of every part the user did not touch. */
export function retypeRuns(runs: TextRun[], next: string): TextRun[] {
  const before = runs.map((run) => run.text).join("");
  if (before === next) return runs;
  const start = commonStart(before, next);
  const end = commonEnd(before, next, Math.min(before.length, next.length) - start);
  const typed = next.slice(start, next.length - end);
  const replaces = before.length - end > start;

  const result: TextRun[] = [];
  let position = 0;
  let placed = false;
  for (const run of runs) {
    const from = position;
    const to = position + run.text.length;
    position = to;
    const head = run.text.slice(0, Math.max(0, start - from));
    const tail = run.text.slice(Math.max(0, Math.min(run.text.length, before.length - end - from)));
    // Replaced text takes the look of what it replaces; added text takes the look of what is before it.
    const typesHere = !placed && (replaces ? start < to : start <= to);
    if (typesHere) placed = true;
    const text = `${head}${typesHere ? typed : ""}${tail}`;
    if (text) result.push({ ...run, text });
  }
  return result.length > 0 ? result : [{ ...runs[0], text: next }];
}

export function retype(paragraphs: Paragraph[], next: string): Paragraph[] {
  const lines = next.split("\n");
  const before = paragraphs.map((p) => textOf([p]));
  let start = 0;
  while (start < before.length && start < lines.length && before[start] === lines[start]) start++;
  let end = 0;
  const limit = Math.min(before.length, lines.length) - start;
  while (end < limit && before[before.length - 1 - end] === lines[lines.length - 1 - end]) end++;

  return lines.map((line, i) => {
    if (i < start) return paragraphs[i];
    if (i >= lines.length - end) return paragraphs[paragraphs.length - (lines.length - i)];
    const template =
      i < paragraphs.length - end ? paragraphs[i] : (paragraphs[Math.max(0, i - 1)] ?? paragraphs.at(-1));
    const base = template ?? DEFAULT_PARAGRAPH;
    return { ...base, runs: retypeRuns(base.runs, line) };
  });
}

function restyleParagraphs(paragraphs: Paragraph[], change: (run: TextRun) => TextRun): Paragraph[] {
  return paragraphs.map((p) => ({ ...p, runs: p.runs.map(change) }));
}

export function restyle(element: SlideElement, style: Partial<TextStyle>): SlideElement {
  const change = (run: TextRun) => ({ ...run, ...style });
  if (element.kind === "box") {
    return { ...element, paragraphs: restyleParagraphs(element.paragraphs, change) };
  }
  if (element.kind === "table") {
    return {
      ...element,
      rows: element.rows.map((row) =>
        row.map((cell) => ({ ...cell, paragraphs: restyleParagraphs(cell.paragraphs, change) })),
      ),
    };
  }
  return element;
}

function paragraphsIn(element: SlideElement): Paragraph[] {
  if (element.kind === "box") return element.paragraphs;
  if (element.kind === "table") return element.rows.flat().flatMap((cell) => cell.paragraphs);
  return [];
}

/** The value every run shares, or null when they differ. */
export function sharedStyle<K extends keyof TextStyle>(element: BoxElement, key: K): TextStyle[K] | null {
  const runs = element.paragraphs.flatMap((p) => p.runs);
  return runs.length > 0 && runs.every((run) => run[key] === runs[0][key]) ? runs[0][key] : null;
}

export function fontsIn(deck: Deck): string[] {
  const fonts = deck.slides.flatMap((slide) =>
    slide.elements.flatMap((el) =>
      el.kind === "chart" ? [el.chart.font] : paragraphsIn(el).flatMap((p) => p.runs.map((run) => run.font)),
    ),
  );
  return [...new Set(fonts)].sort();
}

export function replaceFont(deck: Deck, from: string, to: string): Deck {
  const swap = (run: TextRun) => (run.font === from ? { ...run, font: to } : run);
  return {
    ...deck,
    slides: deck.slides.map((slide) => ({
      ...slide,
      elements: slide.elements.map((el): SlideElement => {
        if (el.kind === "box") return { ...el, paragraphs: restyleParagraphs(el.paragraphs, swap) };
        if (el.kind === "chart" && el.chart.font === from) return { ...el, chart: { ...el.chart, font: to } };
        if (el.kind === "table") {
          return {
            ...el,
            rows: el.rows.map((row) =>
              row.map((cell) => ({ ...cell, paragraphs: restyleParagraphs(cell.paragraphs, swap) })),
            ),
          };
        }
        return el;
      }),
    })),
  };
}

// --- Charts ---

/** Applies the user's answer to an unread chart. Its notes close, and reopen if it goes back to blank. */
export function resolveChart(
  deck: Deck,
  slideId: string,
  elementId: string,
  answer: (element: UnreadChartElement) => SlideElement,
): Deck {
  const next = updateElements(deck, slideId, [elementId], (el) => (el.kind === "unreadChart" ? answer(el) : el));
  const isBlank = blankCharts(next).some(({ element }) => element.id === elementId);
  return {
    ...next,
    notes: next.notes.map((note) => (note.elementId === elementId ? { ...note, done: !isBlank } : note)),
  };
}

/** Charts that will export as an empty space. */
export function blankCharts(deck: Deck): { slide: Slide; element: UnreadChartElement }[] {
  return deck.slides
    .filter((slide) => slide.included)
    .flatMap((slide) =>
      slide.elements
        .filter((el) => el.kind === "unreadChart")
        .filter((el) => !el.usePicture && !el.hidden)
        .map((element) => ({ slide, element })),
    );
}
