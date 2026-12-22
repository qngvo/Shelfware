import type { Dash, Fill, Shadow, Stroke } from "../deck/types.ts";

/** Reads computed CSS values into the deck's own terms. */

const SOLID: Fill["alpha"] = 1;
const colorCache = new Map<string, Fill | null>();

function hex(...channels: number[]): string {
  return channels.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** null = fully see-through. Newer formats such as oklch() are drawn once and read back. */
export function readColor(css: string, opacity = 1): Fill | null {
  let color = colorCache.get(css);
  if (color === undefined) {
    color = parseRgb(css) ?? drawColor(css);
    if (color.alpha <= 0.01) color = null;
    colorCache.set(css, color);
  }
  if (!color) return null;
  const alpha = Math.round(color.alpha * opacity * 1000) / 1000;
  return alpha <= 0.01 ? null : { color: color.color, alpha };
}

function parseRgb(css: string): Fill | null {
  const match = css.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/);
  if (!match) return null;
  const alpha = match[4] === undefined ? SOLID : Number(match[4]) / (match[5] ? 100 : 1);
  return { color: hex(Number(match[1]), Number(match[2]), Number(match[3])), alpha };
}

function drawColor(css: string): Fill {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !CSS.supports("color", css)) return { color: "000000", alpha: 0 };
  context.fillStyle = css;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return { color: hex(r, g, b), alpha: a / 255 };
}

export function px(css: string): number {
  return Number.parseFloat(css) || 0;
}

export function readDash(style: string): Dash {
  if (style === "dashed") return "dash";
  if (style === "dotted") return "dot";
  return "solid";
}

export type Side = "Top" | "Right" | "Bottom" | "Left";
export const SIDES: Side[] = ["Top", "Right", "Bottom", "Left"];

export function readBorder(style: CSSStyleDeclaration, side: Side, ptPerPx: number, opacity: number): Stroke | null {
  const line = style.getPropertyValue(`border-${side.toLowerCase()}-style`);
  const width = px(style.getPropertyValue(`border-${side.toLowerCase()}-width`));
  if (width < 0.4 || line === "none" || line === "hidden") return null;
  const color = readColor(style.getPropertyValue(`border-${side.toLowerCase()}-color`), opacity);
  return color ? { ...color, widthPt: Math.max(0.25, width * ptPerPx), dash: readDash(line) } : null;
}

/** The first outer shadow. PowerPoint shows one shadow per shape. */
export function readShadow(css: string, ptPerPx: number, opacity: number): Shadow | null {
  if (!css || css === "none") return null;
  for (const part of css.split(/,(?![^(]*\))/)) {
    if (/\binset\b/.test(part)) continue;
    const lengths = (part.replace(/[a-z-]+\([^)]*\)|#[0-9a-f]+/gi, "").match(/-?[\d.]+px/g) ?? []).map(px);
    const color = readColor((part.match(/[a-z-]+\([^)]*\)|#[0-9a-f]+/i) ?? ["rgb(0,0,0)"])[0], opacity);
    const [x = 0, y = 0, blur = 0] = lengths;
    const offset = Math.hypot(x, y);
    if (!color || (offset < 0.5 && blur < 1)) continue;
    return {
      ...color,
      blurPt: Math.min(100, blur * ptPerPx),
      offsetPt: Math.min(100, offset * ptPerPx),
      angleDeg: Math.round((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
    };
  }
  return null;
}

/** Fonts that come with Office on both Windows and Mac. Text in these keeps its font. */
const OFFICE_FONTS = [
  "Arial", "Arial Narrow", "Calibri", "Calibri Light", "Cambria", "Candara", "Consolas", "Constantia", "Corbel",
  "Courier New", "Franklin Gothic Book", "Franklin Gothic Medium", "Garamond", "Georgia", "Palatino Linotype",
  "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana",
];
export const FONT_CHOICES = OFFICE_FONTS;

const SERIF = /serif|times|playfair|merriweather|lora|garamond|baskerville|caslon|didot|bodoni|fraunces|cormorant/i;
const MONO = /mono|courier|consol|menlo/i;

/** Web fonts are not on a banker's computer, so each becomes the closest Office font. */
export function officeFont(cssFamily: string): string {
  const names = cssFamily.split(",").map((name) => name.trim().replace(/^["']|["']$/g, ""));
  for (const name of names) {
    const known = OFFICE_FONTS.find((font) => font.toLowerCase() === name.toLowerCase());
    if (known) return known;
    if (/^helvetica( neue)?$/i.test(name)) return "Arial";
    if (MONO.test(name)) return "Consolas";
    if (SERIF.test(name) && !/sans/i.test(name)) return "Georgia";
    if (/condensed|narrow/i.test(name)) return "Arial Narrow";
    // Arial has nearly the same letter widths as Inter, DM Sans and similar, so lines break in the same places.
    if (name && !/^(ui-|system-ui|-apple-system|blinkmacsystemfont)/i.test(name)) return "Arial";
  }
  return "Arial";
}
