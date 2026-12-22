"use client";

import { ChevronDown, ChevronUp, Copy, Eye, EyeOff } from "lucide-react";
import { SlideView } from "@/components/slide/slide-view";
import type { Deck } from "@/lib/deck/types";
import { IconButton } from "./controls";

interface SlideStripProps {
  deck: Deck;
  activeId: string;
  onOpen: (slideId: string) => void;
  onMove: (slideId: string, step: -1 | 1) => void;
  onCopy: (slideId: string) => void;
  onToggle: (slideId: string) => void;
}

export function SlideStrip({ deck, activeId, onOpen, onMove, onCopy, onToggle }: SlideStripProps) {
  return (
    <ol aria-label="Slides" className="flex flex-col gap-3 p-3">
      {deck.slides.map((slide, i) => {
        const active = slide.id === activeId;
        const open = deck.notes.filter((note) => note.slideId === slide.id && !note.done).length;
        return (
          <li key={slide.id} className="grid grid-cols-[1.25rem_1fr] gap-x-1.5">
            <span className={`pt-0.5 text-right text-xs tabular-nums ${active ? "font-semibold text-ink" : "text-muted"}`}>{i + 1}</span>
            <div>
              <button
                type="button"
                aria-label={`Slide ${i + 1}: ${slide.title}`}
                aria-current={active || undefined}
                onClick={() => onOpen(slide.id)}
                className={`relative block w-full text-left outline-offset-2 ${active ? "outline-2 outline-ledger" : "outline-1 outline-rule hover:outline-muted"} ${slide.included ? "" : "opacity-40"}`}
              >
                <SlideView slide={slide} size={deck.size} footer={deck.footer} pageNumber={i + 1} />
                {open > 0 && (
                  <span className="absolute top-1 right-1 min-w-4.5 rounded-full bg-redline px-1 text-center text-[11px] leading-4.5 font-semibold text-white">
                    <span className="sr-only">To check: </span>
                    {open}
                  </span>
                )}
              </button>
              {active && (
                <div className="mt-1.5 flex items-center justify-between">
                  <div className="flex">
                    <IconButton label="Move slide up" disabled={i === 0} onClick={() => onMove(slide.id, -1)} icon={ChevronUp} />
                    <IconButton label="Move slide down" disabled={i === deck.slides.length - 1} onClick={() => onMove(slide.id, 1)} icon={ChevronDown} />
                    <IconButton label="Copy slide" onClick={() => onCopy(slide.id)} icon={Copy} />
                  </div>
                  <IconButton
                    label={slide.included ? "Leave this slide out of the export" : "Put this slide back in the export"}
                    onClick={() => onToggle(slide.id)}
                    icon={slide.included ? Eye : EyeOff}
                  />
                </div>
              )}
              {!slide.included && !active && <p className="mt-1 text-xs text-muted">Left out</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
