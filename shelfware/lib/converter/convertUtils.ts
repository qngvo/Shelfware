import type {
  AspectPreset,
  AspectRatioKey,
  DeckSummary,
  RgbaColor,
  ShadowStyle,
  SlideData,
  SplitMode,
} from './types.ts';

export const ASPECT_PRESETS: Record<AspectRatioKey, AspectPreset> = {
  '16:9': {
    key: '16:9',
    label: '16:9 Widescreen',
    widthIn: 13.333,
    heightIn: 7.5,
    viewportW: 1280,
    viewportH: 720,
  },
  '16:10': {
    key: '16:10',
    label: '16:10 Display',
    widthIn: 12.0,
    heightIn: 7.5,
    viewportW: 1280,
    viewportH: 800,
  },
  '4:3': {
    key: '4:3',
    label: '4:3 Standard',
    widthIn: 10.0,
    heightIn: 7.5,
    viewportW: 1024,
    viewportH: 768,
  },
};

const NAMED_COLORS: Record<string, string> = {
  white: 'FFFFFF',
  black: '000000',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  orange: 'FFA500',
  purple: '800080',
  gray: '808080',
  grey: '808080',
  silver: 'C0C0C0',
  navy: '000080',
  teal: '008080',
  cyan: '00FFFF',
  slate: '64748B',
};

const PPTX_FONT_MAP: Array<[RegExp, string]> = [
  [/jetbrains\s*mono|fira\s*code|ibm\s*plex\s*mono|courier|consolas|monospace/i, 'Consolas'],
  [/^times/i, 'Times New Roman'],
  [/^arial/i, 'Arial'],
  [/playfair|georgia|merriweather|lora|garamond|source\s*serif|(?<!sans-)serif/i, 'Georgia'],
  [/plus\s*jakarta|dm\s*sans|manrope|inter|helvetica|segoe|system-ui|sans-serif/i, 'Calibri'],
  [/outfit|poppins|montserrat|urbanist|bricolage/i, 'Arial'],
  [/calibri/i, 'Calibri'],
  [/verdana/i, 'Verdana'],
  [/trebuchet/i, 'Trebuchet MS'],
];

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function pxToInches(px: number, viewportPx: number, slideInches: number): number {
  if (!Number.isFinite(px) || viewportPx <= 0) return 0;
  return round3((px / viewportPx) * slideInches);
}

/**
 * Convert CSS pixel font size to PowerPoint points based on actual slide physical width.
 * At 1280px -> 13.333in (96 DPI), 1px === 0.75pt exactly.
 */
export function pxToPt(
  fontPx: number,
  viewportW: number,
  slideWidthIn: number,
  scaleText = 1
): number {
  if (!Number.isFinite(fontPx) || fontPx <= 0) return 12;
  const dpi = viewportW / slideWidthIn;
  const pt = (fontPx * 72) / dpi * scaleText;
  return round2(clamp(pt, 6, 160));
}

