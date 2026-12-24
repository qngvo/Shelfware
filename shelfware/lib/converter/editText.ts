import { round3 } from './convertUtils.ts';
import { paragraphsOf, styleAt, type TextPart } from './paragraphs.ts';
import { scriptText } from './sourceText.ts';
import type { TableElement, TextElement, TextRun } from './types.ts';

/**
 * Text as a slide can hold it: one kind of line break, and no signs that would break the PowerPoint file.
 * PowerPoint itself writes a line break inside a paragraph as the old sign for a vertical tab.
 */
export function cleanText(text: string): string {
  return text.replace(/\r\n?|\u000b/g, '\n').replace(/[\u0000-\u0008\u000c\u000e-\u001f]/g, '');
}

/**
 * Reads the text a user typed on the slide. Every piece keeps the look (bold, color, link) of the
 * run it was typed in: the editor marks each run with `data-run`, its place in `before`. `ownLook`: for letters outside of every run.
 */
export function readTypedRuns(editor: HTMLElement, before: TextRun[], ownLook?: TextRun): TextRun[] {
  const runs: TextRun[] = [];
  const firstLook = before.find((run) => run.text || !run.breakLine) ?? { text: '' };
  let look = ownLook ?? firstLook;
  let lastLook: TextRun | null = null;
  const addBreak = () => {
    runs.push({ text: '', breakLine: true });
    lastLook = null;
  };

  let hasEnd = false;
  const visit = (node: Node) => {
    if (isEnd(node)) {
      hasEnd = true;
      return;
    }
    if (node.nodeName === 'BR') return addBreak();
    if (node.nodeType !== Node.TEXT_NODE) return node.childNodes.forEach(visit);
    const index = node.parentElement?.closest<HTMLElement>('[data-run]')?.dataset.run;
    if (index !== undefined) look = before[Number(index)] ?? look;
    cleanText(node.textContent ?? '').split('\n').forEach((line, i) => {
      if (i > 0) addBreak();
      if (!line) return;
      if (lastLook === look) runs[runs.length - 1].text += line;
      else runs.push(typedRun(look, line));
      lastLook = look;
    });
  };
  visit(editor);

  // A browser does not show a line break at the very end; it is there to hold the cursor
  if (runs.at(-1)?.breakLine && !hasEnd) runs.pop();
  return runs.length > 0 ? runs : [typedRun(firstLook, '')];
}

/** The break that only gives an empty line its height. It is no part of the text. */
const isEnd = (node: Node) => node instanceof HTMLElement && node.dataset.end !== undefined;
const blocksIn = (editor: ParentNode) => [...editor.querySelectorAll<HTMLElement>('[data-paragraph]')];
const breaksIn = (part: ParentNode) => [...part.querySelectorAll('br')].filter((br) => !isEnd(br)).length;
const lengthOf = (block: HTMLElement) => (block.textContent ?? '').length + breaksIn(block);

/**
 * Reads a text box that the user types in. `start`: as it was drawn. The browser can join paragraphs by itself, so each
 * one is known by its number and not by its place.
 */
export function readTypedText(editor: HTMLElement, start: TextElement): TextElement {
  const drawn = paragraphsOf(start);
  const blocks = blocksIn(editor);
  const next: TextElement = { ...start, runs: [] };
  (blocks.length > 0 ? blocks : [editor]).forEach((block, i) => {
    const { look, runs: before, from } = drawn[Number(block.dataset.paragraph ?? 0)] ?? drawn[0];
    if (i === 0) next.paragraph = Object.keys(look).length > 0 ? look : undefined;
    else next.runs.push({ text: '', breakLine: true, ...(Object.keys(look).length > 0 ? { paragraph: look } : {}) });
    const isEmpty = !block.textContent && breaksIn(block) === 0;
    // An empty paragraph can hold the look for its first letter
    if (isEmpty) return next.runs.push(...before.map(({ run }) => run).filter((run) => !run.text && !run.breakLine));
    next.runs.push(...readTypedRuns(block, start.runs, styleAt(start, from)).map((run): TextRun => (run.breakLine ? { ...run, paragraph: 'same' } : run)));
  });
  if (!next.paragraph) delete next.paragraph;
  if (!next.runs.some((run) => !run.breakLine)) next.runs.push(typedRun(start.runs.find((run) => !run.breakLine) ?? { text: '' }, ''));
  return next;
}

/** New text with the look of a run. The line break belonged to the old text, so it is left out. */
function typedRun(look: TextRun, text: string): TextRun {
  const run = { ...look, text };
  delete run.breakLine;
  return run;
}

/** A place in the page as a place in the text. */
function placeOf(editor: HTMLElement, node: Node, offset: number): number {
  const blocks = blocksIn(editor);
  // Between two paragraphs means the start of the next one, or the end of the last
  const inBlock = blocks.findIndex((block) => block.contains(node));
  const index = inBlock >= 0 ? inBlock : Math.min(offset, blocks.length - 1);
  const root = blocks[index] ?? editor;
  const before = document.createRange();
  before.selectNodeContents(root);
  if (inBlock >= 0 || blocks.length === 0) before.setEnd(node, offset);
  else if (offset <= index) before.collapse(true);
  const part = before.cloneContents();
  const above = blocks.slice(0, Math.max(0, index)).reduce((sum, block) => sum + lengthOf(block) + 1, 0);
  return above + (part.textContent ?? '').length + breaksIn(part);
}

