import { figuresIn } from "../deck/numbers.ts";
import {
  NO_INSETS,
  newId,
  type BoxElement,
  type Dash,
  type LineElement,
  type SlideElement,
  type Stroke,
  type TextRun,
} from "../deck/types.ts";
import { officeFont, px, readColor } from "./css.ts";
import { drawSvg } from "./picture.ts";
import { barsOnOneBaseline, readChart, type DrawnBar, type DrawnLine, type DrawnText } from "./read-chart.ts";
import { isShown, styleOf, visibleTextNodes } from "./read-text.ts";
import type { Frame } from "./frame.ts";

/** Turns an inline SVG into a real chart, editable shapes, or an exact picture, in that order of preference. */

export interface SvgReading {
  elements: SlideElement[];
  /** Said to the user, about the element with this id. */
  notes: { elementId: string; message: string }[];
  /** Figures left out on purpose, or visible only inside a picture. */
  accounted: string[];
}

interface SvgText extends DrawnText {
  run: TextRun;
  align: "left" | "center" | "right";
  turn: BoxElement["turn"] | null;
  source: Element;
}

interface Point {
  x: number;
  y: number;
}

const CHART_WORDS = /\b(chart|graph|plot|histogram|donut|doughnut|pie)\b/i;
const DRAWING_WORDS = /\b(diagram|flow|flowchart|process|architecture|org|map|icon|logo|timeline)\b/i;
const NEEDS_PICTURE = "linearGradient, radialGradient, filter, mask, clipPath, pattern, image, foreignObject";
const MAX_SHAPES = 200;

function toScreen(el: SVGGraphicsElement, x: number, y: number): Point {
  const matrix = el.getScreenCTM();
  return matrix ? new DOMPoint(x, y).matrixTransform(matrix) : { x, y };
}

function numberAttribute(el: Element, name: string): number {
  return px(el.getAttribute(name) ?? "0");
}

/** End points of each path step. Curves keep their end points; `curved` says they were there. */
export function pathPoints(d: string): { points: Point[]; curved: boolean; arcs: boolean; closed: boolean; parts: number } {
  const steps = d.match(/[a-z][^a-z]*/gi) ?? [];
  const sizes: Record<string, number> = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7 };
  const points: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  let start = at;
  let parts = 0;
  for (const step of steps) {
    const letter = step[0].toLowerCase();
    const relative = step[0] === letter;
    if (letter === "z") {
      at = start;
      continue;
    }
    const size = sizes[letter];
    if (!size) continue;
    const values = (step.slice(1).match(/-?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    for (let i = 0; i + size <= values.length; i += size) {
      const end = values.slice(i, i + size);
      const base = relative ? at : { x: 0, y: 0 };
      if (letter === "h") at = { x: base.x + end[0], y: at.y };
      else if (letter === "v") at = { x: at.x, y: base.y + end[0] };
      else at = { x: base.x + end[size - 2], y: base.y + end[size - 1] };
      if (letter === "m" && i === 0) {
        start = at;
        parts += 1;
      }
      points.push(at);
    }
  }
  return { points, curved: /[csqta]/i.test(d), arcs: /a/i.test(d), closed: /z/i.test(d), parts };
}

function outlineOf(el: SVGGraphicsElement): { points: Point[]; curved: boolean; arcs: boolean; closed: boolean; parts: number } {
  if (el.tagName === "path") {
    const path = pathPoints(el.getAttribute("d") ?? "");
    return { ...path, points: path.points.map((p) => toScreen(el, p.x, p.y)) };
  }
  const values = (el.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number);
  const points: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) points.push(toScreen(el, values[i], values[i + 1]));
  return { points, curved: false, arcs: false, closed: el.tagName === "polygon", parts: 1 };
}

function isDrawn(el: Element, svg: SVGSVGElement): boolean {
  if (el.closest("defs, marker, clipPath, mask, pattern, symbol")) return false;
  for (let at: Element | null = el; at && at !== svg; at = at.parentElement) if (!isShown(at)) return false;
  return true;
}

