import { plainText } from './editText.ts';
import { MAX_TABLE } from './editTable.ts';
import { isFigure } from './printedNumbers.ts';
import type { CellBlock, CellRisk, CopiedCell } from './readCells.ts';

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

/** The first words in the row of a cell. The user finds the number by them. */
function nameOf(cell: CopiedCell, block: CellBlock): string {
  const inRow = block.cells.filter((other) => other !== cell && other.top <= cell.top && other.bottom >= cell.top);
  const name = inRow.sort((a, b) => a.left - b.left).map(wordsOf).find((words) => words && !isFigure(words));
  if (!name) return `Row ${cell.top + 1}, column ${cell.left + 1}`;
  return name.length > NAME_LETTERS ? `${name.slice(0, NAME_LETTERS).trimEnd()}…` : name;
}

/** ` 2 rows were added.` */
export function addedNote({ rowsAdded = 0, columnsAdded = 0 }: PasteChange): string {
  const added = [rowsAdded && count(rowsAdded, 'row'), columnsAdded && count(columnsAdded, 'column')].filter(Boolean);
  return added.length > 0 ? ` ${added.join(' and ')} ${rowsAdded + columnsAdded === 1 ? 'was' : 'were'} added.` : '';
}

export function pasteNote(block: CellBlock, change: PasteChange = {}): PasteNote {
  const filled = block.cells.filter((cell) => cell.runs.length > 0).length;
  const { textPt, isPastSlide, hadMergedCells } = change;
  const risky = block.cells.flatMap((cell) => (cell.risk ? [RISKS[cell.risk](nameOf(cell, block), wordsOf(cell))] : []));
  const first = [
    `${count(filled, 'cell')} pasted as Excel shows ${filled === 1 ? 'it' : 'them'}.`,
    addedNote(change),
    textPt && ` The text is ${textPt} pt${isPastSlide ? '' : ', so that the table fits'}.`,
    isPastSlide && ' The table runs past the slide.',
    hadMergedCells && ' Cells that are merged in Excel are single cells here.',
    risky.length > 0 && ` Check ${risky.length} of them:`,
  ];
  const rest = risky.length > MOST_NAMED ? [`and ${risky.length - MOST_NAMED} more.`] : [];
  return { text: [first.filter(Boolean).join(''), ...risky.slice(0, MOST_NAMED), ...rest].join('\n'), isRisk: risky.length > 0 };
}
