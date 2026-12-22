import { parsePrintedNumber, type PrintedNumber } from "./printedNumbers.ts";
import type { NumberFormat } from "./types.ts";

/**
 * Turns the drawn parts of a chart back into its data.
 *
 * The rule: a value is only ever a number printed on the chart. Nothing is measured or estimated.
 * If one value is not printed, or the drawing and the labels disagree, the chart is refused with a reason.
 */

export interface DrawnBar {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface DrawnLine {
  points: { x: number; y: number }[];
  color: string;
  name: string | null;
  filled: boolean;
  /** A short straight stroke: a legend key if a name stands beside it, otherwise a tick mark. */
  swatch: boolean;
}

export interface DrawnText {
  text: string;
  /** Centre of the text. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrawnChart {
  bars: DrawnBar[];
  lines: DrawnLine[];
  texts: DrawnText[];
}

export type ChartReading =
  | {
      ok: true;
      chart: ChartFigures;
      /** Text on the drawing that is not part of the data, such as "CAGR 31%". It must be kept. */
      leftover: DrawnText[];
      /** Axis scale numbers. PowerPoint does not need them. */
      axis: DrawnText[];
      /** The area the data and its labels cover, so the new chart does not sit on top of other text. */
      area: { x: number; y: number; w: number; h: number };
      seriesNamed: boolean;
    }
  | { ok: false; reason: string };

export interface ReadSeries {
  name: string;
  values: (number | null)[];
  color: string;
  /** One colour per point, when the source coloured each bar differently. */
  pointColors: string[] | null;
  format: NumberFormat;
  /** Drawn as a line over the columns. */
  asLine: boolean;
}

export interface ChartFigures {
  type: "column" | "stackedColumn" | "bar" | "line" | "area";
  categories: string[];
  series: ReadSeries[];
}

class Unreadable extends Error {}

const refuse = (reason: string): never => {
  throw new Unreadable(reason);
};

const LABEL_GAP = 34;

export function readChart(drawn: DrawnChart): ChartReading {
  try {
    return new Reader(drawn).read();
  } catch (error) {
    if (error instanceof Unreadable) return { ok: false, reason: error.message };
    throw error;
  }
}

/** Bars that stand on one line. Two or more make the drawing look like a column chart. */
export function barsOnOneBaseline(bars: DrawnBar[]): number {
  return Math.max(0, ...bars.map((bar) => bars.filter((o) => near(o.y + o.h, bar.y + bar.h, 3)).length));
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const right = (b: DrawnBar) => b.x + b.w;
const bottom = (b: DrawnBar) => b.y + b.h;
const middle = (b: DrawnBar) => b.x + b.w / 2;

interface Column {
  x: number;
  w: number;
  bars: DrawnBar[];
}

class Reader {
  private readonly all: DrawnText[];
  private readonly unused: Set<DrawnText>;
  private readonly legend = new Map<string, string>();
  private readonly bars: DrawnBar[];
  private readonly lines: DrawnLine[];

  constructor(drawn: DrawnChart) {
    this.all = drawn.texts.filter((t) => t.text.trim() !== "");
    this.unused = new Set(this.all);
    this.bars = this.takeLegend(drawn.bars);
    this.lines = this.takeLineLegend(drawn.lines);
  }

  read(): ChartReading {
    if (this.bars.length === 0 && this.lines.length === 0) refuse("No bars or lines were found.");
    const chart =
      this.bars.length === 0 ? this.readLines() : this.isHorizontal() ? this.readHorizontal() : this.readColumns();
    const axis = this.takeAxis();
    const used = this.all.filter((t) => !this.unused.has(t) && !axis.includes(t));
    return {
      ok: true,
      chart,
      leftover: [...this.unused],
      axis,
      area: areaOf([
        ...this.bars,
        ...this.lines.flatMap((l) => l.points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))),
        ...used.map((t) => ({ x: t.x - t.w / 2, y: t.y - t.h / 2, w: t.w, h: t.h })),
      ]),
      seriesNamed: chart.series.length === 1 || chart.series.every((s) => !/^Series \d+$/.test(s.name)),
    };
  }

  // --- Legend: a small square, or a short line, with a name just to its right ---

