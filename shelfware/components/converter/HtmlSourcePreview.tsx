import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ASPECT_PRESETS, computeSlideFitTransform, stripScriptsFromHtml } from '@/lib/converter/convertUtils';
import type { AspectRatioKey } from '@/lib/converter/types';

interface HtmlSourcePreviewProps {
  rawHtml: string;
  slideSourceHtml?: string;
  aspectRatio: AspectRatioKey;
  className?: string;
}

/**
 * Renders the original HTML slide inside a sandboxed iframe (no script execution),
 * removing outer letterbox body styling and contain-scaling the slide to match
 * the exact target PowerPoint frame used during extraction.
 */
export function HtmlSourcePreview({
  rawHtml,
  slideSourceHtml,
  aspectRatio,
  className = '',
}: HtmlSourcePreviewProps) {
  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0.5);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / preset.viewportW);
    };
    update();
    // At once, or a new zoom would first show the old size
    const ro = new ResizeObserver(() => flushSync(update));
    ro.observe(el);
    return () => ro.disconnect();
  }, [preset.viewportW]);

  const applySlideFit = useCallback(() => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc || !doc.body) return;

    // Pick the direct slide root element when present so we scale it cleanly to match extraction
    const candidate =
      (doc.querySelector('.slide, [data-slide]') as HTMLElement | null) ||
      (doc.body.children.length === 1 ? (doc.body.firstElementChild as HTMLElement | null) : null);

    if (!candidate) return;
    candidate.style.transform = '';
    candidate.style.transformOrigin = 'center center';
    candidate.style.margin = '0';
    candidate.style.flexShrink = '0';

    const rect = candidate.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 120) return;

    const fit = computeSlideFitTransform(rect.width, rect.height, preset.viewportW, preset.viewportH);
    if (Math.abs(fit.fitScale - 1) > 0.005) {
      candidate.style.transform = `scale(${fit.fitScale})`;
    }
  }, [preset.viewportW, preset.viewportH]);

  const srcDoc = useMemo(() => {
    const safeFull = stripScriptsFromHtml(rawHtml);
    // Extract <style> blocks from full HTML so isolated slide markup retains all styles
    const styles = (safeFull.match(/<style[\s\S]*?<\/style>/gi) || []).join('\n');
    const bodyContent = slideSourceHtml ? stripScriptsFromHtml(slideSourceHtml) : safeFull;

    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
  </style>
  ${styles}
  <style>
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: ${preset.viewportW}px !important;
      height: ${preset.viewportH}px !important;
      min-height: 0 !important;
      overflow: hidden !important;
      background: #ffffff !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      font-family: "DM Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .slide, [data-slide], body > section, body > div {
      flex-shrink: 0 !important;
      margin: 0 !important;
    }
  </style>
</head>
<body>${bodyContent}</body>
</html>`;
  }, [rawHtml, slideSourceHtml, preset.viewportW, preset.viewportH]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden bg-white ${className}`}
      style={{ aspectRatio: `${preset.viewportW} / ${preset.viewportH}` }}
    >
      <iframe
        ref={iframeRef}
        title="Original HTML slide preview"
        sandbox="allow-same-origin"
        srcDoc={srcDoc}
        onLoad={applySlideFit}
        scrolling="no"
        className="pointer-events-none absolute top-0 left-0 border-0 origin-top-left"
        style={{
          width: `${preset.viewportW}px`,
          height: `${preset.viewportH}px`,
          transform: `scale(${scale})`,
        }}
      />
    </div>
  );
}