function readTexts(svg: SVGSVGElement, frame: Frame, opacity: number): SvgText[] {
  return [...svg.querySelectorAll("text")]
    .filter((el) => isDrawn(el, svg))
    .flatMap((el) => {
      const rows = [...el.querySelectorAll("tspan")].filter((t) => t.hasAttribute("dy") || t.hasAttribute("y"));
      const parts: SVGTextContentElement[] = rows.length > 1 ? rows : [el];
      return parts.flatMap((part) => {
        const value = (part.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!value) return [];
        const style = styleOf(part);
        const rect = part.getBoundingClientRect();
        const matrix = part.getScreenCTM();
        const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
        const color = readColor(style.fill, opacity * Number(style.fillOpacity)) ?? { color: "000000", alpha: 1 };
        const anchor = style.textAnchor;
        return [
          {
            text: value,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            w: rect.width,
            h: rect.height,
            align: anchor === "middle" ? ("center" as const) : anchor === "end" ? ("right" as const) : ("left" as const),
            turn: matrix ? quarterTurn(matrix) : ("none" as const),
            source: el,
            run: {
              text: value,
              font: officeFont(style.fontFamily),
              sizePt: Math.round(px(style.fontSize) * scale * frame.ptPerPx * 10) / 10,
              color: color.color,
              alpha: color.alpha,
              bold: Number(style.fontWeight) >= 600,
              italic: style.fontStyle !== "normal",
              underline: false,
              strike: false,
              script: "normal" as const,
              letterSpacingPt: 0,
              link: null,
            },
          },
        ];
      });
    });
}

function quarterTurn({ a, b }: DOMMatrix): BoxElement["turn"] | null {
  if (Math.abs(b) < 0.02 * Math.abs(a)) return "none";
  if (Math.abs(a) < 0.02 * Math.abs(b)) return b > 0 ? "right" : "left";
  return null;
}

function strokeOf(el: Element, frame: Frame, opacity: number): Stroke | null {
  const style = styleOf(el);
  const color = readColor(style.stroke, opacity * Number(style.strokeOpacity));
  if (style.stroke === "none" || !color) return null;
  const matrix = (el as SVGGraphicsElement).getScreenCTM();
  const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
  const dashes = style.strokeDasharray === "none" ? [] : style.strokeDasharray.split(/[\s,]+/).map(px);
  const dash: Dash = dashes.length === 0 ? "solid" : dashes[0] <= 2.5 ? "dot" : "dash";
  return { ...color, widthPt: Math.max(0.25, px(style.strokeWidth) * scale * frame.ptPerPx), dash };
}

function fillOf(el: Element, opacity: number) {
  const style = styleOf(el);
  return style.fill === "none" ? null : readColor(style.fill, opacity * Number(style.fillOpacity));
}

function textBox(text: SvgText, frame: Frame, name = text.text): BoxElement {
  const place = frame.place({ left: text.x - text.w / 2, top: text.y - text.h / 2, width: text.w, height: text.h });
  return {
    id: newId(), name: name.slice(0, 40), hidden: false, kind: "box", ...place,
    shape: "rect", radiusIn: 0, fill: null, fillPicture: null, border: null, shadow: null,
    paragraphs: [{ runs: [text.run], align: text.align, bullet: "none", level: 0, lineSpacingPt: null, spaceAfterPt: 0 }],
    valign: "middle", wrap: false, insetPt: NO_INSETS, turn: text.turn ?? "none",
  };
}

function shapesIn(svg: SVGSVGElement): SVGGraphicsElement[] {
  return [
    ...svg.querySelectorAll<SVGGraphicsElement>("rect, circle, ellipse, line, polyline, polygon, path, text"),
  ].filter((el) => isDrawn(el, svg));
}

function titleOf(svg: SVGSVGElement): string {
  return (
    svg.getAttribute("aria-label") || svg.querySelector(":scope > title")?.textContent?.trim() ||
    svg.getAttribute("data-title") || ""
  );
}

