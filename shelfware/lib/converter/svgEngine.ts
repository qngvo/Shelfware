import {
  clamp,
  mapFontFamily,
  parseCssColor,
  pxToPt,
  resolveShapeGeometry,
  round2,
  round3,
} from './convertUtils.ts';
import {
  classifySvgVisual,
  parseNumericLabel,
  parseStraightSvgPath,
  resolveCssVars,
  strokeDashArrayToPptx,
} from './svgParsers.ts';
import { collectChartParts, hasFilledOutline, type ChartText } from './chartParts.ts';
import { figuresIn } from './printedNumbers.ts';
import { readChart, type ChartFigures, type ChartReading } from './readChart.ts';
import type {
  BlankElement,
  ChartElement,
  ChartKind,
  ConversionOptions,
  ExtractionWarning,
  ImageElement,
  LineElement,
  ShapeElement,
  SlideElement,
  TextElement,
} from './types.ts';

const INLINE_STYLE_PROPS = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'display',
  'visibility',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'letter-spacing',
  'paint-order',
  'marker-start',
  'marker-end',
  'clip-path',
  'filter',
  'mask',
  'stop-color',
  'stop-opacity',
] as const;

const DRAWABLE_TAGS = new Set([
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
  'g',
  'stop',
]);

function collectCssCustomProps(win: Window, el: Element): Record<string, string> {
  const vars: Record<string, string> = {};
  const chain: Element[] = [];
  let cursor: Element | null = el;
  while (cursor) {
    chain.unshift(cursor);
    cursor = cursor.parentElement;
  }
  for (const node of chain) {
    const cs = win.getComputedStyle(node);
    for (let i = 0; i < cs.length; i++) {
      const prop = cs[i];
      if (prop.startsWith('--')) {
        vars[prop] = cs.getPropertyValue(prop).trim();
      }
    }
  }
  return vars;
}

function normalizeSvgPaint(
  raw: string,
  currentColor: string,
  vars: Record<string, string>
): string {
  const resolved = resolveCssVars(raw, vars).trim();
  if (!resolved) return 'none';
  if (resolved.toLowerCase() === 'currentcolor') return currentColor;
  if (resolved.toLowerCase() === 'transparent') return 'none';
  return resolved;
}

function inlineNodeComputedStyles(
  win: Window,
  liveEl: Element,
  cloneEl: Element,
  vars: Record<string, string>
) {
  const tag = liveEl.tagName.toLowerCase();
  const cs = win.getComputedStyle(liveEl);
  const currentColor = parseCssColor(cs.color)?.hex
    ? `#${parseCssColor(cs.color)!.hex}`
    : '#0F172A';

  if (DRAWABLE_TAGS.has(tag)) {
    for (const prop of INLINE_STYLE_PROPS) {
      let value = cs.getPropertyValue(prop);
      if (!value) continue;

      if (prop === 'fill' || prop === 'stroke' || prop === 'stop-color') {
        value = normalizeSvgPaint(value, currentColor, vars);
      } else {
        value = resolveCssVars(value, vars);
      }

      // Skip default noisy values on groups unless fill/stroke explicitly relevant
      if (prop === 'fill' && tag !== 'g' && tag !== 'stop') {
        if (value === 'none') {
          cloneEl.setAttribute('fill', 'none');
        } else {
          cloneEl.setAttribute('fill', value);
        }
        continue;
      }

      if (prop === 'stroke' && tag !== 'g' && tag !== 'stop') {
        if (value !== 'none') cloneEl.setAttribute('stroke', value);
        else cloneEl.setAttribute('stroke', 'none');
        continue;
      }

      if (prop === 'font-family' && (tag === 'text' || tag === 'tspan')) {
        // Prefer readable web/sans fallback when serialized outside document stylesheets
        const mapped = value.includes('serif')
          ? 'Georgia, serif'
          : value.includes('mono')
            ? 'ui-monospace, Menlo, monospace'
            : '"DM Sans", "Plus Jakarta Sans", Arial, sans-serif';
        cloneEl.setAttribute('font-family', mapped);
        continue;
      }

      if (
        prop === 'stroke-width' ||
        prop === 'stroke-dasharray' ||
        prop === 'stroke-linecap' ||
        prop === 'stroke-linejoin' ||
        prop === 'stroke-opacity' ||
        prop === 'fill-opacity' ||
        prop === 'fill-rule' ||
        prop === 'opacity' ||
        prop === 'font-size' ||
        prop === 'font-weight' ||
        prop === 'font-style' ||
        prop === 'text-anchor' ||
        prop === 'dominant-baseline' ||
        prop === 'letter-spacing' ||
        prop === 'marker-start' ||
        prop === 'marker-end' ||
        prop === 'stop-color' ||
        prop === 'stop-opacity'
      ) {
        if (
          value === 'normal' ||
          value === 'auto' ||
          (prop === 'stroke-dasharray' && value === 'none') ||
          (prop === 'marker-start' && value === 'none') ||
          (prop === 'marker-end' && value === 'none')
        ) {
          continue;
        }
        cloneEl.setAttribute(prop, value);
      }
    }

    // Remove class names after inlining so missing stylesheets can't interfere
    cloneEl.removeAttribute('class');
  }

  const liveChildren = Array.from(liveEl.children);
  const cloneChildren = Array.from(cloneEl.children);
  for (let i = 0; i < Math.min(liveChildren.length, cloneChildren.length); i++) {
    inlineNodeComputedStyles(win, liveChildren[i], cloneChildren[i], vars);
  }
}

