/** A new table from cells of Excel: the look comes from the deck, the emphasis from Excel. All numbers are invented. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { cellAt } from './editTable.ts';
import { columnWidths, fitOnSlide, headerRowsOf, nearestTable, tableFromCells, textSizeOf, withTextSize } from './newTable.ts';
import { readCells, type CellBlock } from './readCells.ts';
import type { BorderStyle, SlideData, SlideElement, TableCellData, TableElement } from './types.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const samples = JSON.parse(readFileSync(`${import.meta.dirname}/../../tests/browser/fixtures/excel-samples.json`, 'utf8'));
function sample(name: 'look' | 'grid' | 'column' | 'formats'): CellBlock {
  const block = readCells(samples[name].text, samples[name].html);
  assert.ok(typeof block === 'object');
  return block;
}
const block = (rows: string[][]): CellBlock => ({
  rows: rows.length,
  cols: rows[0].length,
  cells: rows.flatMap((row, top) => row.map((text, left) => ({ top, left, bottom: top, right: left, runs: text ? [{ text }] : [], align: 'left' as const }))),
});

const SLIDE = { w: 13.333, h: 7.5 };
const line = (color: string): BorderStyle => ({ color, alpha: 1, widthPt: 1, dash: 'solid' });
const cell = (text: string, change: Partial<TableCellData> = {}): TableCellData => ({
  text, runs: [{ text }], color: '222222', fontSizePt: 11, fontFace: 'Garamond', align: 'left', valign: 'middle', isHeader: false,
  borders: { bottom: line('CCCCCC') }, paddingPt: { top: 3, right: 5, bottom: 3, left: 5 }, ...change,
});
const head = (text: string) =>
  cell(text, { isHeader: true, color: 'FFFFFF', fill: { hex: '1E3A5F', alpha: 1 }, runs: [{ text, bold: true, color: 'FFFFFF', fontSizePt: 10 }], borders: {} });
const striped = { fill: { hex: 'F1F5F9', alpha: 1 } };
/** Striped, with a bold total and one red number. */
const model: TableElement = {
  id: 'model', kind: 'table', x: 1, y: 1, w: 6, h: 2, zIndex: 1, colWidthsIn: [3, 1.5, 1.5], rowHeightsIn: [0.4, 0.4, 0.4, 0.4, 0.4],
  rows: [
    ['US$m', 'FY24', 'FY25'].map(head),
    [cell('Revenue'), cell('42.1', { runs: [{ text: '42.1', color: 'FF0000', underline: true }] }), cell('57.9')],
    ['EBITDA', '10.2', '13.9'].map((text) => cell(text, striped)),
    ['Capex', '2.0', '2.1'].map((text) => cell(text)),
    ['Total', '8.1', '7.4'].map((text) => cell(text, { bold: true, runs: [{ text, bold: true }], borders: { top: line('000000'), bottom: line('000000') } })),
  ],
};
const slide = (elements: SlideElement[], color = 'FFFFFF'): SlideData => ({ id: `s${elements.length}${color}`, index: 0, title: '', background: { color }, elements });
const fromDeck = (name: Parameters<typeof sample>[0]) => tableFromCells(sample(name), [slide([model])], 0, SLIDE);
function at(table: TableElement, row: number, col: number): TableCellData {
  const place = cellAt(table, row - 1, col - 1);
  assert.ok(place && place.top === row - 1 && place.left === col - 1, `no cell at ${row}, ${col}`);
  return place.cell;
}

test('the header is found, and a row of figures is never one', () => {
  assert.deepEqual([headerRowsOf(sample('look')), headerRowsOf(sample('grid')), headerRowsOf(sample('column'))], [2, 1, 0]);
  assert.equal(headerRowsOf(block([['Metric', '2024', '2025'], ['Revenue', '42.1', '57.9']])), 1, 'years are no figures');
  assert.equal(headerRowsOf(block([['Summary', '', ''], ['Revenue', '42.1', '57.9']])), 1);
  assert.equal(headerRowsOf(block([['Revenue', 'EBITDA']])), 0, 'one row alone');
});