/** A part of the page as a part of the text. A line break counts as one letter. null: it is not in this text. */
export function partOf(editor: HTMLElement, range: Pick<Range, 'startContainer' | 'startOffset' | 'endContainer' | 'endOffset'>): TextPart | null {
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
  return { from: placeOf(editor, range.startContainer, range.startOffset), to: placeOf(editor, range.endContainer, range.endOffset) };
}

/** The part of the text that is selected, or the place of the cursor. Counts as `formatRuns` does. */
export function selectedPart(editor: HTMLElement): TextPart | null {
  const selection = window.getSelection();
  return selection && selection.rangeCount > 0 ? partOf(editor, selection.getRangeAt(0)) : null;
}

export function selectPart(editor: HTMLElement, { from, to }: TextPart): void {
  const findIn = (root: HTMLElement, place: number): [Node, number] => {
    let left = place;
    let last: [Node, number] = [root, 0];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node instanceof Text) {
        if (left <= node.length) return [node, left];
        left -= node.length;
        last = [node, node.length];
      } else if (node.nodeName === 'BR' && node.parentNode) {
        const index = [...node.parentNode.childNodes].indexOf(node as ChildNode);
        if (left === 0) return [node.parentNode, index];
        left -= 1;
        last = [node.parentNode, index + 1];
      }
    }
    return last;
  };
  const find = (place: number): [Node, number] => {
    let left = place;
    const blocks = blocksIn(editor);
    for (const [i, block] of blocks.entries()) {
      const length = lengthOf(block);
      if (left <= length || i === blocks.length - 1) return findIn(block, left);
      left -= length + 1;
    }
    return findIn(editor, left);
  };
  window.getSelection()?.setBaseAndExtent(...find(from), ...find(to));
}

/** Changes the characters between two places in the text. A line break counts as one character. */
export function formatRuns(runs: TextRun[], from: number, to: number, change: (run: TextRun) => TextRun): TextRun[] {
  let end = 0;
  return runs.flatMap((run) => {
    const start = end;
    end += run.text.length + (run.breakLine ? 1 : 0);
    const inRun = (place: number) => Math.min(run.text.length, Math.max(0, place - start));
    const [first, last] = [inRun(from), inRun(to)];
    if (first >= last) return [run];
    const words = { ...run };
    delete words.breakLine;
    const pieces = [
      { ...words, text: run.text.slice(0, first) },
      change({ ...words, text: run.text.slice(first, last) }),
      { ...words, text: run.text.slice(last) },
    ].filter((piece) => piece.text);
    if (run.breakLine) pieces[pieces.length - 1].breakLine = true;
    return pieces;
  });
}

/** The words only, one line per line. Raised and lowered figures stay raised and lowered: "FY25¹". */
export function plainText(runs: TextRun[]): string {
  return runs
    .map((run) => ((run.script && scriptText(run.script === 'super' ? 'sup' : 'sub', run.text)) ?? run.text) + (run.breakLine ? '\n' : ''))
    .join('');
}

/** The runs a user starts typing with. A blank cell has none, so it gets one with the look the text should have. */
export function runsToTypeIn(table: TableElement, row: number, col: number): TextRun[] {
  const cell = table.rows[row][col];
  if (cell.runs.length > 0) return cell.runs;
  // The HTML had no cell here. Its color is the color behind the table, so text in it would not be seen
  const isFiller = cell.isHeader === undefined;
  const model = isFiller ? [...table.rows[row], ...table.rows.flat()].find((other) => other.runs.length > 0) : cell;
  const source = model ?? cell;
  const { bold, italic, color, fontSizePt, fontFace } = source.runs[0] ?? source;
  return [
    {
      text: '',
      bold,
      italic,
      color: color ?? source.color,
      fontSizePt: fontSizePt ?? source.fontSizePt,
      fontFace: fontFace ?? source.fontFace,
    },
  ];
}

type TextBox = Pick<TextElement, 'x' | 'w' | 'align' | 'noWrap'>;

/**
 * The width of a text box after typing. A one-line box grows with its text, away from the side the
 * text is aligned to, and starts to wrap at the edge of the slide. It never gets smaller than it was.
 */
export function growOneLineBox(box: TextBox, textWidthIn: number, slideWidthIn: number): Pick<TextBox, 'x' | 'w' | 'noWrap'> {
  const { x, w, align } = box;
  if (!box.noWrap || textWidthIn <= w) return { x, w, noWrap: box.noWrap };

  const center = x + w / 2;
  const room =
    align === 'center' ? 2 * Math.min(center, slideWidthIn - center) : align === 'right' ? x + w : slideWidthIn - x;
  const width = Math.max(w, Math.min(textWidthIn, room));
  const left = align === 'center' ? center - width / 2 : align === 'right' ? x + w - width : x;
  return { x: round3(left), w: round3(width), noWrap: textWidthIn <= width || undefined };
}
