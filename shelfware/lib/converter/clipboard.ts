import { cleanText, plainText } from './editText.ts';
import { placeCells } from './editTable.ts';
import { readCells, type CellBlock } from './readCells.ts';
import { drawOrder } from './slideObjects.ts';
import type { SlideElement, TableElement } from './types.ts';

/**
 * The door for all that comes from the clipboard. In come only plain text, pictures, cells and a ticket for our own
 * objects, which stay in the storage of this browser. HTML from other programs never gets in: `readCells.ts` reads
 * a few facts about cells from it, and nothing else does.
 */

export const TICKET_TYPE = 'application/x-shelfware';
/** The ticket for cells of a table. */
export const CELLS_TYPE = 'application/x-shelfware-cells';

export type ClipboardContent =
  | { kind: 'objects'; ticket: string }
  /** Cells of a table in Shelfware. `words`: of one cell alone, for a place where the user types. */
  | { kind: 'ownCells'; ticket: string; words?: string }
  | { kind: 'pictures'; files: File[] }
  | { kind: 'text'; text: string }
  /** Cells from Excel, one or many. */
  | { kind: 'cells'; block: CellBlock }
  /** Cells that must not come in, also not as loose text or as a picture. */
  | { kind: 'refused'; why: Exclude<ReturnType<typeof readCells>, CellBlock | 'notCells'> };

export const isPicture = (file: { type: string }) => file.type.startsWith('image/');

export function readClipboard(data: Pick<DataTransfer, 'getData' | 'files'>): ClipboardContent | null {
  const ticket = data.getData(TICKET_TYPE);
  if (ticket) return { kind: 'objects', ticket };
  const ownCells = data.getData(CELLS_TYPE);
  if (ownCells) {
    const [id, ...words] = ownCells.split('\n');
    return { kind: 'ownCells', ticket: id, ...(words.length > 0 && { words: cleanText(words.join('\n')) }) };
  }
  const plain = data.getData('text/plain');
  const cells = readCells(plain, data.getData('text/html'));
  if (typeof cells === 'object') return { kind: 'cells', block: cells };
  if (cells !== 'notCells') return { kind: 'refused', why: cells };
  // Text before pictures: PowerPoint gives both for the same thing
  const text = cleanText(plain).trimEnd();
  if (text.trim()) return { kind: 'text', text };
  const files = [...data.files].filter(isPicture);
  return files.length > 0 ? { kind: 'pictures', files } : null;
}

/** What other programs get when objects are copied here. A hidden object in a group stays out: the user does not see it. */
export function wordsOf(objects: SlideElement[]): string {
  return drawOrder(objects)
    .flatMap((el) => (el.kind === 'text' && !el.hidden ? [plainText(el.runs)] : []))
    .join('\n');
}

/** What readClipboard needs to find copied cells again. */
export function ticketOfCells(ticket: string, table: TableElement): string {
  const [first, ...others] = table.rows.flat();
  return others.length > 0 ? ticket : `${ticket}\n${plainText(first.runs)}`;
}

/** Copied cells for Excel and other programs, written as Excel does it. */
export function textOfCells(table: TableElement): string {
  const rows = table.rows.map(() => new Array<string>(table.colWidthsIn.length).fill(''));
  for (const { top, left, cell } of placeCells(table)) {
    const words = plainText(cell.runs);
    rows[top][left] = /[\t\n]/.test(words) ? `"${words.replace(/"/g, '""')}"` : words;
  }
  return rows.map((row) => `${row.join('\t')}\r\n`).join('');
}
