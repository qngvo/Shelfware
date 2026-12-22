import assert from "node:assert/strict";
import test from "node:test";
import { readChart, type DrawnBar, type DrawnChart, type DrawnLine, type DrawnText } from "./read-chart.ts";

const BLUE = "1D4ED8";
const GREY = "94A3B8";
const text = (value: string, x: number, y: number): DrawnText => ({ text: value, x, y, w: value.length * 7, h: 14 });
const bar = (x: number, y: number, w: number, h: number, color = BLUE): DrawnBar => ({ x, y, w, h, color });
const line = (color: string, ...points: [number, number][]): DrawnLine => ({
  color, name: null, filled: false, swatch: false, points: points.map(([x, y]) => ({ x, y })),
});
const drawn = (parts: Partial<DrawnChart>): DrawnChart => ({ bars: [], lines: [], texts: [], ...parts });
function read(parts: Partial<DrawnChart>) {
  const reading = readChart(drawn(parts));
  assert.ok(reading.ok, reading.ok ? "" : reading.reason);
  return reading;
}
function refused(parts: Partial<DrawnChart>): string {
  const reading = readChart(drawn(parts));
  assert.ok(!reading.ok, "expected the chart to be refused");
  return reading.reason;
}

const years = [text("FY23", 140, 380), text("FY24", 340, 380), text("FY25", 540, 380)];
const threeBars = [bar(100, 220, 80, 140), bar(300, 180, 80, 180), bar(500, 120, 80, 240)];
const revenue = [text("$70.0M", 140, 208), text("$90.0M", 340, 168), text("$120.0M", 540, 108)];

test("columns: takes the printed numbers and how they were printed", () => {
  const { chart } = read({ bars: threeBars, texts: [...revenue, ...years] });
  assert.equal(chart.type, "column");
  assert.deepEqual(chart.categories, ["FY23", "FY24", "FY25"]);
  assert.deepEqual(chart.series[0].values, [70, 90, 120]);
  assert.deepEqual(chart.series[0].format, { prefix: "$", suffix: "M", decimals: 1, parentheses: false });
});

test("columns with a margin line: keeps both", () => {
  const { chart } = read({
    bars: threeBars,
    lines: [line("F59E0B", [140, 90], [340, 70], [540, 40])],
    texts: [...revenue, ...years, text("18%", 140, 76), text("21%", 340, 56), text("24%", 540, 26)],
  });
  assert.equal(chart.series.length, 2);
  assert.deepEqual(chart.series[1].values, [18, 21, 24]);
  assert.equal(chart.series[1].asLine, true);
  assert.equal(chart.series[1].format.suffix, "%");
});

test("a line with no printed numbers refuses the whole chart, so the line is never dropped", () => {
  assert.match(
    refused({ bars: threeBars, lines: [line("F59E0B", [140, 90], [340, 70], [540, 40])], texts: [...revenue, ...years] }),
    /3 of 3 points on the line have no printed number/,
  );
});

test("two companies side by side become two series, named from the legend", () => {
  const { chart, seriesNamed } = read({
    bars: [
      bar(100, 260, 60, 100), bar(165, 210, 60, 150, GREY), bar(400, 200, 60, 160), bar(465, 160, 60, 200, GREY),
      bar(600, 20, 12, 12), bar(700, 20, 12, 12, GREY),
    ],
    texts: [
      text("10", 130, 252), text("15", 195, 202), text("16", 430, 192), text("20", 495, 152),
      text("FY24", 162, 380), text("FY25", 462, 380),
      { text: "Target", x: 640, y: 26, w: 48, h: 14 }, { text: "Peer", x: 734, y: 26, w: 36, h: 14 },
    ],
  });
  assert.deepEqual(chart.categories, ["FY24", "FY25"]);
  assert.deepEqual(chart.series.map((s) => [s.name, s.values]), [["Target", [10, 16]], ["Peer", [15, 20]]]);
  assert.equal(seriesNamed, true);
});

test("a loss year in brackets is a negative number", () => {
  const { chart } = read({
    bars: [bar(100, 200, 80, 60, "DC2626"), bar(300, 140, 80, 60), bar(500, 60, 80, 140)],
    texts: [text("($3.0M)", 140, 276), text("$3.0M", 340, 128), text("$7.0M", 540, 48), ...years],
  });
  assert.deepEqual(chart.series[0].values, [-3, 3, 7]);
  assert.deepEqual(chart.series[0].pointColors, ["DC2626", BLUE, BLUE]);
  assert.equal(chart.series[0].format.parentheses, true);
});

test("one unreadable label refuses the chart, even when an axis would allow a guess", () => {
  const reason = refused({
    bars: threeBars,
    texts: [text("0", 60, 360), text("100", 55, 60), text("71.4", 140, 208), text("n.a.", 340, 168), text("90.2", 540, 108), ...years],
  });
  assert.match(reason, /1 of 3 bars have no printed number/);
});

test("mixed units are refused", () => {
  assert.match(
    refused({ bars: threeBars, texts: [text("$900K", 140, 208), text("$1.2M", 340, 168), text("$1.9M", 540, 108), ...years] }),
    /different units|do not agree/,
  );
});

