import { ASPECT_PRESETS, rgbToCss, stripScriptsFromHtml } from './convertUtils.ts';
import type { AspectRatioKey, QaSlideResult, SlideData, TextElement } from './types.ts';

function mapCanvasFont(pptxFont: string): string {
  const f = (pptxFont || '').toLowerCase();
  if (f === 'calibri') return 'Inter, "Segoe UI", Arial, sans-serif';
  if (f === 'arial') return 'Arial, Inter, sans-serif';
  if (f === 'consolas') return '"JetBrains Mono", ui-monospace, monospace';
  if (f === 'georgia') return 'Georgia, "Times New Roman", serif';
  return `${pptxFont}, Inter, Arial, sans-serif`;
}

function loadImage(src: string, timeoutMs = 2000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  noWrap: boolean
): string[] {
  if (!text) return [];
  if (noWrap) return [text];

  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth + 0.5) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

/**
 * Renders the extracted SlideData snapshot onto an offscreen canvas so Vision AI QA/QC
 * can inspect actual text wrapping, borders, alignments, and collisions.
 */
export async function renderSlideDataToPngBase64(
  slide: SlideData,
  aspectRatio: AspectRatioKey
): Promise<string> {
  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const canvasW = 960;
  const scale = canvasW / preset.viewportW;
  const canvasH = Math.round(preset.viewportH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create snapshot canvas.');

  const inToPxX = (inches: number) => (inches / preset.widthIn) * canvasW;
  const inToPxY = (inches: number) => (inches / preset.heightIn) * canvasH;
  const ptToPx = (pt: number) => (pt * (canvasW / preset.widthIn)) / 72;

  // Slide background
  ctx.fillStyle = `#${slide.background.color || 'FFFFFF'}`;
  ctx.fillRect(0, 0, canvasW, canvasH);

  if (slide.background.gradientDataUrl) {
    const bgImg = await loadImage(slide.background.gradientDataUrl);
    if (bgImg) ctx.drawImage(bgImg, 0, 0, canvasW, canvasH);
  }

  const sorted = [...slide.elements].filter((e) => !e.hidden).sort((a, b) => a.zIndex - b.zIndex);

  for (const el of sorted) {
    const x = inToPxX(el.x);
    const y = inToPxY(el.y);
    const w = inToPxX(el.w);
    const h = inToPxY(el.h);

    if (el.kind === 'shape') {
      ctx.save();
      const radius = el.rectRadius ? el.rectRadius * Math.min(w, h) : 0;
      if (el.shapeType === 'oval') {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
      } else if (el.shapeType === 'roundRect' && radius > 0.5) {
        drawRoundedRectPath(ctx, x, y, w, h, radius);
      } else {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
      }

      if (el.fill) {
        ctx.fillStyle = rgbToCss(el.fill);
        ctx.fill();
      }
      if (el.border) {
        ctx.strokeStyle = rgbToCss({ hex: el.border.color, alpha: el.border.alpha });
        ctx.lineWidth = Math.max(1, ptToPx(el.border.widthPt));
        if (el.border.dash === 'dash') ctx.setLineDash([6, 4]);
        else if (el.border.dash === 'sysDot') ctx.setLineDash([2, 3]);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }

    if (el.kind === 'line') {
      ctx.save();
      ctx.strokeStyle = rgbToCss({ hex: el.color, alpha: el.alpha });
      ctx.lineWidth = Math.max(1, ptToPx(el.widthPt));
      if (el.dash === 'dash') ctx.setLineDash([6, 4]);
      else if (el.dash === 'sysDot') ctx.setLineDash([2, 3]);
      ctx.beginPath();
      if (el.orientation === 'horizontal') {
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y);
      } else if (el.orientation === 'vertical') {
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + h);
      } else {
        ctx.moveTo(x, el.flipV ? y + h : y);
        ctx.lineTo(x + w, el.flipV ? y : y + h);
      }
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (el.kind === 'image' && el.dataUrl.startsWith('data:')) {
      const img = await loadImage(el.dataUrl);
      if (img) ctx.drawImage(img, x, y, w, h);
      continue;
    }

    if (el.kind === 'table') {
      ctx.save();
      let curY = y;
      const totalColW = el.colWidthsIn.reduce((a, b) => a + b, 0) || el.w || 1;
      for (let r = 0; r < el.rows.length; r++) {
        const row = el.rows[r];
        const rowH = inToPxY(el.rowHeightsIn[r] || 0.35);
        let curX = x;
        for (let c = 0; c < row.length; c++) {
          const cell = row[c];
          const cw = ((el.colWidthsIn[c] || el.w / Math.max(1, row.length)) / totalColW) * w;
          if (cell.fill) {
            ctx.fillStyle = rgbToCss(cell.fill);
            ctx.fillRect(curX, curY, cw, rowH);
          }
          ctx.strokeStyle = `#${cell.borderColor || el.borderColor || 'CBD5E1'}`;
          ctx.lineWidth = Math.max(0.75, ptToPx(cell.borderWidthPt ?? el.borderWidthPt));
          ctx.beginPath();
          ctx.moveTo(curX, curY + rowH);
          ctx.lineTo(curX + cw, curY + rowH);
          ctx.stroke();

          ctx.fillStyle = `#${cell.color}`;
          const fPx = Math.max(7, ptToPx(cell.fontSizePt));
          ctx.font = `${cell.italic ? 'italic ' : ''}${cell.bold ? '700' : '400'} ${fPx}px ${mapCanvasFont(cell.fontFace)}`;
          ctx.textBaseline = 'top';
          ctx.fillText(cell.text.slice(0, 60), curX + 4, curY + 4, Math.max(8, cw - 8));
          curX += cw;
        }
        curY += rowH;
      }
      ctx.restore();
      continue;
    }

    if (el.kind === 'chart') {
      ctx.save();
      ctx.fillStyle = 'rgba(241, 245, 249, 0.7)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#94A3B8';
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#334155';
      ctx.font = '600 11px Inter, Arial, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(el.title || 'Chart', x + 8, y + h / 2);
      ctx.restore();
      continue;
    }

    if (el.kind === 'text') {
      drawTextElement(ctx, el, x, y, w, h, ptToPx);
    }
  }

  return canvas.toDataURL('image/png');
}

function drawTextElement(
  ctx: CanvasRenderingContext2D,
  el: TextElement,
  x: number,
  y: number,
  w: number,
  h: number,
  ptToPx: (pt: number) => number
) {
  ctx.save();
  if (el.fill) {
    ctx.fillStyle = rgbToCss(el.fill);
    ctx.fillRect(x, y, w, h);
  }
  const fontPx = Math.max(7, ptToPx(el.fontSizePt));
  ctx.font = `${el.italic ? 'italic ' : ''}${el.bold ? '700' : '400'} ${fontPx}px ${mapCanvasFont(el.fontFace)}`;
  ctx.fillStyle = `#${el.color || '0F172A'}`;
  ctx.textBaseline = 'top';

  const rawText = el.runs
    .map((r) => (r.breakLine ? '\n' : r.text))
    .join('');
  const lines = wrapTextLines(ctx, rawText, Math.max(8, w), Boolean(el.noWrap));
  const lineH = el.lineSpacingPt ? Math.max(fontPx, ptToPx(el.lineSpacingPt)) : fontPx * 1.25;
  const totalTextH = lines.length * lineH;

  let startY = y;
  if (el.valign === 'middle') startY = y + Math.max(0, (h - totalTextH) / 2);
  else if (el.valign === 'bottom') startY = y + Math.max(0, h - totalTextH);

  ctx.textBaseline = 'middle';
  ctx.textAlign = el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left';
  const anchorX = el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w : x;

  lines.forEach((line, idx) => {
    ctx.fillText(line, anchorX, startY + idx * lineH + lineH / 2);
  });
  ctx.restore();
}

/**
 * Best-effort rasterization of the original HTML slide using SVG <foreignObject>.
 * Returns undefined if the browser blocks cross-origin/non-XHTML content.
 */
export async function renderOriginalHtmlToPngBase64(
  rawHtml: string,
  slideSourceHtml: string | undefined,
  aspectRatio: AspectRatioKey
): Promise<string | undefined> {
  if (!slideSourceHtml) return undefined;
  try {
    const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
    const canvasW = 960;
    const scale = canvasW / preset.viewportW;
    const canvasH = Math.round(preset.viewportH * scale);

    const safeRaw = stripScriptsFromHtml(rawHtml);
    const parser = new DOMParser();
    const doc = parser.parseFromString(safeRaw, 'text/html');
    const styles = Array.from(doc.querySelectorAll('style'))
      .map((s) => s.textContent || '')
      .join('\n')
      .replace(/]]>/g, '');

    const bodyClone = parser.parseFromString(stripScriptsFromHtml(slideSourceHtml), 'text/html').body;
    const xhtml = new XMLSerializer().serializeToString(bodyClone.firstElementChild || bodyClone);

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">
      <foreignObject width="${preset.viewportW}" height="${preset.viewportH}" transform="scale(${scale})">
        <div xmlns="http://www.w3.org/1999/xhtml" style="width:${preset.viewportW}px;height:${preset.viewportH}px;overflow:hidden;background:#ffffff;margin:0;padding:0;font-family:Inter,'Segoe UI',Arial,sans-serif;">
          <style><![CDATA[${styles}]]></style>
          ${xhtml}
        </div>
      </foreignObject>
    </svg>`;

    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const img = await loadImage(svgUrl, 2200);
    if (!img) return undefined;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.drawImage(img, 0, 0, canvasW, canvasH);
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

export async function analyzeSlideWithVisionQa(
  slide: SlideData,
  rawHtml: string,
  aspectRatio: AspectRatioKey
): Promise<QaSlideResult> {
  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const [pptxPngBase64, originalPngBase64] = await Promise.all([
    renderSlideDataToPngBase64(slide, aspectRatio),
    renderOriginalHtmlToPngBase64(rawHtml, slide.sourceHtml, aspectRatio),
  ]);

  const compactElements = slide.elements
    .filter((el) => !el.hidden && (el.kind === 'text' || el.kind === 'shape' || el.kind === 'table' || el.kind === 'line'))
    .slice(0, 180)
    .map((el) => ({
      id: el.id,
      kind: el.kind,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      sourceTag: el.sourceTag,
      ...(el.kind === 'text'
        ? {
            text: el.runs.map((r) => r.text).join('').trim().slice(0, 140),
            fontSizePt: el.fontSizePt,
            align: el.align,
            noWrap: Boolean(el.noWrap),
          }
        : {}),
    }));

  const res = await fetch('/api/qa/analyze-slide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slideTitle: slide.title,
      aspectRatio,
      widthIn: preset.widthIn,
      heightIn: preset.heightIn,
      originalPngBase64,
      pptxPngBase64,
      elements: compactElements,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<QaSlideResult> & {
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    const err = new Error(data.error || `Vision AI QA/QC returned status ${res.status}`);
    (err as Error & { code?: string }).code = data.code;
    throw err;
  }

  return {
    summary: typeof data.summary === 'string' ? data.summary : 'QA complete.',
    issuesFound: typeof data.issuesFound === 'number' ? data.issuesFound : 0,
    patches: Array.isArray(data.patches) ? data.patches : [],
  };
}