function byteToHex(value: number): string {
  return clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0').toUpperCase();
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

export function parseCssColor(raw: string | null | undefined): RgbaColor | null {
  if (!raw) return null;
  const color = raw.trim().toLowerCase();
  if (!color || color === 'transparent' || color === 'none' || color === 'inherit') {
    return null;
  }

  if (NAMED_COLORS[color]) {
    return { hex: NAMED_COLORS[color], alpha: 1 };
  }

  // Hex formats: #rgb, #rgba, #rrggbb, #rrggbbaa
  if (color.startsWith('#')) {
    const hexPart = color.slice(1);
    if (hexPart.length === 3) {
      const r = hexPart[0] + hexPart[0];
      const g = hexPart[1] + hexPart[1];
      const b = hexPart[2] + hexPart[2];
      return { hex: (r + g + b).toUpperCase(), alpha: 1 };
    }
    if (hexPart.length === 4) {
      const r = hexPart[0] + hexPart[0];
      const g = hexPart[1] + hexPart[1];
      const b = hexPart[2] + hexPart[2];
      const a = parseInt(hexPart[3] + hexPart[3], 16) / 255;
      if (a <= 0.004) return null;
      return { hex: (r + g + b).toUpperCase(), alpha: round3(a) };
    }
    if (hexPart.length === 6) {
      return { hex: hexPart.toUpperCase(), alpha: 1 };
    }
    if (hexPart.length === 8) {
      const a = parseInt(hexPart.slice(6, 8), 16) / 255;
      if (a <= 0.004) return null;
      return { hex: hexPart.slice(0, 6).toUpperCase(), alpha: round3(a) };
    }
  }

  // rgb() / rgba()
  const rgbMatch = color.match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith('%')
        ? parseFloat(rgbMatch[4]) / 100
        : parseFloat(rgbMatch[4]);
    }
    if (a <= 0.004) return null;
    return {
      hex: `${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`,
      alpha: round3(clamp(a, 0, 1)),
    };
  }

  // hsl() / hsla()
  const hslMatch = color.match(
    /^hsla?\(\s*([\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/
  );
  if (hslMatch) {
    const h = Number(hslMatch[1]);
    const s = Number(hslMatch[2]) / 100;
    const l = Number(hslMatch[3]) / 100;
    let a = 1;
    if (hslMatch[4] !== undefined) {
      a = hslMatch[4].endsWith('%')
        ? parseFloat(hslMatch[4]) / 100
        : parseFloat(hslMatch[4]);
    }
    if (a <= 0.004) return null;
    const [r, g, b] = hslToRgb(h, s, l);
    return {
      hex: `${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`,
      alpha: round3(clamp(a, 0, 1)),
    };
  }

  return readNewerColor(color);
}

const newerColors = new Map<string, RgbaColor | null>();

/** oklch(), lab(), color-mix() and others: let the browser draw the color once and read it back. */
function readNewerColor(color: string): RgbaColor | null {
  if (typeof document === 'undefined' || !/^[a-z-]+\(/.test(color) || !CSS.supports('color', color)) return null;
  let result = newerColors.get(color);
  if (result === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    result = a <= 1 ? null : { hex: `${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`, alpha: round3(a / 255) };
    newerColors.set(color, result);
  }
  return result;
}

export function mapFontFamily(cssFontFamily: string | null | undefined): string {
  if (!cssFontFamily) return 'Calibri';
  const fonts = cssFontFamily
    .split(',')
    .map((f) => f.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);

  // Check explicit known fonts first so user choices like Georgia/Consolas win cleanly
  for (const font of fonts) {
    for (const [pattern, mapped] of PPTX_FONT_MAP) {
      if (pattern.test(font)) return mapped;
    }
  }
  return fonts[0] || 'Calibri';
}

export function resolveShapeGeometry(
  borderRadiusPx: number,
  widthPx: number,
  heightPx: number
): { shapeType: 'rect' | 'roundRect' | 'oval'; rectRadius?: number } {
  const minDim = Math.max(1, Math.min(widthPx, heightPx));
  if (!Number.isFinite(borderRadiusPx) || borderRadiusPx <= 0.5) {
    return { shapeType: 'rect' };
  }
  // Perfect circle or capsule pill
  const isNearSquare = Math.abs(widthPx - heightPx) <= minDim * 0.12;
  if (isNearSquare && borderRadiusPx >= minDim * 0.45) {
    return { shapeType: 'oval' };
  }
  // PptxGenJS rectRadius is a fraction of the smaller side (0..0.5)
  const ratio = clamp(borderRadiusPx / minDim, 0.02, 0.5);
  return { shapeType: 'roundRect', rectRadius: round3(ratio) };
}

export function parseBoxShadow(cssShadow: string | null | undefined): ShadowStyle | undefined {
  if (!cssShadow || cssShadow === 'none') return undefined;
  // Take first non-inset shadow
  const parts = cssShadow.split(/,(?![^(]*\))/);
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith('inset')) continue;
    const colorMatch = trimmed.match(/(rgba?\([^)]+\)|hsla?\([^)]+\)|#[0-9a-fA-F]{3,8})/);
    const withoutColor = colorMatch ? trimmed.replace(colorMatch[0], '').trim() : trimmed;
    const nums = withoutColor.match(/-?[\d.]+px/g);
    if (!nums || nums.length < 2) continue;

    const ox = parseFloat(nums[0]);
    const oy = parseFloat(nums[1]);
    const blur = nums[2] ? parseFloat(nums[2]) : 0;
    const parsedColor = colorMatch ? parseCssColor(colorMatch[0]) : { hex: '0F172A', alpha: 0.18 };
    if (!parsedColor || parsedColor.alpha <= 0.01) continue;

    const offsetPx = Math.sqrt(ox * ox + oy * oy);
    if (offsetPx < 0.5 && blur < 2) continue;

    const angleRad = Math.atan2(oy, ox);
    const angleDeg = Math.round(((angleRad * 180) / Math.PI + 360) % 360);

    return {
      color: parsedColor.hex,
      opacity: round2(clamp(parsedColor.alpha, 0.04, 0.45)),
      blurPt: round2(clamp(blur * 0.75, 1, 20)),
      offsetPt: round2(clamp(offsetPx * 0.75, 0.5, 16)),
      angleDeg,
    };
  }
  return undefined;
}

export interface LinearGradientInfo {
  angleDeg: number;
  stops: Array<{ hex: string; alpha: number; positionPct: number }>;
  svgDataUrl: string;
}

export function parseLinearGradient(
  backgroundImage: string | null | undefined,
  width = 1280,
  height = 720
): LinearGradientInfo | null {
  if (!backgroundImage || !backgroundImage.includes('linear-gradient(')) return null;

  const startIdx = backgroundImage.indexOf('linear-gradient(');
  if (startIdx === -1) return null;

  let depth = 0;
  let endIdx = -1;
  for (let i = startIdx + 'linear-gradient('.length; i < backgroundImage.length; i++) {
    const ch = backgroundImage[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) {
        endIdx = i;
        break;
      }
      depth--;
    }
  }
  if (endIdx === -1) return null;

  const inner = backgroundImage.slice(startIdx + 'linear-gradient('.length, endIdx);
  const tokens = inner.split(/,(?![^(]*\))/).map((t) => t.trim()).filter(Boolean);
  if (tokens.length < 2) return null;

  let angleDeg = 180; // CSS default: to bottom
  let stopTokens = tokens;

  const first = tokens[0].toLowerCase();
  if (first.endsWith('deg')) {
    angleDeg = parseFloat(first);
    stopTokens = tokens.slice(1);
  } else if (first.startsWith('to ')) {
    const dirMap: Record<string, number> = {
      'to top': 0,
      'to top right': 45,
      'to right top': 45,
      'to right': 90,
      'to bottom right': 135,
      'to right bottom': 135,
      'to bottom': 180,
      'to bottom left': 225,
      'to left bottom': 225,
      'to left': 270,
      'to top left': 315,
      'to left top': 315,
    };
    angleDeg = dirMap[first] ?? 180;
    stopTokens = tokens.slice(1);
  }

  const stops: Array<{ hex: string; alpha: number; positionPct: number }> = [];
  stopTokens.forEach((tok, idx) => {
    const posMatch = tok.match(/([\d.]+)%\s*$/);
    const colorStr = posMatch ? tok.slice(0, posMatch.index).trim() : tok;
    const parsed = parseCssColor(colorStr);
    if (!parsed) return;
    const positionPct = posMatch
      ? clamp(parseFloat(posMatch[1]), 0, 100)
      : stopTokens.length === 1
        ? 0
        : round2((idx / (stopTokens.length - 1)) * 100);
    stops.push({ hex: parsed.hex, alpha: parsed.alpha, positionPct });
  });

  if (stops.length < 2) return null;

  // Compute SVG linearGradient vector from CSS angle (0deg = bottom->top, 90deg = left->right)
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const x1 = round2(50 - Math.cos(rad) * 50);
  const y1 = round2(50 - Math.sin(rad) * 50);
  const x2 = round2(50 + Math.cos(rad) * 50);
  const y2 = round2(50 + Math.sin(rad) * 50);

  const stopsXml = stops
    .map(
      (s) =>
        `<stop offset="${s.positionPct}%" stop-color="#${s.hex}" stop-opacity="${s.alpha}" />`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="0 0 ${Math.round(width)} ${Math.round(height)}"><defs><linearGradient id="g" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stopsXml}</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  return { angleDeg, stops, svgDataUrl };
}

