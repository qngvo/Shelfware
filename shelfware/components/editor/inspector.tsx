"use client";

import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround,
  AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, Bold, BringToFront, Check,
  ChartColumn, Eye, EyeOff, Image as ImageIcon, Italic, Minus, SendToBack, Table, Trash2, Type, Underline, type LucideIcon,
} from "lucide-react";
import type { RefObject } from "react";
import { restyle, retype, textOf } from "@/lib/deck/edit";
import type { AlignEdge } from "@/lib/deck/geometry";
import type { Bounds, BoxElement, Deck, Paragraph, Slide, SlideElement, TextStyle, UnreadChartElement } from "@/lib/deck/types";
import { FONT_CHOICES } from "@/lib/import-html/css";
import { KIND_NAMES } from "./canvas";
import { ChartPanel, UnreadChartPanel } from "./chart-panel";
import { ColorField, Field, IconButton, NumberField, Section, inputClass } from "./controls";

export interface InspectorActions {
  select: (ids: string[]) => void;
  /** Edits with the same key in a row undo as one step. */
  change: (ids: string[], edit: (element: SlideElement) => SlideElement, key?: string) => void;
  place: (id: string, bounds: Bounds) => void;
  align: (edge: AlignEdge) => void;
  distribute: (direction: "horizontal" | "vertical") => void;
  restack: (to: "front" | "back") => void;
  remove: () => void;
  finishNote: (noteId: string, done: boolean) => void;
  resolveChart: (elementId: string, answer: (element: UnreadChartElement) => SlideElement) => void;
}

const ICONS: Record<SlideElement["kind"], LucideIcon> = {
  box: Type, line: Minus, table: Table, image: ImageIcon, chart: ChartColumn, unreadChart: ChartColumn,
};

