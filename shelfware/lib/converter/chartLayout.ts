import { isPie, sliceColors } from './pieChart.ts';
import type { ChartElement, ChartSeries } from './types.ts';

/**
 * Where PowerPoint puts the parts of a chart. The file does not say it: PowerPoint decides when it opens the file.
 * These rules were measured in desktop PowerPoint (see the tests), so that the slide shows the same chart.
 * All in points, from the top left corner of the chart.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AxisScale {
  min: number;
  max: number;
  /** From one number on the axis to the next. */
  step: number;
}

export interface CategoryNames {
  /** The lines of each name. */
  lines: string[][];
  /** Degrees. PowerPoint turns the names when a word is wider than its place. */
  turn: 0 | 45 | 90;
  /** 2: only every second name fits. */
  every: number;
}

export interface LegendEntry {
  /** The left side and the middle of the color mark. */
  x: number;
  y: number;
  name: string;
  color: string;
  /** Drawn as a line with a dot, not as a square. */
  isLine: boolean;
}

export interface ChartLayout {
  w: number;
  h: number;
  /** Between the axes. For a pie or doughnut: the square around the circle. */
  plot: Box;
  /** null for a pie or doughnut. */
  scale: AxisScale | null;
  /** The scale has numbers and lines. With a margin line over the columns there are two scales, so none is shown. */
  hasNumbers: boolean;
  names: CategoryNames;
  title: string[];
  legend: { box: Box; entries: LegendEntry[] } | null;
}

/** The sizes of the letters in the file, set in `pptxExporter.ts`. */
export const FONT_PT = { title: 18, names: 10, labels: 10, numbers: 9, legend: 10 };

/** How much of its color an area has. */
export const AREA_OPACITY = 0.3;

/** Around the chart, and between the title, the plot and the legend. */
const MARGIN = 11;
/** The title and the legend come closer to the edge. */
const EDGE = 6;
const LINE_HEIGHT = 1.15;
const ONE_LINE_OF_NAMES = 12.7;
/** The width of a line with a dot in the legend, and of a square. */
export const LEGEND_LINE = 19;
export const LEGEND_SQUARE = 5.25;
const LEGEND_ROW = 17.3;
const LEGEND_TEXT_GAP = 2.3;

// Widths of the letters from space to "~", in thousandths of the font size
const ARIAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const CALIBRI = [
  226, 326, 401, 498, 507, 715, 682, 221, 303, 303, 498, 498, 250, 306, 252, 386, 507, 507, 507, 507, 507, 507, 507, 507,
  507, 507, 268, 268, 498, 498, 498, 463, 894, 579, 544, 533, 615, 488, 459, 631, 623, 252, 319, 520, 420, 855, 646, 662,
  517, 673, 543, 459, 487, 642, 567, 890, 519, 487, 468, 307, 386, 307, 498, 498, 291, 479, 525, 423, 525, 498, 305, 471,
  525, 230, 239, 455, 230, 799, 525, 527, 525, 525, 349, 391, 335, 525, 452, 715, 433, 453, 395, 314, 460, 314, 498,
];

/** In points. Letters outside the table count as an average one. */
export function textWidth(text: string, sizePt: number, widths = ARIAL): number {
  return ([...text].reduce((sum, letter) => sum + (widths[letter.charCodeAt(0) - 32] ?? (letter === '…' ? 1000 : 556)), 0) * sizePt) / 1000;
}

const widest = (texts: string[], sizePt: number, widths?: number[]) => Math.max(0, ...texts.map((text) => textWidth(text, sizePt, widths)));

/** Breaks a text between words. A word that is wider than the room stays whole. */
function breakLines(text: string, room: number, sizePt: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = lines.length > 0 ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length > 0 && textWidth(longer, sizePt) <= room) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines.length > 0 ? lines : [''];
}

// ---------------------------------------------------------------- the scale

interface ScaleRoom {
  /**
   * What PowerPoint counts with before the names get their room. Across: the width of the whole chart.
   * Else: the height without the title, the legend and one line of names.
   */
  length: number;
  /** The axis runs from left to right. */
  isAcross: boolean;
  /** Columns and bars start at zero. A line may start higher when all its values are close to each other. */
  fromZero: boolean;
}

