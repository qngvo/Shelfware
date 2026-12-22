import { Suspense } from "react";
import { DeckEditor } from "@/components/editor/editor";

export default function DeckPage({ params }: PageProps<"/decks/[deckId]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted">Opening the deck…</p>}>
      {params.then(({ deckId }) => (
        <DeckEditor deckId={deckId} />
      ))}
    </Suspense>
  );
}