  private nameBeside(x: number, y: number): DrawnText | undefined {
    return [...this.unused]
      .filter((t) => near(t.y, y, 9) && t.x - t.w / 2 >= x - 2 && t.x - t.w / 2 <= x + 16)
      .filter((t) => !parsePrintedNumber(t.text))
      .sort((a, b) => a.x - a.w / 2 - (b.x - b.w / 2))[0];
  }

  private takeLegend(bars: DrawnBar[]): DrawnBar[] {
    return bars.filter((bar) => {
      if (bar.w > 22 || bar.h > 22 || !near(bar.w, bar.h, 4)) return true;
      const name = this.nameBeside(right(bar), bar.y + bar.h / 2);
      if (!name) return true;
      this.legend.set(bar.color, name.text.trim());
      this.unused.delete(name);
      return false;
    });
  }

  private takeLineLegend(lines: DrawnLine[]): DrawnLine[] {
    return lines.filter((line) => {
      if (!line.swatch) return true;
      const [a, b] = line.points;
      const name = this.nameBeside(Math.max(a.x, b.x), a.y);
      if (name) {
        this.legend.set(line.color, name.text.trim());
        this.unused.delete(name);
      }
      return false;
    });
  }

  // --- Columns, side by side or stacked, with optional lines on top ---

  private readColumns(): ChartFigures {
    const columns = this.columns();
    if (columns.length < 2) refuse("Only one bar was found.");
    const stacked = columns.some((c) => c.bars.length > 1);
    const { labels, perCategory } = this.categoryRow(columns);

    const chart = stacked
      ? this.readStacked(columns, labels, perCategory)
      : this.readClustered(columns, labels, perCategory);

    const centres = labels.map((_, i) => {
      const group = columns.slice(i * perCategory, (i + 1) * perCategory);
      return (group[0].x + group[group.length - 1].x + group[group.length - 1].w) / 2;
    });
    for (const line of this.lines) chart.series.push(this.readLine(line, centres, chart.series.length, true));
    return chart;
  }

  private columns(): Column[] {
    const columns: Column[] = [];
    for (const bar of [...this.bars].sort((a, b) => a.x - b.x)) {
      const column = columns.find((c) => near(c.x, bar.x, 2) && near(c.w, bar.w, 3));
      if (column) column.bars.push(bar);
      else columns.push({ x: bar.x, w: bar.w, bars: [bar] });
    }
    const width = columns[0].w;
    if (!columns.every((c) => near(c.w, width, Math.max(4, width * 0.15)))) {
      refuse("The bars have different widths, so some shapes may not be data.");
    }
    return columns;
  }

  /** The row of labels under the bars. Decides how many bars belong to one category. */
  private categoryRow(columns: Column[]): { labels: string[]; perCategory: number } {
    const lowest = Math.max(...this.bars.map(bottom));
    const rows: DrawnText[][] = [];
    for (const text of [...this.unused].filter((t) => t.y > lowest - 2).sort((a, b) => a.y - b.y)) {
      const row = rows.find((r) => near(r[0].y, text.y, 5));
      if (row) row.push(text);
      else rows.push([text]);
    }
    const left = columns[0].x;
    const end = columns[columns.length - 1].x + columns[columns.length - 1].w;
    const inside = rows.map((r) => r.filter((t) => t.x > left - 4 && t.x < end + 4));
    const size = Math.max(0, ...inside.map((r) => r.length));
    const index = inside.findIndex((r) => r.length === size);
    if (size < 1 || columns.length % size !== 0) {
      refuse("The bars could not be matched to the labels under them.");
    }

    const perCategory = columns.length / size;
    const row = inside[index].sort((a, b) => a.x - b.x);
    const labels = row.map((text, i) => {
      const group = columns.slice(i * perCategory, (i + 1) * perCategory);
      const from = group[0].x;
      const to = group[group.length - 1].x + group[group.length - 1].w;
      const slack = Math.max(12, (to - from) * 0.35);
      if (text.x < from - slack || text.x > to + slack) {
        refuse("The bars could not be matched to the labels under them.");
      }
      this.unused.delete(text);
      // A second line of the same label, such as "FY25" above "Budget".
      const second = (inside[index + 1] ?? []).filter((t) => near(t.x, text.x, 10) && t.y - text.y < 22);
      second.forEach((t) => this.unused.delete(t));
      return [text, ...second].map((t) => t.text.trim()).join(" ");
    });
    return { labels, perCategory };
  }

