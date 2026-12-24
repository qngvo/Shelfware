import test from 'node:test';
import assert from 'node:assert/strict';
import { axisScale, chartLayout, textWidth } from './chartLayout.ts';
import type { ChartElement, ChartSeries } from './types.ts';

/**
 * The expected places were measured in desktop PowerPoint on 2026-12-23, in charts exported by this app: 72 points are
 * one inch, from the top left corner of the chart. A change here that no new measurement asks for is a mistake.
 */

const revenue: ChartSeries = { name: 'Revenue', values: [11.2, 13.7, 15.9, 18.4], color: '1D4ED8' };
const ebitda: ChartSeries = { name: 'EBITDA', values: [2.1, 3.4, 4.6, 6.2], color: 'F59E0B' };
const loss: ChartSeries = { ...revenue, values: [-4.2, 1.5, 6.3, 9.8] };
const margin: ChartSeries = { name: 'Margin', values: [18, 21, 24, 28], color: '0F766E', asLine: true };
const mix: ChartSeries = { name: 'FY24', values: [60, 30, 10], color: '0F766E' };
const parts = ['Software', 'Services', 'Hardware'];

const chart = (size: [number, number], change: Partial<ChartElement> = {}): ChartElement => ({
  id: 'c', kind: 'chart', x: 0, y: 0, w: size[0], h: size[1], zIndex: 1, chartType: 'col',
  categories: ['Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026'], series: [revenue], showLegend: false, showDataLabels: true, ...change,
});
const wide: [number, number] = [9.6, 2];
const tall: [number, number] = [3, 5];

function near(actual: number[], expected: number[], by: number, name: string) {
  assert.ok(actual.length === expected.length && actual.every((n, i) => Math.abs(n - expected[i]) <= by), `${name}: ${actual.map((n) => n.toFixed(1))} is not ${expected}`);
}
const plotOf = (c: ChartElement) => {
  const { x, y, w, h } = chartLayout(c).plot;
  return [x, y, w, h];
};

test('the plot area is where PowerPoint puts it, in a wide and in a tall box', () => {
  const titled = { series: [revenue, ebitda], showLegend: true, title: 'Revenue and EBITDA' };
  const cases: Array<[string, ChartElement, number[]]> = [
    ['columns, wide', chart(wide), [24.3, 11, 655.9, 109.3]],
    ['columns, tall', chart(tall), [24.3, 11, 180.7, 325.3]],
    ['line, wide', chart(wide, { chartType: 'line' }), [24.3, 11, 655.9, 109.3]],
    ['area, tall', chart(tall, { chartType: 'area' }), [24.3, 11, 180.7, 325.3]],
    ['bars, wide', chart(wide, { chartType: 'bar' }), [53.5, 22, 621.7, 111]],
    ['bars, tall', chart(tall, { chartType: 'bar' }), [53.5, 22, 146.5, 327]],
    ['bars with a legend', chart(tall, { chartType: 'bar', series: [revenue, ebitda], showLegend: true }), [53.5, 22, 146.5, 302.9]],
    ['title and legend, wide', chart(wide, titled), [24.3, 40.7, 655.9, 55.5]],
    ['title in two lines, tall', chart(tall, titled), [24.3, 61.4, 180.7, 250.8]],
    ['a loss, wide', chart(wide, { series: [loss] }), [24.3, 11, 655.9, 109.3]],
    ['a margin line: no numbers at the side', chart(tall, { series: [revenue, margin], showLegend: true }), [11, 11, 194, 301.2]],
    ['pie, wide', chart(wide, { chartType: 'pie', categories: parts, series: [mix], showLegend: true }), [296.6, 11, 97.9, 97.9]],
    ['pie, tall', chart(tall, { chartType: 'pie', categories: parts, series: [mix], showLegend: true }), [11, 71, 194, 194]],
    ['doughnut with a title, wide', chart(wide, { chartType: 'doughnut', categories: parts, series: [mix], title: 'Mix' }), [306.6, 47.8, 78, 78]],
    ['doughnut with a title, tall', chart(tall, { chartType: 'doughnut', categories: parts, series: [mix], title: 'Mix' }), [24.5, 111.3, 167, 167]],
  ];
  for (const [name, c, expected] of cases) near(plotOf(c), expected, 0.6, name);
});

test('a title breaks where PowerPoint breaks it', () => {
  const lines = (w: number, title: string) => chartLayout(chart([w, 4], { title })).title.length;
  assert.deepEqual([lines(3, 'Revenue and EBITDA'), lines(3.25, 'Revenue and EBITDA')], [2, 1]);
  assert.equal(lines(5.63, 'Net sales and profit, $ million, by quarter'), 2);
});

