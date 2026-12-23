import { createRoot } from "react-dom/client";
import ConverterApp from "../../components/converter/ConverterApp.tsx";
import { DEFAULT_OPTIONS, getActiveRepository } from "../../lib/converter/storageRepository.ts";
import type { SlideData } from "../../lib/converter/types.ts";

let closeApp = () => {};

/** Starts the full app with these slides, as if the user had worked on them before. */
export async function openApp(slides: SlideData[]): Promise<void> {
  closeApp();
  const repository = getActiveRepository();
  for (const deck of await repository.listDecks()) await repository.deleteDeck(deck.id);
  await repository.saveDraft({
    html: "<section>Test</section>",
    deckTitle: "Test deck",
    options: DEFAULT_OPTIONS,
    activeDeckId: null,
    work: { slides, warnings: [], detectedSlideSize: null },
  });
  // As wide as the slide itself, so 96 pixels are one inch
  document.body.innerHTML = '<div style="width: 1280px"></div>';
  const root = createRoot(document.body.firstElementChild!);
  closeApp = () => root.unmount();
  root.render(<ConverterApp />);
}

/** The slides as they are now. The app writes its draft at once when the page is left. */
export async function slidesNow(): Promise<SlideData[]> {
  window.dispatchEvent(new Event("pagehide"));
  return (await getActiveRepository().loadDraft())?.work?.slides ?? [];
}
