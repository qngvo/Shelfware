import { parseCssColor } from './convertUtils.ts';
import type { DrawnBar, DrawnLine, DrawnText } from './readChart.ts';

/** Looks at a drawn SVG chart and sorts its shapes into bars, lines and texts for the chart reader. */

export interface ChartText extends DrawnText {
  source: SVGTextContentElement;
}

export interface ChartParts {
  bars: DrawnBar[];
  lines: DrawnLine[];
  texts: ChartText[];
  /** Something is drawn that the reader has no rule for, so the chart must not be read. */
  unknown: string | null;
}

interface Point {
  x: number;
  y: number;
}

interface Outline {
  points: Point[];
  curved: boolean;
  arcs: boolean;
  closed: boolean;
  parts: number;
}

const NUMBERS_PER_STEP: Record<string, number> = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7 };

/** End points of each path step. Curves keep their end points; `curved` says they were there. */
export function pathOutline(d: string): Outline {
  const points: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  let start = at;
  let parts = 0;
  for (const step of d.match(/[a-z][^a-z]*/gi) ?? []) {
    const letter = step[0].toLowerCase();
    const relative = step[0] === letter;
    if (letter === 'z') {
      at = start;
      continue;
    }
    const size = NUMBERS_PER_STEP[letter];
    if (!size) continue;
    const values = (step.slice(1).match(/-?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    for (let i = 0; i + size <= values.length; i += size) {
      const end = values.slice(i, i + size);
      const base = relative ? at : { x: 0, y: 0 };
      if (letter === 'h') at = { x: base.x + end[0], y: at.y };
      else if (letter === 'v') at = { x: at.x, y: base.y + end[0] };
      else at = { x: base.x + end[size - 2], y: base.y + end[size - 1] };
      if (letter === 'm' && i === 0) {
        start = at;
        parts += 1;
      }
      points.push(at);
    }
  }
  return { points, curved: /[csqta]/i.test(d), arcs: /a/i.test(d), closed: /z/i.test(d), parts };
}

function toScreen(el: SVGGraphicsElement, x: number, y: number): Point {
  const matrix = el.getScreenCTM();
  return matrix ? new DOMPoint(x, y).matrixTransform(matrix) : { x, y };
}

function outlineOf(el: SVGGraphicsElement): Outline {
  if (el.tagName === 'path') {
    const path = pathOutline(el.getAttribute('d') ?? '');
    return { ...path, points: path.points.map((p) => toScreen(el, p.x, p.y)) };
  }
  const values = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
  const points: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) points.push(toScreen(el, values[i], values[i + 1]));
  return { points, curved: false, arcs: false, closed: el.tagName === 'polygon', parts: 1 };
}

function isDrawn(win: Window, el: Element, svg: Element): boolean {
  if (el.closest('defs, marker, clipPath, mask, pattern, symbol')) return false;
  for (let at: Element | null = el; at && at !== svg; at = at.parentElement) {
    const style = win.getComputedStyle(at);
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) <= 0.02) return false;
  }
  return true;
}

/** Shapes the diagram rebuilder has no PowerPoint form for. It would leave them out without a word. */
export function hasFilledOutline(win: Window, svg: SVGElement): boolean {
  return Array.from(svg.querySelectorAll('path, polygon')).some((el) => {
    if (!isDrawn(win, el, svg)) return false;
    return parseCssColor(win.getComputedStyle(el).fill) !== null;
  });
}

function rightAngled([a, b, c]: Point[]): boolean {
  const level = (p: Point, q: Point) => Math.abs(p.y - q.y) < 1;
  const upright = (p: Point, q: Point) => Math.abs(p.x - q.x) < 1;
  return (level(a, b) && upright(b, c)) || (upright(a, b) && level(b, c));
}

