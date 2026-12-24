import { useEffect, useRef } from 'react';
import { readClipboard, TICKET_TYPE, wordsOf } from '@/lib/converter/clipboard';
import { REFUSED } from '@/lib/converter/pasteNote';
import type { CellBlock } from '@/lib/converter/readCells';
import { focusOf } from '@/lib/converter/shortcuts';
import { getActiveRepository } from '@/lib/converter/storageRepository';
import type { SlideElement } from '@/lib/converter/types';

interface ObjectClipboardOptions {
  /** The slide can be seen and changed now. */
  isOn: boolean;
  /** What is selected. */
  objects: SlideElement[];
  onCut: () => void;
  onPaste: (objects: SlideElement[]) => void;
  onPasteText: (text: string) => void;
  /** Cells from Excel. */
  onPasteCells: (block: CellBlock) => void;
  onPastePictures: (files: File[]) => void;
  /** Nothing happened. Tells the user why. */
  onRefuse: (message: string) => void;
}

/** Asks where the focus is, not where the event is: the browser sends that to the last text that was clicked. */
const isWithWords = () => ['text', 'typing', 'choice'].includes(focusOf(document.activeElement));

/**
 * Copy, cut and paste of objects. It uses the events of the browser and not `navigator.clipboard`, which would ask
 * the user for permission. Gives back the same three actions for the menu.
 */
export function useObjectClipboard({ isOn, objects, onCut, onPaste, onPasteText, onPasteCells, onPastePictures, onRefuse }: ObjectClipboardOptions) {
  /** The last copy of this tab. `isLatest`: nothing else can have come into the clipboard since then. */
  const copied = useRef<{ ticket: string; objects: SlideElement[]; isLatest: boolean } | null>(null);
  const forgetLatest = () => {
    if (copied.current) copied.current.isLatest = false;
  };

  // Any drawing can change what is selected, so the listeners are always the newest
  useEffect(() => {
    const onCopyOrCut = (e: ClipboardEvent) => {
      // Words that the user types or has selected are what the user means
      if (isWithWords() || String(window.getSelection())) return forgetLatest();
      if (!isOn || e.defaultPrevented || !e.clipboardData || objects.length === 0) return;
      e.preventDefault();
      const ticket = crypto.randomUUID();
      copied.current = { ticket, objects, isLatest: true };
      e.clipboardData.setData(TICKET_TYPE, ticket);
      const words = wordsOf(objects);
      if (words) e.clipboardData.setData('text/plain', words);
      // For another tab. This one has the objects already, so a full storage does no harm here
      getActiveRepository().saveCopied({ ticket, objects }).catch(() => {});
      if (e.type === 'cut') onCut();
    };

    const onPasteEvent = (e: ClipboardEvent) => {
      if (!isOn || e.defaultPrevented || !e.clipboardData || isWithWords()) return;
      const content = readClipboard(e.clipboardData);
      if (!content) return;
      e.preventDefault();
      if (content.kind === 'text') onPasteText(content.text);
      else if (content.kind === 'pictures') onPastePictures(content.files);
      else if (content.kind === 'cells') onPasteCells(content.block);
      else if (content.kind === 'refused') onRefuse(REFUSED[content.why]);
      else if (content.ticket === copied.current?.ticket) onPaste(copied.current.objects);
      else {
        void getActiveRepository()
          .loadCopied(content.ticket)
          .catch(() => null)
          .then((found) => (found ? onPaste(found) : onRefuse('Nothing was pasted. Copy the objects again.')));
      }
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
  const send = (what: 'copy' | 'cut') => {
    if (!document.execCommand(what)) onRefuse(`Press Ctrl+${what === 'copy' ? 'C' : 'X'}. This browser allows it only with the keys.`);
  };
  return {
    copy: () => send('copy'),
    cut: () => send('cut'),
    paste: () => {
      if (copied.current?.isLatest) onPaste(copied.current.objects);
      else onRefuse('Press Ctrl+V to paste. A web page may open the clipboard only with the keys.');
    },
  };
}
