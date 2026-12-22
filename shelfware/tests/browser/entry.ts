import { openDeck, removeDeck, saveDeck, listDecks } from "../../lib/deck/store.ts";
import { buildPptx } from "../../lib/export-pptx/build-pptx.ts";
import { importHtml } from "../../lib/import-html/import-html.ts";

const lab = { importHtml, buildPptx, openDeck, saveDeck, removeDeck, listDecks };

declare global {
  interface Window {
    shelfware: typeof lab;
  }
}

window.shelfware = lab;
