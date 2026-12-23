import { clamp, mapFontFamily, parseCssColor, parseLinearGradient, pxToPt, round2 } from './convertUtils.ts';
import { SKIP_TAGS, applyTextTransform, isFontBold, paintsText, readTextColor } from './textRuns.ts';
import type { RgbaColor, TextRun } from './types.ts';

const NBSP = '\u00a0';
const BLOCK_DISPLAYS = new Set(['block', 'flex', 'grid', 'flow-root', 'list-item', 'table', 'table-row']);
const GRAPHIC_TAGS = new Set(['svg', 'img', 'canvas', 'table']);

export interface CellTextContext {
  win: Window;
  viewportW: number;
  slideWidthIn: number;
  textScale: number;
  isVisible: (el: Element) => boolean;
}

export interface CellText {
  runs: TextRun[];
  /** Icons, images, bars and inner tables. PowerPoint cells hold only text, so these go on top of the table. */
  graphics: Element[];
}

/** Mixes a see-through color with the color behind it. Table cells need solid colors. */
export function blendOver(color: RgbaColor, bgHex: string): string {
  if (color.alpha >= 1) return color.hex;
  return [0, 2, 4]
    .map((i) => {
      const fg = parseInt(color.hex.slice(i, i + 2), 16);
      const bg = parseInt(bgHex.slice(i, i + 2), 16);
      return Math.round(fg * color.alpha + bg * (1 - color.alpha))
        .toString(16)
        .padStart(2, '0');
    })
    .join('')
    .toUpperCase();
}

export function readOpacity(cs: CSSStyleDeclaration): number {
  const value = parseFloat(cs.opacity);
  return Number.isFinite(value) ? clamp(value, 0, 1) : 1;
}

