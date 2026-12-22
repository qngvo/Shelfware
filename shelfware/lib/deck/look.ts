import type { Footer } from "./types.ts";

/** Drawing rules that the screen and the PowerPoint export share, so both show the same thing. */

/** One color in even steps toward white, for pie slices. */
export function shadesOf(color: string, count: number): string[] {
  const rgb = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16));
  return Array.from({ length: count }, (_, i) => {
    const mix = count > 1 ? (i / (count - 1)) * 0.7 : 0;
    return rgb.map((c) => Math.round(c + (255 - c) * mix).toString(16).padStart(2, "0")).join("").toUpperCase();
  });
}

export interface FooterLayout {
  y: number;
  h: number;
  left: number;
  right: number;
  textLeft: number;
}

export const FOOTER_FONT = { font: "Calibri", sizePt: 9 };
export const FOOTER_LOGO_IN = { w: 0.9, h: 0.26 };

export function footerLayout(footer: Footer, widthIn: number, heightIn: number): FooterLayout {
  const margin = 0.5;
  return {
    y: heightIn - 0.42, h: 0.28, left: margin, right: widthIn - margin,
    textLeft: footer.logo ? margin + FOOTER_LOGO_IN.w + 0.12 : margin,
  };
}
