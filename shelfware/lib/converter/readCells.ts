import { cleanText } from './editText.ts';
import { MAX_TABLE, placeCells, type CellRange } from './editTable.ts';
import { isFigure } from './printedNumbers.ts';
import type { TableCellData, TextRun } from './types.ts';

/**
 * Reads cells that were copied in Excel. The clipboard has them twice: as text and as HTML. The text has the right
 * numbers, also when a column is too narrow and the HTML only says "###". The HTML has the merged cells, the footnote
 * marks and the number formats. Both must have the same words in the same places, or nothing is read.
 * The HTML is only read here, and no part of it goes on the page.
 */

/**
 * Why the user should look at a number again. `noMinus`: negative, but only its color says so. `maybeNegative`: its
 * format hides minus signs. `shortened`: such as 1.23457E+11. `notShown`: Excel gave only "####".
 */
export type CellRisk = 'noMinus' | 'maybeNegative' | 'error' | 'shortened' | 'notShown';

/** A cell with the places it covers in the block. */
export interface CopiedCell extends CellRange {
  /** Words, line breaks, footnote marks, and what is struck out. A color only for `noMinus`. */
  runs: TextRun[];
  bold?: boolean;
  italic?: boolean;
  align: TableCellData['align'];
  indentPt?: number;
  lineAbovePt?: number;
  lineBelowPt?: number;
  risk?: CellRisk;
}

/** Every place of the block belongs to exactly one cell. */
export interface CellBlock {
  rows: number;
  cols: number;
  cells: CopiedCell[];
  /** A picture or chart lay over the cells. It is not part of the block. */
  hasPicture?: boolean;
}

export type CellsRead = CellBlock | 'notCells' | 'tooMany' | 'mismatch' | 'empty';

/** Far more than the largest table needs. The HTML of more would stop the browser before the cells are counted. */
const MOST = { letters: 500_000, lines: 2_000 };
const PT_FOR_INDENT = 9;
const PT_FOR_SPACE = 3;

export function readCells(copiedText: string, copiedHtml: string): CellsRead {
  // Without a tab, only the mark of Excel says that these are cells: mails and web pages place their text with tables
  const isFromExcel = /schemas-microsoft-com:office:excel|Excel\.Sheet/i.test(copiedHtml);
  if (!/<table/i.test(copiedHtml) || !(isFromExcel || copiedText.includes('\t'))) return 'notCells';
  if (copiedText.length > MOST.letters || copiedText.split('\n').length > MOST.lines) return 'tooMany';
  const text = cleanText(copiedText);

  // A document of its own: no script runs in it and no picture loads
  const page = new DOMParser().parseFromString(copiedHtml, 'text/html');
  page.querySelectorAll('body style, body script').forEach((el) => el.remove());
  const table = page.querySelector('table');
  if (!table) return 'notCells';
  table.remove();
  if (page.body.textContent?.trim()) return text.includes('\t') ? 'mismatch' : 'notCells';

  const lookOf = readStyles([...page.querySelectorAll('style')].map((el) => el.textContent ?? '').join('\n'));
  // Excel can add a hidden row that only holds the widths of the columns
  const shownRows = [...table.rows].filter((row) => !/display:\s*none/i.test(row.getAttribute('style') ?? ''));
  const places = placeCells({ rows: shownRows.map((row) => [...row.cells].flatMap(spansOf)) });
  const rows = shownRows.length;
  const cols = Math.max(0, ...places.map((place) => place.right + 1));
  if (rows > MAX_TABLE || cols > MAX_TABLE) return 'tooMany';
  // Excel writes a block without a word without its tabs too
  const hasPicture = table.querySelector('img') !== null;
  if (!text.trim() && places.every(({ cell }) => !cell.td?.textContent?.trim())) return hasPicture ? 'notCells' : 'empty';

  const wanted = Array.from({ length: rows }, () => new Array<string | null>(cols).fill(null));
  for (const place of places) {
    for (let r = place.top; r <= place.bottom; r += 1) for (let c = place.left; c <= place.right; c += 1) wanted[r][c] = '';
    wanted[place.top][place.left] = wordsIn(place.cell.td);
  }
  const words = splitText(text, wanted);
  if (!words) return 'mismatch';

  return {
    rows,
    cols,
    cells: places.map(({ cell: { td }, top, left, bottom, right }) => ({ top, left, bottom, right, ...readCell(words[top][left], td, lookOf) })),
    ...(hasPicture && { hasPicture }),
  };
}

