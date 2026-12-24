import { mapFontFamily, parseCssColor, round2 } from './convertUtils.ts';
import { extractInlineRuns, isFontBold, paintsText, readTextColor, trimEdgeWhitespaceRuns } from './textRuns.ts';
import type { Bullet, NumberStyle, ParagraphLook, TextElement, TextRun } from './types.ts';

/**
 * Reads a list of the HTML as one text box. Every line must be where the HTML has it. If that is not sure, because the
 * items are cards or columns, or hold a badge or a picture, the answer is null and each item becomes a box of its own.
 */

/** Turns sizes of the HTML into sizes on the slide. */
export interface ListScale {
  win: Window;
  /** For the size of letters and the height of their lines. */
  lettersPt: (px: number) => number;
  /** For places and gaps. */
  roomPt: (px: number) => number;
  viewportW: number;
  slideWidthIn: number;
  scaleText: number;
}

/** One item, in pixels of the HTML. */
interface Item {
  runs: TextRun[];
  look: { level: number; bullet: BulletPx };
  isBold: boolean;
  textLeft: number;
  right: number;
  top: number;
  bottom: number;
  lineHeight: number;
  lines: number;
  textAlign: string;
  base: Pick<TextElement, 'fontFace' | 'fontSizePt' | 'color'>;
}
type BulletPx = { hang: number; color?: string } & ({ sign: string } | { numbers: NumberStyle; startAt?: number });

export interface ListBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  isOneLinePerItem: boolean;
  text: Pick<TextElement, 'runs' | 'paragraph' | 'lineSpacingPt' | 'fontFace' | 'fontSizePt' | 'color' | 'align' | 'bold'>;
}

const NUMBER_STYLES: Record<string, NumberStyle> = {
  decimal: '1', 'lower-alpha': 'a', 'lower-latin': 'a', 'upper-alpha': 'A', 'upper-latin': 'A', 'lower-roman': 'i', 'upper-roman': 'I',
};
const SIGNS: Record<string, string> = { disc: '•', circle: '◦', square: '▪' };
/** A sign that stands for itself. In front of a number, a minus, plus or dollar sign belongs to the number. */
const OWN_SIGN = /^(?![+−±<>≤≥=~])[\p{So}\p{Sm}\p{Pd}•·‣◦▪▸►›»✓✔]\ufe0f?$/u;
const OWN_PICTURES = 'img, svg, canvas, video, table, input, button, iframe, ul, ol';

const isList = (el: Element) => /^(ul|ol)$/i.test(el.tagName);
const isShown = (cs: CSSStyleDeclaration) => cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.02;
const drawsBox = (cs: CSSStyleDeclaration) =>
  !paintsText(cs) &&
  (Boolean(parseCssColor(cs.backgroundColor)) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' ||
    [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].some((width) => parseFloat(width) > 0));

/** The number that an item has in the HTML. */
export function ordinalOf(item: Element): number {
  const list = item.parentElement;
  let count = Number(list?.getAttribute('start') ?? 1) || 1;
  for (const each of list?.children ?? []) {
    if (each.tagName !== 'LI') continue;
    count = Number(each.getAttribute('value')) || count;
    if (each === item) break;
    count += 1;
  }
  return count;
}

/** A list starts to count at its first number, or where an item has a number of its own. */
function startOf(item: Element): number {
  const items = [...(item.parentElement?.children ?? [])].filter((each) => each.tagName === 'LI');
  const own = items.slice(0, items.indexOf(item) + 1).findLast((each) => Number(each.getAttribute('value')));
  return ordinalOf(own ?? items[0] ?? item);
}

