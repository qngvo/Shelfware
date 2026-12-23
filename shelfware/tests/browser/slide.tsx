import { createRoot } from "react-dom/client";
import { ElementInspector } from "../../components/converter/ElementInspector.tsx";
import { SlideRenderer } from "../../components/converter/SlideRenderer.tsx";
import { createHistory, pushHistory, undoHistory } from "../../lib/converter/editorUtils.ts";
import type { SlideData, SlideElement } from "../../lib/converter/types.ts";

/**
 * Shows one slide on the test page, ready to edit, with the same undo steps as the app.
 * With `inspect`, the panel of that element is open below the slide.
 */
export function openSlide(slide: SlideData, inspect?: string) {
  document.body.innerHTML = '<div style="width: 1280px"></div><div style="width: 320px"></div>';
  const root = createRoot(document.body.firstElementChild!);
  const panel = createRoot(document.body.lastElementChild!);
  let history = createHistory(slide);
  let selected: string[] = inspect ? [inspect] : [];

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
        onCommitBounds={(id, bounds) => {
          const elements = history.present.elements.map((el) => (el.id === id ? { ...el, ...bounds } : el));
          history = pushHistory(history, { ...history.present, elements });
          draw();
        }}
        onType={(id, sessionId, updater) => {
          const update = (el: SlideElement) => (el.id === id ? updater(el) : el);
          const elements = history.present.elements.map(update);
          history = pushHistory(history, { ...history.present, elements }, sessionId);
          draw();
        }}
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
      />,
    );
  };
  draw();

  return {
    elements: () => history.present.elements,
    undo: () => {
      history = undoHistory(history);
      draw();
    },
  };
}