  private readClustered(columns: Column[], labels: string[], perCategory: number): ChartFigures {
    const bars = columns.map((c) => c.bars[0]);
    const baseline = this.baselineOf(bars);
    const printed = this.labelBars(bars, baseline);
    checkHeights(bars.map((bar, i) => ({ size: near(bottom(bar), baseline, 3) ? bar.h : -bar.h, printed: printed[i] })));

    if (perCategory === 1) {
      const colors = bars.map((b) => b.color);
      const color = colors[colors.length - 1];
      return {
        type: "column",
        categories: labels,
        series: [
          {
            ...seriesOf(this.legend.get(color) ?? "Series 1", color, printed),
            pointColors: new Set(colors).size > 1 ? colors : null,
          },
        ],
      };
    }

    const colors = bars.slice(0, perCategory).map((b) => b.color);
    const repeats = bars.every((bar, i) => bar.color === colors[i % perCategory]);
    if (!repeats || new Set(colors).size !== perCategory) {
      refuse("The bar colors do not show which bars belong together.");
    }
    return {
      type: "column",
      categories: labels,
      series: colors.map((color, s) =>
        seriesOf(this.legend.get(color) ?? `Series ${s + 1}`, color, printed.filter((_, i) => i % perCategory === s)),
      ),
    };
  }

  private baselineOf(bars: DrawnBar[]): number {
    const candidates = bars.flatMap((b) => [b.y, bottom(b)]);
    const fits = (line: number) => bars.every((b) => near(b.y, line, 3) || near(bottom(b), line, 3));
    const up = (line: number) => bars.filter((b) => near(bottom(b), line, 3)).length;
    const found = candidates.filter(fits).sort((a, b) => up(b) - up(a))[0];
    return found ?? refuse("The bars do not start from one line. It may be a bridge (waterfall) chart.");
  }

  private labelBars(bars: DrawnBar[], baseline: number): PrintedNumber[] {
    const found = bars.map((bar) => {
      const pointsUp = near(bottom(bar), baseline, 3);
      const tip = pointsUp ? bar.y : bottom(bar);
      return this.takeNumber((text) => {
        if (Math.abs(text.x - middle(bar)) > Math.max(10, bar.w * 0.6)) return null;
        const outside = pointsUp ? tip - text.y : text.y - tip;
        if (outside > LABEL_GAP || outside < -bar.h) return null;
        return Math.abs(outside);
      });
    });
    return allPrinted(found, "bars");
  }

  private readStacked(columns: Column[], labels: string[], perCategory: number): ChartFigures {
    if (perCategory !== 1) refuse("Stacked bars side by side cannot be read yet.");
    const baseline = Math.max(...this.bars.map(bottom));
    const colors: string[] = [];
    for (const column of columns) {
      column.bars.sort((a, b) => bottom(b) - bottom(a));
      let edge = baseline;
      for (const bar of column.bars) {
        if (!near(bottom(bar), edge, 4)) refuse("The stacked bars have gaps between them.");
        edge = bar.y;
        if (!colors.includes(bar.color)) colors.push(bar.color);
      }
      if (new Set(column.bars.map((b) => b.color)).size !== column.bars.length) {
        refuse("Two parts of one stacked bar have the same color.");
      }
    }

    const parts = columns.flatMap((column) => column.bars);
    const printed = allPrinted(
      parts.map((bar) =>
        this.takeNumber((text) => {
          const inside = near(text.x, middle(bar), bar.w / 2) && text.y >= bar.y - 1 && text.y <= bottom(bar) + 1;
          return inside ? Math.abs(text.y - (bar.y + bar.h / 2)) : null;
        }),
      ),
      "parts of the stacked bars",
    );
    checkHeights(parts.map((bar, i) => ({ size: bar.h, printed: printed[i] })));

    const valueOf = new Map(parts.map((bar, i) => [bar, printed[i]]));
    return {
      type: "stackedColumn",
      categories: labels,
      series: colors.map((color, i) =>
        seriesOf(
          this.legend.get(color) ?? `Series ${i + 1}`,
          color,
          columns.map((column) => {
            const bar = column.bars.find((b) => b.color === color);
            return bar ? (valueOf.get(bar) ?? null) : null;
          }),
        ),
      ),
    };
  }

