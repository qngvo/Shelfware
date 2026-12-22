import type { Paragraph, TextAlign, TextRun } from "../deck/types.ts";
import { officeFont, px, readColor } from "./css.ts";

/** Reads page text into paragraphs and measures where its lines sit. */

const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "LINK", "META", "TITLE"]);
export const SPEAKER_NOTES = "aside.notes, .speaker-notes, [data-speaker-notes]";

export function isSkipped(el: Element): boolean {
  return SKIP.has(el.tagName.toUpperCase()) || el.matches(SPEAKER_NOTES);
}

export function styleOf(el: Element): CSSStyleDeclaration {
  const view = el.ownerDocument.defaultView;
  if (!view) throw new Error("The page is closed.");
  return view.getComputedStyle(el);
}

export function isShown(el: Element): boolean {
  const style = styleOf(el);
  return style.display !== "none" && style.visibility === "visible" && Number(style.opacity) > 0.02;
}

/** Text nodes a reader can see, in reading order. */
export function visibleTextNodes(root: Node): Text[] {
  const found: Text[] = [];
  const visit = (node: Node, visible: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (visible && node.textContent?.trim()) found.push(node as Text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (isSkipped(el) || el.tagName.toLowerCase() === "defs") return;
    const style = styleOf(el);
    if (style.display === "none" || Number(style.opacity) <= 0.02) return;
    el.childNodes.forEach((child) => visit(child, style.visibility === "visible"));
  };
  visit(root, root.nodeType === Node.TEXT_NODE || styleOf(root as Element).visibility === "visible");
  return found;
}

/** null = turned by an angle that is not a quarter, which PowerPoint text boxes cannot show. */
export function turnOf(el: Element, stop: Element): "none" | "right" | "left" | null {
  let degrees = 0;
  for (let at: Element | null = el; at && at !== stop; at = at.parentElement) {
    const matrix = styleOf(at).transform.match(/^matrix\(([^)]+)\)/)?.[1].split(",").map(Number);
    if (matrix) degrees += (Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI;
  }
  if (styleOf(el).writingMode.startsWith("vertical")) degrees += 90;
  const turned = ((Math.round(degrees) % 360) + 360) % 360;
  if (turned <= 1 || turned >= 359) return "none";
  if (Math.abs(turned - 90) <= 1) return "right";
  if (Math.abs(turned - 270) <= 1) return "left";
  return null;
}

export interface MeasuredText {
  left: number;
  right: number;
  /** Top and bottom of the line boxes, not of the letters. */
  top: number;
  bottom: number;
  lines: number;
}

export function lineHeightOf(style: CSSStyleDeclaration): number | null {
  return style.lineHeight === "normal" ? null : px(style.lineHeight);
}

export function measureText(nodes: Text[], style: CSSStyleDeclaration): MeasuredText | null {
  const rects = nodes.flatMap((node) => {
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 1);
  });
  if (rects.length === 0) return null;

  const fontPx = px(style.fontSize) || 16;
  const middles: number[] = [];
  for (const rect of [...rects].sort((a, b) => b.height - a.height)) {
    const middle = rect.top + rect.height / 2;
    if (!middles.some((m) => Math.abs(m - middle) < fontPx * 0.6)) middles.push(middle);
  }
  middles.sort((a, b) => a - b);
  const lineHeight = lineHeightOf(style) ?? Math.max(...rects.map((r) => r.height));
  return {
    left: Math.min(...rects.map((r) => r.left)),
    right: Math.max(...rects.map((r) => r.right)),
    top: middles[0] - lineHeight / 2,
    bottom: middles[middles.length - 1] + lineHeight / 2,
    lines: middles.length,
  };
}

function transformed(text: string, transform: string): string {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  if (transform === "capitalize") return text.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
  return text;
}

/** Text painted with a gradient has no color of its own. Use the first color of the gradient. */
function colorOf(style: CSSStyleDeclaration, opacity: number) {
  const own = readColor(style.getPropertyValue("-webkit-text-fill-color") || style.color, opacity);
  if (own) return own;
  const first = style.backgroundImage.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\)/);
  return (first && readColor(first[0], opacity)) || { color: "000000", alpha: 1 };
}

function scriptOf(el: Element, style: CSSStyleDeclaration, stop: Element): TextRun["script"] {
  if (style.verticalAlign === "super") return "super";
  if (style.verticalAlign === "sub") return "sub";
  return el !== stop && el.parentElement ? scriptOf(el.parentElement, styleOf(el.parentElement), stop) : "normal";
}

