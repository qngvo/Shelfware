"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { SlideView } from "@/components/slide/slide-view";
import { setBounds } from "@/lib/deck/edit";
import { moveBy, resizeBy, snap, unionOf, type BoundsById, type Handle, type SnapGuide } from "@/lib/deck/geometry";
import { SLIDE_SIZES, type Deck, type Slide, type SlideElement } from "@/lib/deck/types";

const HANDLES: { id: Handle; x: number; y: number; cursor: string }[] = [
  { id: "nw", x: 0, y: 0, cursor: "nwse-resize" },
  { id: "n", x: 50, y: 0, cursor: "ns-resize" },
  { id: "ne", x: 100, y: 0, cursor: "nesw-resize" },
  { id: "e", x: 100, y: 50, cursor: "ew-resize" },
  { id: "se", x: 100, y: 100, cursor: "nwse-resize" },
  { id: "s", x: 50, y: 100, cursor: "ns-resize" },
  { id: "sw", x: 0, y: 100, cursor: "nesw-resize" },
  { id: "w", x: 0, y: 50, cursor: "ew-resize" },
];

/** Lines are hard to hit, so their target is a little larger than what is drawn. */
const LINE_REACH_IN = 0.07;
const DRAG_START_PX = 3;

interface Draft {
  bounds: BoundsById;
  guides: SnapGuide[];
}

interface CanvasProps {
  deck: Deck;
  slide: Slide;
  pageNumber: number;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onMove: (bounds: BoundsById) => void;
  onEditText: () => void;
}

export function Canvas({ deck, slide, pageNumber, selected, onSelect, onMove, onEditText }: CanvasProps) {
  const surface = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const { widthIn, heightIn } = SLIDE_SIZES[deck.size];
  const area = { w: widthIn, h: heightIn };

  const shown = draft ? setBounds({ ...deck, slides: [slide] }, slide.id, draft.bounds).slides[0] : slide;
  const visible = shown.elements.filter((el) => !el.hidden);
  const chosen = visible.filter((el) => selected.includes(el.id));

  /** Follows the pointer until it is released, then saves the result as one step. */
  const track = (start: ReactPointerEvent, change: (dx: number, dy: number, event: PointerEvent) => Draft) => {
    const width = surface.current?.getBoundingClientRect().width ?? 1;
    const inPerPx = widthIn / width;
    let last: Draft | null = null;
    const move = (event: PointerEvent) => {
      const dx = event.clientX - start.clientX;
      const dy = event.clientY - start.clientY;
      if (!last && Math.hypot(dx, dy) < DRAG_START_PX) return;
      last = change(dx * inPerPx, dy * inPerPx, event);
      setDraft(last);
    };
    const end = (event: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setDraft(null);
      if (last && event.type === "pointerup") onMove(last.bounds);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const press = (event: ReactPointerEvent, element: SlideElement) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const adding = event.shiftKey || event.ctrlKey || event.metaKey;
    if (adding) {
      onSelect(selected.includes(element.id) ? selected.filter((id) => id !== element.id) : [...selected, element.id]);
      return;
    }
    const moving = selected.includes(element.id) ? selected : [element.id];
    if (moving !== selected) onSelect(moving);
    const items = slide.elements.filter((el) => moving.includes(el.id));
    const others = slide.elements.filter((el) => !moving.includes(el.id) && !el.hidden);
    track(event, (dx, dy, pointer) => {
      const block = unionOf(items);
      const pull = pointer.altKey
        ? { dx: 0, dy: 0, guides: [] }
        : snap({ ...block, x: block.x + dx, y: block.y + dy }, others, area);
      return { bounds: moveBy(items, dx + pull.dx, dy + pull.dy, area), guides: pull.guides };
    });
  };

  const stretch = (event: ReactPointerEvent, element: SlideElement, handle: Handle) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    track(event, (dx, dy, pointer) => ({
      bounds: new Map([
        [
          element.id,
          resizeBy(element, handle, dx, dy, area, {
            keepRatio: element.kind === "image" || pointer.shiftKey,
            minSize: element.kind === "line" ? 0 : undefined,
          }),
        ],
      ]),
      guides: [],
    }));
  };

  const pressKey = (event: KeyboardEvent, element: SlideElement) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect([element.id]);
    if (event.key === "Enter") onEditText();
  };

  const share = (inches: number, of: number) => `${(inches / of) * 100}%`;
  const only = chosen.length === 1 ? chosen[0] : null;

  return (
    <div ref={surface} className="relative select-none bg-paper shadow-[0_1px_0_var(--rule),0_12px_32px_-18px_rgb(27_42_39/0.45)]" onPointerDown={() => onSelect([])}>
      <SlideView slide={shown} size={deck.size} footer={deck.footer} pageNumber={pageNumber} />

      <div className="absolute inset-0 overflow-hidden">
        {visible.map((el) => {
          const reach = el.kind === "line" ? LINE_REACH_IN : 0;
          const isChosen = selected.includes(el.id);
          return (
            <div
              key={el.id}
              role="button"
              tabIndex={0}
              aria-pressed={isChosen}
              aria-label={`${el.name}, ${KIND_NAMES[el.kind]}`}
              data-element={el.id}
              onPointerDown={(event) => press(event, el)}
              onDoubleClick={onEditText}
              onKeyDown={(event) => pressKey(event, el)}
              className={`absolute outline-offset-0 ${isChosen ? "cursor-move outline-2 outline-ledger" : "cursor-pointer hover:outline-1 hover:outline-ledger/60 focus-visible:outline-2 focus-visible:outline-ledger"}`}
              style={{
                left: share(el.x - reach, widthIn), top: share(el.y - reach, heightIn),
                width: share(el.w + reach * 2, widthIn), height: share(el.h + reach * 2, heightIn),
              }}
            />
          );
        })}
        {draft?.guides.map((guide, i) => (
          <div
            key={i}
            className="pointer-events-none absolute bg-redline"
            style={
              guide.axis === "x"
                ? { left: share(guide.at, widthIn), top: 0, bottom: 0, width: 1 }
                : { top: share(guide.at, heightIn), left: 0, right: 0, height: 1 }
            }
          />
        ))}
      </div>

      {only && (
        <div
          className="pointer-events-none absolute"
          style={{ left: share(only.x, widthIn), top: share(only.y, heightIn), width: share(only.w, widthIn), height: share(only.h, heightIn) }}
        >
          {HANDLES.filter((handle) => isUseful(handle.id, only)).map((handle) => (
            <div
              key={handle.id}
              data-handle={handle.id}
              onPointerDown={(event) => stretch(event, only, handle.id)}
              className="pointer-events-auto absolute size-2.5 -translate-x-1/2 -translate-y-1/2 border border-ledger bg-paper"
              style={{ left: `${handle.x}%`, top: `${handle.y}%`, cursor: handle.cursor }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function isUseful(handle: Handle, element: SlideElement): boolean {
  if (element.kind !== "line") return true;
  if (element.h === 0) return handle === "e" || handle === "w";
  if (element.w === 0) return handle === "n" || handle === "s";
  return handle.length === 2;
}

export const KIND_NAMES: Record<SlideElement["kind"], string> = {
  box: "text or shape",
  line: "line",
  table: "table",
  image: "picture",
  chart: "chart",
  unreadChart: "chart not read",
};
