import { cleanText, plainText } from './editText.ts';
import { drawOrder } from './slideObjects.ts';
import type { SlideElement } from './types.ts';

/**
 * The door for all that comes from the clipboard. In come only plain text, pictures and a ticket for our own
 * objects, which stay in the storage of this browser. HTML from other programs never gets in.
 */

export const TICKET_TYPE = 'application/x-shelfware';

export type ClipboardContent =
  | { kind: 'objects'; ticket: string }
  | { kind: 'pictures'; files: File[] }
  | { kind: 'text'; text: string }
  /** Cells from Excel or Word. As loose text, the numbers would lose their columns. */
  | { kind: 'table' };

export const isPicture = (file: { type: string }) => file.type.startsWith('image/');

export function readClipboard(data: Pick<DataTransfer, 'getData' | 'files'>): ClipboardContent | null {
  const ticket = data.getData(TICKET_TYPE);
  if (ticket) return { kind: 'objects', ticket };
  // Text before pictures: PowerPoint and Excel give both for the same thing
  const text = cleanText(data.getData('text/plain')).trimEnd();
  if (text.trim()) {
    return text.includes('\t') && /<table/i.test(data.getData('text/html')) ? { kind: 'table' } : { kind: 'text', text };
  }
  const files = [...data.files].filter(isPicture);
  return files.length > 0 ? { kind: 'pictures', files } : null;
}

/** What other programs get when objects are copied here. A hidden object in a group stays out: the user does not see it. */
export function wordsOf(objects: SlideElement[]): string {
  return drawOrder(objects)
    .flatMap((el) => (el.kind === 'text' && !el.hidden ? [plainText(el.runs)] : []))
    .join('\n');
}