test('the new table looks like the one in the deck, and brings no color of Excel', () => {
  const table = fromDeck('look');
  assert.doesNotMatch(JSON.stringify(table), /0B2A5B|Aptos/);
  for (const [row, col] of [[1, 1], [2, 2], [2, 4]]) {
    const header = at(table, row, col);
    assert.deepEqual([header.fill?.hex, header.runs[0].color, header.runs[0].bold, header.runs[0].fontSizePt, header.isHeader], ['1E3A5F', 'FFFFFF', true, 10, true]);
  }
  const revenue = at(table, 3, 3);
  assert.deepEqual([revenue.text, revenue.fontFace, revenue.runs[0].fontSizePt, revenue.isHeader], ['57.9', 'Garamond', 11, false]);
  assert.deepEqual([3, 4, 5].map((row) => at(table, row, 2).fill?.hex), [undefined, 'F1F5F9', undefined], 'the stripes go on');
});

test('one odd cell of the deck does not color or underline a full new table', () => {
  const table = fromDeck('look');
  assert.deepEqual([at(table, 3, 2).runs[0].color, at(table, 3, 2).runs[0].underline], ['222222', undefined]);
  assert.equal(at(table, 3, 2).runs[0].bold, undefined);
});

test('bold and italic rows, total lines, merged cells, alignment and indents come from Excel', () => {
  const table = fromDeck('look');
  const title = at(table, 1, 1);
  assert.deepEqual([title.text, title.colspan, title.align], ['US$ in millions', 4, 'center']);
  assert.equal(at(table, 4, 1).paddingPt.left, 5 + 9);
  assert.equal(at(table, 3, 1).paddingPt.left, 5);
  assert.deepEqual([at(table, 5, 3).italic, at(table, 5, 3).runs[0].italic], [true, true]);
  for (const col of [1, 2, 3, 4]) {
    const total = at(table, 6, col);
    assert.deepEqual([total.bold, total.runs[0].bold], [true, true]);
    assert.deepEqual([total.borders.top?.widthPt, total.borders.top?.color, total.borders.bottom?.widthPt], [0.5, '222222', 1.5]);
    assert.equal(at(table, 5, col).borders.bottom?.widthPt, 0.5, 'the row above shares the line');
  }
  assert.equal(at(table, 3, 1).borders.bottom?.color, 'CCCCCC', 'other lines are the ones of the deck');
  assert.equal(at(table, 3, 2).align, 'right');
});

test('a grid in Excel is no emphasis: the lines of the deck stay', () => {
  const table = fromDeck('grid');
  assert.deepEqual(at(table, 2, 2).borders, { bottom: line('CCCCCC') });
});

test('footnote marks and the red of a negative without a minus sign stay', () => {
  const table = fromDeck('formats');
  assert.deepEqual(at(table, 21, 1).runs.map((run) => [run.text, run.script]), [['EBITDA', undefined], ['1', 'super']]);
  assert.equal(at(table, 14, 2).runs[0].color, 'FF0000');
  assert.equal(at(table, 13, 2).runs[0].color, '222222');
});

test('a cell without words can be typed in, in the look of the table', () => {
  const [run] = at(fromDeck('look'), 7, 2).runs;
  assert.deepEqual([run.text, run.fontFace, run.color], ['', 'Garamond', '222222']);
});

test('the nearest table of the deck is the model: this slide, then before, then after', () => {
  const named = (id: string, change: Partial<TableElement> = {}) => ({ ...model, id, ...change });
  const deck = [slide([named('first')]), slide([named('before')]), slide([]), slide([named('after')])];
  assert.equal(nearestTable(deck, 2)?.id, 'before');
  assert.equal(nearestTable(deck, 3)?.id, 'after');
  assert.equal(nearestTable([slide([]), slide([named('after')])], 0)?.id, 'after');
  const small = named('small', { rows: [[cell('a')]], colWidthsIn: [1], rowHeightsIn: [1] });
  assert.equal(nearestTable([slide([named('hidden', { hidden: true }), small])], 0), undefined);
  assert.equal(nearestTable([slide([small, named('large')])], 0)?.id, 'large');
});