  // --- Bars that grow to the right ---

  private isHorizontal(): boolean {
    if (this.bars.length < 2) return false;
    const sameLeft = Math.max(...this.bars.map((b) => this.bars.filter((o) => near(o.x, b.x, 3)).length));
    const stackedOnLeft = this.bars.every((b) => this.bars.every((o) => o === b || !overlaps(o.y, o.h, b.y, b.h)));
    return stackedOnLeft && sameLeft > barsOnOneBaseline(this.bars);
  }

  private readHorizontal(): ChartFigures {
    if (this.lines.length > 0) refuse("Lines over horizontal bars cannot be read yet.");
    const bars = [...this.bars].sort((a, b) => a.y - b.y);
    if (!bars.every((b) => near(b.x, bars[0].x, 3))) refuse("The bars do not start from one line.");
    const beside = (text: DrawnText, bar: DrawnBar) => near(text.y, bar.y + bar.h / 2, bar.h / 2 + 4);

    const labels = bars.map((bar) => {
      const label = [...this.unused]
        .filter((t) => beside(t, bar) && t.x + t.w / 2 <= bar.x + 4)
        .sort((a, b) => b.x + b.w / 2 - (a.x + a.w / 2))[0];
      if (!label) return refuse("Some bars have no name beside them.");
      this.unused.delete(label);
      return label.text.trim();
    });
    const printed = allPrinted(
      bars.map((bar) =>
        this.takeNumber((text) => {
          if (!beside(text, bar) || text.x < bar.x) return null;
          const gap = text.x - text.w / 2 - right(bar);
          return gap > LABEL_GAP ? null : Math.abs(gap);
        }),
      ),
      "bars",
    );
    checkHeights(bars.map((bar, i) => ({ size: bar.w, printed: printed[i] })));

    const colors = bars.map((b) => b.color);
    return {
      type: "bar",
      categories: labels,
      series: [
        {
          ...seriesOf(this.legend.get(colors[0]) ?? "Series 1", colors[0], printed),
          pointColors: new Set(colors).size > 1 ? colors : null,
        },
      ],
    };
  }

  // --- Lines ---

  private readLines(): ChartFigures {
    const drawn = this.lines.filter((line) => !line.filled);
    const filled = this.lines.filter((line) => line.filled);
    if (drawn.length === 0) refuse("Only a filled area was found, with no line to read.");
    const count = drawn[0].points.length;
    if (count < 2 || !drawn.every((line) => line.points.length === count)) {
      refuse("The lines have different numbers of points.");
    }
    const points = [...drawn[0].points].sort((a, b) => a.x - b.x);
    const lowest = Math.max(...drawn.flatMap((line) => line.points.map((p) => p.y)));
    const slack = Math.max(14, ((points[count - 1].x - points[0].x) / (count - 1)) * 0.4);

    const rows = [...this.unused].filter((t) => t.y > lowest).sort((a, b) => a.y - b.y);
    const row = rows.find((first) => {
      const same = rows.filter((t) => near(t.y, first.y, 5));
      return points.every((p) => same.some((t) => near(t.x, p.x, slack)));
    });
    if (!row) return refuse("The points could not be matched to the labels under them.");
    const same = rows.filter((t) => near(t.y, row.y, 5));
    const categories = points.map((p) => {
      const label = [...same].sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
      this.unused.delete(label);
      return label.text.trim();
    });

    const centres = points.map((p) => p.x);
    return {
      type: drawn.length === 1 && filled.length > 0 ? "area" : "line",
      categories,
      series: drawn.map((line, i) => this.readLine(line, centres, i, false)),
    };
  }