export function computeObjectFitBox(
  naturalW: number,
  naturalH: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  fit: 'contain' | 'cover' | 'fill' = 'contain'
): { x: number; y: number; w: number; h: number } {
  if (naturalW <= 0 || naturalH <= 0 || boxW <= 0 || boxH <= 0 || fit === 'fill') {
    return { x: boxX, y: boxY, w: boxW, h: boxH };
  }
  const natRatio = naturalW / naturalH;
  const boxRatio = boxW / boxH;

  if (fit === 'contain') {
    if (natRatio > boxRatio) {
      const w = boxW;
      const h = w / natRatio;
      return { x: boxX, y: boxY + (boxH - h) / 2, w, h };
    }
    const h = boxH;
    const w = h * natRatio;
    return { x: boxX + (boxW - w) / 2, y: boxY, w, h };
  }

  // For cover, keep image centered inside box (PPTX renders exact aspect crop cleanly or bounds)
  return { x: boxX, y: boxY, w: boxW, h: boxH };
}

export function sanitizeExportFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-_\s]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const base = cleaned || 'shelfware-deck';
  return `${base.slice(0, 64)}.pptx`;
}

export function stripScriptsFromHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    // Only inside tags: in running text, "Phase one = $5M" must stay as it is
    .replace(/<[a-z][^>]*>/gi, (tag) => tag.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ''));
}

