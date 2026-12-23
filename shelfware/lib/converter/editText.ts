import { round3 } from './convertUtils.ts';
import type { TextElement, TextRun } from './types.ts';

/**
 * Reads the text a user typed on the slide. Every piece keeps the look (bold, color, link) of the
 * run it was typed in: the editor marks each run with `data-run`, its place in `before`.
 */
export function readTypedRuns(editor: HTMLElement, before: TextRun[]): TextRun[] {
  const runs: TextRun[] = [];
  const firstLook = before.find((run) => !run.breakLine) ?? { text: '' };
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
    (node.textContent ?? '').split(/\r\n|\r|\n/).forEach((line, i) => {
      if (i > 0) addBreak();
      if (!line) return;
      if (lastLook === look) runs[runs.length - 1].text += line;
      else runs.push({ ...look, text: line });
      lastLook = look;
    });
  };
  visit(editor);

  // A browser does not show a line break at the very end; it is there to hold the cursor
  if (runs.at(-1)?.breakLine) runs.pop();
  return runs.length > 0 ? runs : [{ ...firstLook, text: '' }];
}

export const plainText = (runs: TextRun[]) => runs.map((run) => (run.breakLine ? '\n' : run.text)).join('');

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
