import { plainText } from './editText.ts';
import { MAX_TABLE, placeCells } from './editTable.ts';
import { isFigure } from './printedNumbers.ts';
import type { CellBlock, CellRisk, CopiedCell } from './readCells.ts';
import type { SlideElement, TableElement } from './types.ts';

/** What the user reads after a paste of cells: what came in, what else changed, and which numbers to look at again. */
export interface PasteNote {
  text: string;
  /** A number can be misread. The note stays until the user closes it. */
  isRisk: boolean;
}

/** What a paste did besides putting in the words. */
export interface PasteChange {
  rowsAdded?: number;
  columnsAdded?: number;
  /** The text of a new table is smaller than in the deck. */
  textPt?: number;
  isPastSlide?: boolean;
  /** Merged in Excel, but not in the table that they went into. */
  hadMergedCells?: boolean;
}

/** A paste, and all that the user should read about it. */
export interface Pasted {
  block: CellBlock;
  /** `words`: one cell alone, in a text. `own`: copied in Shelfware. Both need a note only if there is something to say. */
  kind?: 'words' | 'own';
  change?: PasteChange;
  /** The table that they went into, with them in it, and their first place there. */
  into?: { table: TableElement; row: number; col: number };
}

export const REFUSED = {
  mismatch: 'Nothing was pasted. The cells could not be read with certainty. You can paste a screenshot of them as a picture.',
  tooMany: `Nothing was pasted. A table can have at most ${MAX_TABLE} rows and ${MAX_TABLE} columns. Copy only the cells you need.`,
  empty: 'Nothing was pasted. The copied cells are empty.',
  inTextBox: 'Nothing was pasted. Click outside the text box first. Then Ctrl+V makes a table.',
};

export const noPlaceFor = (words: string) => `Nothing was pasted. The table has a merged cell where ${words} would go.`;

const MOST_NAMED = 3;
const NAME_LETTERS = 40;

const RISKS: Record<CellRisk, (name: string, shown: string) => string> = {
  noMinus: (name, shown) => `${name}, ${shown} is negative in Excel, but has no minus sign.`,
  maybeNegative: (name, shown) => `${name}, ${shown}: Excel hides minus signs here. Check if it is negative.`,
  error: (name, shown) => `${name} shows an Excel error: ${shown}`,
  shortened: (name, shown) => `${name}, ${shown}: Excel shortened this number.`,
  notShown: (name) => `${name}: Excel did not show this number. Make the column wider and copy again.`,
};

const wordsOf = (cell: CopiedCell) => plainText(cell.runs).replace(/\s+/g, ' ');
const count = (number: number, what: string) => `${number} ${what}${number === 1 ? '' : 's'}`;

/** The first words in the row of a cell, as it is on the slide. The user finds the number by them. */
function nameOf(cell: CopiedCell, { block, into }: Pasted): string {
  const [row, col] = [cell.top + (into?.row ?? 0), cell.left + (into?.col ?? 0)];
  const all = into ? placeCells(into.table).map((place) => ({ ...place, words: place.cell.text.replace(/\s+/g, ' ') })) : block.cells.map((other) => ({ ...other, words: wordsOf(other) }));
  const inRow = all.filter((other) => other.top <= row && other.bottom >= row && !(other.top === row && other.left === col));
  const name = inRow.sort((a, b) => a.left - b.left).find(({ words }) => words && !isFigure(words))?.words;
  if (!name) return `Row ${row + 1}, column ${col + 1}`;
  return name.length > NAME_LETTERS ? `${name.slice(0, NAME_LETTERS).trimEnd()}…` : name;
}

/** ` 2 rows were added.` */
function addedNote({ rowsAdded = 0, columnsAdded = 0 }: PasteChange): string {
  const added = [rowsAdded && count(rowsAdded, 'row'), columnsAdded && count(columnsAdded, 'column')].filter(Boolean);
  return added.length > 0 ? ` ${added.join(' and ')} ${rowsAdded + columnsAdded === 1 ? 'was' : 'were'} added.` : '';
}

/** null: there is nothing to say. */
export function pasteNote(pasted: Pasted): PasteNote | null {
  const { block, kind, change = {} } = pasted;
  const { textPt, isPastSlide, hadMergedCells } = change;
  const pastSlide = isPastSlide && ' The table runs past the slide.';
  if (kind === 'own') {
    const text = [addedNote(change), pastSlide].filter(Boolean).join('').trim();
    return text ? { text, isRisk: false } : null;
  }
  const filled = block.cells.filter((cell) => cell.runs.length > 0).length;
  const risky = block.cells.flatMap((cell) => (cell.risk ? [RISKS[cell.risk](nameOf(cell, pasted), wordsOf(cell))] : []));
  const isRisk = risky.length > 0 || Boolean(block.hasPicture);
  if (kind === 'words' && !isRisk) return null;
  const first = [
    `${count(filled, 'cell')} pasted as Excel shows ${filled === 1 ? 'it' : 'them'}.`,
    addedNote(change),
    textPt && ` The text is ${textPt} pt${isPastSlide ? '' : ', so that the table fits'}.`,
    pastSlide,
    hadMergedCells && ' Cells that are merged in Excel are single cells here.',
    block.hasPicture && ' A picture or chart that lay over the cells was not pasted.',
    risky.length > 0 && ` Check ${risky.length} of them:`,
  ];
  const rest = risky.length > MOST_NAMED ? [`and ${risky.length - MOST_NAMED} more.`] : [];
  return { text: [first.filter(Boolean).join(''), ...risky.slice(0, MOST_NAMED), ...rest].join('\n'), isRisk };
}

/** A note is about numbers on the slide: after Undo, or when the user corrected them, it has nothing to say. */
export function isStillThere(el: SlideElement | undefined, block: CellBlock): boolean {
  const risky = block.cells.filter((cell) => cell.risk);
  const words = (risky.length > 0 ? risky : block.cells).map((cell) => plainText(cell.runs)).filter(Boolean);
  // One cell alone can be typed among other words
  const isAmong = (text: string) => words.some((word) => (block.cells.length === 1 ? text.includes(word) : text === word));
  if (el?.kind === 'text') return isAmong(plainText(el.runs));
  return el?.kind === 'table' && el.rows.flat().some((cell) => isAmong(cell.text));
}
