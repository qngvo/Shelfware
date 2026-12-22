"use client";

import { Columns2, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import * as edit from "@/lib/deck/edit";
import { BIG_NUDGE_IN, NUDGE_IN, align, distribute, moveBy } from "@/lib/deck/geometry";
import { record, redo, startHistory, undo, type History } from "@/lib/deck/history";
import { StaleDeckError, openDeck, saveDeck } from "@/lib/deck/store";
import { SLIDE_SIZES, newId, type Deck } from "@/lib/deck/types";
import { Canvas } from "./canvas";
import { IconButton } from "./controls";
import { ExportDialog } from "./export-dialog";
import { Inspector, type InspectorActions } from "./inspector";
import { OriginalSlide } from "./original-slide";
import { SlideStrip } from "./slide-strip";

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/** Loads a saved deck, then opens it for editing. */
export function DeckEditor({ deckId }: { deckId: string }) {
  const [opened, setOpened] = useState<{ deck: Deck; revision: number } | "missing" | "failed" | null>(null);
  useEffect(() => {
    let current = true;
    openDeck(deckId)
      .then((found) => current && setOpened(found ?? "missing"))
      .catch(() => current && setOpened("failed"));
    return () => {
      current = false;
    };
  }, [deckId]);

  if (opened === null) return <p className="p-8 text-sm text-muted">Opening the deck…</p>;
  if (opened === "missing" || opened === "failed") {
    return (
      <main className="mx-auto max-w-md px-6 py-24">
        <h1 className="text-xl font-semibold">{opened === "missing" ? "This deck is not on this computer" : "The deck could not be opened"}</h1>
        <p className="mt-2 text-sm text-muted">
          {opened === "missing" ? "Decks are saved in the browser where they were made. It may also have been deleted." : "The browser did not allow access to saved decks. Private windows often block it."}
        </p>
        <Link href="/" className="mt-5 inline-block text-sm font-semibold text-ledger hover:underline">Back to decks</Link>
      </main>
    );
  }
  return <Editor key={opened.deck.id} initial={opened.deck} initialRevision={opened.revision} />;
}

type SaveState = "saved" | "saving" | "failed" | "stale";
const SAVE_TEXT: Record<SaveState, string> = {
  saved: "Saved on this computer",
  saving: "Saving…",
  failed: "Not saved. The browser storage may be full.",
  stale: "Not saved. This deck was changed in another tab.",
};

/** Saves shortly after each change. Stops for good if another tab changed the same deck. */
function useAutosave(deck: Deck, initialRevision: number): SaveState {
  const [state, setState] = useState<SaveState>("saved");
  const revision = useRef(initialRevision);
  const saved = useRef(deck);
  const latest = useRef(deck);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const stale = useRef(false);

  const flush = useCallback(() => {
    queue.current = queue.current.then(async () => {
      const next = latest.current;
      if (stale.current || next === saved.current) return;
      try {
        revision.current = await saveDeck({ ...next, updatedAt: new Date().toISOString() }, revision.current);
        saved.current = next;
        setState(latest.current === next ? "saved" : "saving");
      } catch (error) {
        stale.current = error instanceof StaleDeckError;
        setState(stale.current ? "stale" : "failed");
      }
    });
  }, []);

  useEffect(() => {
    latest.current = deck;
    if (deck === saved.current || stale.current) return;
    const soon = setTimeout(() => setState("saving"), 0);
    const timer = setTimeout(flush, 500);
    return () => {
      clearTimeout(soon);
      clearTimeout(timer);
    };
  }, [deck, flush]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (latest.current === saved.current) return;
      flush();
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      flush();
    };
  }, [flush]);
  return state;
}

