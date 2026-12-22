"use client";

import { useEffect, useRef, useState } from "react";
import { SLIDE_SIZES, type Deck } from "@/lib/deck/types";
import { cleanHtml, findSlides, openInFrame } from "@/lib/import-html/source-page";

/** Shows one slide of the uploaded file as the browser draws it, prepared the same way as during import. */
export function OriginalSlide({ deck, sourceIndex }: { deck: Deck; sourceIndex: number }) {
  const { html } = deck.source;
  const { widthPx, heightPx, widthIn, heightIn } = SLIDE_SIZES[deck.size];
  const holder = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [roots, setRoots] = useState<HTMLElement[]>([]);
  const [width, setWidth] = useState(0);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState({ width: widthPx, height: heightPx });

  useEffect(() => {
    let current = true;
    const open = async () => {
      if (!frame.current) return;
      const doc = await openInFrame(frame.current, cleanHtml(html).html);
      if (current) setRoots(findSlides(doc, deck.size));
    };
    open().catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [html, deck.size]);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const root = roots[sourceIndex];
    if (!root) return;
    const { body } = root.ownerDocument;
    for (const other of roots) {
      const isHidden = other !== root && other !== body;
      other.toggleAttribute("data-sf-off", isHidden);
    }
    if (!root.ownerDocument.getElementById("sf-off")) {
      const style = root.ownerDocument.createElement("style");
      style.id = "sf-off";
      style.textContent = "[data-sf-off]{display:none!important}";
      root.ownerDocument.head.append(style);
    }
    const rect = root.getBoundingClientRect();
    root.ownerDocument.defaultView?.scrollBy(rect.left, rect.top);
    // Hiding the other slides changed the layout above. Measuring it here is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage({ width: Math.max(1, rect.width), height: Math.max(1, rect.height) });
  }, [roots, sourceIndex]);

  const scale = Math.min(width / page.width, (width * heightIn) / widthIn / page.height);
  return (
    <div ref={holder} className="relative overflow-hidden bg-paper" style={{ aspectRatio: `${widthIn} / ${heightIn}` }}>
      {failed ? (
        <p className="p-4 text-sm">The original file could not be shown.</p>
      ) : (
        <iframe
          ref={frame}
          title="Original slide"
          sandbox="allow-same-origin"
          tabIndex={-1}
          className="pointer-events-none absolute top-1/2 left-1/2 max-w-none border-0"
          style={{
            // The page keeps its import size, so sizes based on the window stay the same.
            width: Math.max(widthPx, page.width), height: Math.max(heightPx, page.height),
            transform: `translate(${(-page.width * scale) / 2}px, ${(-page.height * scale) / 2}px) scale(${scale})`,
            transformOrigin: "0 0",
            clipPath: `inset(0 ${Math.max(0, widthPx - page.width)}px ${Math.max(0, heightPx - page.height)}px 0)`,
          }}
        />
      )}
    </div>
  );
}
