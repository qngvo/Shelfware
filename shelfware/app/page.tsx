import { DeckLibrary } from "@/components/library/deck-library";

export default function Home() {
  return (
    <>
      <header className="mx-auto w-full max-w-6xl px-6 py-6">
        <p className="text-lg font-semibold text-ledger">Shelfware</p>
      </header>
      <main>
        <DeckLibrary />
      </main>
    </>
  );
}
