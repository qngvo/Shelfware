"use client";

import { FileUp, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SlideView } from "@/components/slide/slide-view";
import { listDecks, removeDeck, saveDeck, type DeckSummary } from "@/lib/deck/store";
import { SAMPLES } from "./samples";

export function DeckLibrary() {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<DeckSummary | null>(null);

  useEffect(() => {
    listDecks()
      .then(setDecks)
      .catch(() => {
        setDecks([]);
        setProblem("Saved decks cannot be read in this window. Private windows often block saving.");
      });
  }, []);

  const convert = async (name: string, read: () => Promise<string>) => {
    setProblem(null);
    setWorking(name);
    try {
      const { importHtml } = await import("@/lib/import-html/import-html");
      const deck = await importHtml(await read(), name);
      await saveDeck(deck, 0);
      router.push(`/decks/${deck.id}`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The file could not be converted.");
      setWorking(null);
    }
  };

  const takeFile = (file: File | undefined) => {
    if (!file) return;
    if (!/\.html?$/i.test(file.name)) {
      setProblem(`"${file.name}" is not an HTML file. Choose a file that ends in .html.`);
      return;
    }
    void convert(file.name, () => file.text());
  };

  const openSample = (id: string) =>
    convert(`${id}.html`, async () => {
      const response = await fetch(`/samples/${id}.html`);
      if (!response.ok) throw new Error("The sample could not be loaded. Try again.");
      return response.text();
    });

  return (
    <div className="mx-auto w-full max-w-6xl px-6 pb-20">
      <section
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          takeFile(event.dataTransfer.files[0]);
        }}
        className={`grid gap-8 border-2 border-dashed px-8 py-10 md:grid-cols-[1fr_auto] md:items-center ${over ? "border-ledger bg-ledger/5" : "border-rule bg-paper"}`}
      >
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-balance">Turn an HTML deck into PowerPoint you can edit</h1>
          <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-muted">
            Text, tables and charts stay real, so your team can change them. Shelfware lists what it could not carry over, so you know where to look.
            The file stays on this computer.
          </p>
          {problem && <p role="alert" className="mt-4 max-w-[60ch] text-sm font-semibold text-redline">{problem}</p>}
        </div>
        <div className="md:text-center">
          <input ref={picker} type="file" accept=".html,.htm,text/html" className="hidden" onChange={(event) => { takeFile(event.target.files?.[0]); event.target.value = ""; }} />
          <button type="button" disabled={working !== null} onClick={() => picker.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-sm bg-ledger px-5 font-semibold text-white hover:bg-ledger-deep disabled:opacity-50">
            <FileUp className="size-5" strokeWidth={1.75} aria-hidden="true" />
            {working ? "Converting…" : "Choose an HTML file"}
          </button>
          <p role="status" className="mt-2 text-sm text-muted">{working ? working : "or drop it here"}</p>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-lg font-semibold">Your decks</h2>
        {decks && decks.length === 0 && <p className="mt-2 text-sm text-muted">Decks you convert appear here. To see how it works, open a sample below.</p>}
        <ul className="mt-4 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {decks?.map((deck) => (
            <li key={deck.id} className="group relative">
              <Link href={`/decks/${deck.id}`} className="block outline-offset-4">
                <div className="outline-1 outline-rule group-hover:outline-2 group-hover:outline-ledger">
                  {deck.cover && <SlideView slide={deck.cover} size={deck.size} />}
                </div>
                <h3 className="mt-2.5 truncate pr-8 font-semibold">{deck.title}</h3>
                <p className="text-sm text-muted">
                  {deck.slideCount === 1 ? "1 slide" : `${deck.slideCount} slides`}, changed{" "}
                  {new Date(deck.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                </p>
                {deck.openNotes > 0 && <p className="text-sm text-redline">{deck.openNotes === 1 ? "1 note to check" : `${deck.openNotes} notes to check`}</p>}
              </Link>
              <button type="button" aria-label={`Delete ${deck.title}`} title="Delete deck" onClick={() => setRemoving(deck)} className="absolute right-0 bottom-0 grid size-8 place-items-center rounded-sm text-muted hover:bg-bench hover:text-redline">
                <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-14">
        <h2 className="text-lg font-semibold">Samples</h2>
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {SAMPLES.map((sample) => (
            <li key={sample.id}>
              <button type="button" disabled={working !== null} onClick={() => void openSample(sample.id)} className="grid w-full gap-x-6 px-1 py-3 text-left hover:bg-paper disabled:opacity-50 sm:grid-cols-[16rem_1fr]">
                <span className="font-semibold text-ledger">{sample.name}</span>
                <span className="text-sm leading-6 text-muted">{sample.shows}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {removing && (
        <DeleteDialog
          deck={removing}
          onClose={() => setRemoving(null)}
          onDelete={async () => {
            await removeDeck(removing.id);
            setRemoving(null);
            setDecks(await listDecks());
          }}
        />
      )}
    </div>
  );
}

function DeleteDialog({ deck, onClose, onDelete }: { deck: DeckSummary; onClose: () => void; onDelete: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="delete-title" className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-md bg-paper p-6 text-ink backdrop:bg-ink/45">
      <h2 id="delete-title" className="text-lg font-semibold">Delete “{deck.title}”?</h2>
      <p className="mt-2 text-sm text-muted">The deck and all its edits are removed from this computer. You cannot undo this. PowerPoint files you downloaded stay.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={() => dialog.current?.close()} className="h-9 rounded-sm px-3 text-sm hover:bg-bench">Keep deck</button>
        <button type="button" onClick={() => void onDelete()} className="h-9 rounded-sm bg-redline px-4 text-sm font-semibold text-white">Delete deck</button>
      </div>
    </dialog>
  );
}