// ---------------------------------------------------------------- where the words are

interface Spans {
  colspan?: number;
  rowspan?: number;
  /** Missing: an empty cell that the HTML does not write out. */
  td?: HTMLTableCellElement;
}

/** A long label that runs over empty cells looks merged in the HTML, but is not. Else the numbers after it would move. */
function spansOf(td: HTMLTableCellElement): Spans[] {
  const isOverflow = /mso-ignore:\s*colspan/i.test(td.getAttribute('style') ?? '');
  if (!isOverflow) return [{ td, colspan: td.colSpan, rowspan: td.rowSpan }];
  return [{ td }, ...Array.from({ length: Math.min(td.colSpan, MAX_TABLE + 1) - 1 }, () => ({}))];
}

const wordsIn = (td: Element | undefined) => cleanText(td?.textContent ?? '');
const compact = (text: string) => text.replace(/\s/g, '');
/** The column was too narrow for the number. */
const isHidden = (htmlWords: string) => /^#+$/.test(compact(htmlWords));

/**
 * Cuts the text into cells. `wanted`: the words of the HTML at each place. Excel puts a cell in quotes if it has a tab
 * or a line break in it, but a cell can also begin with a real quote. Only the HTML can tell. null: they do not match.
 */
function splitText(text: string, wanted: Array<Array<string | null>>): string[][] | null {
  let at = 0;
  const found: string[][] = [];
  for (const row of wanted) {
    const cells: string[] = [];
    for (const [col, html] of row.entries()) {
      if (html === null) return null;
      const matches = (word: string) => compact(word) === compact(html);
      const end = at + text.slice(at).search(/[\t\n]|$/);
      let [word, next] = [text.slice(at, end), end];
      const quoted = /^"((?:[^"]|"")*)"(?=[\t\n]|$)/.exec(text[at] === '"' ? text.slice(at) : '');
      if (quoted) {
        const inside = quoted[1].replace(/""/g, '"');
        if (matches(inside) || (isHidden(html) && /[\t\n]/.test(inside))) [word, next] = [inside, at + quoted[0].length];
      }
      if (!matches(word) && !(isHidden(html) && word.trim())) return null;
      const isLast = col === row.length - 1;
      if (next < text.length ? text[next] !== (isLast ? '\n' : '\t') : !isLast) return null;
      at = next + 1;
      cells.push(word);
    }
    found.push(cells);
  }
  return at >= text.length ? found : null;
}

// ---------------------------------------------------------------- one cell

type Look = Record<string, string>;

function readCell(copied: string, td: HTMLTableCellElement | undefined, lookOf: (td: Element) => Look): Omit<CopiedCell, keyof CellRange> {
  const word = copied.trim();
  const look = td ? lookOf(td) : {};
  const colored = td?.querySelector('font[color]')?.getAttribute('color');
  const color = /^#([0-9a-f]{6})$/i.exec(colored ?? '')?.[1].toUpperCase() ?? 'FF0000';
  const risk = riskOf(word, look['mso-number-format'], Boolean(colored));
  const isNarrow = isHidden(wordsIn(td)) && !/^#+$/.test(word);
  // Spaces before a number only line it up. Before words they are an indent
  const spaces = word && !isFigure(word) ? copied.length - copied.trimStart().length : 0;
  const indentPt = spaces * PT_FOR_SPACE + (Number(look['mso-char-indent-count']) || 0) * PT_FOR_INDENT;
  const [lineAbovePt, lineBelowPt] = [linePt(look['border-top']), linePt(look['border-bottom'])];
  return {
    runs: runsOf(word, isNarrow ? undefined : td, lookOf).map((run) => (risk === 'noMinus' && !run.breakLine ? { ...run, color } : run)),
    align: alignOf(word, td, look, isNarrow || risk === 'error' || risk === 'notShown'),
    ...(Number(look['font-weight']) >= 600 && { bold: true }),
    ...(look['font-style'] === 'italic' && { italic: true }),
    ...(indentPt > 0 && { indentPt }),
    ...(lineAbovePt && { lineAbovePt }),
    ...(lineBelowPt && { lineBelowPt }),
    ...(risk && { risk }),
  };
}