test("labels that disagree with the bar sizes are refused", () => {
  assert.match(
    refused({ bars: threeBars, texts: [text("120", 140, 208), text("90", 340, 168), text("70", 540, 108), ...years] }),
    /do not agree with the sizes/,
  );
});

test("a bridge (waterfall) chart is refused, not misread", () => {
  assert.match(
    refused({
      bars: [bar(100, 200, 80, 160), bar(300, 150, 80, 50), bar(500, 150, 80, 210)],
      texts: [text("16", 140, 188), text("5", 340, 138), text("21", 540, 138), ...years],
    }),
    /waterfall/,
  );
});

test("stacked columns: one series per color, and a total above the bar is kept as text", () => {
  const { chart, leftover } = read({
    bars: [bar(100, 260, 80, 100), bar(100, 200, 80, 60, GREY), bar(300, 220, 80, 140), bar(300, 140, 80, 80, GREY)],
    texts: [
      text("50", 140, 310), text("30", 140, 230), text("80", 140, 190),
      text("70", 340, 290), text("40", 340, 180), text("110", 340, 130),
      text("FY24", 140, 380), text("FY25", 340, 380),
    ],
  });
  assert.equal(chart.type, "stackedColumn");
  assert.deepEqual(chart.series.map((s) => s.values), [[50, 70], [30, 40]]);
  assert.deepEqual(leftover.map((t) => t.text).sort(), ["110", "80"]);
});

test("horizontal bars", () => {
  const { chart } = read({
    bars: [bar(200, 20, 300, 30), bar(200, 70, 220, 30), bar(200, 120, 90, 30)],
    texts: [
      { text: "North America", x: 145, y: 35, w: 95, h: 14 }, text("Europe", 170, 85), text("Asia", 178, 135),
      text("45%", 520, 35), text("33%", 440, 85), text("14%", 310, 135),
    ],
  });
  assert.equal(chart.type, "bar");
  assert.deepEqual(chart.categories, ["North America", "Europe", "Asia"]);
  assert.deepEqual(chart.series[0].values, [45, 33, 14]);
});

test("line chart with printed points", () => {
  const { chart } = read({
    lines: [line(BLUE, [100, 150], [200, 100], [300, 50])],
    texts: [text("4.1x", 100, 136), text("5.0x", 200, 86), text("6.2x", 300, 36), text("Q1", 100, 180), text("Q2", 200, 180), text("Q3", 300, 180)],
  });
  assert.equal(chart.type, "line");
  assert.deepEqual(chart.series[0].values, [4.1, 5, 6.2]);
});

test("line chart with only an axis scale is refused: its values would be estimates", () => {
  assert.match(
    refused({
      lines: [line(BLUE, [100, 150], [200, 100], [300, 50])],
      texts: [text("0%", 40, 150), text("100%", 40, 50), text("Jan", 100, 180), text("Feb", 200, 180), text("Mar", 300, 180)],
    }),
    /no printed number/,
  );
});

test("a short stroke beside a name is a legend key; one without a name is a tick mark", () => {
  const { chart } = read({
    bars: threeBars,
    lines: [
      line("F59E0B", [140, 90], [340, 70], [540, 40]),
      { ...line("F59E0B", [600, 20], [630, 20]), swatch: true },
      { ...line(GREY, [90, 200], [98, 200]), swatch: true },
    ],
    texts: [
      ...revenue, ...years, text("18%", 140, 76), text("21%", 340, 56), text("24%", 540, 26),
      { text: "EBITDA margin", x: 682, y: 20, w: 92, h: 14 },
    ],
  });
  assert.deepEqual(chart.series.map((s) => s.name), ["Series 1", "EBITDA margin"]);
});

test("text that is not data is handed back; axis numbers are set apart", () => {
  const { leftover, axis } = read({
    bars: threeBars,
    texts: [...revenue, ...years, text("CAGR 31%", 700, 60), text("0", 60, 360), text("150", 53, 60)],
  });
  assert.deepEqual(leftover.map((t) => t.text), ["CAGR 31%"]);
  assert.deepEqual(axis.map((t) => t.text).sort(), ["0", "150"]);
});

test("years as plain numbers are labels, not values", () => {
  const { chart } = read({
    bars: threeBars,
    texts: [...revenue, text("2023", 140, 380), text("2024", 340, 380), text("2025", 540, 380)],
  });
  assert.deepEqual(chart.categories, ["2023", "2024", "2025"]);
});

test("the SlidePress sample: bars not drawn to exact scale still read correctly", () => {
  const { chart } = read({
    bars: [bar(95, 78, 110, 62, "BFDBFE"), bar(295, 60, 110, 80, "93C5FD"), bar(495, 42, 110, 98, "3B82F6"), bar(695, 24, 110, 116)],
    texts: [
      text("$11.2M", 150, 68), text("$13.7M", 350, 50), text("$15.9M", 550, 32), text("$18.4M", 750, 14),
      text("Q1 2026", 150, 162), text("Q2 2026", 350, 162), text("Q3 2026", 550, 162), text("Q4 2026", 750, 162),
    ],
  });
  assert.deepEqual(chart.series[0].values, [11.2, 13.7, 15.9, 18.4]);
});