function Editor({ initial, initialRevision }: { initial: Deck; initialRevision: number }) {
  const [history, setHistory] = useState<History<Deck>>(() => startHistory(initial));
  const [slideId, setSlideId] = useState(initial.slides[0]?.id ?? "");
  const [selection, setSelection] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const deck = history.present;
  const saveState = useAutosave(deck, initialRevision);
  const slide = deck.slides.find((s) => s.id === slideId) ?? deck.slides[0];
  // Undo can bring back or remove objects, so keep only what still exists.
  const selected = selection.filter((id) => slide.elements.some((el) => el.id === id && !el.hidden));
  const { widthIn, heightIn } = SLIDE_SIZES[deck.size];

  const change = useCallback((next: (deck: Deck) => Deck, key: string | null = null) => {
    setHistory((h) => record(h, next(h.present), key));
  }, []);

  const openSlide = (id: string) => {
    setSlideId(id);
    setSelection([]);
  };

  const actions: InspectorActions = {
    select: setSelection,
    change: (ids, next, key) => change((d) => edit.updateElements(d, slide.id, ids, next), key ? `${key}-${ids.join()}` : null),
    place: (id, bounds) => change((d) => edit.setBounds(d, slide.id, new Map([[id, bounds]]))),
    align: (edge) => change((d) => edit.setBounds(d, slide.id, align(slide.elements.filter((el) => selected.includes(el.id)), edge, { w: widthIn, h: heightIn }))),
    distribute: (direction) => change((d) => edit.setBounds(d, slide.id, distribute(slide.elements.filter((el) => selected.includes(el.id)), direction))),
    restack: (to) => change((d) => edit.restack(d, slide.id, selected, to)),
    remove: () => change((d) => edit.deleteElements(d, slide.id, selected)),
    resolveChart: (id, answer) => change((d) => edit.resolveChart(d, slide.id, id, answer)),
    finishNote: (id, done) => change((d) => edit.setNoteDone(d, id, done)),
  };

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, dialog");
      const command = event.ctrlKey || event.metaKey;
      if (command && !typing && /^[zy]$/i.test(event.key)) {
        event.preventDefault();
        setHistory(event.shiftKey || event.key.toLowerCase() === "y" ? redo : undo);
        return;
      }
      if (typing || exporting) return;
      if (command && event.key.toLowerCase() === "a") {
        event.preventDefault();
        setSelection(slide.elements.filter((el) => !el.hidden).map((el) => el.id));
        return;
      }
      if (selected.length === 0) return;
      if (event.key === "Escape") setSelection([]);
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        change((d) => edit.deleteElements(d, slide.id, selected));
      }
      const arrow = ARROWS[event.key];
      if (arrow) {
        event.preventDefault();
        const step = event.shiftKey ? BIG_NUDGE_IN : NUDGE_IN;
        const items = slide.elements.filter((el) => selected.includes(el.id));
        change(
          (d) => edit.setBounds(d, slide.id, moveBy(items, arrow[0] * step, arrow[1] * step, { w: widthIn, h: heightIn })),
          `nudge-${selected.join()}`,
        );
      }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [change, exporting, heightIn, selected, slide, widthIn]);

  const canvas = (
    <Canvas
      deck={deck}
      slide={slide}
      pageNumber={deck.slides.indexOf(slide) + 1}
      selected={selected}
      onSelect={setSelection}
      onMove={(bounds) => change((d) => edit.setBounds(d, slide.id, bounds))}
      onEditText={() => requestAnimationFrame(() => textRef.current?.focus())}
    />
  );

  return (
    <div className="flex h-dvh min-w-4xl flex-col">
      <header className="flex h-13 shrink-0 items-center gap-4 border-b border-rule bg-paper px-4">
        <Link href="/" className="text-[15px] font-semibold text-ledger">Shelfware</Link>
        <span className="h-5 w-px bg-rule" aria-hidden="true" />
        <input
          aria-label="Deck title"
          value={deck.title}
          onChange={(event) => {
            const title = event.target.value;
            change((d) => ({ ...d, title }), "title");
          }}
          className="h-8 w-72 min-w-0 rounded-sm border border-transparent px-2 text-[15px] font-semibold hover:border-rule focus:border-ledger focus:outline-none"
        />
        <p role="status" className={`truncate text-xs ${saveState === "failed" || saveState === "stale" ? "font-semibold text-redline" : "text-muted"}`}>
          {SAVE_TEXT[saveState]}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <IconButton label="Undo (Ctrl+Z)" icon={Undo2} disabled={history.past.length === 0} onClick={() => setHistory(undo)} />
          <IconButton label="Redo (Ctrl+Y)" icon={Redo2} disabled={history.future.length === 0} onClick={() => setHistory(redo)} />
          <button
            type="button"
            aria-pressed={comparing}
            onClick={() => setComparing((on) => !on)}
            className={`ml-2 inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 text-sm ${comparing ? "bg-ledger text-white" : "hover:bg-bench"}`}
          >
            <Columns2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Compare with original
          </button>
          <button type="button" onClick={() => setExporting(true)} className="ml-2 h-8 rounded-sm bg-ledger px-3.5 text-sm font-semibold text-white hover:bg-ledger-deep">
            Export to PowerPoint
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[13rem_minmax(0,1fr)_20rem]">
        <nav className="overflow-y-auto border-r border-rule bg-paper">
          <SlideStrip
            deck={deck}
            activeId={slide.id}
            onOpen={openSlide}
            onMove={(id, step) => change((d) => edit.moveSlide(d, id, step))}
            onCopy={(id) => {
              const copyId = newId();
              change((d) => edit.duplicateSlide(d, id, copyId));
              openSlide(copyId);
            }}
            onToggle={(id) => change((d) => edit.updateSlide(d, id, (s) => ({ ...s, included: !s.included })))}
          />
        </nav>

        <main className="overflow-auto bg-bench p-6" onPointerDown={(event) => event.target === event.currentTarget && setSelection([])}>
          {comparing ? (
            // Sized so that both slides are in view together.
            <div className="mx-auto grid gap-4" style={{ maxWidth: `calc((100dvh - 11.5rem) / 2 * ${widthIn / heightIn})` }}>
              <figure>
                <figcaption className="mb-1.5 text-sm text-muted">Original file</figcaption>
                <OriginalSlide deck={deck} sourceIndex={slide.sourceIndex} />
              </figure>
              <figure>
                <figcaption className="mb-1.5 text-sm text-muted">In PowerPoint</figcaption>
                {canvas}
              </figure>
            </div>
          ) : (
            <div className="mx-auto flex min-h-full max-w-6xl flex-col justify-center">{canvas}</div>
          )}
        </main>

        <aside aria-label="Details" className="overflow-y-auto border-l border-rule bg-paper">
          <Inspector deck={deck} slide={slide} selected={selected} actions={actions} textRef={textRef} />
        </aside>
      </div>

      {exporting && (
        <ExportDialog
          deck={deck}
          slideId={slide.id}
          onClose={() => setExporting(false)}
          onEdit={change}
          onShow={(id, elementId) => {
            setExporting(false);
            setSlideId(id);
            setSelection([elementId]);
          }}
        />
      )}
    </div>
  );
}