test('long names take the room that PowerPoint gives them', () => {
  const long = ['Recurring software revenue', 'Services', 'Hardware', 'Other'];
  // Beside bars: in one line, or broken where half of the chart is used
  near([chartLayout(chart([6, 3], { chartType: 'bar', categories: long })).plot.x], [137.9], 0.6, 'one line');
  near([chartLayout(chart([3, 3], { chartType: 'bar', categories: long })).plot.x], [99], 0.6, 'broken');
  // Under columns: broken, and turned when a single word does not fit
  const under = (w: number, categories: string[]) => chartLayout(chart([w, 3], { categories }));
  near([under(6, long).plot.h, under(4, long).plot.h], [169.8, 158.3], 0.6, 'two and three lines');
  const words = ['Infrastructure', 'Telecommunications', 'Pharmaceuticals', 'Transportation'];
  near([under(4, words).plot.h], [119.7], 0.8, 'turned');
  assert.deepEqual([under(6, long).names.turn, under(4, words).names.turn], [0, 45]);
  const years = (count: number) => Array.from({ length: count }, (_, i) => `FY${10 + i}`);
  const many = (w: number, count: number) =>
    chartLayout(chart([w, 3], { categories: years(count), series: [{ ...revenue, values: years(count).map((_, i) => 5 + i) }] }));
  near([many(3, 8).plot.h, many(6, 12).plot.h, many(3, 12).plot.h, many(6, 24).plot.h], [167.7, 181.3, 168.6, 167.7], 0.8, 'many years');
  assert.deepEqual([many(3, 12).names.turn, many(3, 24).names.turn, many(3, 24).names.every], [90, 90, 2]);
});

test('turned names that would take half of the chart are cut short, as in PowerPoint', () => {
  const names = (h: number) => chartLayout(chart([2.5, h], { categories: ['Recurring software revenue', 'Services', 'Hardware', 'Other'] }));
  assert.deepEqual(names(2.125).names.lines, [['Recurring…'], ['Services'], ['Hardware'], ['Other']]);
  assert.deepEqual(names(2.5).names.lines[0], ['Recurring software…']);
  assert.deepEqual(names(3).names.lines[0], ['Recurring software revenue']);
  near([names(2.125).plot.h, names(2.5).plot.h, names(3).plot.h], [90.9, 89.2, 97.7], 1, 'height');
});

test('the numbers on the axis are those of PowerPoint', () => {
  // [values, room in points, across, from zero] and [lowest, highest, step]
  const cases: Array<[number[], number, boolean, boolean, [number, number, number]]> = [
    [[18.4], 109.3, false, true, [0, 20, 5]], [[18.4], 118.3, false, true, [0, 20, 2]], [[18.4], 46.3, false, true, [0, 20, 10]], [[18.4], 55.3, false, true, [0, 20, 5]],
    [[18.4], 162, true, true, [0, 20, 10]], [[18.4], 180, true, true, [0, 20, 5]], [[18.4], 396, true, true, [0, 20, 5]], [[18.4], 414, true, true, [0, 20, 2]],
    [[8.4], 360, true, true, [0, 9, 1]], [[7], 324, true, true, [0, 8, 1]], [[5.5], 234, true, true, [0, 6, 2]], [[5.5], 252, true, true, [0, 6, 1]], [[5.5], 245.52, true, true, [0, 6, 2]], [[7], 82.3, false, true, [0, 8, 2]], [[7], 91.3, false, true, [0, 8, 1]],
    [[0.08], 217, false, true, [0, 0.09, 0.01]], [[1], 217, false, true, [0, 1.2, 0.2]], [[3.3], 217, false, true, [0, 3.5, 0.5]], [[4.7], 217, false, true, [0, 5, 0.5]],
    [[99], 217, false, true, [0, 120, 20]], [[120], 217, false, true, [0, 140, 20]], [[870], 217, false, true, [0, 1000, 100]], [[123456], 217, false, true, [0, 140000, 20000]],
    [[-4.2, 9.8], 109.3, false, false, [-6, 12, 2]], [[-4.2, 9.8], 216, true, false, [-5, 15, 5]], [[-50, 90], 217, false, false, [-60, 100, 20]], [[-5, -2], 217, false, false, [-6, 0, 1]],
    // A line may start above zero when all values are close to each other. Columns never do
    [[100, 103], 217, false, false, [98.5, 103.5, 0.5]], [[84, 100], 217, false, false, [75, 105, 5]], [[80, 110], 217, false, false, [0, 120, 20]], [[100, 103], 217, false, true, [0, 120, 20]],
  ];
  for (const [values, length, isAcross, fromZero, [min, max, step]] of cases) {
    assert.deepEqual(axisScale(values, { length, isAcross, fromZero }), { min, max, step }, `${values} in ${length}`);
  }
});

