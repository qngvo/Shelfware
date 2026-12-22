"use client";

import { useEffect, useRef, useState } from "react";
import { blankCharts, fontsIn, replaceFont } from "@/lib/deck/edit";
import { parseSlideNumbers } from "@/lib/deck/slide-numbers";
import type { Deck, Footer } from "@/lib/deck/types";
import { FONT_CHOICES } from "@/lib/import-html/css";
import { ColorField, Field, inputClass } from "./controls";

type Scope = "all" | "current" | "some";

export function ExportDialog({
  deck, slideId, onClose, onEdit, onShow,
}: {
  deck: Deck;
  slideId: string;
  onClose: () => void;
  onEdit: (change: (deck: Deck) => Deck, key?: string) => void;
  onShow: (slideId: string, elementId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [scope, setScope] = useState<Scope>("all");
  const [numbers, setNumbers] = useState("");
  const [speakerNotes, setSpeakerNotes] = useState(true);
  const [state, setState] = useState<{ step: "idle" | "working" } | { step: "failed"; message: string } | { step: "done"; fileName: string }>({ step: "idle" });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const included = deck.slides.filter((slide) => slide.included).length;
  const picked = scope === "some" ? parseSlideNumbers(numbers, deck.slides.length) : null;
  const chosen: Deck = {
    ...deck,
    slides:
      scope === "all"
        ? deck.slides
        : deck.slides
            .filter((slide, i) => (scope === "current" ? slide.id === slideId : picked?.ok && picked.indexes.includes(i)))
            .map((slide) => ({ ...slide, included: true })),
  };
  const blanks = blankCharts(chosen);
  const openNotes = deck.notes.filter((note) => !note.done).length;
  const canExport = chosen.slides.some((slide) => slide.included) && state.step !== "working";
  const footer = (change: Partial<Footer>, key?: string) => onEdit((d) => ({ ...d, footer: { ...d.footer, ...change } }), key);

  const download = async () => {
    setState({ step: "working" });
    try {
      const { buildPptx, fileNameFor } = await import("@/lib/export-pptx/build-pptx");
      const bytes = await buildPptx(chosen, { speakerNotes });
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = fileNameFor(deck.title);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState({ step: "done", fileName: link.download });
    } catch (error) {
      setState({ step: "failed", message: error instanceof Error ? error.message : "The file could not be made." });
    }
  };

  const loadLogo = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" && footer({ logo: reader.result });
    reader.readAsDataURL(file);
  };

  const heading = "mb-2 text-sm font-semibold";
  const check = "flex items-center gap-2 text-sm";
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="export-title"
      className="m-auto w-[min(38rem,calc(100vw-2rem))] rounded-md bg-paper p-0 text-ink backdrop:bg-ink/45"
    >
      <div className="max-h-[calc(100dvh-10rem)] space-y-5 overflow-y-auto px-6 pt-5 pb-6">
        <h1 id="export-title" className="text-xl font-semibold">Export to PowerPoint</h1>

        {(blanks.length > 0 || openNotes > 0) && (
          <div className="border-l-2 border-redline pl-3 text-sm">
            {blanks.length > 0 && (
              <>
                <p className="font-semibold text-redline">
                  {blanks.length === 1 ? "1 chart will be blank" : `${blanks.length} charts will be blank`}, because its numbers could not be read.
                </p>
                <ul className="mt-1">
                  {blanks.map(({ slide, element }) => (
                    <li key={element.id}>
                      <button type="button" className="text-left underline decoration-rule underline-offset-2 hover:decoration-ink" onClick={() => onShow(slide.id, element.id)}>
                        Slide {deck.slides.findIndex((s) => s.id === slide.id) + 1}: {element.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {openNotes > 0 && <p className={blanks.length > 0 ? "mt-1.5" : ""}>{openNotes === 1 ? "1 note is" : `${openNotes} notes are`} still open under “To check”.</p>}
          </div>
        )}

        <fieldset>
          <legend className={heading}>Slides</legend>
          <div className="space-y-1.5">
            <label className={check}><input type="radio" name="scope" className="size-4 accent-ledger" checked={scope === "all"} onChange={() => setScope("all")} />All {included} included slides</label>
            <label className={check}><input type="radio" name="scope" className="size-4 accent-ledger" checked={scope === "current"} onChange={() => setScope("current")} />This slide</label>
            <div className="flex items-center gap-2">
              <label className={check}><input type="radio" name="scope" className="size-4 accent-ledger" checked={scope === "some"} onChange={() => setScope("some")} />Slides</label>
              <input aria-label="Slide numbers" placeholder="1-3, 5" value={numbers} onFocus={() => setScope("some")} onChange={(event) => setNumbers(event.target.value)} className={`${inputClass} w-36!`} />
            </div>
            {picked && !picked.ok && numbers !== "" && <p className="text-sm text-redline">{picked.message}</p>}
          </div>
        </fieldset>

        <section>
          <h2 className={heading}>Fonts</h2>
          <div className="space-y-1.5">
            {fontsIn(deck).map((font) => (
              <label key={font} className="grid grid-cols-[1fr_1fr] items-center gap-3 text-sm">
                <span style={{ fontFamily: `"${font}"` }}>{font}</span>
                <select
                  aria-label={`Replace ${font} with`}
                  value={font}
                  onChange={(event) => {
                    const to = event.target.value;
                    onEdit((d) => replaceFont(d, font, to));
                  }}
                  className={inputClass}
                >
                  {(FONT_CHOICES.includes(font) ? FONT_CHOICES : [font, ...FONT_CHOICES]).map((name) => (
                    <option key={name} value={name}>{name === font ? "Keep" : name}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>

        <section>
          <h2 className={heading}>Footer</h2>
          <label className={check}>
            <input type="checkbox" className="size-4 accent-ledger" checked={deck.footer.enabled} onChange={(event) => footer({ enabled: event.target.checked })} />
            Add a footer to every slide
          </label>
          {deck.footer.enabled && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="Left text">{(id) => <input id={id} value={deck.footer.leftText} maxLength={120} onChange={(event) => footer({ leftText: event.target.value }, "footer-left")} className={inputClass} />}</Field>
              <Field label="Center text">{(id) => <input id={id} value={deck.footer.centerText} maxLength={80} onChange={(event) => footer({ centerText: event.target.value }, "footer-center")} className={inputClass} />}</Field>
              <ColorField label="Color" value={deck.footer.color} onChange={(color) => footer({ color }, "footer-color")} />
              <Field label="Logo">
                {(id) =>
                  deck.footer.logo ? (
                    <button type="button" id={id} className="h-8 text-sm text-ledger hover:underline" onClick={() => footer({ logo: null })}>Remove logo</button>
                  ) : (
                    <input id={id} type="file" accept="image/png,image/jpeg" onChange={(event) => loadLogo(event.target.files?.[0])} className="w-full text-sm file:mr-2 file:h-8 file:rounded-sm file:border file:border-solid file:border-rule file:bg-paper file:px-2 file:text-sm" />
                  )
                }
              </Field>
              <label className={check}><input type="checkbox" className="size-4 accent-ledger" checked={deck.footer.pageNumbers} onChange={(event) => footer({ pageNumbers: event.target.checked })} />Page numbers</label>
              <label className={check}><input type="checkbox" className="size-4 accent-ledger" checked={deck.footer.rule} onChange={(event) => footer({ rule: event.target.checked })} />Line above</label>
              <label className={check}><input type="checkbox" className="size-4 accent-ledger" checked={deck.footer.skipFirstSlide} onChange={(event) => footer({ skipFirstSlide: event.target.checked })} />Not on the first slide</label>
            </div>
          )}
        </section>

        <label className={check}>
          <input type="checkbox" className="size-4 accent-ledger" checked={speakerNotes} onChange={(event) => setSpeakerNotes(event.target.checked)} />
          Include speaker notes
        </label>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-rule px-6 py-3.5">
        <p role="status" className={`text-sm ${state.step === "failed" ? "text-redline" : "text-muted"}`}>
          {state.step === "done" ? `Downloaded ${state.fileName}` : state.step === "failed" ? state.message : ""}
        </p>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className="h-9 rounded-sm px-3 text-sm hover:bg-bench">Close</button>
          <button type="button" disabled={!canExport} onClick={download} className="h-9 rounded-sm bg-ledger px-4 text-sm font-semibold text-white hover:bg-ledger-deep disabled:opacity-40">
            {state.step === "working" ? "Making the file…" : "Download .pptx"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
