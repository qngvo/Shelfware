import type { NumberFormat, SlideElement } from "./types.ts";

export interface PrintedNumber extends NumberFormat {
  value: number;
}

const CURRENCY = "(?:US\\$|C\\$|A\\$|HK\\$|S\\$|[$€£¥₹])";
const UNIT = "(?:%|bps|pts?|pp|mm|mn|bn|tn|[kmbtx])";
const PRINTED = new RegExp(
  `^(${CURRENCY})?\\s*(\\d{1,3}(?:,\\d{3})+|\\d+)?(\\.\\d+)?(\\s?${UNIT})?$`,
  "i",
);

/**
 * Reads one printed figure: "$18.4M", "(3.0)", "$(3.0)M", "-2%", "11.2x", "1,250".
 * Returns null for anything that is not exactly one figure ("n.a.", "Q4 2026", "10 to 12").
 */
export function parsePrintedNumber(raw: string): PrintedNumber | null {
  const text = raw.trim().replace(/[\u2212\u2013]/g, "-").replace(/\u00a0/g, " ");
  const hasOpen = text.includes("(");
  const hasClose = text.includes(")");
  if (hasOpen !== hasClose) return null;

  const parentheses = hasOpen;
  let body = parentheses ? text.replace("(", "").replace(")", "") : text;
  if (/[()]/.test(body)) return null;

  const signs = body.match(/[+-]/g) ?? [];
  if (signs.length > 1 || (signs.length === 1 && parentheses)) return null;
  const minus = signs[0] === "-";
  if (signs.length === 1) {
    if (!new RegExp(`^${CURRENCY}?\\s*[+-]`, "i").test(body)) return null;
    body = body.replace(/[+-]\s*/, "");
  }

  const match = body.trim().match(PRINTED);
  if (!match || (!match[2] && !match[3])) return null;
  const magnitude = Number(`${(match[2] ?? "0").replace(/,/g, "")}${match[3] ?? ""}`);
  return {
    value: minus || parentheses ? -magnitude : magnitude,
    prefix: match[1] ?? "",
    suffix: match[4] ?? "",
    decimals: match[3] ? match[3].length - 1 : 0,
    parentheses,
  };
}

export function formatNumber(value: number, format: NumberFormat): string {
  const digits = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: format.decimals,
    maximumFractionDigits: Math.max(format.decimals, decimalsOf(value)),
  });
  const body = `${format.prefix}${digits}${format.suffix}`;
  if (value >= 0) return body;
  return format.parentheses ? `(${body})` : `-${body}`;
}

/** The same format as a PowerPoint/Excel number code, for example "$"#,##0.0"M";("$"#,##0.0"M"). */
export function numberFormatCode(format: NumberFormat): string {
  const quote = (text: string) => (text ? `"${text.replace(/"/g, "")}"` : "");
  const digits = `#,##0${format.decimals > 0 ? `.${"0".repeat(format.decimals)}` : ""}`;
  const body = `${quote(format.prefix)}${digits}${quote(format.suffix)}`;
  return `${body};${format.parentheses ? `(${body})` : `-${body}`}`;
}

export function decimalsOf(value: number): number {
  const text = String(Math.abs(value));
  return text.includes(".") && !text.includes("e") ? text.split(".")[1].length : 0;
}

/** A number with what stands around it, such as (3.0), $18.4M, 7.5x or Dec-26. Not a word with a number in it. */
export const isFigure = (word: string): boolean => {
  const letters = word.match(/\p{L}+/gu) ?? [];
  return /[\d\u2013\u2014-]/.test(word) && letters.length <= 2 && letters.every((group) => group.length <= 3);
};

/** Every figure in a text, written one way ("1,250.0" and "1250" are the same figure). */
export function figuresIn(text: string): string[] {
  return (text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []).map((token) => String(Number(token.replace(/,/g, ""))));
}

/** Every figure an element shows as real text or chart data. Pictures show none. */
export function figuresOnElement(element: SlideElement): string[] {
  switch (element.kind) {
    case "text":
      return element.runs.flatMap((run) => figuresIn(run.text));
    case "table":
      // A footnote mark is not a figure, and piece by piece "FY25" with mark 1 never reads as 251
      return element.rows.flat().flatMap((cell) =>
        cell.runs.flatMap((run) => (run.script && /^[\d\s+\-(),]*$/.test(run.text) ? [] : figuresIn(run.text))),
      );
    case "chart":
      return [
        ...element.categories.flatMap(figuresIn),
        ...element.series.flatMap((series) => {
          const { format } = series;
          return [
            ...figuresIn(series.name),
            ...series.values.flatMap((value) => figuresIn(format ? formatNumber(value, format) : String(value))),
          ];
        }),
      ];
    case "line":
    case "shape":
    case "image":
    case "blank":
      return [];
  }
}

/** Items in `expected` that `actual` does not contain, counting repeats. */
export function missingFigures(expected: string[], actual: string[]): string[] {
  const left = new Map<string, number>();
  for (const figure of actual) left.set(figure, (left.get(figure) ?? 0) + 1);
  return expected.filter((figure) => {
    const count = left.get(figure) ?? 0;
    if (count === 0) return true;
    left.set(figure, count - 1);
    return false;
  });
}