export async function readSvg(svg: SVGSVGElement, frame: Frame, opacity: number): Promise<SvgReading> {
  const rect = svg.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return { elements: [], notes: [], accounted: [] };
  const title = titleOf(svg);
  const hint = `${title} ${svg.getAttribute("class") ?? ""} ${svg.id} ${svg.hasAttribute("data-chart") ? "chart" : ""}`
    .replace(/[-_]/g, " ");
  const texts = readTexts(svg, frame, opacity);
  const shapes = shapesIn(svg);
  const place = frame.place(rect);
  const figures = visibleTextNodes(svg).flatMap((node) => figuresIn(node.data));

  const parts = chartParts(svg, shapes, rect);
  const isChart =
    !DRAWING_WORDS.test(hint) &&
    (CHART_WORDS.test(hint) || (barsOnOneBaseline(parts.bars) >= 3 && differentHeights(parts.bars) && figures.length >= 2));

  if (isChart) {
    const name = title || "Chart";
    const reading = parts.unknown
      ? { ok: false as const, reason: parts.unknown }
      : readChart({ bars: parts.bars, lines: parts.lines, texts });
    if (reading.ok) {
      const id = newId();
      const pad = 10;
      const area = {
        left: Math.max(rect.left, reading.area.x - pad),
        top: Math.max(rect.top, reading.area.y - pad),
        right: Math.min(rect.right, reading.area.x + reading.area.w + pad),
        bottom: Math.min(rect.bottom, reading.area.y + reading.area.h + pad),
      };
      const kept = reading.leftover as SvgText[];
      return {
        elements: [
          {
            id, name, hidden: false, kind: "chart",
            chart: { ...reading.chart, font: texts[0]?.run.font ?? "Calibri" },
            ...frame.place({ left: area.left, top: area.top, width: area.right - area.left, height: area.bottom - area.top }),
          },
          ...kept.map((text) => textBox(text, frame)),
        ],
        notes: reading.seriesNamed
          ? []
          : [{ elementId: id, message: `"${name}" has more than one series, but no names were printed. Name them in the chart data.` }],
        accounted: reading.axis.flatMap((text) => figuresIn(text.text)),
      };
    }
    const id = newId();
    return {
      elements: [
        { id, name, hidden: false, kind: "unreadChart", ...place, picture: await drawSvg(svg), reason: reading.reason, usePicture: false },
      ],
      notes: [{ elementId: id, message: `The numbers in "${name}" could not all be read, so it is left blank. ${reading.reason}` }],
      accounted: figures,
    };
  }

  const editable = editableShapes(svg, shapes, texts, frame, opacity);
  if (editable) return { elements: editable, notes: [], accounted: [] };

  const id = newId();
  const words = texts.map((t) => t.text).join(" ");
  return {
    elements: [{ id, name: title || "Drawing", hidden: false, kind: "image", ...place, src: await drawSvg(svg) }],
    notes: words
      ? [{ elementId: id, message: `"${title || words.slice(0, 40)}" is too complex to rebuild, so it is an exact picture. Its text cannot be edited in PowerPoint.` }]
      : [],
    accounted: figures,
  };
}

function differentHeights(bars: DrawnBar[]): boolean {
  const heights = bars.map((b) => b.h);
  return Math.max(...heights) - Math.min(...heights) > 6;
}

/** Sorts the drawn shapes into bars and lines. `unknown` = something is there that the reader has no rule for. */
function chartParts(svg: SVGSVGElement, shapes: SVGGraphicsElement[], frame: DOMRect) {
  const bars: DrawnBar[] = [];
  const lines: DrawnLine[] = [];
  const dots: DrawnBar[] = [];
  let unknown: string | null = svg.querySelector("foreignObject, image") ? "It contains parts that are not shapes." : null;

  for (const el of shapes) {
    const rect = el.getBoundingClientRect();
    const fill = fillOf(el, 1);
    const stroke = strokeOf(el, { ptPerPx: 1 } as Frame, 1);
    if (el.tagName === "text") continue;
    if (el.tagName === "rect") {
      const isBackground = rect.width > frame.width * 0.8 && rect.height > frame.height * 0.7;
      if (fill && !isBackground && rect.height > 0.5) {
        bars.push({ x: rect.left, y: rect.top, w: rect.width, h: rect.height, color: fill.color });
      }
    } else if (el.tagName === "circle" || el.tagName === "ellipse") {
      dots.push({ x: rect.left, y: rect.top, w: rect.width, h: rect.height, color: (fill ?? stroke)?.color ?? "000000" });
    } else if (el.tagName === "line") {
      const from = toScreen(el, numberAttribute(el, "x1"), numberAttribute(el, "y1"));
      const to = toScreen(el, numberAttribute(el, "x2"), numberAttribute(el, "y2"));
      const level = Math.abs(from.y - to.y) < 1;
      const upright = Math.abs(from.x - to.x) < 1;
      if (level && Math.abs(from.x - to.x) <= 48 && stroke) {
        lines.push({ points: [from, to], color: stroke.color, name: null, filled: false, swatch: true });
      } else if (!level && !upright) {
        unknown ??= "It has sloping lines that are not a data series.";
      }
    } else {
      const outline = outlineOf(el);
      if (outline.arcs && fill) unknown ??= "Pie and ring charts cannot be read yet.";
      const straight =
        outline.points.every((p) => Math.abs(p.y - outline.points[0].y) < 1) ||
        outline.points.every((p) => Math.abs(p.x - outline.points[0].x) < 1);
      const isRule = outline.points.length <= 2 && straight;
      const isAxisCorner = outline.points.length === 3 && !fill && !outline.curved && rightAngled(outline.points);
      if (isRule || isAxisCorner || (!stroke && !fill)) continue;
      if (outline.parts > 1) {
        const onlyRules = outline.points.length === outline.parts * 2;
        if (!onlyRules) unknown ??= "One of its lines has gaps.";
        continue;
      }
      lines.push({
        points: outline.points,
        color: (stroke ?? fill)?.color ?? "000000",
        name: el.getAttribute("data-series"),
        filled: fill !== null && (outline.closed || !stroke),
        swatch: false,
      });
    }
  }

  for (const dot of dots) {
    const x = dot.x + dot.w / 2;
    const y = dot.y + dot.h / 2;
    const onLine = lines.some((line) => line.points.some((p) => Math.abs(p.x - x) < 3 && Math.abs(p.y - y) < 3));
    if (onLine) continue;
    if (dot.w <= 20) bars.push(dot);
    else unknown ??= "Pie and ring charts cannot be read yet.";
  }
  return { bars, lines, unknown };
}