/** Excel does not say where it puts a cell if that comes from its kind, and what it says for "###" is wrong. */
function alignOf(word: string, td: Element | undefined, look: Look, isMisplaced: boolean): TableCellData['align'] {
  const known = (align: string | null | undefined) => (['left', 'center', 'right'] as const).find((side) => side === align?.toLowerCase());
  const chosen = known(look['text-align']);
  if (chosen) return chosen;
  if (look['mso-number-format'] && formatCode(look['mso-number-format']) === '@') return 'left';
  if (isMisplaced) return 'right';
  return known(td?.getAttribute('align')) ?? (isFigure(word) ? 'right' : 'left');
}

type Mark = Pick<TextRun, 'script' | 'strike'>;

/** The words of the text, with the footnote marks and the strikes of the HTML. Both have the same letters, apart from spaces. */
function runsOf(word: string, td: Element | undefined, lookOf: (el: Element) => Look): TextRun[] {
  const marks: Mark[] = [];
  const visit = (node: Node, mark: Mark) => {
    if (node.nodeType === 3) return marks.push(...Array.from(compact(cleanText(node.textContent ?? '')).split(''), () => mark));
    // Not a comment: Excel puts one next to each picture
    if (node.nodeType !== 1) return;
    const { nodeName } = node;
    const isStruck = ['S', 'STRIKE', 'DEL'].includes(nodeName) || /line-through/.test(lookOf(node as Element)['text-decoration'] ?? '');
    const own: Mark = { ...mark, ...(isStruck && { strike: true }), ...(nodeName === 'SUP' && { script: 'super' }), ...(nodeName === 'SUB' && { script: 'sub' }) };
    node.childNodes.forEach((child) => visit(child, own));
  };
  if (td) td.childNodes.forEach((child) => visit(child, /line-through/.test(lookOf(td)['text-decoration'] ?? '') ? { strike: true } : {}));

  const runs: TextRun[] = [];
  let letter = 0;
  let isNew = true;
  for (const sign of word.split('')) {
    if (sign === '\n') {
      runs.push({ text: '', breakLine: true });
      isNew = true;
      continue;
    }
    const isSpace = /\s/.test(sign);
    const last = isNew ? undefined : runs.at(-1);
    const { script, strike }: Mark = (isSpace ? last : marks[letter]) ?? {};
    if (!isSpace) letter += 1;
    const text = sign === '\t' ? ' ' : sign;
    if (last && last.script === script && last.strike === strike) last.text += text;
    else runs.push({ text, ...(script && { script }), ...(strike && { strike }) });
    isNew = false;
  }
  return runs;
}

// ---------------------------------------------------------------- numbers to look at again

const ERROR = /^#(DIV\/0!|REF!|N\/A|VALUE!|NAME\?|NUM!|NULL!|SPILL!|CALC!|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!|GETTING_DATA)$/;