function collectReferencedIds(root: Element): Set<string> {
  const ids = new Set<string>();
  const urlRe = /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g;
  const all = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const el of all) {
    for (const attr of Array.from(el.attributes)) {
      let match: RegExpExecArray | null;
      while ((match = urlRe.exec(attr.value)) !== null) {
        ids.add(match[1]);
      }
      if (attr.name === 'href' || attr.name === 'xlink:href') {
        if (attr.value.startsWith('#')) ids.add(attr.value.slice(1));
      }
    }
  }
  return ids;
}

function ensureDefsIncluded(doc: Document, win: Window, clone: SVGElement, vars: Record<string, string>) {
  const referenced = collectReferencedIds(clone);
  if (referenced.size === 0) return;

  let defs = clone.querySelector('defs');
  for (const id of referenced) {
    if (clone.querySelector(`[id="${id}"]`)) continue;
    const external = doc.getElementById(id);
    if (!external) continue;
    if (!defs) {
      defs = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
      clone.insertBefore(defs, clone.firstChild);
    }
    const copied = external.cloneNode(true) as Element;
    inlineNodeComputedStyles(win, external, copied, vars);
    defs.appendChild(copied);
  }
}

function expandUseReferences(doc: Document, win: Window, clone: SVGElement, vars: Record<string, string>) {
  const useNodes = Array.from(clone.querySelectorAll('use'));
  for (const useEl of useNodes) {
    const href = useEl.getAttribute('href') || useEl.getAttribute('xlink:href') || '';
    if (!href.startsWith('#')) continue;
    const targetId = href.slice(1);
    const target = clone.querySelector(`[id="${targetId}"]`) || doc.getElementById(targetId);
    if (!target) continue;

    const g = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
    const x = parseFloat(useEl.getAttribute('x') || '0') || 0;
    const y = parseFloat(useEl.getAttribute('y') || '0') || 0;
    const existingTransform = useEl.getAttribute('transform') || '';
    const transforms = [existingTransform, x || y ? `translate(${x} ${y})` : ''].filter(Boolean).join(' ');
    if (transforms) g.setAttribute('transform', transforms);

    for (const attr of Array.from(useEl.attributes)) {
      if (['href', 'xlink:href', 'x', 'y', 'width', 'height', 'transform'].includes(attr.name)) continue;
      g.setAttribute(attr.name, attr.value);
    }

    if (target.tagName.toLowerCase() === 'symbol') {
      const vb = target.getAttribute('viewBox');
      const uw = parseFloat(useEl.getAttribute('width') || '0');
      const uh = parseFloat(useEl.getAttribute('height') || '0');
      if (vb && uw > 0 && uh > 0) {
        const [, , vw, vh] = vb.split(/[\s,]+/).map(Number);
        if (vw > 0 && vh > 0) {
          g.setAttribute('transform', `${transforms ? `${transforms} ` : ''}scale(${uw / vw} ${uh / vh})`);
        }
      }
      for (const child of Array.from(target.children)) {
        const cClone = child.cloneNode(true) as Element;
        inlineNodeComputedStyles(win, child, cClone, vars);
        g.appendChild(cClone);
      }
    } else {
      const tClone = target.cloneNode(true) as Element;
      tClone.removeAttribute('id');
      inlineNodeComputedStyles(win, target, tClone, vars);
      g.appendChild(tClone);
    }

    useEl.replaceWith(g);
  }
}

export async function rasterizeDataUrlToPng(
  url: string,
  widthPx: number,
  heightPx: number,
  scale = 2
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(url), 2000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(widthPx * scale));
        canvas.height = Math.max(1, Math.round(heightPx * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(url);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(url);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(url);
    };
    img.src = url;
  });
}

/**
 * Serializes a live inline <svg> with ALL computed CSS styles inlined, custom properties resolved,
 * <use> references expanded, and external <defs>/<marker> copied — eliminating black-fill defaults.
 */