function decorated(el: Element, line: string): boolean {
  for (let at: Element | null = el; at && at !== at.ownerDocument.body; at = at.parentElement) {
    if (styleOf(at).textDecorationLine.includes(line)) return true;
    if (styleOf(at).display !== "inline") return false;
  }
  return false;
}

export function runOf(node: Text, text: string, block: Element, ptPerPx: number, opacity: number): TextRun {
  const el = node.parentElement ?? block;
  const style = styleOf(el);
  const color = colorOf(style, opacity);
  const script = scriptOf(el, style, block);
  // PowerPoint makes raised text smaller by itself, so it needs the size of the text around it.
  const sizePx = px(script === "normal" ? style.fontSize : styleOf(block).fontSize);
  const href = el.closest("a[href]")?.getAttribute("href") ?? "";
  const spacing = px(style.letterSpacing);
  return {
    text: transformed(text, style.textTransform),
    font: officeFont(style.fontFamily),
    sizePt: Math.round(Math.max(1, sizePx * ptPerPx) * 10) / 10,
    color: color.color,
    alpha: color.alpha,
    bold: Number(style.fontWeight) >= 600,
    italic: style.fontStyle !== "normal",
    underline: decorated(el, "underline"),
    strike: decorated(el, "line-through"),
    script,
    letterSpacingPt: Math.round(spacing * ptPerPx * 100) / 100,
    link: /^(https?:|mailto:)/i.test(href) ? href : null,
  };
}

export function alignOf(style: CSSStyleDeclaration): TextAlign {
  if (style.display.includes("flex") && !style.flexDirection.startsWith("column")) {
    if (style.justifyContent === "center") return "center";
    if (/end|right/.test(style.justifyContent)) return "right";
  }
  if (style.display.includes("grid") && style.justifyItems === "center") return "center";
  if (/center/.test(style.textAlign)) return "center";
  if (/right|end/.test(style.textAlign)) return "right";
  return style.textAlign === "justify" ? "justify" : "left";
}

/**
 * The paragraphs inside one block. A line break or an inner block starts a new paragraph.
 * `leaveOut` skips parts that are drawn as their own objects.
 */
export function paragraphsOf(
  block: Element,
  ptPerPx: number,
  opacity: number,
  leaveOut: (el: Element) => boolean = () => false,
): Paragraph[] {
  const blockStyle = styleOf(block);
  const lineHeight = lineHeightOf(blockStyle);
  const paragraphs: TextRun[][] = [[]];
  const breakLine = () => {
    if (paragraphs[paragraphs.length - 1].length > 0) paragraphs.push([]);
  };

  const add = (node: Text, raw: string) => {
    const runs = paragraphs[paragraphs.length - 1];
    let text = raw.replace(/[\t\n\r\f ]+/g, " ");
    if (runs.length === 0 || runs[runs.length - 1].text.endsWith(" ")) text = text.replace(/^ /, "");
    if (text) runs.push(runOf(node, text, block, ptPerPx, opacity));
  };

  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text;
      const keepsBreaks = /^pre|break-spaces/.test(styleOf(text.parentElement ?? block).whiteSpace);
      if (!keepsBreaks) return add(text, text.data);
      text.data.split("\n").forEach((line, i) => {
        if (i > 0) breakLine();
        add(text, line);
      });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (isSkipped(el) || leaveOut(el) || el.tagName.toLowerCase() === "svg") return;
    if (el.tagName === "BR") return breakLine();
    const style = styleOf(el);
    if (style.display === "none" || style.visibility !== "visible") return;
    const isBlock = !/^(inline|contents)/.test(style.display);
    if (isBlock) breakLine();
    el.childNodes.forEach(visit);
    if (isBlock) breakLine();
  };
  block.childNodes.forEach(visit);

  return paragraphs
    .map((runs) => {
      const last = runs[runs.length - 1];
      if (last) last.text = last.text.trimEnd();
      return runs.filter((run) => run.text !== "");
    })
    .filter((runs) => runs.length > 0)
    .map((runs) => ({
      runs,
      align: alignOf(blockStyle),
      bullet: "none" as const,
      level: 0,
      lineSpacingPt: lineHeight === null ? null : Math.round(lineHeight * ptPerPx * 10) / 10,
      spaceAfterPt: 0,
    }));
}
