import { round3 } from './convertUtils.ts';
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
 * run it was typed in: the editor marks each run with `data-run`, its place in `before`.
 */
export function readTypedRuns(editor: HTMLElement, before: TextRun[]): TextRun[] {
  const runs: TextRun[] = [];
  const firstLook = before.find((run) => run.text || !run.breakLine) ?? { text: '' };
  let look = firstLook;
  let lastLook: TextRun | null = null;
  const addBreak = () => {
    runs.push({ text: '', breakLine: true });
    lastLook = null;
  };

  const visit = (node: Node) => {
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
  if (runs.at(-1)?.breakLine) runs.pop();
  return runs.length > 0 ? runs : [typedRun(firstLook, '')];
}

/** New text with the look of a run. The line break belonged to the old text, so it is left out. */
function typedRun(look: TextRun, text: string): TextRun {
  const run = { ...look, text };
  delete run.breakLine;
  return run;
}

/** The part of the text that is selected, or the place of the cursor. Counts as `formatRuns` does. */
export function selectedPart(editor: HTMLElement): { from: number; to: number } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
  const lengthTo = (node: Node, offset: number) => {
    const before = document.createRange();
    before.setStart(editor, 0);
    before.setEnd(node, offset);
    const text = before.cloneContents();
    return (text.textContent ?? '').length + text.querySelectorAll('br').length;
  };
  return { from: lengthTo(range.startContainer, range.startOffset), to: lengthTo(range.endContainer, range.endOffset) };
}

export function selectPart(editor: HTMLElement, { from, to }: { from: number; to: number }): void {
  const find = (place: number): [Node, number] => {
    let left = place;
    let last: [Node, number] = [editor, 0];
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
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