export async function serializeSvgWithComputedStyles(
  doc: Document,
  win: Window,
  svgEl: SVGElement,
  widthPx: number,
  heightPx: number
): Promise<string> {
  const vars = collectCssCustomProps(win, svgEl);
  const clone = svgEl.cloneNode(true) as SVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

  const safeW = Math.max(8, Math.round(widthPx));
  const safeH = Math.max(8, Math.round(heightPx));
  if (!clone.getAttribute('viewBox')) {
    const origW = parseFloat(svgEl.getAttribute('width') || '') || safeW;
    const origH = parseFloat(svgEl.getAttribute('height') || '') || safeH;
    clone.setAttribute('viewBox', `0 0 ${origW} ${origH}`);
  }
  clone.setAttribute('width', String(safeW));
  clone.setAttribute('height', String(safeH));

  // Inline computed styles across every live node in the SVG tree
  inlineNodeComputedStyles(win, svgEl, clone, vars);

  // Also ensure any embedded <marker> children receive computed colors/fills
  const liveMarkers = Array.from(svgEl.querySelectorAll('marker'));
  const cloneMarkers = Array.from(clone.querySelectorAll('marker'));
  for (let i = 0; i < Math.min(liveMarkers.length, cloneMarkers.length); i++) {
    inlineNodeComputedStyles(win, liveMarkers[i], cloneMarkers[i], vars);
  }

  // Copy external <defs> references and expand <use> icon symbols
  ensureDefsIncluded(doc, win, clone, vars);
  expandUseReferences(doc, win, clone, vars);

  const serialized = new XMLSerializer().serializeToString(clone);
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
  return await rasterizeDataUrlToPng(svgDataUrl, safeW, safeH, 2);
}

interface SvgBoxCoords {
  toInX: (px: number) => number;
  toInY: (px: number) => number;
  toInW: (px: number) => number;
  toInH: (px: number) => number;
  viewportW: number;
  widthIn: number;
  heightIn: number;
  fitScale: number;
}

function getSvgPointMapper(svgEl: SVGElement, svgRect: DOMRect) {
  const vbAttr = svgEl.getAttribute('viewBox');
  let vbX = 0;
  let vbY = 0;
  let vbW = svgRect.width || 1;
  let vbH = svgRect.height || 1;
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  }
  const scaleX = svgRect.width / Math.max(1, vbW);
  const scaleY = svgRect.height / Math.max(1, vbH);
  return {
    vbW,
    vbH,
    scaleX,
    scaleY,
    clientX: (sx: number) => svgRect.left + (sx - vbX) * scaleX,
    clientY: (sy: number) => svgRect.top + (sy - vbY) * scaleY,
  };
}

function hasArrowMarker(attrValue: string | null | undefined): boolean {
  if (!attrValue || attrValue === 'none') return false;
  return attrValue.includes('url(');
}

export interface ProcessSvgResult {
  elements: SlideElement[];
  pendingJobs: Array<Promise<void>>;
  warnings: ExtractionWarning[];
  /** Numbers left out on purpose, or visible only inside a picture. */
  accountedFigures: string[];
}

/** One <text> of an SVG as an editable PowerPoint text box. */
function svgTextElement(
  win: Window,
  node: Element,
  zIndex: number,
  coords: SvgBoxCoords,
  options: ConversionOptions,
  nextId: (prefix: string) => string
): TextElement {
  const cs = win.getComputedStyle(node);
  const nRect = node.getBoundingClientRect();
  const content = (node.textContent || '').replace(/\s+/g, ' ').trim();
  const color = parseCssColor(cs.fill)?.hex || parseCssColor(cs.color)?.hex || '0F172A';
  // Font size is in the drawing's own units, which the page may show larger or smaller
  const matrix = (node as SVGGraphicsElement).getScreenCTM();
  const drawnScale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
  const fontPx = (parseFloat(cs.fontSize) || 12) * drawnScale;
  const fontWeight = cs.fontWeight;
  const bold = parseInt(fontWeight, 10) >= 600 || fontWeight === 'bold';
  const anchor = cs.textAnchor;
  const align: TextElement['align'] = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
  const padW = Math.max(8, nRect.width * 0.16);
  const rawWIn = coords.toInW(nRect.width + padW);
  const finalWIn = Math.max(0.24, rawWIn);
  const finalHIn = Math.max(0.18, coords.toInH(nRect.height) + 0.04);
  const centerXIn = coords.toInX(nRect.left + nRect.width / 2);
  const centerYIn = coords.toInY(nRect.top + nRect.height / 2);
  const xIn =
    align === 'center'
      ? centerXIn - finalWIn / 2
      : align === 'right'
        ? coords.toInX(nRect.right + padW * 0.25) - finalWIn
        : coords.toInX(nRect.left);
  const yIn = centerYIn - finalHIn / 2;

  return {
    id: nextId('dtxt'),
    kind: 'text',
    x: round3(clamp(xIn, 0, coords.widthIn)),
    y: round3(clamp(yIn, 0, coords.heightIn)),
    w: round3(finalWIn),
    h: round3(finalHIn),
    zIndex,
    runs: [
      {
        text: content,
        bold: bold || undefined,
        color,
        fontSizePt: pxToPt(fontPx, coords.viewportW, coords.widthIn, options.scaleText * coords.fitScale),
        fontFace: mapFontFamily(cs.fontFamily),
      },
    ],
    align,
    valign: 'middle',
    fontFace: mapFontFamily(cs.fontFamily),
    fontSizePt: pxToPt(fontPx, coords.viewportW, coords.widthIn, options.scaleText * coords.fitScale),
    color,
    bold,
    label: content.slice(0, 32),
    sourceTag: 'svg-text',
  };
}