export function axisScale(values: number[], room: ScaleRoom): AxisScale {
  const numbers = values.filter(Number.isFinite);
  const low = Math.min(...numbers);
  const high = Math.max(...numbers);
  if (numbers.length > 0 && low < 0 && high <= 0) {
    const { min, max, step } = axisScale(numbers.map((n) => -n), { ...room, fromZero: false });
    return { min: -max, max: min === 0 ? 0 : -min, step };
  }
  const isEmpty = numbers.length === 0 || high === 0;
  const isClose = !room.fromZero && low > 0 && high > low && high - low <= high / 6;
  const from = isEmpty ? 0 : isClose ? low - (high - low) / 2 : low < 0 ? low - (high - low) * 0.05 : 0;
  const to = isEmpty ? 1 : high + (high - (isClose ? low : Math.min(low, 0))) * 0.05;

  const fits = room.isAcross ? (room.length - 18.6) / 37.9 : (room.length - 8.2) / 10.35;
  const most = Math.max(1, Math.min(10, Math.floor(fits)));
  for (let power = Math.floor(Math.log10(to - from)) - 2; ; power++) {
    for (const lead of [1, 2, 5]) {
      const step = lead * 10 ** power;
      const [first, last] = [Math.floor(from / step + 1e-9), Math.ceil(to / step - 1e-9)];
      if (last - first > most) continue;
      const clean = (n: number) => Number((n * step).toPrecision(12));
      return { min: clean(first), max: clean(last), step: clean(1) };
    }
  }
}

/** The numbers along the axis, from the lowest to the highest. */
export function axisNumbers({ min, max, step }: AxisScale): number[] {
  return Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => Number((min + i * step).toPrecision(12)));
}

// ---------------------------------------------------------------- names and legend

/** Cuts a name between two words so that it is not wider than the room. If even the first word is too wide, inside it. */
function shorten(name: string, room: number): string {
  const fits = (text: string) => textWidth(text, FONT_PT.names) <= room;
  if (fits(name)) return name;
  const words = name.split(/\s+/);
  while (words.length > 1 && !fits(`${words.join(' ')}…`)) words.pop();
  let text = words.join(' ');
  while (text.length > 1 && !fits(`${text}…`)) text = text.slice(0, -1);
  return `${text}…`;
}

/** The names under the columns, and the height they need. `chartHeight`: turned names get less than half of it. */
function namesUnder(categories: string[], slot: number, chartHeight: number): CategoryNames & { height: number } {
  const lines = categories.map((name) => breakLines(name, slot, FONT_PT.names));
  const lineHeight = FONT_PT.names * LINE_HEIGHT;
  if (widest(lines.flat(), FONT_PT.names) <= slot) {
    return { lines, turn: 0, every: 1, height: lineHeight * Math.max(...lines.map((each) => each.length)) + 1.2 };
  }
  // Turned by 45 degrees, the lines need this distance to stay apart
  const turn = slot >= lineHeight * Math.SQRT2 ? 45 : 90;
  const limit = chartHeight * 0.45 - 1.2;
  const short = categories.map((name) => shorten(name, turn === 45 ? limit * Math.SQRT2 - lineHeight : limit));
  // PowerPoint does not count the "…"
  const longest = widest(short.map((name) => name.replace('…', '')), FONT_PT.names);
  return {
    lines: short.map((name) => [name]),
    turn,
    every: turn === 45 ? 1 : Math.max(1, Math.ceil(lineHeight / slot)),
    height: turn === 45 ? (longest + lineHeight) * Math.SQRT1_2 + 1.2 : longest + 1.5,
  };
}

/** Under the chart, in the middle. */
function legendOf(chart: ChartElement, w: number, h: number): NonNullable<ChartLayout['legend']> {
  const isLine = (series: ChartSeries) => chart.chartType === 'line' || Boolean(chart.chartType === 'col' && series.asLine);
  const colors = isPie(chart.chartType) ? sliceColors(chart) : [];
  const parts = isPie(chart.chartType)
    ? chart.categories.map((name, i) => ({ name, color: colors[i], isLine: false }))
    : chart.series.map((series) => ({ name: series.name, color: series.color || '1D4ED8', isLine: isLine(series) }));
  const widths = parts.map((part) => textWidth(part.name, FONT_PT.legend, CALIBRI));
  // One line makes every mark as wide as a line
  const mark = parts.some((part) => part.isLine) ? LEGEND_LINE : LEGEND_SQUARE;

  const marksAndText = widths.reduce((sum, width) => sum + width + mark + LEGEND_TEXT_GAP, 0);
  const oneRow = marksAndText + 14.5 * parts.length - 4.6;
  // Several rows have equal columns
  const pitch = Math.max(...widths) + mark + 5.6;
  const perRow = oneRow <= w * 0.9 ? parts.length : Math.max(1, Math.min(parts.length, Math.floor((w * 0.89) / pitch)));
  const rows = Math.ceil(parts.length / perRow);
  const height = 18.1 + LEGEND_ROW * (rows - 1);
  const top = h - EDGE - height;

  const width = rows > 1 ? perRow * pitch : Math.min(w * 0.9, oneRow);
  const left = (w - width) / 2;
  const gap = parts.length > 1 ? (width - 15 - marksAndText) / (parts.length - 1) : 0;
  let next = left + 9.5;
  const entries = parts.map((part, i) => {
    const x = rows > 1 ? left + 3.8 + (i % perRow) * pitch : next;
    next += mark + LEGEND_TEXT_GAP + widths[i] + gap;
    return { ...part, x, y: top + 9 + Math.floor(i / perRow) * LEGEND_ROW };
  });
  return { box: { x: left, y: top, w: width, h: height }, entries };
}

