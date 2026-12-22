import { NO_FOOTER, SLIDE_SIZES, newId, type Deck, type ImportNote, type Slide } from "../deck/types.ts";
import { Frame } from "./frame.ts";
import { HIDE_REVEALED, expandReusedSymbols, revealPseudoElements } from "./prepare.ts";
import { readSlide } from "./read-slide.ts";
import { addStyle, cleanHtml, closestSize, findSlides, openInFrame } from "./source-page.ts";

export class ImportError extends Error {}

const MAX_FILE_CHARS = 40_000_000;

/** Turns an HTML file into a deck. Runs in the browser: the file is never sent anywhere. */
export async function importHtml(raw: string, fileName: string): Promise<Deck> {
  if (!/<[a-z][\s\S]*>/i.test(raw)) throw new ImportError("This file has no HTML in it. Choose a file that ends in .html.");
  if (raw.length > MAX_FILE_CHARS) throw new ImportError("This file is too large. The limit is 40 MB.");

  const { html, drawsWithScript } = cleanHtml(raw);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  const { widthPx, heightPx } = SLIDE_SIZES["16:9"];
  frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;width:${widthPx}px;height:${heightPx}px;visibility:visible`;
  document.body.append(frame);

  try {
    const doc = await openInFrame(frame, html);
    const roots = findSlides(doc, "16:9");
    if (roots.length === 0) throw new ImportError("No slides were found in this file.");
    addStyle(doc, HIDE_REVEALED);

    const first = roots[0].getBoundingClientRect();
    const isPage = roots[0] === doc.body;
    const size = isPage && first.height > first.width ? "16:9" : closestSize(first.width, first.height);

    const slides: Slide[] = [];
    const notes: ImportNote[] = [];
    const addNote = (message: string, slideId: string | null = null, elementId: string | null = null) =>
      notes.push({ id: newId(), slideId, elementId, message, done: false });

    if (drawsWithScript) {
      addNote(
        "This file draws part of its look with a script. Shelfware never runs scripts from a file, so parts may be missing or plain. " +
          "Ask the tool that made it for plain HTML with CSS and SVG.",
      );
    }
    if (isPage && first.height > first.width * 1.2) {
      addNote("No separate slides were found, so the whole page became one small slide. Put each slide in <section class=\"slide\">.");
    }

    for (const [index, root] of roots.entries()) {
      expandReusedSymbols(root);
      const lost = revealPseudoElements(root);
      const rect = root.getBoundingClientRect();
      const page = { left: rect.left, top: rect.top, width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      const read = await readSlide(root, new Frame(page, size), index);
      slides.push(read.slide);
      read.notes.forEach((note) => addNote(note.message, read.slide.id, note.elementId));
      if (lost > 0) addNote("Some small decorations (bullets or bars) could not be carried over. Compare with the original.", read.slide.id);
      if (read.slide.elements.length === 0) addNote("Nothing could be read from this slide. Compare with the original.", read.slide.id);
    }

    const now = new Date().toISOString();
    return {
      id: newId(),
      title: titleFor(doc.title, fileName),
      size,
      slides,
      notes,
      footer: NO_FOOTER,
      source: { fileName, html: raw },
      createdAt: now,
      updatedAt: now,
    };
  } finally {
    frame.remove();
  }
}

function titleFor(pageTitle: string, fileName: string): string {
  const fromFile = fileName.replace(/\.html?$/i, "").replace(/[-_]+/g, " ").trim();
  return pageTitle.trim() || fromFile || "Untitled deck";
}