export function Inspector({
  deck, slide, selected, actions, textRef,
}: {
  deck: Deck;
  slide: Slide;
  selected: string[];
  actions: InspectorActions;
  textRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const chosen = slide.elements.filter((el) => selected.includes(el.id));
  return chosen.length === 0 ? (
    <SlidePanel deck={deck} slide={slide} actions={actions} />
  ) : (
    <SelectionPanel slide={slide} chosen={chosen} actions={actions} textRef={textRef} />
  );
}

// --- Nothing selected: what to check, and what is on the slide ---

function SlidePanel({ deck, slide, actions }: { deck: Deck; slide: Slide; actions: InspectorActions }) {
  const notes = deck.notes.filter((note) => note.slideId === slide.id || note.slideId === null);
  const open = notes.filter((note) => !note.done).length;
  return (
    <>
      <Section title={open > 0 ? `To check (${open})` : "To check"}>
        {notes.length === 0 ? (
          <p className="text-sm text-muted">Nothing to check. The import found every number on the original.</p>
        ) : (
          <ul className="space-y-2">
            {notes.map((note) => (
              <li key={note.id} className={`border-l-2 pl-2.5 ${note.done ? "border-rule" : "border-redline"}`}>
                <p className={`text-sm leading-snug ${note.done ? "text-muted line-through" : ""}`}>{note.message}</p>
                <div className="mt-1 flex gap-3 text-xs">
                  {note.elementId && slide.elements.some((el) => el.id === note.elementId) && (
                    <button type="button" className="font-semibold text-ledger hover:underline" onClick={() => actions.select([note.elementId ?? ""])}>
                      Show it
                    </button>
                  )}
                  <button type="button" className="text-muted hover:text-ink hover:underline" onClick={() => actions.finishNote(note.id, !note.done)}>
                    {note.done ? "Reopen" : "Mark as checked"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="On this slide" aside={<span className="text-xs text-muted tabular-nums">{slide.elements.length}</span>}>
        <ul className="-mx-1.5">
          {slide.elements.toReversed().map((el) => {
            const Icon = ICONS[el.kind];
            return (
              <li key={el.id} className="group flex items-center rounded-sm hover:bg-bench">
                <button
                  type="button"
                  onClick={() => actions.select([el.id])}
                  className={`flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-left text-sm ${el.hidden ? "text-muted line-through" : ""}`}
                >
                  <Icon className="size-3.5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">{el.name}</span>
                </button>
                <IconButton
                  label={el.hidden ? `Show ${el.name}` : `Hide ${el.name}`}
                  icon={el.hidden ? EyeOff : Eye}
                  onClick={() => actions.change([el.id], (item) => ({ ...item, hidden: !item.hidden }))}
                />
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}

// --- Something selected ---

function SelectionPanel({
  slide, chosen, actions, textRef,
}: {
  slide: Slide;
  chosen: SlideElement[];
  actions: InspectorActions;
  textRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const only = chosen.length === 1 ? chosen[0] : null;
  const boxes = chosen.filter((el) => el.kind === "box");
  const withText = boxes.filter((box) => box.paragraphs.length > 0);
  const inside = only?.kind === "box" ? slide.elements.filter((el) => el.id !== only.id && contains(only, el)) : [];

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{only ? only.name : `${chosen.length} objects`}</p>
          {only && <p className="text-xs text-muted">{KIND_NAMES[only.kind]}</p>}
        </div>
        <div className="flex shrink-0">
          <IconButton label="Bring to front" icon={BringToFront} onClick={() => actions.restack("front")} />
          <IconButton label="Send to back" icon={SendToBack} onClick={() => actions.restack("back")} />
          <IconButton label="Delete" icon={Trash2} onClick={actions.remove} />
        </div>
      </div>

      {only?.kind === "unreadChart" && <UnreadChartPanel element={only} actions={actions} />}
      {only?.kind === "chart" && <ChartPanel element={only} actions={actions} />}
      {(withText.length > 0 || only?.kind === "box") && <TextPanel boxes={boxes} only={only} actions={actions} textRef={textRef} />}
      {boxes.length > 0 && <ShapePanel boxes={boxes} actions={actions} />}
      {only?.kind === "line" && (
        <Section title="Line">
          <div className="grid grid-cols-2 gap-2">
            <ColorField label="Color" value={only.stroke.color} onChange={(color) => actions.change([only.id], (el) => (el.kind === "line" ? { ...el, stroke: { ...el.stroke, color } } : el), "line-color")} />
            <NumberField label="Thickness, pt" value={only.stroke.widthPt} min={0.25} max={24} step={0.25} onChange={(widthPt) => actions.change([only.id], (el) => (el.kind === "line" ? { ...el, stroke: { ...el.stroke, widthPt } } : el))} />
          </div>
        </Section>
      )}

      <Section title={only ? "Place on the slide" : "Line up"}>
        <div className="flex justify-between">
          <IconButton label={only ? "Slide left" : "Align left"} icon={AlignStartVertical} onClick={() => actions.align("left")} />
          <IconButton label={only ? "Slide center" : "Align centers"} icon={AlignCenterVertical} onClick={() => actions.align("center")} />
          <IconButton label={only ? "Slide right" : "Align right"} icon={AlignEndVertical} onClick={() => actions.align("right")} />
          <IconButton label={only ? "Slide top" : "Align top"} icon={AlignStartHorizontal} onClick={() => actions.align("top")} />
          <IconButton label={only ? "Slide middle" : "Align middles"} icon={AlignCenterHorizontal} onClick={() => actions.align("middle")} />
          <IconButton label={only ? "Slide bottom" : "Align bottom"} icon={AlignEndHorizontal} onClick={() => actions.align("bottom")} />
          <IconButton label="Equal gaps across" icon={AlignHorizontalSpaceAround} disabled={chosen.length < 3} onClick={() => actions.distribute("horizontal")} />
          <IconButton label="Equal gaps down" icon={AlignVerticalSpaceAround} disabled={chosen.length < 3} onClick={() => actions.distribute("vertical")} />
        </div>
        {only && (
          <div className="mt-3 grid grid-cols-4 gap-2">
            {(["x", "y", "w", "h"] as const).map((key) => (
              <NumberField
                key={key}
                label={{ x: "Left, in", y: "Top, in", w: "Width, in", h: "Height, in" }[key]}
                value={only[key]}
                step={0.05}
                min={key === "w" || key === "h" ? 0 : undefined}
                onChange={(value) => actions.place(only.id, { x: only.x, y: only.y, w: only.w, h: only.h, [key]: value })}
              />
            ))}
          </div>
        )}
        {inside.length > 0 && only && (
          <button type="button" className="mt-3 text-sm font-semibold text-ledger hover:underline" onClick={() => actions.select([only.id, ...inside.map((el) => el.id)])}>
            Select this and the {inside.length} {inside.length === 1 ? "object" : "objects"} inside it
          </button>
        )}
      </Section>
    </>
  );
}

function contains(outer: Bounds, inner: Bounds): boolean {
  const slack = 0.02;
  return (
    inner.x >= outer.x - slack && inner.y >= outer.y - slack &&
    inner.x + inner.w <= outer.x + outer.w + slack && inner.y + inner.h <= outer.y + outer.h + slack
  );
}

// --- Text ---

function shared<T>(values: T[]): T | null {
  return values.length > 0 && values.every((value) => value === values[0]) ? values[0] : null;
}

function TextPanel({
  boxes, only, actions, textRef,
}: {
  boxes: BoxElement[];
  only: SlideElement | null;
  actions: InspectorActions;
  textRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const ids = boxes.map((box) => box.id);
  const runs = boxes.flatMap((box) => box.paragraphs.flatMap((p) => p.runs));
  const same = <K extends keyof TextStyle>(key: K) => shared(runs.map((run) => run[key]));
  const style = (change: Partial<TextStyle>, key?: string) => actions.change(ids, (el) => restyle(el, change), key);
  const paragraphs = (change: Partial<Paragraph>) =>
    actions.change(ids, (el) => (el.kind === "box" ? { ...el, paragraphs: el.paragraphs.map((p) => ({ ...p, ...change })) } : el));
  const align = shared(boxes.flatMap((box) => box.paragraphs.map((p) => p.align)));
  const font = same("font");
  const fonts = font && !FONT_CHOICES.includes(font) ? [font, ...FONT_CHOICES] : FONT_CHOICES;

  return (
    <Section title="Text">
      {only?.kind === "box" && (
        <textarea
          ref={textRef}
          aria-label="Text"
          rows={Math.min(8, Math.max(2, only.paragraphs.length + 1))}
          value={textOf(only.paragraphs)}
          placeholder="No text"
          onChange={(event) => {
            const text = event.target.value;
            actions.change([only.id], (el) => {
              if (el.kind !== "box") return el;
              const next = retype(el.paragraphs, text);
              return { ...el, paragraphs: next, name: textOf(next).split("\n")[0].slice(0, 40) || el.name };
            }, `text-${only.id}`);
          }}
          className="mb-2.5 w-full resize-y rounded-sm border border-rule bg-paper px-2 py-1.5 text-sm leading-snug focus:border-ledger focus:outline-none"
        />
      )}
      {runs.length > 0 && (
        <>
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <Field label="Font">
              {(id) => (
                <select id={id} value={font ?? ""} onChange={(event) => style({ font: event.target.value })} className={inputClass}>
                  {font === null && <option value="">Mixed</option>}
                  {fonts.map((name) => <option key={name}>{name}</option>)}
                </select>
              )}
            </Field>
            <NumberField label="Size, pt" value={same("sizePt")} min={1} max={400} step={0.5} onChange={(sizePt) => style({ sizePt })} />
          </div>
          <div className="mt-2.5 grid grid-cols-[1fr_auto] items-end gap-2">
            <ColorField label="Color" value={same("color")} onChange={(color) => style({ color }, "text-color")} />
            <div className="flex">
              <IconButton label="Bold" icon={Bold} pressed={same("bold") === true} onClick={() => style({ bold: same("bold") !== true })} />
              <IconButton label="Italic" icon={Italic} pressed={same("italic") === true} onClick={() => style({ italic: same("italic") !== true })} />
              <IconButton label="Underline" icon={Underline} pressed={same("underline") === true} onClick={() => style({ underline: same("underline") !== true })} />
              <span className="mx-1 w-px bg-rule" />
              <IconButton label="Text left" icon={AlignLeft} pressed={align === "left"} onClick={() => paragraphs({ align: "left" })} />
              <IconButton label="Text center" icon={AlignCenter} pressed={align === "center"} onClick={() => paragraphs({ align: "center" })} />
              <IconButton label="Text right" icon={AlignRight} pressed={align === "right"} onClick={() => paragraphs({ align: "right" })} />
            </div>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-ledger"
              checked={boxes.every((box) => box.wrap)}
              onChange={(event) => {
                const wrap = event.target.checked;
                actions.change(ids, (el) => (el.kind === "box" ? { ...el, wrap } : el));
              }}
            />
            Break long lines to fit the box
          </label>
        </>
      )}
    </Section>
  );
}

// --- Shape ---

function ShapePanel({ boxes, actions }: { boxes: BoxElement[]; actions: InspectorActions }) {
  const ids = boxes.map((box) => box.id);
  const edit = (change: (box: BoxElement) => BoxElement, key?: string) =>
    actions.change(ids, (el) => (el.kind === "box" ? change(el) : el), key);
  const fill = shared(boxes.map((box) => box.fill?.color ?? null));
  const border = shared(boxes.map((box) => box.border?.color ?? null));
  const hasFill = boxes.some((box) => box.fill || box.fillPicture);
  const hasBorder = boxes.some((box) => box.border);
  const clear = "text-xs text-muted hover:text-ink hover:underline";
  return (
    <Section title="Fill and border">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <ColorField label="Fill" value={fill} onChange={(color) => edit((box) => ({ ...box, fillPicture: null, fill: { color, alpha: box.fill?.alpha ?? 1 } }), "fill")} />
          {hasFill && <button type="button" className={`${clear} mt-1`} onClick={() => edit((box) => ({ ...box, fill: null, fillPicture: null }))}>No fill</button>}
        </div>
        <div>
          <ColorField label="Border" value={border} onChange={(color) => edit((box) => ({ ...box, border: { widthPt: 1, dash: "solid", alpha: 1, ...box.border, color } }), "border")} />
          {hasBorder && <button type="button" className={`${clear} mt-1`} onClick={() => edit((box) => ({ ...box, border: null }))}>No border</button>}
        </div>
      </div>
      {boxes.some((box) => box.fillPicture) && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted">
          <Check className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          The color blend is kept as a picture. Pick a fill to replace it.
        </p>
      )}
    </Section>
  );
}
