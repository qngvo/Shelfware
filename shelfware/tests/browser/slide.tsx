import { createRoot } from "react-dom/client";
import { ElementInspector } from "../../components/converter/ElementInspector.tsx";
import { SlideRenderer } from "../../components/converter/SlideRenderer.tsx";
import { deckColors } from "../../lib/converter/deckColors.ts";
import { createHistory, pushHistory, undoHistory } from "../../lib/converter/editorUtils.ts";
import type { SlideData, SlideElement } from "../../lib/converter/types.ts";

let closeSlide = () => {};

/**
 * Shows one slide on the test page, ready to edit, with the same undo steps as the app.
 * With `inspect`, the panel of that element is open below the slide.
 */
export function openSlide(slide: SlideData, inspect?: string) {
  closeSlide(); // or the slide before it still listens to the keyboard
  document.body.innerHTML = '<div style="width: 1280px"></div><div style="width: 320px"></div>';
  const root = createRoot(document.body.firstElementChild!);
  const panel = createRoot(document.body.lastElementChild!);
  closeSlide = () => {
    root.unmount();
    panel.unmount();
  };
  let history = createHistory(slide);
  let selected: string[] = inspect ? [inspect] : [];
  const undo = () => {
    history = undoHistory(history);
    draw();
  };

  const draw = () => {
    root.render(
      <SlideRenderer
        slide={history.present}
        aspectRatio="16:9"
        interactive
        selectedElementIds={selected}
        onSelectElement={(id) => {
          selected = id ? [id] : [];
          draw();
        }}
        onSelectElements={(ids) => {
          selected = ids;
          draw();
        }}
        onCommitBounds={(updates, step) => {
          const elements = history.present.elements.map((el) => ({ ...el, ...updates.get(el.id) }));
          history = pushHistory(history, { ...history.present, elements }, step);
          draw();
        }}
        onEdit={(id, step, updater) => {
          const update = (el: SlideElement) => (el.id === id ? updater(el) : el);
          const elements = history.present.elements.map(update);
          history = pushHistory(history, { ...history.present, elements }, step);
          draw();
        }}
        onUndo={undo}
        deckColors={deckColors([history.present])}
      />,
    );
    if (!inspect) return;
    panel.render(
      <ElementInspector
        slide={history.present}
        selectedElementIds={[inspect]}
        onUpdateElement={(id, updater) => {
          const elements = history.present.elements.map((el) => (el.id === id ? updater(el) : el));
          history = pushHistory(history, { ...history.present, elements });
          draw();
        }}
        onSelectElement={() => {}}
        onSelectElements={() => {}}
        onDeleteElement={() => {}}
        onDeleteSelected={() => {}}
        onAlignSelected={() => {}}
        onDistributeSelected={() => {}}
        onAutoAlignAndDistribute={() => {}}
        onChangeOrder={() => {}}
      />,
    );
  };
  draw();

  return {
    elements: () => history.present.elements,
    undo,
  };
}