export function detectSlideCountHint(html: string, splitMode: SplitMode): number {
  const clean = stripScriptsFromHtml(html).trim();
  if (!clean) return 0;
  if (splitMode === 'single') return 1;
  if (splitMode === 'hr') {
    return clean.split(/<hr\b[^>]*\/?>/i).filter((chunk) => chunk.replace(/<[^>]+>/g, '').trim().length > 0).length || 1;
  }
  const classMatches = clean.match(/class\s*=\s*["'][^"']*\bslide\b[^"']*["']/gi);
  if (splitMode === 'class') return classMatches ? classMatches.length : 1;
  const sectionMatches = clean.match(/<section\b/gi);
  if (splitMode === 'section') return sectionMatches ? sectionMatches.length : 1;
  if (classMatches && classMatches.length > 0) return classMatches.length;
  if (sectionMatches && sectionMatches.length > 1) return sectionMatches.length;
  return 1;
}

export function computeDeckSummary(slides: SlideData[]): DeckSummary {
  const included = slides.filter((s) => !s.excluded);
  let totalElements = 0;
  let textCount = 0;
  let shapeCount = 0;
  let tableCount = 0;
  let chartCount = 0;
  let imageCount = 0;
  let lineCount = 0;
  let blankCount = 0;

  for (const slide of included) {
    for (const el of slide.elements) {
      if (el.hidden) continue;
      if (el.kind === 'blank') {
        blankCount++;
        continue;
      }
      totalElements++;
      if (el.kind === 'text') textCount++;
      else if (el.kind === 'shape') shapeCount++;
      else if (el.kind === 'table') tableCount++;
      else if (el.kind === 'chart') chartCount++;
      else if (el.kind === 'image') imageCount++;
      else if (el.kind === 'line') lineCount++;
    }
  }

  return {
    totalSlides: slides.length,
    includedSlides: included.length,
    totalElements,
    textCount,
    shapeCount,
    tableCount,
    chartCount,
    imageCount,
    lineCount,
    blankCount,
  };
}

export function formatHtmlPretty(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Preserve <style> blocks nicely while indenting structural tags
  const tokens = trimmed
    .replace(/>\s+</g, '>\n<')
    .split('\n');
  const voidTags = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
  let indent = 0;
  const out: string[] = [];

  for (const line of tokens) {
    const t = line.trim();
    if (!t) continue;
    const isClosing = /^<\//.test(t);
    if (isClosing) indent = Math.max(0, indent - 1);
    out.push(`${'  '.repeat(indent)}${t}`);
    const openMatch = t.match(/^<([a-zA-Z0-9-]+)(?:\s[^>]*)?>$/);
    const isSelfClosing = /\/>$/.test(t) || /<\/[^>]+>$/.test(t) || /^<!/.test(t);
    if (openMatch && !isSelfClosing && !voidTags.test(openMatch[1])) {
      indent++;
    }
  }

  return out.join('\n');
}

export function rgbToCss(color: RgbaColor | undefined): string {
  if (!color) return 'transparent';
  const r = parseInt(color.hex.slice(0, 2), 16);
  const g = parseInt(color.hex.slice(2, 4), 16);
  const b = parseInt(color.hex.slice(4, 6), 16);
  if (color.alpha >= 0.995) return `#${color.hex}`;
  return `rgba(${r}, ${g}, ${b}, ${color.alpha})`;
}

export interface SlideFitTransform {
  fitScale: number;
  offsetX: number;
  offsetY: number;
  renderedW: number;
  renderedH: number;
  ratioMismatch: boolean;
  suggestedAspectRatio?: AspectRatioKey;
}

/**
 * Picks the closest standard PowerPoint aspect ratio preset for an authored HTML slide size.
 */
export function suggestAspectRatioForSize(slideW: number, slideH: number): AspectRatioKey | undefined {
  if (!Number.isFinite(slideW) || !Number.isFinite(slideH) || slideW <= 0 || slideH <= 0) {
    return undefined;
  }
  const ratio = slideW / slideH;
  let bestKey: AspectRatioKey | undefined;
  let bestDiff = Infinity;
  for (const preset of Object.values(ASPECT_PRESETS)) {
    const presetRatio = preset.viewportW / preset.viewportH;
    const diff = Math.abs(ratio - presetRatio);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestKey = preset.key;
    }
  }
  return bestDiff <= 0.16 ? bestKey : undefined;
}

/**
 * Computes a uniform contain-fit scale and centering offset so an HTML slide preserves
 * its exact authored aspect ratio inside the target PPTX viewport without stretching or wrapping drift.
 */
export function computeSlideFitTransform(
  slideW: number,
  slideH: number,
  targetW: number,
  targetH: number
): SlideFitTransform {
  const safeW = Math.max(1, Number.isFinite(slideW) ? slideW : targetW);
  const safeH = Math.max(1, Number.isFinite(slideH) ? slideH : targetH);
  const safeTargetW = Math.max(1, targetW);
  const safeTargetH = Math.max(1, targetH);

  const isOversized = safeW > safeTargetW + 4 || safeH > safeTargetH + 4;
  const isFixedSmaller = safeW < safeTargetW - 24 && safeH < safeTargetH - 24;

  const fitScale =
    isOversized || isFixedSmaller
      ? Math.min(safeTargetW / safeW, safeTargetH / safeH)
      : 1;

  const renderedW = safeW * fitScale;
  const renderedH = safeH * fitScale;
  const offsetX = Math.max(0, (safeTargetW - renderedW) / 2);
  const offsetY = Math.max(0, (safeTargetH - renderedH) / 2);

  const srcRatio = safeW / safeH;
  const targetRatio = safeTargetW / safeTargetH;
  const ratioMismatch = safeH > 200 && Math.abs(srcRatio - targetRatio) > 0.08;
  const suggestedAspectRatio = ratioMismatch ? suggestAspectRatioForSize(safeW, safeH) : undefined;

  return {
    fitScale: round3(fitScale),
    offsetX: round2(offsetX),
    offsetY: round2(offsetY),
    renderedW: round2(renderedW),
    renderedH: round2(renderedH),
    ratioMismatch,
    suggestedAspectRatio,
  };
}