/** Background color of an element. A gradient becomes its color at one point (0..1 across and down). */
export function readBackground(cs: CSSStyleDeclaration, atX = 0.5, atY = 0.5): RgbaColor | null {
  if (paintsText(cs)) return null;
  const gradient = parseLinearGradient(cs.backgroundImage);
  if (!gradient) return parseCssColor(cs.backgroundColor);
  const rad = ((gradient.angleDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const length = Math.abs(dx) + Math.abs(dy);
  const pos = 50 + (((atX - 0.5) * dx + (atY - 0.5) * dy) / length) * 100;
  const { stops } = gradient;
  const next = stops.findIndex((s) => s.positionPct >= pos);
  if (next === -1) return stops[stops.length - 1];
  if (next === 0) return stops[0];
  const [a, b] = [stops[next - 1], stops[next]];
  const share = (pos - a.positionPct) / Math.max(0.01, b.positionPct - a.positionPct);
  return {
    hex: blendOver({ hex: b.hex, alpha: share }, a.hex),
    alpha: a.alpha + (b.alpha - a.alpha) * share,
  };
}

/** Quoted text from CSS such as ::before { content: "$" }. */
function readGeneratedText(content: string): string {
  if (!content || !/^["']/.test(content)) return '';
  return content.replace(/\s*\/\s*["'][^"']*["']\s*$/, '').replace(/^(["'])([\s\S]*)\1$/, '$2').replace(/\\(["'\\])/g, '$1');
}

function readFormValue(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') return (el as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? '';
  const input = el as HTMLInputElement;
  if (input.type === 'checkbox' || input.type === 'radio') return input.checked ? '☑' : '☐';
  if (input.type === 'hidden') return '';
  return input.value || input.placeholder || '';
}

/**
 * Reads a table cell as styled pieces of text, keeping lines, bold, colors, sizes and footnote marks.
 * Set isInset when the element is a label or icon inside the cell and not the cell itself.
 */
export function readCellText(ctx: CellTextContext, cell: Element, cellBgHex: string, isInset = false): CellText {
  const { win } = ctx;
  const lines: TextRun[][] = [[]];
  const graphics: Element[] = [];
  const spacers = new Set<TextRun>();

  const line = () => lines[lines.length - 1];
  const newLine = () => {
    if (line().length > 0) lines.push([]);
  };

  interface Inherited {
    opacity: number;
    bgHex: string;
    highlight?: string;
    hyperlink?: string;
    underline: boolean;
    strike: boolean;
    script?: 'super' | 'sub';
    baseFontPx?: number;
    listDepth: number;
  }

  const styleOf = (cs: CSSStyleDeclaration, inh: Inherited): Omit<TextRun, 'text'> => {
    const color = readTextColor(cs) ?? { hex: '0F172A', alpha: 1 };
    const fontPx = inh.baseFontPx ?? (parseFloat(cs.fontSize) || 14);
    const spacingPx = parseFloat(cs.letterSpacing);
    return {
      bold: isFontBold(cs.fontWeight) || undefined,
      italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique' || undefined,
      underline: inh.underline || undefined,
      strike: inh.strike || undefined,
      color: blendOver({ hex: color.hex, alpha: color.alpha * inh.opacity }, inh.bgHex),
      fontSizePt: pxToPt(fontPx, ctx.viewportW, ctx.slideWidthIn, ctx.textScale),
      fontFace: mapFontFamily(cs.fontFamily),
      letterSpacingPt:
        Number.isFinite(spacingPx) && Math.abs(spacingPx) > 0.2 ? round2(spacingPx * 0.75 * ctx.textScale) : undefined,
      hyperlink: inh.hyperlink,
      highlight: inh.highlight,
      script: inh.script,
    };
  };

  const pushText = (raw: string, cs: CSSStyleDeclaration, inh: Inherited) => {
    const space = cs.whiteSpace || 'normal';
    const keepBreaks = /^(pre|pre-wrap|pre-line|break-spaces)$/.test(space);
    const keepSpaces = keepBreaks && space !== 'pre-line';
    raw.replace(/\r\n?/g, '\n')
      .split(keepBreaks ? '\n' : /$^/)
      .forEach((part, i) => {
        if (i > 0) lines.push([]);
        const text = keepSpaces
          ? part.replace(/\t/g, NBSP.repeat(4)).replace(/ {2}/g, NBSP.repeat(2)).replace(/^ /, NBSP)
          : part.replace(/[ \t\n\f]+/g, ' ');
        if (text) line().push({ text: applyTextTransform(text, cs.textTransform), ...styleOf(cs, inh) });
      });
  };

  const pushGenerated = (el: Element, which: '::before' | '::after', inh: Inherited) => {
    const cs = win.getComputedStyle(el, which);
    if (cs.display === 'none' || cs.position === 'absolute') return;
    const text = readGeneratedText(cs.content);
    if (text) pushText(text, cs, inh);
  };

  const pushGraphic = (el: Element, cs: CSSStyleDeclaration, inh: Inherited) => {
    graphics.push(el);
    if (!cs.display.startsWith('inline')) return;
    // Leave a gap in the text as wide as the icon that will sit there.
    const rect = el.getBoundingClientRect();
    const parentCs = win.getComputedStyle(el.parentElement ?? cell);
    const spacePx = (parseFloat(parentCs.fontSize) || 14) * 0.23;
    const widthPx = rect.width + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
    const spacer: TextRun = {
      text: NBSP.repeat(clamp(Math.round(widthPx / spacePx), 1, 60)),
      ...styleOf(parentCs, inh),
    };
    spacers.add(spacer);
    line().push(spacer);
  };

  const readChildren = (el: Element, cs: CSSStyleDeclaration, inh: Inherited) => {
    pushGenerated(el, '::before', inh);
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3) pushText(child.textContent || '', cs, inh);
      else if (child.nodeType === 1) readElement(child as Element, inh);
    }
    pushGenerated(el, '::after', inh);
  };

  const readElement = (el: Element, parent: Inherited) => {
    const tag = el.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return;
    if (tag === 'br') {
      lines.push([]);
      return;
    }
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || !ctx.isVisible(el)) return;

    const ownBg = readBackground(cs);
    const hasBorder = ['top', 'right', 'bottom', 'left'].some(
      (side) =>
        !/^(none|hidden|)$/.test(cs.getPropertyValue(`border-${side}-style`)) &&
        parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0
    );
    const hasText = (el.textContent || '').trim() !== '';
    const isFormField = tag === 'input' || tag === 'select' || tag === 'textarea';
    const isBlock = BLOCK_DISPLAYS.has(cs.display);
    const rect = el.getBoundingClientRect();
    const isEmptyBox = !hasText && !isFormField && Boolean(ownBg || hasBorder) && rect.width >= 1 && rect.height >= 1;

    if (GRAPHIC_TAGS.has(tag) || isEmptyBox) {
      if (isBlock) newLine();
      pushGraphic(el, cs, parent);
      if (isBlock) newLine();
      return;
    }

    const opacity = parent.opacity * readOpacity(cs);
    const bgHex = ownBg ? blendOver({ hex: ownBg.hex, alpha: ownBg.alpha * opacity }, parent.bgHex) : parent.bgHex;
    const decoration = cs.textDecorationLine || cs.textDecoration || '';
    const href = tag === 'a' ? el.getAttribute('href') || '' : '';
    const script = cs.verticalAlign === 'super' ? 'super' : cs.verticalAlign === 'sub' ? 'sub' : undefined;
    const inh: Inherited = {
      opacity,
      bgHex,
      highlight: ownBg ? bgHex : parent.highlight,
      hyperlink: /^https?:\/\//i.test(href) ? href : parent.hyperlink,
      underline: parent.underline || decoration.includes('underline'),
      strike: parent.strike || decoration.includes('line-through'),
      script: script ?? parent.script,
      // PowerPoint shrinks footnote marks by itself, so give it the size of the text around them.
      baseFontPx: script
        ? parseFloat(win.getComputedStyle(el.parentElement ?? cell).fontSize) || undefined
        : parent.baseFontPx,
      listDepth: parent.listDepth + (tag === 'ul' || tag === 'ol' ? 1 : 0),
    };

    if (isBlock) newLine();
    if (isFormField) {
      pushText(readFormValue(el), cs, inh);
    } else {
      if (cs.display === 'list-item' && cs.listStyleType !== 'none') {
        const list = el.parentElement;
        const items = list ? Array.from(list.children).filter((c) => c.tagName === el.tagName) : [];
        const first = parseInt(list?.getAttribute('start') || '1', 10) || 1;
        const mark = list?.tagName.toLowerCase() === 'ol' ? `${first + items.indexOf(el)}.` : '•';
        line().push({ text: NBSP.repeat(4 * Math.max(0, inh.listDepth - 1)) + mark + ' ', ...styleOf(cs, inh) });
      }
      readChildren(el, cs, inh);
    }
    if (isBlock) newLine();
  };

  const cellCs = win.getComputedStyle(cell);
  const cellDecoration = cellCs.textDecorationLine || cellCs.textDecoration || '';
  const start: Inherited = {
    opacity: (isInset ? 1 : readOpacity(cellCs)) * (cell.parentElement ? readOpacity(win.getComputedStyle(cell.parentElement)) : 1),
    bgHex: cellBgHex,
    underline: cellDecoration.includes('underline'),
    strike: cellDecoration.includes('line-through'),
    listDepth: 0,
  };
  if (isInset) readElement(cell, start);
  else readChildren(cell, cellCs, start);

  return { runs: joinLines(lines.map((l) => tidyLine(l, spacers))), graphics };
}

/** Drops the spaces that a browser would not show. A non-breaking space is always kept. */
function tidyLine(line: TextRun[], spacers: Set<TextRun>): TextRun[] {
  if (line.every((run) => spacers.has(run) || /^ *$/.test(run.text))) return [];
  const out: TextRun[] = [];
  for (const run of line) {
    const previous = out[out.length - 1];
    const text = !previous || / $/.test(previous.text) ? run.text.replace(/^ +/, '') : run.text;
    if (text) out.push({ ...run, text });
  }
  while (out.length > 0) {
    const last = out[out.length - 1];
    last.text = last.text.replace(/ +$/, '');
    if (last.text) break;
    out.pop();
  }
  return out;
}

function joinLines(lines: TextRun[][]): TextRun[] {
  while (lines.length > 0 && lines[0].length === 0) lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].length === 0) lines.pop();
  return lines.flatMap((line, i) => {
    if (i === lines.length - 1) return line;
    if (line.length === 0) return [{ text: '', breakLine: true }];
    return [...line.slice(0, -1), { ...line[line.length - 1], breakLine: true }];
  });
}