function riskOf(word: string, format: string | undefined, hasColor: boolean): CellRisk | undefined {
  // One alone is the header of a ranking
  if (/^##+$/.test(word)) return 'notShown';
  if (ERROR.test(word)) return 'error';
  if (/^\(?-?\d([.,]\d+)?E[+-]\d+\)?$/.test(word)) return 'shortened';
  if (!/[1-9]/.test(word) || !format) return undefined;
  const { hidesMinus, onlyNegativesHaveColor } = readFormat(formatCode(format));
  if (!hidesMinus) return undefined;
  if (!onlyNegativesHaveColor) return 'maybeNegative';
  return hasColor ? 'noMinus' : undefined;
}

/** The number format as the user typed it in Excel, such as 0.0_);(0.0) */
const formatCode = (css: string) => css.replace(/^"|"$/g, '').replace(/\\([0-9a-f]{4})|\\(.)/gi, (_, code, sign) => (code ? String.fromCharCode(parseInt(code, 16)) : sign));

/** A format has a part for positive and one for negative numbers. Excel then leaves it to the second to show the sign. */
function readFormat(code: string): { hidesMinus: boolean; onlyNegativesHaveColor: boolean } {
  const parts: string[][] = [[]];
  // Quoted words, single signs, colors and conditions, and `_x` and `*x`, which are only space
  for (const [piece] of code.matchAll(/"[^"]*"|\\.|\[[^\]]*\]|[_*].|[^]/g)) {
    if (piece === ';') parts.push([]);
    else if (!/^[_*]./.test(piece)) parts[parts.length - 1].push(piece);
  }
  const conditions = (part: string[]) => part.filter((piece) => /^\[[<>=]/.test(piece));
  // With any other condition Excel writes the minus sign itself
  const isAtZero = conditions(parts[0]).every((condition) => /^\[[<>=]+0\]$/.test(condition));
  const isTurned = conditions(parts[0]).some((condition) => /^\[<=?0\]$/.test(condition));
  const [negative, positive] = isTurned ? [parts[0], parts[1]] : [parts[1], parts[0]];
  const hasColor = (part: string[] = []) => part.some((piece) => /^\[(?:Black|Blue|Cyan|Green|Magenta|Red|White|Yellow|Color ?\d+)\]$/i.test(piece));
  const isNumber = (piece: string) => /^[0#?]$/.test(piece);
  const showsNumber = negative?.some(isNumber) || /General/i.test(negative?.join('') ?? '');
  // A dash in quoted words after the number belongs to a unit, such as " US-$"
  const isSign = (piece: string, i: number) =>
    !piece.startsWith('[') && /[-(\u2212\u2013]/.test(piece) && (!piece.startsWith('"') || !negative.slice(0, i).some(isNumber) || /^"[\s()\u2212\u2013-]*"$/.test(piece));
  const showsSign = negative?.some(isSign);
  return {
    hidesMinus: parts.length > 1 && isAtZero && Boolean(showsNumber) && !showsSign,
    onlyNegativesHaveColor: hasColor(negative) && !hasColor(positive),
  };
}

// ---------------------------------------------------------------- styles

const VALUE = '(?:"[^"]*"|[^;"}])*';

/** Reads the styles as text: a browser drops the names that only Excel knows. */
function readStyles(css: string): (td: Element) => Look {
  const rules = new Map<string, string>();
  for (const [, name, body] of css.matchAll(/\.([\w-]+)\s*\{((?:"[^"]*"|[^}"])*)\}/g)) rules.set(name, body);
  return (td) => {
    const look: Look = {};
    const all = [...td.classList].map((name) => rules.get(name) ?? '').concat(td.getAttribute('style') ?? '');
    for (const [, name, value] of all.join(';').matchAll(new RegExp(`([\\w-]+)\\s*:\\s*(${VALUE})`, 'g'))) {
      const sides = name.toLowerCase() === 'border' ? ['border-top', 'border-bottom'] : [name.toLowerCase()];
      for (const side of sides) look[side] = value.trim();
    }
    return look;
  };
}

const linePt = (border = 'none') => (/^none|^0/.test(border) ? undefined : Number(/([\d.]+)pt/.exec(border)?.[1]) || undefined);