/** A sign that the deck made itself, before the text: a letter such as "✓", or a small drawn dot. */
function ownSign(win: Window, item: Element): { el: Element; sign: string; color?: string } | null {
  const first = [...item.childNodes].find((node) => node.nodeType === Node.ELEMENT_NODE || node.textContent?.trim());
  if (!(first?.nodeType === Node.ELEMENT_NODE)) return null;
  const el = first as Element;
  const cs = win.getComputedStyle(el);
  const text = (el.textContent ?? '').trim();
  if (text) {
    const rest = (item.textContent ?? '').trim().slice(text.length).trim();
    if (!OWN_SIGN.test(text) || (/^\p{Pd}$/u.test(text) && /^[\d.,$€£¥(]/.test(rest)) || drawsBox(cs)) return null;
    return { el, sign: text, color: readTextColor(cs)?.hex };
  }
  const { width, height } = el.getBoundingClientRect();
  const limit = (parseFloat(win.getComputedStyle(item).fontSize) || 16) * 0.9;
  const fill = parseCssColor(cs.backgroundColor);
  if (el.children.length > 0 || !fill || width < 2 || height < 1 || width > limit || height > limit) return null;
  if (width > height * 1.6) return { el, sign: '–', color: fill.hex };
  if (height > width * 1.6) return null;
  const isRound = (parseFloat(cs.borderTopLeftRadius) || 0) >= width * 0.4 || cs.borderTopLeftRadius.endsWith('%');
  return { el, sign: isRound ? '•' : '▪', color: fill.hex };
}

function markerWidth(win: Window, cs: CSSStyleDeclaration, text: string): number {
  const context = win.document.createElement('canvas').getContext('2d');
  if (!context) return text.length * 8;
  context.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return context.measureText(text).width;
}

function readBullet(win: Window, item: Element, cs: CSSStyleDeclaration, own: ReturnType<typeof ownSign>, textLeft: number, textColor: string): BulletPx | null {
  const fontPx = parseFloat(cs.fontSize) || 16;
  if (own) {
    const { left, right } = own.el.getBoundingClientRect();
    if (right > textLeft + 1) return null;
    return { sign: own.sign, hang: textLeft - left, ...(own.color && own.color !== textColor ? { color: own.color } : {}) };
  }
  if (cs.display !== 'list-item' || cs.listStyleType === 'none' || cs.listStyleImage !== 'none') return null;
  const marker = parseCssColor(win.getComputedStyle(item, '::marker').color)?.hex;
  const color = marker && marker !== textColor ? { color: marker } : {};
  const numbers = NUMBER_STYLES[cs.listStyleType];
  if (!numbers) return SIGNS[cs.listStyleType] ? { sign: SIGNS[cs.listStyleType], hang: fontPx, ...color } : null;
  const startAt = startOf(item);
  // The widest number needs room, also when a few more items come
  const count = Math.max(9, startAt + (item.parentElement?.children.length ?? 0));
  const widest = numbers === '1' ? `${count}.` : numbers.toLowerCase() === 'i' ? 'viii.' : 'm.';
  return { numbers, hang: markerWidth(win, cs, widest) + fontPx * 0.35, ...(startAt !== 1 ? { startAt } : {}), ...color };
}

/** Where the letters are: the lines, from top to bottom, with the pieces in them. */
function linesOf(win: Window, nodes: Node[], fontPx: number): Array<{ middle: number; left: number; right: number; isTorn: boolean }> {
  const lines: Array<{ middle: number; rects: DOMRect[] }> = [];
  for (const node of nodes) {
    const range = win.document.createRange();
    const walker = win.document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text: Node | null = node.nodeType === Node.TEXT_NODE ? node : walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.textContent?.trim()) continue;
      range.selectNodeContents(text);
      for (const rect of range.getClientRects()) {
        if (rect.width < 0.5) continue;
        const middle = (rect.top + rect.bottom) / 2;
        const line = lines.find((each) => Math.abs(each.middle - middle) < fontPx * 0.5);
        if (line) line.rects.push(rect);
        else lines.push({ middle, rects: [rect] });
      }
    }
  }
  return lines
    .sort((a, b) => a.middle - b.middle)
    .map(({ middle, rects }) => {
      rects.sort((a, b) => a.left - b.left);
      return {
        middle,
        left: rects[0].left,
        right: Math.max(...rects.map((rect) => rect.right)),
        isTorn: rects.some((rect, i) => i > 0 && rect.left - rects[i - 1].right > fontPx),
      };
    });
}