test('long names and legends do not change the steps in the way one would think: PowerPoint counts before the names get room', () => {
  const steps = (c: ChartElement) => {
    const { min, max, step } = chartLayout(c).scale!;
    return Math.round((max - min) / step);
  };
  const long = ['Recurring software revenue', 'Services', 'Hardware', 'Other'];
  const five = ['Software', 'Services', 'Hardware', 'Maintenance', 'Consulting'].map((name) => ({ ...revenue, name }));
  // [size, change, steps], at both sides of the size where PowerPoint takes more steps
  const cases: Array<[[number, number], Partial<ChartElement>, number]> = [
    [[2.5, 2], { categories: long }, 4], [[2.5, 2.125], { categories: long }, 10],
    [[5, 2.25], { showLegend: true }, 4], [[5, 2.375], { showLegend: true }, 10],
    [[2.5, 2.75], { showLegend: true, series: five }, 4], [[2.5, 2.875], { showLegend: true, series: five }, 10],
    [[5, 2.375], { title: 'Revenue' }, 4], [[5, 2.5], { title: 'Revenue' }, 10],
    [[5, 1.875], { title: 'Revenue', showLegend: true }, 2], [[5, 2], { title: 'Revenue', showLegend: true }, 4],
    [[5, 2.75], { title: 'Revenue', showLegend: true }, 4], [[5, 2.875], { title: 'Revenue', showLegend: true }, 10],
    [[5.5, 3], { chartType: 'bar', categories: long }, 4], [[5.75, 3], { chartType: 'bar', categories: long }, 10],
  ];
  for (const [size, change, expected] of cases) assert.equal(steps(chart(size, change)), expected, `${size} ${JSON.stringify(change).slice(0, 60)}`);
});

test('an axis can always be drawn, also without any height in the numbers', () => {
  for (const values of [[0], [5, 5], [-3, -3], [1e-9], [2.5e12]]) {
    const { min, max, step } = axisScale(values, { length: 100, isAcross: false, fromZero: false });
    assert.ok(max > min && step > 0 && (max - min) / step <= 10, `${values}: ${min} to ${max} by ${step}`);
    for (const value of values) assert.ok(min <= value && value <= max, `${value} is on the axis`);
  }
});

test('a legend stands in the middle under the chart, in rows when it is too long', () => {
  const names = ['Software', 'Services', 'Hardware', 'Maintenance', 'Consulting'];
  const legendOf = (w: number, count: number, chartType: ChartElement['chartType'] = 'col') =>
    chartLayout(chart([w, 3], { chartType, showLegend: true, series: names.slice(0, count).map((name) => ({ ...revenue, name })) })).legend!;
  const rows = (w: number, count: number, chartType?: ChartElement['chartType']) => new Set(legendOf(w, count, chartType).entries.map((e) => e.y)).size;
  assert.deepEqual([rows(2.5, 3), rows(2.5, 3, 'line'), rows(4, 3, 'line'), rows(2.5, 5), rows(4, 5), rows(8, 5)], [1, 2, 1, 3, 2, 1]);
  // Names of very different lengths still fit in one row, although equal columns would not
  const three = ['Net sales', 'Gross profit', 'Adjusted EBITDA'].map((name) => ({ ...revenue, name }));
  const uneven = (w: number, chartType: ChartElement['chartType']) => new Set(chartLayout(chart([w, 4], { chartType, showLegend: true, series: three })).legend!.entries.map((e) => e.y)).size;
  assert.deepEqual([uneven(3.4, 'area'), uneven(4.27, 'line')], [1, 1]);
  const { x, y, w, h } = legendOf(4, 3).box;
  near([x, y, w, h], [58.3, 191.9, 171.3, 18.1], 2.5, 'one row');
  near([legendOf(4, 5).box.y, legendOf(2.5, 5).box.y], [175.3, 157.3], 0.9, 'more rows push the legend up');
});

test('letters are as wide as in Arial', () => {
  near([textWidth('Revenue and EBITDA', 18), textWidth('Q1 2026', 10), textWidth('140000', 9)], [177.1, 38.4, 30], 0.2, 'width');
  assert.ok(textWidth('Größe €', 10) > 25, 'other letters count too');
});

test('a chart of any size, with any numbers, can be drawn', () => {
  const kinds: Array<ChartElement['chartType']> = ['col', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'];
  for (const chartType of kinds) {
    for (const size of [[0.08, 0.08], [0.5, 4], [12, 0.3], [13, 7]] as Array<[number, number]>) {
      for (const values of [[], [0, 0], [-1, NaN], [1e9, 3]]) {
        const { plot, scale } = chartLayout(chart(size, { chartType, title: 'A long title for a small chart', showLegend: true, series: [{ ...revenue, values }, { ...margin, values }] }));
        const numbers = [...Object.values(plot), ...(scale ? Object.values(scale) : [])];
        assert.ok(numbers.every(Number.isFinite) && plot.w > 0 && plot.h > 0 && (!scale || scale.max > scale.min), `${chartType} ${size} ${values}: ${numbers}`);
      }
    }
  }
});
