import { ASPECT_PRESETS, rgbToCss, stripScriptsFromHtml } from './convertUtils.ts';
import { fitTableToBox } from './editorUtils.ts';
import { drawOrder } from './slideObjects.ts';
import { computeColumnStarts } from './tableExtractor.ts';
import { paragraphsOf } from './paragraphs.ts';
import type { AspectRatioKey, BorderStyle, QaSlideResult, SlideData, TextElement } from './types.ts';

function mapCanvasFont(pptxFont: string): string {
  const f = (pptxFont || '').toLowerCase();
  if (f === 'calibri') return 'Calibri, Carlito, "Segoe UI", Arial, sans-serif';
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

  const sorted = drawOrder(slide.elements).filter((e) => !e.hidden);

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
      const { colWidthsIn, rowHeightsIn } = fitTableToBox(el);
      const colX = [x];
      colWidthsIn.forEach((cw) => colX.push(colX[colX.length - 1] + inToPxX(cw)));
      const rowY = [y];
      rowHeightsIn.forEach((rh) => rowY.push(rowY[rowY.length - 1] + inToPxY(rh)));
      const starts = computeColumnStarts(el.rows);
      el.rows.forEach((row, r) =>
        row.forEach((cell, c) => {
          const col = starts[r][c];
          const left = colX[col] ?? x;
          const right = colX[Math.min(colX.length - 1, col + (cell.colspan ?? 1))];
          const top = rowY[r];
          const bottom = rowY[Math.min(rowY.length - 1, r + (cell.rowspan ?? 1))];
          if (cell.fill) {
            ctx.fillStyle = rgbToCss(cell.fill);
            ctx.fillRect(left, top, right - left, bottom - top);
          }
          const strokeSide = (border: BorderStyle | undefined, x1: number, y1: number, x2: number, y2: number) => {
            if (!border) return;
            ctx.strokeStyle = `#${border.color}`;
            ctx.lineWidth = Math.max(0.75, ptToPx(border.widthPt));
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          };
          strokeSide(cell.borders.top, left, top, right, top);
          strokeSide(cell.borders.right, right, top, right, bottom);
          strokeSide(cell.borders.bottom, left, bottom, right, bottom);
          strokeSide(cell.borders.left, left, top, left, bottom);

          const padL = ptToPx(cell.paddingPt.left);
          const padR = ptToPx(cell.paddingPt.right);
          const fPx = Math.max(7, ptToPx(cell.fontSizePt));
          const lineH = cell.lineSpacingPt ? ptToPx(cell.lineSpacingPt) : fPx * 1.2;
          ctx.fillStyle = `#${cell.color}`;
          ctx.font = `${cell.italic ? 'italic ' : ''}${cell.bold ? '700' : '400'} ${fPx}px ${mapCanvasFont(cell.fontFace)}`;
          ctx.textBaseline = 'top';
          ctx.textAlign = cell.align;
          const textX =
            cell.align === 'right' ? right - padR : cell.align === 'center' ? (left + right) / 2 : left + padL;
          const lines = wrapTextLines(ctx, cell.text, Math.max(8, right - left - padL - padR), false);
          const textH = lines.length * lineH;
          let textY = top + ptToPx(cell.paddingPt.top);
          if (cell.valign === 'middle') textY = (top + bottom - textH) / 2;
          else if (cell.valign === 'bottom') textY = bottom - ptToPx(cell.paddingPt.bottom) - textH;
          lines.forEach((line, i) => ctx.fillText(line, textX, textY + i * lineH));
        })
      );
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

  const lineHOf = (lineSpacingPt = el.lineSpacingPt) => (lineSpacingPt ? Math.max(fontPx, ptToPx(lineSpacingPt)) : fontPx * 1.25);
  const paragraphs = paragraphsOf(el).map(({ look, runs, sign }, i) => {
    const left = ptToPx(look.leftPt ?? 0);
    const text = runs.map(({ run }) => (run.breakLine ? '\n' : run.text)).join('');
    const lines = text ? wrapTextLines(ctx, text, Math.max(8, w - left), Boolean(el.noWrap)) : [''];
    return { look, sign: text ? sign : null, left, lines, lineH: lineHOf(look.lineSpacingPt), above: i > 0 ? ptToPx(look.spaceBeforePt ?? 0) : 0 };
  });
  const totalTextH = paragraphs.reduce((sum, { lines, lineH, above }) => sum + lines.length * lineH + above, 0);

  let lineY = y;
  if (el.valign === 'middle') lineY = y + Math.max(0, (h - totalTextH) / 2);
  else if (el.valign === 'bottom') lineY = y + Math.max(0, h - totalTextH);

  ctx.textBaseline = 'middle';
  for (const { look, sign, left, lines, lineH, above } of paragraphs) {
    lineY += above;
    if (sign && look.bullet) {
      ctx.textAlign = 'left';
      ctx.fillStyle = `#${look.bullet.color ?? (el.color || '0F172A')}`;
      ctx.fillText(sign, x + left - ptToPx(look.bullet.hangPt), lineY + lineH / 2);
      ctx.fillStyle = `#${el.color || '0F172A'}`;
    }
    ctx.textAlign = el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left';
    const anchorX = el.align === 'center' ? x + left + (w - left) / 2 : el.align === 'right' ? x + w : x + left;
    for (const line of lines) {
      ctx.fillText(line, anchorX, lineY + lineH / 2);
      lineY += lineH;
    }
  }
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