function readItem(item: Element, level: number, scale: ListScale): Item | null {
  const { win } = scale;
  const cs = win.getComputedStyle(item);
  const isFlex = cs.display === 'flex';
  if (!(isFlex || cs.display === 'list-item' || cs.display === 'block') || drawsBox(cs)) return null;
  if (!['start', 'left', 'justify', '-webkit-auto'].includes(cs.textAlign)) return null;

  const own = ownSign(win, item);
  const content = [...item.childNodes].filter((node) => {
    if (node === own?.el || node.nodeType === Node.COMMENT_NODE) return false;
    return node.nodeType !== Node.ELEMENT_NODE ? Boolean(node.textContent) : !isList(node as Element);
  });
  if (isFlex && content.filter((node) => node.textContent?.trim()).length !== 1) return null;
  const inside = content.filter((node) => node.nodeType === Node.ELEMENT_NODE).flatMap((node) => [node as Element, ...(node as Element).querySelectorAll('*')]);
  if (inside.some((el) => el.matches(OWN_PICTURES) || drawsBox(win.getComputedStyle(el)) || ['absolute', 'fixed'].includes(win.getComputedStyle(el).position))) return null;

  const fontPx = parseFloat(cs.fontSize) || 16;
  const lines = linesOf(win, content, fontPx);
  if (lines.length === 0) return null;
  const textLeft = lines[0].left;
  if (lines.some((line) => line.isTorn || Math.abs(line.left - textLeft) > 1.5)) return null;

  const lineHeight = parseFloat(cs.lineHeight) || (lines.length > 1 ? (lines[lines.length - 1].middle - lines[0].middle) / (lines.length - 1) : fontPx * 1.15);
  if (lines.some((line, i) => i > 0 && Math.abs(line.middle - lines[i - 1].middle - lineHeight) > 1.5)) return null;

  const color = readTextColor(cs)?.hex ?? '0F172A';
  const bullet = readBullet(win, item, cs, own, textLeft, color);
  if (!bullet) return null;
  const decoration = cs.textDecorationLine || '';
  const base = { fontFace: mapFontFamily(cs.fontFamily), fontSizePt: scale.lettersPt(fontPx), color };
  const spacing = parseFloat(cs.letterSpacing);
  const inherited = {
    ...base,
    bold: isFontBold(cs.fontWeight),
    italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique',
    underline: decoration.includes('underline'),
    strike: decoration.includes('line-through'),
    letterSpacingPt: Math.abs(spacing) > 0.2 ? round2(spacing * 0.75) : undefined,
    textTransform: cs.textTransform || 'none',
  };
  const runs = content.flatMap((node, i): TextRun[] => {
    const own = extractInlineRuns(win, node, inherited, scale.viewportW, scale.slideWidthIn, scale.scaleText);
    // A block after loose text starts a new line
    const startsLine = i > 0 && node.nodeType === Node.ELEMENT_NODE && ['block', 'flex', 'grid'].includes(win.getComputedStyle(node as Element).display);
    return startsLine && own.length > 0 && content.slice(0, i).at(-1)?.nodeType === Node.TEXT_NODE && content[i - 1].textContent?.trim() ? [{ text: '', breakLine: true }, ...own] : own;
  });
  return {
    runs: trimEdgeWhitespaceRuns(runs).map((run) => (run.breakLine ? { ...run, paragraph: 'same' } : run)),
    look: { level, bullet },
    isBold: inherited.bold,
    textLeft,
    right: Math.max(item.getBoundingClientRect().right - (parseFloat(cs.paddingRight) || 0), ...lines.map((line) => line.right)),
    top: lines[0].middle - lineHeight / 2,
    bottom: lines[lines.length - 1].middle + lineHeight / 2,
    lineHeight,
    lines: lines.length,
    textAlign: cs.textAlign,
    base,
  };
}