test('without a table in the deck, the text can be read on a dark slide, and the header has a line', () => {
  const table = tableFromCells(sample('look'), [slide([], '0F172A')], 0, SLIDE);
  const [header, body] = [at(table, 2, 2), at(table, 3, 2)];
  assert.equal(body.color, body.runs[0].color);
  assert.ok(parseInt(body.color.slice(0, 2), 16) > 200, `${body.color} on a dark slide`);
  assert.deepEqual([body.fontSizePt, body.fill, header.fill, header.runs[0].bold, body.runs[0].bold], [12, undefined, undefined, true, undefined]);
  assert.deepEqual([header.borders.bottom?.widthPt, header.borders.bottom?.color], [1, body.color]);
});

test('smaller text keeps its proportions, footnote marks and line heights', () => {
  const table = fromDeck('formats');
  table.rows[1][1] = { ...table.rows[1][1], lineSpacingPt: 22 };
  assert.equal(textSizeOf(table), 11);
  const small = withTextSize(table, 5.5);
  assert.equal(textSizeOf(small), 5.5);
  assert.deepEqual([small.rows[1][1].lineSpacingPt, small.rows[1][1].fontSizePt, small.rows[1][1].paddingPt.top], [11, 5.5, 1.5]);
  assert.equal(at(small, 21, 1).runs[1].script, 'super');
  assert.equal(at(withTextSize(fromDeck('look'), 5.5), 1, 1).runs[0].fontSizePt, 5, 'the header was smaller before too');
  assert.equal(table.rows[0][0].runs[0].fontSizePt, 11, 'the table that went in is not changed');
});

test('columns are as wide as their text, and only the widest gives way', () => {
  const need = { wordsIn: [1, 0.5, 0.5], textIn: [6, 1, 1] };
  assert.deepEqual(columnWidths(need, 10), [6, 1, 1]);
  assert.deepEqual(columnWidths(need, 5)?.map((width) => Math.round(width * 100) / 100), [3, 1, 1]);
  assert.equal(columnWidths(need, 1.9), null, 'a word would break');
  const tight = columnWidths({ wordsIn: [2, 0.5, 0.5], textIn: [3, 3, 0.8] }, 5);
  assert.ok(tight);
  assert.deepEqual(tight.map((width) => Math.round(width * 100) / 100), [2.1, 2.1, 0.8]);
});

test('figures stand as far from their edge as the words of the deck do from theirs', () => {
  // The import gives the side that text is not aligned to less space, so that nothing wraps in PowerPoint
  const uneven = { ...model, rows: model.rows.map((row) => row.map((c) => ({ ...c, paddingPt: { top: 3, right: 4.2, bottom: 3, left: 12 } }))) };
  const table = tableFromCells(sample('look'), [slide([uneven])], 0, SLIDE);
  const sides = (row: number, col: number) => [at(table, row, col).paddingPt.left, at(table, row, col).paddingPt.right];
  assert.deepEqual([sides(3, 1), sides(3, 2), sides(1, 1)], [[12, 4.2], [4.2, 12], [4.2, 4.2]]);
});

/** Stands in for the browser: a letter is half as wide as high, a line 1.2 times as high. */
const measure = (table: TableElement) => {
  const widthOf = (letters: number, cell: TableCellData) => (letters * cell.fontSizePt * 0.5 + cell.paddingPt.left + cell.paddingPt.right) / 72;
  const widest = (lettersOf: (text: string) => number) =>
    table.colWidthsIn.map((_, col) => Math.max(...table.rows.map((row) => (row[col] ? widthOf(lettersOf(row[col].text), row[col]) : 0))));
  return {
    wordsIn: widest((text) => Math.max(...text.split(' ').map((word) => word.length))),
    textIn: widest((text) => text.length),
    rowsIn: table.rows.map(([{ fontSizePt, paddingPt }]) => (fontSizePt * 1.2 + paddingPt.top + paddingPt.bottom) / 72),
  };
};
const plainTable = (rows: number, cols: number) => tableFromCells(block(Array.from({ length: rows }, () => Array.from({ length: cols }, () => '1,234.5'))), [slide([])], 0, SLIDE);