/** Where the text of an entry starts, seen from its mark. */
export const legendTextAt = (entries: LegendEntry[]) => (entries.some((e) => e.isLine) ? LEGEND_LINE : LEGEND_SQUARE) + LEGEND_TEXT_GAP;

// ---------------------------------------------------------------- the chart

/** A series that lies as a line over the columns, on its own scale. */
export const isOverlay = (chart: Pick<ChartElement, 'chartType'>, series: ChartSeries) => chart.chartType === 'col' && Boolean(series.asLine);

/** The own scale of the lines over the columns: they stay above them. */
export function overlayScale(overlays: ChartSeries[]): { min: number; max: number } {
  const points = overlays.flatMap((series) => series.values);
  const [low, high] = [Math.min(...points), Math.max(...points)];
  const span = high - low || Math.abs(high) || 1;
  return { min: low - span * 4, max: high + span * 0.8 };
}

/** How high the scale of the columns goes when lines lie above them. */
export const columnTopUnderLines = (columns: ChartSeries[]) => Math.max(1, ...columns.flatMap((series) => series.values).filter(Number.isFinite)) * 1.6;

export function chartLayout(chart: ChartElement): ChartLayout {
  const [w, h] = [chart.w * 72, chart.h * 72];
  const title = chart.title ? breakLines(chart.title, w * 0.78, FONT_PT.title) : [];
  const legend = chart.showLegend ? legendOf(chart, w, h) : null;
  const top = title.length > 0 ? EDGE + title.length * FONT_PT.title * LINE_HEIGHT + 3 + MARGIN : MARGIN;
  const bottom = (legend ? legend.box.y : h) - MARGIN;
  const base = { w, h, title, legend };
  /** So small that nothing fits: something must still be drawn. */
  const atLeast = (length: number) => Math.max(8, length);

  if (isPie(chart.chartType)) {
    const room = atLeast(Math.min(w - 2 * MARGIN, bottom - top));
    const size = atLeast(chart.chartType === 'doughnut' ? room * 0.875 - 2.75 : room);
    const plot = { x: (w - size) / 2, y: (top + bottom - size) / 2, w: size, h: size };
    return { ...base, plot, scale: null, hasNumbers: false, names: { lines: [], turn: 0, every: 1 } };
  }

  const overlays = chart.series.filter((series) => isOverlay(chart, series));
  const columns = chart.series.filter((series) => !isOverlay(chart, series));
  const values = columns.flatMap((series) => series.values);
  const isBar = chart.chartType === 'bar';
  const fromZero = (isBar || chart.chartType === 'col') && !values.some((value) => value < 0);
  const count = Math.max(1, chart.categories.length);
  const numbersOf = (scale: AxisScale) => axisNumbers(scale).map(String);

  if (isBar) {
    const lines = chart.categories.map((name) => breakLines(name, (w - 2 * MARGIN) / 2, FONT_PT.names));
    const x = MARGIN + widest(lines.flat(), FONT_PT.names) + 4.1;
    const scale = axisScale(values, { length: w, isAcross: true, fromZero });
    // The last number is in the middle of the last line, so half of it needs room
    const right = w - MARGIN - textWidth(String(scale.max), FONT_PT.numbers) / 2;
    const plot = { x, y: top + MARGIN, w: atLeast(right - x), h: atLeast(bottom - top - MARGIN) };
    const every = Math.max(1, Math.ceil((FONT_PT.names * LINE_HEIGHT) / (plot.h / count)));
    return { ...base, plot, scale, hasNumbers: true, names: { lines, turn: 0, every } };
  }

  const hasNumbers = overlays.length === 0;
  const scale = axisScale(values, { length: bottom - top - ONE_LINE_OF_NAMES, isAcross: false, fromZero });
  if (!hasNumbers) scale.max = columnTopUnderLines(columns);
  const right = w - MARGIN;
  const besideNumbers = hasNumbers ? MARGIN + widest(numbersOf(scale), FONT_PT.numbers) + 3.3 : MARGIN;
  const slotFrom = (x: number) => atLeast(right - x) / count;
  let x = besideNumbers;
  let names = namesUnder(chart.categories, slotFrom(x), h);
  // The first name, turned, reaches to the left of its column. Moving the columns makes them narrower, so it takes some rounds
  for (let i = 0; i < 4 && names.turn === 45; i++) {
    const reach = textWidth(names.lines[0][0], FONT_PT.names) * Math.SQRT1_2 - slotFrom(x) / 2;
    x = Math.min(w / 2, Math.max(besideNumbers, 3.5 + reach));
    names = namesUnder(chart.categories, slotFrom(x), h);
  }
  const room = bottom - top;
  const plot = { x, y: top, w: atLeast(right - x), h: atLeast(Math.max(room * 0.3, room - names.height)) };
  return { ...base, plot, scale, hasNumbers, names };
}