/** The chart kinds PowerPoint and the editor can show. A stacked column is read, but has no kind here yet. */
const CHART_KINDS: Partial<Record<ChartFigures['type'], ChartKind>> = {
  column: 'col',
  bar: 'bar',
  line: 'line',
  area: 'area',
};

export function processInlineSvgVisual(params: {
  doc: Document;
  win: Window;
  svgEl: SVGElement;
  slideIndex: number;
  zIndex: number;
  options: ConversionOptions;
  coords: SvgBoxCoords;
  nextId: (prefix: string) => string;
}): ProcessSvgResult {
  const { doc, win, svgEl, slideIndex, zIndex, options, coords, nextId } = params;
  const rect = svgEl.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) {
    return { elements: [], pendingJobs: [], warnings: [], accountedFigures: [] };
  }

  const label = svgEl.getAttribute('aria-label') || svgEl.getAttribute('data-title') || 'Inline graphic';
  const boxX = round3(clamp(coords.toInX(rect.left), 0, coords.widthIn));
  const boxY = round3(clamp(coords.toInY(rect.top), 0, coords.heightIn));
  const boxW = round3(Math.max(0.08, coords.toInW(rect.width)));
  const boxH = round3(Math.max(0.08, coords.toInH(rect.height)));
  const pendingJobs: Array<Promise<void>> = [];
  const warnings: ExtractionWarning[] = [];

  // Pre-compute quick classification stats from live SVG DOM
  const rectNodes = Array.from(svgEl.querySelectorAll('rect'));
  const circleNodes = Array.from(svgEl.querySelectorAll('circle, ellipse'));
  const lineNodes = Array.from(svgEl.querySelectorAll('line'));
  const polylineNodes = Array.from(svgEl.querySelectorAll('polyline'));
  const pathNodes = Array.from(svgEl.querySelectorAll('path'));
  const textNodes = Array.from(svgEl.querySelectorAll('text'));

  const hasUseRef = svgEl.querySelector('use') !== null;
  const hasForeignObject = svgEl.querySelector('foreignObject') !== null;
  const hasFilterOrMask = svgEl.querySelector('filter, mask, clipPath, pattern') !== null;
  const hasGradient = svgEl.querySelector('linearGradient, radialGradient') !== null;

  let hasCurvedPath = false;
  let hasMarkerArrow = false;
  for (const p of pathNodes) {
    const cs = win.getComputedStyle(p);
    if (/[csqtaCSQTA]/.test(p.getAttribute('d') || '')) hasCurvedPath = true;
    if (hasArrowMarker(cs.markerEnd) || hasArrowMarker(cs.markerStart) || hasArrowMarker(p.getAttribute('marker-end'))) {
      hasMarkerArrow = true;
    }
  }
  for (const l of lineNodes) {
    const cs = win.getComputedStyle(l);
    if (hasArrowMarker(cs.markerEnd) || hasArrowMarker(cs.markerStart) || hasArrowMarker(l.getAttribute('marker-end'))) {
      hasMarkerArrow = true;
    }
  }

  // Classify rects as bar-like (varying heights, sharing baseline) vs box-like (flowchart nodes)
  const rawRects = rectNodes
    .map((r) => {
      const rBox = r.getBoundingClientRect();
      const cs = win.getComputedStyle(r);
      const fill = parseCssColor(cs.fill);
      return {
        x: rBox.left - rect.left,
        y: rBox.top - rect.top,
        w: rBox.width,
        h: rBox.height,
        fillHex: fill?.hex,
        el: r,
      };
    })
    .filter((r) => r.w > 4 && r.h > 4);

  const barLikeRectCount = (() => {
    if (rawRects.length < 2) return 0;
    const heights = rawRects.map((r) => r.h);
    const spread = Math.max(...heights) - Math.min(...heights);
    if (spread < 6) return 0;
    let best = 0;
    for (const r of rawRects) {
      const b = r.y + r.h;
      const aligned = rawRects.filter((other) => Math.abs((other.y + other.h) - b) <= 6).length;
      if (aligned > best) best = aligned;
    }
    return best;
  })();

  const boxLikeRectCount = rawRects.length - (barLikeRectCount >= 3 ? barLikeRectCount : 0);

  const rawTexts = textNodes.map((t) => {
    const tb = t.getBoundingClientRect();
    return {
      text: (t.textContent || '').trim(),
      x: tb.left - rect.left + tb.width / 2,
      y: tb.top - rect.top + tb.height / 2,
      fontSize: parseFloat(win.getComputedStyle(t).fontSize) || 12,
    };
  }).filter((t) => t.text.length > 0);

  const numericTextCount = rawTexts.filter((t) => parseNumericLabel(t.text) !== null).length;

  const classification = classifySvgVisual({
    ariaLabel: svgEl.getAttribute('aria-label') || undefined,
    className: svgEl.getAttribute('class') || undefined,
    hasChartDataAttr: svgEl.hasAttribute('data-chart'),
    rectCount: rawRects.length,
    boxLikeRectCount,
    barLikeRectCount,
    circleCount: circleNodes.length,
    lineOrPathCount: lineNodes.length + pathNodes.length + polylineNodes.length,
    hasUseRef,
    hasForeignObject,
    hasFilterOrMask,
    hasCurvedPath: hasCurvedPath || hasFilledOutline(win, svgEl),
    hasMarkerArrow,
    hasGradient,
    numericTextCount,
    totalTextCount: rawTexts.length,
    polylineCount: polylineNodes.length,
  });

  // Always prepare a clean style-inlined PNG snapshot lazily so user can switch modes anytime
  const attachPngSnapshot = (target: SlideElement, isImagePrimary = false) => {
    pendingJobs.push(
      serializeSvgWithComputedStyles(doc, win, svgEl, rect.width, rect.height).then((png) => {
        if (isImagePrimary && target.kind === 'image') {
          target.dataUrl = png;
        }
        target.fallbackPngDataUrl = png;
      })
    );
  };

  // Every number in the drawing, for the parts that end up as a picture or an empty space with a warning
  const allFigures = rawTexts.flatMap((t) => figuresIn(t.text));

  const unparsedChart = (why: string): ProcessSvgResult => {
    // Unparsed chart -> honor user preference (default: leave blank with warning)
    const reason = `Slide ${slideIndex + 1}: Chart "${label}" could not be converted into editable data series. ${why.replace(/\.$/, '')}`;
    warnings.push({
      slideIndex,
      level: 'warning',
      message:
        options.unparsedChartFallback === 'png'
          ? `${reason}. Embedded as style-inlined 2× PNG reference.`
          : `${reason}. Left blank on export.`,
    });

    if (options.unparsedChartFallback === 'png') {
      const imgEl: ImageElement = {
        id: nextId('svg'),
        kind: 'image',
        x: boxX,
        y: boxY,
        w: boxW,
        h: boxH,
        zIndex,
        dataUrl: '',
        alt: label,
        isSvg: true,
        objectFit: 'contain',
        label: `${label} (PNG ref)`,
        sourceTag: 'svg',
        warningReason: reason,
      };
      attachPngSnapshot(imgEl, true);
      return { elements: [imgEl], pendingJobs, warnings, accountedFigures: allFigures };
    }

    const blankEl: BlankElement = {
      id: nextId('blk'),
      kind: 'blank',
      x: boxX,
      y: boxY,
      w: boxW,
      h: boxH,
      zIndex,
      originalKind: 'chart',
      reason: why,
      label: `${label} (left blank)`,
      sourceTag: 'svg-chart',
      warningReason: reason,
    };
    attachPngSnapshot(blankEl, false);
    return { elements: [blankEl], pendingJobs, warnings, accountedFigures: allFigures };
  };

  // TRACK 1: GRAPHS & CHARTS -> Native Editable PowerPoint Chart (or blank if unparsed)
  // A drawing that calls itself a chart gets a try too, even if its shapes look like a diagram (line markers do).
  const saysChart = /\b(chart|graph|plot)\b/i.test(label) && !/\b(diagram|flowchart|process|map)\b/i.test(label);
  if (classification.track === 'chart' || saysChart) {
    const parts = collectChartParts(win, svgEl);
    const reading: ChartReading = parts.unknown
      ? { ok: false, reason: parts.unknown }
      : readChart(parts);
    const chartType = reading.ok ? CHART_KINDS[reading.chart.type] : undefined;

    if (reading.ok && chartType) {
      const { series } = reading.chart;
      // Text on the drawing that is not data ("CAGR 31%") stays as text, so the chart keeps clear of it
      const leftover = reading.leftover as ChartText[];
      const pad = 10;
      const area =
        leftover.length > 0
          ? {
              left: Math.max(rect.left, reading.area.x - pad),
              top: Math.max(rect.top, reading.area.y - pad),
              right: Math.min(rect.right, reading.area.x + reading.area.w + pad),
              bottom: Math.min(rect.bottom, reading.area.y + reading.area.h + pad),
            }
          : null;
      const chartEl: ChartElement = {
        id: nextId('cht'),
        kind: 'chart',
        x: area ? round3(clamp(coords.toInX(area.left), 0, coords.widthIn)) : boxX,
        y: area ? round3(clamp(coords.toInY(area.top), 0, coords.heightIn)) : boxY,
        w: area ? round3(coords.toInW(area.right - area.left)) : boxW,
        h: area ? round3(coords.toInH(area.bottom - area.top)) : boxH,
        zIndex,
        chartType,
        title: svgEl.getAttribute('data-title') || undefined,
        categories: reading.chart.categories,
        series: series.map((s) => ({
          name: s.name,
          values: s.values.filter((v) => v !== null),
          color: s.color,
          format: s.format,
          asLine: s.asLine || undefined,
        })),
        showLegend: series.length > 1,
        showDataLabels: true,
        valuePrefix: series[0].format.prefix,
        valueSuffix: series[0].format.suffix,
        label,
        sourceTag: 'svg-chart',
      };
      attachPngSnapshot(chartEl, false);
      if (!reading.seriesNamed) {
        warnings.push({
          slideIndex,
          level: 'warning',
          message: `Slide ${slideIndex + 1}: Chart "${label}" has ${series.length} series but shows no names for them. Name them in PowerPoint.`,
        });
      }
      return {
        elements: [
          chartEl,
          ...leftover.map((text, i) => svgTextElement(win, text.source, zIndex + 0.05 + i * 0.001, coords, options, nextId)),
        ],
        pendingJobs,
        warnings,
        accountedFigures: reading.axis.flatMap((text) => figuresIn(text.text)),
      };
    }

    // Not readable, and only its name says chart: carry on as a diagram
    const why = reading.ok ? 'Stacked columns cannot be an editable chart yet.' : reading.reason;
    if (classification.track === 'chart') {
      return unparsedChart(why);
    }
  }

  // TRACK 2A: COMPLEX SVG OR USER FORCED PNG MODE -> Style-Inlined 2x PNG + Warning
  if (options.diagramMode === 'png' || classification.track === 'complex-svg') {
    const why =
      options.diagramMode === 'png'
        ? 'Diagram PNG mode enabled in Options'
        : classification.reason;
    warnings.push({
      slideIndex,
      level: options.diagramMode === 'png' ? 'info' : 'warning',
      message: `Slide ${slideIndex + 1}: "${label}" embedded as crisp 2× PNG (${why}).`,
    });
    const imgEl: ImageElement = {
      id: nextId('svg'),
      kind: 'image',
      x: boxX,
      y: boxY,
      w: boxW,
      h: boxH,
      zIndex,
      dataUrl: '',
      alt: label,
      isSvg: true,
      objectFit: 'contain',
      label,
      sourceTag: 'svg',
      warningReason: why,
    };
    attachPngSnapshot(imgEl, true);
    return { elements: [imgEl], pendingJobs, warnings, accountedFigures: allFigures };
  }

  // TRACK 2B: CLEAN DIAGRAM -> Rebuild into Native Editable Shapes, Lines/Arrows & Text Labels!
  const rebuilt: SlideElement[] = [];
  const mapper = getSvgPointMapper(svgEl, rect);
  let subOrder = 0;

  const drawableChildren = Array.from(
    svgEl.querySelectorAll('rect, circle, ellipse, line, polyline, path, text')
  );

  for (const node of drawableChildren) {
    // Skip nodes nested inside <defs> / <marker> / <clipPath> / <mask>
    if (node.closest('defs, marker, clipPath, mask, pattern')) continue;

    const tag = node.tagName.toLowerCase();
    const cs = win.getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.02) continue;

    subOrder += 1;
    const nodeZ = zIndex + subOrder * 0.001;
    const nRect = node.getBoundingClientRect();

    if (tag === 'rect') {
      if (nRect.width < 2 || nRect.height < 2) continue;
      const fill = parseCssColor(cs.fill);
      const stroke = parseCssColor(cs.stroke);
      const strokeW = parseFloat(cs.strokeWidth) || 0;
      const rxPx = (parseFloat(node.getAttribute('rx') || '0') || 0) * mapper.scaleX;
      const geom = resolveShapeGeometry(rxPx, nRect.width, nRect.height);

      if (!fill && (!stroke || strokeW <= 0.1)) continue;

      const shapeEl: ShapeElement = {
        id: nextId('dshp'),
        kind: 'shape',
        x: round3(clamp(coords.toInX(nRect.left), 0, coords.widthIn)),
        y: round3(clamp(coords.toInY(nRect.top), 0, coords.heightIn)),
        w: round3(Math.max(0.04, coords.toInW(nRect.width))),
        h: round3(Math.max(0.04, coords.toInH(nRect.height))),
        zIndex: nodeZ,
        shapeType: geom.shapeType,
        rectRadius: geom.rectRadius,
        fill: fill || undefined,
        border: stroke && strokeW > 0.1
          ? {
              color: stroke.hex,
              alpha: stroke.alpha,
              widthPt: round2(clamp(strokeW * 0.75 * mapper.scaleX, 0.5, 6)),
              dash: strokeDashArrayToPptx(cs.strokeDasharray),
            }
          : undefined,
        label: 'Diagram box',
        sourceTag: 'svg-rect',
      };
      rebuilt.push(shapeEl);
    } else if (tag === 'circle' || tag === 'ellipse') {
      if (nRect.width < 2 || nRect.height < 2) continue;
      const fill = parseCssColor(cs.fill);
      const stroke = parseCssColor(cs.stroke);
      const strokeW = parseFloat(cs.strokeWidth) || 0;
      if (!fill && (!stroke || strokeW <= 0.1)) continue;

      rebuilt.push({
        id: nextId('doval'),
        kind: 'shape',
        x: round3(clamp(coords.toInX(nRect.left), 0, coords.widthIn)),
        y: round3(clamp(coords.toInY(nRect.top), 0, coords.heightIn)),
        w: round3(Math.max(0.04, coords.toInW(nRect.width))),
        h: round3(Math.max(0.04, coords.toInH(nRect.height))),
        zIndex: nodeZ,
        shapeType: 'oval',
        fill: fill || undefined,
        border: stroke && strokeW > 0.1
          ? {
              color: stroke.hex,
              alpha: stroke.alpha,
              widthPt: round2(clamp(strokeW * 0.75 * mapper.scaleX, 0.5, 6)),
              dash: strokeDashArrayToPptx(cs.strokeDasharray),
            }
          : undefined,
        label: 'Diagram node',
        sourceTag: `svg-${tag}`,
      });
    } else if (tag === 'line') {
      const x1 = parseFloat(node.getAttribute('x1') || '0');
      const y1 = parseFloat(node.getAttribute('y1') || '0');
      const x2 = parseFloat(node.getAttribute('x2') || '0');
      const y2 = parseFloat(node.getAttribute('y2') || '0');
      const cx1 = mapper.clientX(x1);
      const cy1 = mapper.clientY(y1);
      const cx2 = mapper.clientX(x2);
      const cy2 = mapper.clientY(y2);
      const stroke = parseCssColor(cs.stroke) || { hex: '475569', alpha: 1 };
      const strokeW = parseFloat(cs.strokeWidth) || 1.5;
      const isHoriz = Math.abs(cy2 - cy1) < 2;
      const isVert = Math.abs(cx2 - cx1) < 2;

      const reversed = (isHoriz && cx2 < cx1) || (isVert && cy2 < cy1);
      const rawStart = hasArrowMarker(cs.markerStart) || hasArrowMarker(node.getAttribute('marker-start'));
      const rawEnd = hasArrowMarker(cs.markerEnd) || hasArrowMarker(node.getAttribute('marker-end'));

      const lineEl: LineElement = {
        id: nextId('dln'),
        kind: 'line',
        x: round3(clamp(coords.toInX(Math.min(cx1, cx2)), 0, coords.widthIn)),
        y: round3(clamp(coords.toInY(Math.min(cy1, cy2)), 0, coords.heightIn)),
        w: isVert ? 0 : round3(Math.max(0.04, coords.toInW(Math.abs(cx2 - cx1)))),
        h: isHoriz ? 0 : round3(Math.max(0.04, coords.toInH(Math.abs(cy2 - cy1)))),
        zIndex: nodeZ,
        color: stroke.hex,
        alpha: stroke.alpha,
        widthPt: round2(clamp(strokeW * 0.75 * Math.min(mapper.scaleX, mapper.scaleY), 0.75, 5)),
        orientation: isHoriz ? 'horizontal' : isVert ? 'vertical' : 'diagonal',
        dash: strokeDashArrayToPptx(cs.strokeDasharray),
        flipV: !isHoriz && !isVert && (cx2 - cx1) * (cy2 - cy1) < 0,
        arrowStart: (reversed ? rawEnd : rawStart) ? 'triangle' : 'none',
        arrowEnd: (reversed ? rawStart : rawEnd) ? 'triangle' : 'none',
        label: 'Connector line',
        sourceTag: 'svg-line',
      };
      rebuilt.push(lineEl);
    } else if (tag === 'path' || tag === 'polyline') {
      const stroke = parseCssColor(cs.stroke);
      const strokeW = parseFloat(cs.strokeWidth) || 1.5;
      if (!stroke || strokeW <= 0.1) continue;

      const d =
        tag === 'path'
          ? node.getAttribute('d') || ''
          : (() => {
              const pts = (node.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
              const cmds: string[] = [];
              for (let i = 0; i + 1 < pts.length; i += 2) {
                cmds.push(`${i === 0 ? 'M' : 'L'} ${pts[i]} ${pts[i + 1]}`);
              }
              return cmds.join(' ');
            })();

      const parsed = parseStraightSvgPath(d);
      if (parsed.hasCurves || parsed.segments.length === 0) continue;

      const dash = strokeDashArrayToPptx(cs.strokeDasharray);
      const hasStart = hasArrowMarker(cs.markerStart) || hasArrowMarker(node.getAttribute('marker-start'));
      const hasEnd = hasArrowMarker(cs.markerEnd) || hasArrowMarker(node.getAttribute('marker-end'));

      parsed.segments.forEach((seg, segIdx) => {
        const cx1 = mapper.clientX(seg.x1);
        const cy1 = mapper.clientY(seg.y1);
        const cx2 = mapper.clientX(seg.x2);
        const cy2 = mapper.clientY(seg.y2);
        const segReversed =
          (seg.orientation === 'horizontal' && cx2 < cx1) ||
          (seg.orientation === 'vertical' && cy2 < cy1);
        const segStart = segIdx === 0 && hasStart;
        const segEnd = segIdx === parsed.segments.length - 1 && hasEnd;

        rebuilt.push({
          id: nextId('dseg'),
          kind: 'line',
          x: round3(clamp(coords.toInX(Math.min(cx1, cx2)), 0, coords.widthIn)),
          y: round3(clamp(coords.toInY(Math.min(cy1, cy2)), 0, coords.heightIn)),
          w: seg.orientation === 'vertical' ? 0 : round3(Math.max(0.03, coords.toInW(Math.abs(cx2 - cx1)))),
          h: seg.orientation === 'horizontal' ? 0 : round3(Math.max(0.03, coords.toInH(Math.abs(cy2 - cy1)))),
          zIndex: nodeZ + segIdx * 0.0001,
          color: stroke.hex,
          alpha: stroke.alpha,
          widthPt: round2(clamp(strokeW * 0.75 * Math.min(mapper.scaleX, mapper.scaleY), 0.75, 5)),
          orientation: seg.orientation,
          dash,
          flipV: seg.orientation === 'diagonal' && (cx2 - cx1) * (cy2 - cy1) < 0,
          arrowStart: (segReversed ? segEnd : segStart) ? 'triangle' : 'none',
          arrowEnd: (segReversed ? segStart : segEnd) ? 'triangle' : 'none',
          label: 'Connector segment',
          sourceTag: 'svg-connector',
        });
      });
    } else if (tag === 'text') {
      if (!(node.textContent || '').trim()) continue;
      rebuilt.push(svgTextElement(win, node, nodeZ + 0.05, coords, options, nextId));
    }
  }

  // If rebuilding yielded nothing clean, fall back to crisp style-inlined 2x PNG
  if (rebuilt.length === 0) {
    warnings.push({
      slideIndex,
      level: 'warning',
      message: `Slide ${slideIndex + 1}: "${label}" had no convertible primitives. Embedded as crisp 2× PNG.`,
    });
    const imgEl: ImageElement = {
      id: nextId('svg'),
      kind: 'image',
      x: boxX,
      y: boxY,
      w: boxW,
      h: boxH,
      zIndex,
      dataUrl: '',
      alt: label,
      isSvg: true,
      objectFit: 'contain',
      label,
      sourceTag: 'svg',
    };
    attachPngSnapshot(imgEl, true);
    return { elements: [imgEl], pendingJobs, warnings, accountedFigures: allFigures };
  }

  return { elements: rebuilt, pendingJobs, warnings, accountedFigures: [] };
}