test('a table that fits keeps the size of its text and lies in the middle', () => {
  const table = fitOnSlide(plainTable(5, 4), SLIDE, measure);
  assert.equal(textSizeOf(table), 12);
  assert.ok(Math.abs(table.x + table.w / 2 - SLIDE.w / 2) < 0.001 && Math.abs(table.y + table.h / 2 - SLIDE.h / 2) < 0.001);
  assert.deepEqual(table.rowHeightsIn, Array.from({ length: 5 }, () => (12 * 1.2 + 8) / 72));
});

test('the space between rows gives way before the text gets smaller', () => {
  const table = fitOnSlide(plainTable(22, 4), SLIDE, measure);
  assert.equal(textSizeOf(table), 12);
  assert.ok(table.h <= SLIDE.h - 1 + 1e-6 && table.h > SLIDE.h - 1.2, `no more than needed: ${table.h}`);
});

test('a table that is too large gets smaller text, in full points, and never less than 8', () => {
  // 20 columns need 12.5 inches at 10 pt and 11.25 at 9 pt. 12.3 are free
  const wide = fitOnSlide(plainTable(5, 20), SLIDE, measure);
  assert.equal(textSizeOf(wide), 9);
  assert.ok(wide.w <= SLIDE.w - 1 + 1e-6);
  const high = fitOnSlide(plainTable(30, 3), SLIDE, measure);
  assert.equal(textSizeOf(high), 10);
  const never = fitOnSlide(plainTable(75, 30), SLIDE, measure);
  assert.equal(textSizeOf(never), 8);
  assert.ok(never.h > SLIDE.h && never.w > SLIDE.w && never.x === 0 && never.y === 0, 'it runs over the edge, and nothing is cut');
});

test('a deck with smaller text than 8 pt keeps it', () => {
  const tiny = withTextSize(plainTable(75, 30), 7);
  assert.equal(textSizeOf(fitOnSlide(tiny, SLIDE, measure)), 7);
});

test('a title over two rows leaves no row without a cell, because PowerPoint cannot read that', () => {
  const title = { top: 0, left: 0, bottom: 1, right: 2, runs: [{ text: 'US$ in millions' }], align: 'left' as const };
  const rows = block([['', '', ''], ['', '', ''], ['Revenue', '57.9', '61.1']]);
  const table = tableFromCells({ ...rows, cells: [title, ...rows.cells.filter((c) => c.top === 2)] }, [slide([model])], 0, SLIDE);
  assert.deepEqual(table.rows.map((row) => row.map((c) => [c.text, c.colspan, c.rowspan])), [
    [['US$ in millions', 3, undefined]],
    [['Revenue', undefined, undefined], ['57.9', undefined, undefined], ['61.1', undefined, undefined]],
  ]);
  assert.equal(table.rowHeightsIn.length, 2);
});

test('the text can be read, also when the look comes from a slide of another color', () => {
  const white = (text: string) => cell(text, { color: 'FFFFFF', runs: [{ text, color: 'FFFFFF' }] });
  const onDark = { ...model, rows: [['US$m', 'FY24', 'FY25'], ['Revenue', '42.1', '57.9'], ['EBITDA', '10.2', '13.9']].map((row) => row.map(white)), rowHeightsIn: [0.4, 0.4, 0.4] };
  const table = tableFromCells(sample('grid'), [slide([onDark], '0F172A'), slide([])], 1, SLIDE);
  assert.deepEqual([at(table, 1, 1), at(table, 2, 2)].map((c) => [c.color, c.runs[0].color]), [['1E293B', '1E293B'], ['1E293B', '1E293B']]);
  // A dark band in the model, with the usual dark text of its other rows
  const band = { ...model, rows: [model.rows[0], ['North', '1.0', '2.0'].map((text) => cell(text, { fill: { hex: '1E3A5F', alpha: 1 }, runs: [{ text, color: 'FFFFFF' }] })), ...model.rows.slice(2)] };
  const banded = at(tableFromCells(sample('grid'), [slide([band])], 0, SLIDE), 2, 2);
  assert.deepEqual([banded.fill?.hex, banded.runs[0].color], ['1E3A5F', 'FFFFFF']);
  assert.equal(at(fromDeck('formats'), 14, 2).runs[0].color, 'FF0000', 'red can be read on white');
});