function rightAngled([a, b, c]: Point[]): boolean {
  const level = (p: Point, q: Point) => Math.abs(p.y - q.y) < 1;
  const upright = (p: Point, q: Point) => Math.abs(p.x - q.x) < 1;
  return (level(a, b) && upright(b, c)) || (upright(a, b) && level(b, c));
}

/** Boxes, circles, straight connectors and text. null = the drawing needs more than PowerPoint shapes can show. */
function editableShapes(
  svg: SVGSVGElement,
  shapes: SVGGraphicsElement[],
  texts: SvgText[],
  frame: Frame,
  opacity: number,
): SlideElement[] | null {
  if (shapes.length === 0 || shapes.length > MAX_SHAPES) return null;
  if ([...svg.querySelectorAll(NEEDS_PICTURE)].length > 0 || texts.some((t) => t.turn === null)) return null;

  const elements: SlideElement[] = [];
  for (const el of shapes) {
    const rect = el.getBoundingClientRect();
    const fill = fillOf(el, opacity);
    const stroke = strokeOf(el, frame, opacity);
    const name = el.querySelector("title")?.textContent?.trim();

    if (el.tagName === "text") {
      elements.push(...texts.filter((t) => t.source === el).map((t) => textBox(t, frame)));
      continue;
    }
    if (!fill && !stroke) continue;
    if (el.tagName === "rect" || el.tagName === "circle" || el.tagName === "ellipse") {
      const matrix = el.getScreenCTM();
      if (matrix && Math.abs(matrix.b) > 0.01) return null;
      const radius = numberAttribute(el, "rx") || numberAttribute(el, "ry");
      const radiusPx = Math.min(radius * (matrix?.a ?? 1), rect.width / 2, rect.height / 2);
      const isRect = el.tagName === "rect";
      elements.push({
        id: newId(), name: name || (isRect ? "Box" : "Circle"), hidden: false, kind: "box", ...frame.place(rect),
        shape: isRect ? (radiusPx > 0.5 ? "roundRect" : "rect") : "ellipse",
        radiusIn: isRect ? radiusPx * frame.inPerPx : 0,
        fill, fillPicture: null, border: stroke, shadow: null, paragraphs: [], valign: "middle", wrap: true, insetPt: NO_INSETS, turn: "none",
      });
      continue;
    }

    const outline =
      el.tagName === "line"
        ? {
            points: [
              toScreen(el, numberAttribute(el, "x1"), numberAttribute(el, "y1")),
              toScreen(el, numberAttribute(el, "x2"), numberAttribute(el, "y2")),
            ],
            curved: false, closed: false, parts: 1,
          }
        : outlineOf(el);
    if (outline.curved || outline.closed || outline.parts > 1 || (fill && el.tagName !== "line") || !stroke) return null;
    const style = styleOf(el);
    const last = outline.points.length - 1;
    for (let i = 0; i < last; i++) {
      elements.push(
        connector(outline.points[i], outline.points[i + 1], stroke, frame, {
          start: i === 0 && style.markerStart !== "none",
          end: i === last - 1 && style.markerEnd !== "none",
          name: name || "Line",
        }),
      );
    }
  }
  return elements;
}

function connector(
  from: Point,
  to: Point,
  stroke: Stroke,
  frame: Frame,
  ends: { start: boolean; end: boolean; name: string },
): LineElement {
  // A PowerPoint line runs left to right, so a line drawn the other way swaps its ends.
  const backward = to.x < from.x - 0.5 || (Math.abs(to.x - from.x) <= 0.5 && to.y < from.y);
  const [a, b] = backward ? [to, from] : [from, to];
  const flat = Math.abs(b.y - a.y) <= 0.5;
  const upright = Math.abs(b.x - a.x) <= 0.5;
  return {
    id: newId(), name: ends.name, hidden: false, kind: "line", stroke,
    ...frame.place({
      left: a.x, top: Math.min(a.y, b.y),
      width: upright ? 0 : b.x - a.x, height: flat ? 0 : Math.abs(b.y - a.y),
    }),
    rising: !flat && !upright && b.y < a.y,
    arrowStart: backward ? ends.end : ends.start,
    arrowEnd: backward ? ends.start : ends.end,
  };
}