  private readLine(line: DrawnLine, centres: number[], index: number, asLine: boolean): ReadSeries {
    if (line.filled) refuse("A filled area over the bars cannot be read yet.");
    const points = [...line.points].sort((a, b) => a.x - b.x);
    const spacing = centres.length > 1 ? Math.abs(centres[1] - centres[0]) : 80;
    if (points.length !== centres.length || !points.every((p, i) => near(p.x, centres[i], spacing * 0.35))) {
      refuse("A line on the chart does not have one point for each label.");
    }
    const printed = allPrinted(
      points.map((point) =>
        this.takeNumber((text) => {
          const dx = Math.abs(text.x - point.x);
          const dy = Math.abs(text.y - point.y);
          return dx <= Math.max(16, text.w / 2 + 6) && dy <= LABEL_GAP ? dx + dy : null;
        }),
      ),
      "points on the line",
    );
    // Screen y grows downward, so a higher point has a smaller y.
    checkHeights(points.map((p, i) => ({ size: -p.y, printed: printed[i] })));
    const name = line.name ?? this.legend.get(line.color) ?? `Series ${index + 1}`;
    return { ...seriesOf(name, line.color, printed), asLine };
  }

  // --- Shared ---

  /** Takes the closest printed number that `distance` accepts. Each number is used once. */
  private takeNumber(distance: (text: DrawnText) => number | null): PrintedNumber | null {
    let best: { text: DrawnText; number: PrintedNumber; far: number } | null = null;
    for (const text of this.unused) {
      const number = parsePrintedNumber(text.text);
      const far = number ? distance(text) : null;
      if (number && far !== null && (!best || far < best.far)) best = { text, number, far };
    }
    if (best) this.unused.delete(best.text);
    return best?.number ?? null;
  }

  /** Two or more numbers in one vertical row, left or right of the data, are the axis scale. */
  private takeAxis(): DrawnText[] {
    const xs = [...this.bars.flatMap((b) => [b.x, right(b)]), ...this.lines.flatMap((l) => l.points.map((p) => p.x))];
    const from = Math.min(...xs);
    const to = Math.max(...xs);
    const outside = [...this.unused].filter((t) => (t.x < from || t.x > to) && parsePrintedNumber(t.text));
    const axis = outside.filter((t) =>
      outside.some((o) => o !== t && (near(o.x + o.w / 2, t.x + t.w / 2, 6) || near(o.x - o.w / 2, t.x - t.w / 2, 6))),
    );
    axis.forEach((t) => this.unused.delete(t));
    return axis;
  }
}

function areaOf(items: { x: number; y: number; w: number; h: number }[]) {
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  return {
    x,
    y,
    w: Math.max(...items.map((i) => i.x + i.w)) - x,
    h: Math.max(...items.map((i) => i.y + i.h)) - y,
  };
}

function overlaps(a: number, aSize: number, b: number, bSize: number): boolean {
  return a < b + bSize - 1 && b < a + aSize - 1;
}

function allPrinted(found: (PrintedNumber | null)[], what: string): PrintedNumber[] {
  const printed = found.filter((n) => n !== null);
  if (printed.length < found.length) {
    refuse(`${found.length - printed.length} of ${found.length} ${what} have no printed number.`);
  }
  return printed;
}

/** A taller bar must have a larger number. If not, a label was matched to the wrong bar. */
function checkHeights(items: { size: number; printed: PrintedNumber }[]): void {
  const sizes = items.map((i) => i.size);
  const slack = Math.max(2, (Math.max(...sizes) - Math.min(...sizes)) * 0.04);
  for (const a of items) {
    for (const b of items) {
      if (a.size > b.size + slack && a.printed.value < b.printed.value) {
        refuse("The printed numbers do not agree with the sizes drawn.");
      }
    }
  }
}

function seriesOf(name: string, color: string, printed: (PrintedNumber | null)[]): ReadSeries {
  const numbers = printed.filter((n) => n !== null);
  // Zero often has no unit ("0"), so it does not count as a different unit.
  const withUnit = numbers.filter((n) => n.value !== 0);
  const first = withUnit[0] ?? numbers[0];
  if (withUnit.some((n) => n.prefix !== first.prefix || n.suffix.trim() !== first.suffix.trim())) {
    refuse("The printed numbers use different units.");
  }
  const format: NumberFormat = {
    prefix: first.prefix,
    suffix: first.suffix,
    decimals: Math.max(...numbers.map((n) => n.decimals)),
    parentheses: numbers.some((n) => n.parentheses),
  };
  return { name, color, format, values: printed.map((n) => n?.value ?? null), pointColors: null, asLine: false };
}
