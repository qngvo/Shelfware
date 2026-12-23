import { mapFontFamily, parseCssColor, pxToPt, round2 } from './convertUtils.ts';
import { scriptText } from './sourceText.ts';
import type { RgbaColor, TextRun } from './types.ts';

export const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'meta', 'link', 'title', 'head', 'template']);

export function normalizeWhitespace(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ').replace(/\s{2,}/g, ' ');
}

export function applyTextTransform(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') {
    return text.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return text;
}

export function isFontBold(fontWeight: string): boolean {
  const num = parseInt(fontWeight, 10);
  if (!Number.isNaN(num)) return num >= 600;
  return fontWeight === 'bold' || fontWeight === 'bolder';
}

export function parseDash(style: string): 'solid' | 'dash' | 'sysDot' {
  if (style === 'dashed') return 'dash';
  if (style === 'dotted') return 'sysDot';
  return 'solid';
}

/** Text painted with a color blend has no color of its own, so it takes the first color of the blend. */
export function readTextColor(cs: CSSStyleDeclaration): RgbaColor | null {
  const own = parseCssColor(cs.getPropertyValue('-webkit-text-fill-color') || cs.color);
  if (own || !paintsText(cs)) return own;
  const first = cs.backgroundImage.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\)/);
  return first ? parseCssColor(first[0]) : null;
}

export function paintsText(cs: CSSStyleDeclaration): boolean {
  return cs.getPropertyValue('-webkit-background-clip') === 'text' || cs.backgroundClip === 'text';
}

export function extractInlineRuns(
  win: Window,
  node: Node,
  inherited: {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    color: string;
    fontSizePt: number;
    fontFace: string;
    letterSpacingPt?: number;
    textTransform: string;
    hyperlink?: string;
  },
  viewportW: number,
  slideWidthIn: number,
  scaleText: number,
  isRoot = false
): TextRun[] {
  const runs: TextRun[] = [];

  if (node.nodeType === Node.TEXT_NODE) {
    const raw = node.textContent || '';
    if (!raw) return runs;
    const normalized = normalizeWhitespace(raw);
    if (!normalized) return runs;
    const raised = scriptText(node.parentElement?.tagName.toLowerCase() ?? '', normalized);
    const text = raised ?? applyTextTransform(normalized, inherited.textTransform);
    runs.push({
      text,
      bold: inherited.bold || undefined,
      italic: inherited.italic || undefined,
      underline: inherited.underline || undefined,
      strike: inherited.strike || undefined,
      color: inherited.color,
      fontSizePt: inherited.fontSizePt,
      fontFace: inherited.fontFace,
      letterSpacingPt: inherited.letterSpacingPt,
      hyperlink: inherited.hyperlink,
    });
    return runs;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return runs;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (SKIP_TAGS.has(tag)) return runs;

  if (tag === 'br') {
    runs.push({ text: '', breakLine: true });
    return runs;
  }

  const cs = win.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return runs;

  const colorParsed = readTextColor(cs);
  const fontPx = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing && cs.letterSpacing !== 'normal' ? parseFloat(cs.letterSpacing) : NaN;
  const textDec = cs.textDecorationLine || cs.textDecoration || '';
  const href = tag === 'a' ? (el as HTMLAnchorElement).getAttribute('href') || undefined : inherited.hyperlink;
  const safeHref = href && /^https?:\/\//i.test(href) ? href : undefined;

  const nextInherited = {
    bold: isFontBold(cs.fontWeight) || tag === 'strong' || tag === 'b',
    italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique' || tag === 'em' || tag === 'i',
    underline: textDec.includes('underline') || tag === 'u',
    strike: textDec.includes('line-through') || tag === 's' || tag === 'del',
    color: colorParsed ? colorParsed.hex : inherited.color,
    // A raised character is already small, so it needs the size of the text around it
    fontSizePt:
      scriptText(tag, el.textContent || '') !== null
        ? inherited.fontSizePt
        : pxToPt(fontPx, viewportW, slideWidthIn, scaleText),
    fontFace: mapFontFamily(cs.fontFamily),
    letterSpacingPt: Number.isFinite(lsPx) && Math.abs(lsPx) > 0.2 ? round2(lsPx * 0.75) : undefined,
    textTransform: cs.textTransform || inherited.textTransform,
    hyperlink: safeHref,
  };

  for (const child of Array.from(el.childNodes)) {
    runs.push(...extractInlineRuns(win, child, nextInherited, viewportW, slideWidthIn, scaleText, false));
  }

  if (!isRoot && (cs.display === 'block' || cs.display === 'flex' || cs.display === 'grid') && runs.length > 0) {
    runs.push({ text: '', breakLine: true });
  }

  return runs;
}

export function trimEdgeWhitespaceRuns(runs: TextRun[]): TextRun[] {
  const result = runs.map((r) => ({ ...r }));
  while (result.length > 0) {
    if (result[0].breakLine) {
      result.shift();
      continue;
    }
    result[0].text = result[0].text.replace(/^\s+/, '');
    if (result[0].text.length === 0) result.shift();
    else break;
  }
  while (result.length > 0) {
    const last = result[result.length - 1];
    if (last.breakLine) {
      result.pop();
      continue;
    }
    last.text = last.text.replace(/\s+$/, '');
    if (last.text.length === 0) result.pop();
    else break;
  }
  return result;
}
