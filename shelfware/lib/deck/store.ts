import type { Deck, Slide, SlideSize } from "./types.ts";

/**
 * Saves decks in this browser, on this computer. Nothing is sent to a server.
 * When logins and deal access exist, a server store with the same four actions replaces this one.
 */

export interface DeckSummary {
  id: string;
  title: string;
  size: SlideSize;
  slideCount: number;
  openNotes: number;
  updatedAt: string;
  cover: Slide | null;
}

/** The deck was changed or deleted somewhere else since it was opened. Saving now would destroy that work. */
export class StaleDeckError extends Error {}

interface StoredDeck {
  id: string;
  revision: number;
  deck: Deck;
}

const DECKS = "decks";
const SUMMARIES = "summaries";

function finished<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Saving was stopped."));
    transaction.onerror = () => reject(transaction.error);
  });
}

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    // Raise this number when the shape of Deck changes, and convert saved decks in onupgradeneeded.
    const request = indexedDB.open("shelfware", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(DECKS, { keyPath: "id" });
      request.result.createObjectStore(SUMMARIES, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      connection = null;
      reject(request.error);
    };
  });
  return connection;
}

function summaryOf(deck: Deck): DeckSummary {
  return {
    id: deck.id,
    title: deck.title,
    size: deck.size,
    slideCount: deck.slides.length,
    openNotes: deck.notes.filter((note) => !note.done).length,
    updatedAt: deck.updatedAt,
    cover: deck.slides[0] ?? null,
  };
}

export async function listDecks(): Promise<DeckSummary[]> {
  const db = await connect();
  const all: DeckSummary[] = await finished(db.transaction(SUMMARIES).objectStore(SUMMARIES).getAll());
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function openDeck(id: string): Promise<{ deck: Deck; revision: number } | null> {
  const db = await connect();
  const stored: StoredDeck | undefined = await finished(db.transaction(DECKS).objectStore(DECKS).get(id));
  return stored ? { deck: stored.deck, revision: stored.revision } : null;
}

/** `revision` is the one the deck was opened or last saved with; 0 for a new deck. Returns the new one. */
export async function saveDeck(deck: Deck, revision: number): Promise<number> {
  const db = await connect();
  const transaction = db.transaction([DECKS, SUMMARIES], "readwrite");
  const done = committed(transaction);
  const decks = transaction.objectStore(DECKS);
  const current: StoredDeck | undefined = await finished(decks.get(deck.id));
  if ((current?.revision ?? 0) !== revision) {
    transaction.abort();
    await done.catch(() => undefined);
    throw new StaleDeckError("This deck was changed or deleted in another tab.");
  }
  decks.put({ id: deck.id, revision: revision + 1, deck } satisfies StoredDeck);
  transaction.objectStore(SUMMARIES).put(summaryOf(deck));
  await done;
  // Ask the browser not to clear saved decks when the disk gets full.
  if (revision === 0) void navigator.storage?.persist?.();
  return revision + 1;
}

export async function removeDeck(id: string): Promise<void> {
  const db = await connect();
  const transaction = db.transaction([DECKS, SUMMARIES], "readwrite");
  transaction.objectStore(DECKS).delete(id);
  transaction.objectStore(SUMMARIES).delete(id);
  await committed(transaction);
}