function itemsOf(list: Element, level: number, scale: ListScale): Item[] | null {
  const items: Item[] = [];
  for (const child of list.children) {
    if (!isShown(scale.win.getComputedStyle(child))) continue;
    if (isList(child)) {
      const deeper = itemsOf(child, level + 1, scale);
      if (!deeper) return null;
      items.push(...deeper);
      continue;
    }
    const item = child.tagName === 'LI' ? readItem(child, level, scale) : null;
    if (!item) return null;
    items.push(item);
    for (const nested of [...child.children].filter((el) => isList(el) && isShown(scale.win.getComputedStyle(el)))) {
      const deeper = drawsBox(scale.win.getComputedStyle(nested)) ? null : itemsOf(nested, level + 1, scale);
      if (!deeper) return null;
      items.push(...deeper);
    }
  }
  return items;
}

/** One text box for these items. They must follow each other from top to bottom. */
function boxOfItems(items: Item[], { lettersPt, roomPt }: ListScale): ListBox | null {
  const [first] = items;
  const isInOrder = items.every((item, i) => i === 0 || item.top >= items[i - 1].bottom - 1);
  const isAligned = items.every((item) => {
    const sameLevel = items.find((other) => other.look.level === item.look.level)!;
    return Math.abs(sameLevel.textLeft - item.textLeft) <= 1.5 && item.textAlign === first.textAlign;
  });
  if (!isInOrder || !isAligned) return null;

  const left = Math.max(0, Math.min(...items.map((item) => item.textLeft - item.look.bullet.hang)));
  // From the top of one item to the top of the next, less the lines in between. So each item stays at its place
  const spaceAbove = (i: number) => roomPt(items[i].top - items[i - 1].top) - items[i - 1].lines * lettersPt(items[i - 1].lineHeight);
  const looks = items.map((item, i): ParagraphLook => {
    const { hang, ...sign } = item.look.bullet;
    const bullet: Bullet = { ...sign, hangPt: roomPt(Math.min(hang, item.textLeft - left)) };
    // The first one has no space above that counts. It gets the space of the next, for when a bullet is added before it
    const spacePt = items.length > 1 ? Math.round(spaceAbove(Math.max(1, i)) * 10) / 10 : 0;
    return {
      bullet,
      ...(item.look.level > 0 ? { level: item.look.level } : {}),
      leftPt: roomPt(item.textLeft - left),
      ...(spacePt > 0.2 ? { spaceBeforePt: spacePt } : {}),
      ...(Math.abs(item.lineHeight - first.lineHeight) > 0.1 ? { lineSpacingPt: lettersPt(item.lineHeight) } : {}),
    };
  });
  return {
    left,
    top: first.top,
    right: Math.max(...items.map((item) => item.right)),
    bottom: items[items.length - 1].bottom,
    isOneLinePerItem: items.every((item) => item.lines === 1),
    text: {
      ...first.base,
      // A run that is not bold does not say so, and would take it from the box
      bold: items.every((item) => item.isBold) || undefined,
      align: first.textAlign === 'justify' ? 'justify' : 'left',
      lineSpacingPt: lettersPt(first.lineHeight),
      paragraph: looks[0],
      runs: items.flatMap((item, i): TextRun[] => [...(i > 0 ? [{ text: '', breakLine: true, paragraph: looks[i] }] : []), ...item.runs]),
    },
  };
}

/** An item that gets a box of its own. It keeps the number that it has in the list. */
export function readLoneItem(el: Element, scale: ListScale): ListBox | null {
  const item = readItem(el, 0, scale);
  if (!item) return null;
  const { bullet } = item.look;
  return boxOfItems([{ ...item, look: { level: 0, bullet: 'numbers' in bullet ? { ...bullet, startAt: ordinalOf(el) } : bullet } }], scale);
}

export function readList(list: Element, scale: ListScale): ListBox | null {
  const items = itemsOf(list, 0, scale);
  return items && items.length > 0 ? boxOfItems(items, scale) : null;
}