function collectTexts(win: Window, svg: SVGElement): ChartText[] {
  return Array.from(svg.querySelectorAll('text'))
    .filter((el) => isDrawn(win, el, svg))
    .flatMap((el) => {
      const rows = Array.from(el.querySelectorAll('tspan')).filter((t) => t.hasAttribute('dy') || t.hasAttribute('y'));
      const parts: SVGTextContentElement[] = rows.length > 1 ? rows : [el];
      return parts.map((source) => {
        const rect = source.getBoundingClientRect();
        return {
          source,
          text: (source.textContent ?? '').replace(/\s+/g, ' ').trim(),
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          w: rect.width,
          h: rect.height,
        };
      });
    })
    .filter((text) => text.text.length > 0);
}

export function collectChartParts(win: Window, svg: SVGElement): ChartParts {
  const frame = svg.getBoundingClientRect();
  const bars: DrawnBar[] = [];
  const lines: DrawnLine[] = [];
  const dots: DrawnBar[] = [];
  let unknown = svg.querySelector('foreignObject, image') ? 'It contains parts that are not shapes.' : null;

  const shapes = Array.from(
    svg.querySelectorAll<SVGGraphicsElement>('rect, circle, ellipse, line, polyline, polygon, path')
  ).filter((el) => isDrawn(win, el, svg));

  for (const el of shapes) {
    const rect = el.getBoundingClientRect();
    const style = win.getComputedStyle(el);
    const fill = parseCssColor(style.fill)?.hex ?? null;
    const stroke = parseCssColor(style.stroke)?.hex ?? null;
    const box = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };

    if (el.tagName === 'rect') {
      const isBackground = rect.width > frame.width * 0.8 && rect.height > frame.height * 0.7;
      if (fill && !isBackground && rect.height > 0.5) bars.push({ ...box, color: fill });
    } else if (el.tagName === 'circle' || el.tagName === 'ellipse') {
      dots.push({ ...box, color: fill ?? stroke ?? '000000' });
    } else if (el.tagName === 'line') {
      const at = (name: string) => Number.parseFloat(el.getAttribute(name) ?? '0') || 0;
      const from = toScreen(el, at('x1'), at('y1'));
      const to = toScreen(el, at('x2'), at('y2'));
      const level = Math.abs(from.y - to.y) < 1;
      const upright = Math.abs(from.x - to.x) < 1;
      if (level && Math.abs(from.x - to.x) <= 48 && stroke) {
        lines.push({ points: [from, to], color: stroke, name: null, filled: false, swatch: true });
      } else if (!level && !upright) {
        unknown ??= 'It has sloping lines that are not a data series.';
      }
    } else {
      const outline = outlineOf(el);
      if (outline.points.length === 0 || (!stroke && !fill)) continue;
      if (outline.arcs && fill) unknown ??= 'Pie and ring charts cannot be read yet.';
      const straight =
        outline.points.every((p) => Math.abs(p.y - outline.points[0].y) < 1) ||
        outline.points.every((p) => Math.abs(p.x - outline.points[0].x) < 1);
      const isRule = outline.points.length <= 2 && straight;
      const isAxisCorner =
        outline.points.length === 3 && !fill && !outline.curved && rightAngled(outline.points);
      if (isRule || isAxisCorner) continue;
      if (outline.parts > 1) {
        const onlyRules = outline.points.length === outline.parts * 2;
        if (!onlyRules) unknown ??= 'One of its lines has gaps.';
        continue;
      }
      lines.push({
        points: outline.points,
        color: stroke ?? fill ?? '000000',
        name: el.getAttribute('data-series'),
        filled: fill !== null && (outline.closed || !stroke),
        swatch: false,
      });
    }
  }

  for (const dot of dots) {
    const x = dot.x + dot.w / 2;
    const y = dot.y + dot.h / 2;
    const onLine = lines.some((line) =>
      line.points.some((p) => Math.abs(p.x - x) < 3 && Math.abs(p.y - y) < 3)
    );
    if (onLine) continue;
    if (dot.w <= 20) bars.push(dot);
    else unknown ??= 'Pie and ring charts cannot be read yet.';
  }

  return { bars, lines, texts: collectTexts(win, svg), unknown };
}
