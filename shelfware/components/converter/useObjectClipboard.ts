import { useEffect, useRef } from 'react';
import { CELLS_TYPE, readClipboard, textOfCells, ticketOfCells, TICKET_TYPE, wordsOf } from '@/lib/converter/clipboard';
import { plainText } from '@/lib/converter/editText';
import { REFUSED } from '@/lib/converter/pasteNote';
import type { CellBlock } from '@/lib/converter/readCells';
import { focusOf } from '@/lib/converter/shortcuts';
import { getActiveRepository } from '@/lib/converter/storageRepository';
import type { SlideElement, TableElement } from '@/lib/converter/types';
import type { CellsHandle } from './SlideTable';

interface ObjectClipboardOptions {
  /** The slide can be seen and changed now. */
  isOn: boolean;
  /** What is selected. */
  objects: SlideElement[];
  /** The cells that are selected in a table, if there are any. */
  getCells: () => CellsHandle | null;
  onCut: () => void;
  onPaste: (objects: SlideElement[]) => void;
  onPasteText: (text: string) => void;
  /** Cells from Excel, for the cells that are selected or for the slide. */
  onPasteCells: (block: CellBlock, into: CellsHandle | null) => void;
  /** Cells that were copied here, as a table of their own. */
  onPasteOwnCells: (table: TableElement, into: CellsHandle | null) => void;
  /** The words of this one cell went in where the user types. */
  onTypeCell: (block: CellBlock) => void;
  onPastePictures: (files: File[]) => void;
  /** Nothing happened. Tells the user why. */
  onRefuse: (message: string) => void;
}

/** Asks where the focus is, not where the event is: the browser sends that to the last text that was clicked. */
const focusNow = () => focusOf(document.activeElement);
const isWithWords = () => ['text', 'typing', 'choice'].includes(focusNow());

/** Puts words in at the cursor. Not as the browser does it: Excel ends each cell with a new line, and puts quotes around two lines. */
function typeWords(words: string) {
  words.split('\n').forEach((line, i) => {
    if (i > 0) document.execCommand('insertLineBreak');
    document.execCommand('insertText', false, line);
  });
}

/**
 * Copy, cut and paste of objects and of cells in a table. It uses the events of the browser and not
 * `navigator.clipboard`, which would ask the user for permission. Gives back the same actions for the menu.
 */
export function useObjectClipboard(options: ObjectClipboardOptions) {
  const { isOn, objects, getCells, onCut, onPaste, onPasteText, onPasteCells, onPasteOwnCells, onTypeCell, onPastePictures, onRefuse } = options;
  /** The last copy of this tab. `isLatest`: nothing else can have come into the clipboard since then. */
  const copied = useRef<{ ticket: string; objects: SlideElement[]; areCells: boolean; isLatest: boolean } | null>(null);
  /** With cells selected, the keys are about the cells. The menu has a command for the cells and one for the table. */
  const isForObjects = useRef(false);
  const forgetLatest = () => {
    if (copied.current) copied.current.isLatest = false;
  };

  const pasteOwn = (found: SlideElement[], areCells: boolean) => {
    const [table] = found;
    if (!areCells) onPaste(found);
    else if (table?.kind === 'table') onPasteOwnCells(table, getCells());
  };

  // Any drawing can change what is selected, so the listeners are always the newest
  useEffect(() => {
    const onCopyOrCut = (e: ClipboardEvent) => {
      // Words that the user types or has selected are what the user means
      if (isWithWords() || String(window.getSelection())) return forgetLatest();
      if (!isOn || e.defaultPrevented || !e.clipboardData || objects.length === 0) return;
      e.preventDefault();
      const cells = isForObjects.current ? null : getCells();
      const table = cells?.copied();
      const ticket = crypto.randomUUID();
      const taken = table ? [table] : objects;
      copied.current = { ticket, objects: taken, areCells: Boolean(table), isLatest: true };
      e.clipboardData.setData(table ? CELLS_TYPE : TICKET_TYPE, table ? ticketOfCells(ticket, table) : ticket);
      const words = table ? textOfCells(table) : wordsOf(objects);
      if (words) e.clipboardData.setData('text/plain', words);
      // For another tab. This one has them already, so a full storage does no harm here
      getActiveRepository().saveCopied({ ticket, objects: taken }).catch(() => {});
      if (e.type !== 'cut') return;
      if (cells) cells.clear();
      else onCut();
    };

    const onPasteEvent = (e: ClipboardEvent) => {
      const isTyping = focusNow() === 'typing';
      if (!isOn || e.defaultPrevented || !e.clipboardData || (isWithWords() && !isTyping)) return;
      const content = readClipboard(e.clipboardData);
      if (!content) return;
      const cells = getCells();
      if (isTyping) {
        // Words go in where the user types, and the browser does that. Cells need care
        const block = content.kind === 'cells' ? content.block : null;
        const words = content.kind === 'ownCells' ? content.words : block?.cells.length === 1 ? plainText(block.cells[0].runs) : undefined;
        if (words !== undefined) {
          e.preventDefault();
          typeWords(words);
          if (block) onTypeCell(block);
          return;
        }
        if (!['cells', 'ownCells', 'refused'].includes(content.kind)) return;
        if (content.kind !== 'refused' && !cells) {
          e.preventDefault();
          return onRefuse(REFUSED.inTextBox);
        }
      }
      e.preventDefault();
      switch (content.kind) {
        case 'text':
          return cells ? onRefuse('Nothing was pasted. Double-click the cell first to paste text into it.') : onPasteText(content.text);
        case 'pictures':
          return onPastePictures(content.files);
        case 'cells':
          return onPasteCells(content.block, cells);
        case 'refused':
          return onRefuse(REFUSED[content.why]);
      }
      const areCells = content.kind === 'ownCells';
      if (content.ticket === copied.current?.ticket) return pasteOwn(copied.current.objects, areCells);
      void getActiveRepository()
        .loadCopied(content.ticket)
        .catch(() => null)
        .then((found) => (found ? pasteOwn(found, areCells) : onRefuse(`Nothing was pasted. Copy the ${areCells ? 'cells' : 'objects'} again.`)));
    };

    document.addEventListener('copy', onCopyOrCut);
    document.addEventListener('cut', onCopyOrCut);
    document.addEventListener('paste', onPasteEvent);
    window.addEventListener('blur', forgetLatest);
    return () => {
      document.removeEventListener('copy', onCopyOrCut);
      document.removeEventListener('cut', onCopyOrCut);
      document.removeEventListener('paste', onPasteEvent);
      window.removeEventListener('blur', forgetLatest);
    };
  });

  /** The browser then sends the same event as for the keys. */
  const send = (what: 'copy' | 'cut', isObjects: boolean) => {
    isForObjects.current = isObjects;
    const isDone = document.execCommand(what);
    isForObjects.current = false;
    if (!isDone) onRefuse(`Press Ctrl+${what === 'copy' ? 'C' : 'X'}. This browser allows it only with the keys.`);
  };
  return {
    copy: () => send('copy', true),
    cut: () => send('cut', true),
    copyCells: () => send('copy', false),
    cutCells: () => send('cut', false),
    paste: () => {
      if (copied.current?.isLatest) pasteOwn(copied.current.objects, copied.current.areCells);
      else onRefuse('Press Ctrl+V to paste. A web page may open the clipboard only with the keys.');
    },
  };
}
