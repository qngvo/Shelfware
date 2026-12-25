/**
 * Safety test for cells that are pasted from Excel. A number may not change, move, or lose its sign without a word.
 * The samples are what desktop Excel gave to a page in Chrome on 2026-12-24. All numbers are invented.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { MAX_TABLE } from './editTable.ts';
import { readCells, type CellBlock, type CellsRead, type CopiedCell } from './readCells.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;

type Sample = { text: string; html: string };
const samples = JSON.parse(
  readFileSync(`${import.meta.dirname}/../../tests/browser/fixtures/excel-samples.json`, 'utf8')
) as Record<string, Sample>;

function blockOf(read: CellsRead): CellBlock {
  assert.ok(typeof read === 'object', `no cells: ${String(read)}`);
  return read;
}
const read = ({ text, html }: Sample) => blockOf(readCells(text, html));
/** Counts from 1, as Excel does. */
function at(block: CellBlock, row: number, col: number): CopiedCell {
  const cell = block.cells.find((c) => c.top === row - 1 && c.left === col - 1);
  assert.ok(cell, `no cell at ${row}, ${col}`);
  return cell;
}
const words = (cell: CopiedCell) => cell.runs.map((run) => (run.breakLine ? '\n' : run.text)).join('');
const column = (block: CellBlock, col: number) => Array.from({ length: block.rows }, (_, row) => at(block, row + 1, col));
const risksOf = (cells: CopiedCell[]) => cells.flatMap((cell, i) => (cell.risk ? [[i + 1, cell.risk]] : []));

/** A block as Excel writes it, for cases that are not in the samples. */
function excel(rows: string[][]): Sample {
  const html = rows.map((row) => `<tr>${row.map((word) => `<td>${word.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</td>`).join('')}</tr>`).join('');
  return { text: rows.map((row) => `${row.join('\t')}\r\n`).join(''), html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table>${html}</table></body></html>` };
}
const withFormat = (word: string, code: string, inner = word): Sample => ({
  text: `${word}\r\n`,
  html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style><!--\n.xl65\n\t{mso-number-format:${code};}\n--></style></head><body><table><tr><td class=xl65 align=right>${inner}</td></tr></table></body></html>`,
});

const SHOWN = [
  '57.9', '(3.0)', '12.3%', '$1,234,568', '$18.4M', '7.5x', '$(1,250.5)', '$-', 'Dec-26', '', '1.23457E+11', '007', '-12.5', '12.5', '8.5', '7.5', 'n.m.',
  '#DIV/0!', 'FY24\nactual', '12.3', '1',
];

test('each cell arrives as Excel shows it', () => {
  const block = read(samples.formats);
  assert.deepEqual([block.rows, block.cols], [21, 2]);
  assert.deepEqual(column(block, 2).map(words), SHOWN);
  assert.equal(words(at(block, 20, 1)), '"Adjusted" EBITDA');
});

test('risky numbers are named, and no others', () => {
  const block = read(samples.formats);
  assert.deepEqual(risksOf(column(block, 2)), [[11, 'shortened'], [14, 'noMinus'], [16, 'maybeNegative'], [18, 'error']]);
  assert.deepEqual(risksOf(column(block, 1)), []);
  assert.equal(at(block, 14, 2).runs[0].color, 'FF0000', 'the red is the only sign that it is negative');
  assert.equal(at(block, 13, 2).runs[0].color, undefined, 'this one has its minus sign');
});

test('a footnote mark stays a mark, or it would look like one more digit', () => {
  assert.deepEqual(at(read(samples.formats), 21, 1).runs, [{ text: 'EBITDA' }, { text: '1', script: 'super' }]);
});

test('a column that is too narrow in Excel still gives the right numbers', () => {
  const cells = column(read(samples.narrow), 2);
  assert.deepEqual(cells.map(words), SHOWN.slice(0, 17));
  assert.deepEqual(risksOf(cells), [[11, 'shortened'], [14, 'noMinus'], [16, 'maybeNegative']]);
  const figures = cells.filter((cell) => /\d/.test(words(cell)));
  assert.deepEqual(figures.map((cell) => cell.align), figures.map((cell) => (words(cell) === '007' ? 'left' : 'right')));
});

test('figures are on the right, words on the left, also where Excel says nothing', () => {
  const block = read(samples.formats);
  assert.equal(at(block, 7, 2).align, 'right', 'accounting format');
  assert.equal(at(block, 18, 2).align, 'right', 'Excel centers an error');
  assert.equal(at(block, 1, 1).align, 'left');
});

test('one column and one cell are cells too, though their text has no tab', () => {
  const block = read(samples.column);
  assert.deepEqual([block.rows, block.cols], [5, 1]);
  assert.deepEqual(column(block, 1).map(words), SHOWN.slice(0, 5));
  const one = read(samples['one-cell']);
  assert.deepEqual([one.rows, one.cols, words(one.cells[0]), one.cells[0].risk], [1, 1, '12.5', 'noMinus']);
});

test('only empty cells are no block', () => {
  assert.equal(readCells(samples.empty.text, samples.empty.html), 'empty');
});

test('merged cells, bold, italic, indent and total lines come along, hidden rows do not', () => {
  const block = read(samples.look);
  assert.deepEqual([block.rows, block.cols], [7, 4]);
  assert.doesNotMatch(block.cells.map(words).join(' '), /444|Hidden/);
  const title = at(block, 1, 1);
  assert.deepEqual([words(title), title.right, title.bottom, title.align, title.bold], ['US$ in millions', 3, 0, 'center', true]);
  assert.deepEqual([at(block, 2, 1), at(block, 2, 2)].map(words), ['', '2023A']);
  assert.equal(at(block, 4, 1).indentPt, 9);
  assert.equal(at(block, 3, 1).indentPt, undefined);
  for (const col of [1, 2, 3, 4]) {
    assert.equal(at(block, 5, col).italic, true);
    const total = at(block, 6, col);
    assert.deepEqual([total.bold, total.lineAbovePt, total.lineBelowPt], [true, 0.5, 2]);
    assert.deepEqual([at(block, 3, col).bold, at(block, 3, col).lineAbovePt, at(block, 3, col).lineBelowPt], [undefined, undefined, undefined]);
  }
});

test('a long label that runs over an empty cell moves no number', () => {
  const block = read(samples.look);
  assert.deepEqual([1, 2, 3, 4].map((col) => words(at(block, 7, col))), ['A long label that runs over the empty cell next to it', '', '7', '']);
});

test('a line on every cell is read as such', () => {
  assert.deepEqual(read(samples.grid).cells.map((cell) => [cell.lineAbovePt, cell.lineBelowPt]), [
    [0.5, 0.5], [0.5, 0.5], [undefined, 0.5], [undefined, 0.5], [undefined, 0.5], [undefined, 0.5],
  ]);
});

test('if the two versions differ in one cell, nothing is read', () => {
  const { text, html } = samples.look;
  const cases: Record<string, Sample> = {
    'another number': { text: text.replace('57.9', '57.8'), html },
    'a lost tab': { text: text.replace('42.1\t57.9', '42.157.9'), html },
    'an empty cell too few': { text: text.replace('Growth\t\t', 'Growth\t'), html },
    'a lost cell': { text, html: html.replace(/<td class=xl65 align=right>42\.1<\/td>/, '') },
    'a lost row': { text: text.replace(/Growth.*\r\n/, ''), html },
    'two rows in another order': { text: text.replace(/(Revenue.*\r\n)(Product.*\r\n)/, '$2$1'), html },
  };
  for (const [name, sample] of Object.entries(cases)) {
    assert.ok(sample.text !== text || sample.html !== html, `${name}: the sample did not change`);
    assert.equal(readCells(sample.text, sample.html), 'mismatch', name);
  }
});

test('quotes in the text are read as Excel means them', () => {
  const quoted: Sample = {
    text: '"say ""x""\tand"\t"Adjusted" EBITDA\r\n"a\nb"\t"\r\n',
    html: '<table><tr><td>say &quot;x&quot;\tand</td><td>&quot;Adjusted&quot; EBITDA</td></tr><tr><td>a<br>\n  b</td><td>&quot;</td></tr></table>',
  };
  assert.deepEqual(read(quoted).cells.map(words), ['say "x" and', '"Adjusted" EBITDA', 'a\nb', '"']);
});

test('a table can have as many rows and columns as in PowerPoint, and no more', () => {
  const block = (rows: number, cols: number) => excel(Array.from({ length: rows }, () => Array.from({ length: cols }, () => '7')));
  assert.equal(MAX_TABLE, 75);
  assert.deepEqual([read(block(75, 75)).rows, read(block(75, 75)).cols], [75, 75]);
  for (const [rows, cols] of [[76, 1], [1, 76], [76, 76]]) assert.equal(readCells(block(rows, cols).text, block(rows, cols).html), 'tooMany', `${rows} x ${cols}`);
  // Long columns. The answer comes before the HTML is read: this one does not even have the cells
  assert.equal(readCells('7\r\n'.repeat(1_000_000), '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><table>'), 'tooMany');
  assert.equal(readCells('7\r\n'.repeat(100_000), '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><table>'), 'tooMany');
});

test('words that only have a table next to them are not cells', () => {
  assert.equal(readCells('Net debt fell.\r\nSee table', '<p>Net debt fell.</p><table><tr><td>See table</td></tr></table>'), 'notCells');
  assert.equal(readCells('Revenue\t57.9', ''), 'notCells');
  // Many mails and web pages use a table only to place their text
  assert.equal(readCells('Hello\r\n\r\nNet debt fell.', '<table><tr><td><p>Hello</p><p>Net debt fell.</p></td></tr></table>'), 'notCells');
  assert.equal(readCells('Hello\r\nNet debt fell.', '<table><tr><td>Hello</td></tr><tr><td>Net debt fell.</td></tr></table>'), 'notCells');
  assert.equal(readCells('Revenue 57.9', '<p>Revenue 57.9</p>'), 'notCells');
  assert.equal(readCells('Intro\r\nRevenue\t57.9\r\n', '<p>Intro</p><table><tr><td>Revenue</td><td>57.9</td></tr></table>'), 'mismatch');
});

test('of the foreign HTML only words get in', () => {
  const sample: Sample = {
    text: 'Revenue\t57.9\r\n',
    html: '<table><tr><td onclick="alert(1)">Revenue<script>alert(2)</script><img src="x" onerror="alert(3)"></td><td><a href="https://example.com">57.9</a></td></tr></table>',
  };
  assert.deepEqual(read(sample).cells.map((cell) => cell.runs), [[{ text: 'Revenue' }], [{ text: '57.9' }]]);
});

test('a format that hides the minus sign is seen, one that shows it is not blamed', () => {
  const risk = (word: string, code: string, inner?: string) => read(withFormat(word, code, inner)).cells[0].risk;
  const red = (word: string) => `<font color="#FF0000" style='mso-ignore:color'>${word}</font>`;
  assert.equal(risk('7.5', '"0\\.0\\;0\\.0"'), 'maybeNegative');
  assert.equal(risk('7.5', '"0\\.0_\\)\\;0\\.0_\\)"'), 'maybeNegative', 'space as wide as a bracket is no bracket');
  assert.equal(risk('0.0', '"0\\.0\\;0\\.0"'), undefined, 'a zero');
  assert.equal(risk('7.5', '"0\\.0_\\)\\;\\\\\\(0\\.0\\\\\\)"'), undefined, 'brackets');
  assert.equal(risk('7.5', '"0\\.0\\;\\0022less \\00220\\.0"'), 'maybeNegative');
  // All four asked in Excel
  assert.equal(risk('7.5', '"General\\;\\[Red\\]General"', red('7.5')), 'noMinus');
  assert.equal(risk('7.5 US-$', '"0\\.0\\0022 US-$\\0022\\;0\\.0\\0022 US-$\\0022"'), 'maybeNegative', 'the dash belongs to the unit');
  assert.equal(risk('-7.5', '"0\\.0\\;\\0022-\\00220\\.0"'), undefined);
  assert.equal(risk('7.5-', '"0\\.0\\;0\\.0-"'), undefined);
  assert.equal(risk('7.5', '"0\\.0\\;\\[Red\\]0\\.0"', red('7.5')), 'noMinus');
  assert.equal(risk('7.5', '"0\\.0\\;\\[Red\\]0\\.0"', '<font color=red>7.5</font>'), 'noMinus', 'a color by name');
  assert.equal(risk('7.5', '"0\\.0\\;\\[Red\\]0\\.0"'), undefined, 'not red, so it is positive');
  // Asked Excel: with a condition other than "below zero" it writes the minus sign itself
  assert.equal(risk('7.5', '"\\[>=1000\\]\\#\\,\\#\\#0\\,\\0022K\\0022\\;0\\.0"'), undefined);
  assert.equal(risk('7.5', '"\\[<0\\]0\\.0\\;0\\.0"'), 'maybeNegative');
  assert.equal(risk('7.5', '"\\[>=0\\]0\\.0\\;0\\.0"'), 'maybeNegative');
  assert.equal(risk('7.5', '"\\[Blue\\]0\\.0\\;\\[Red\\]0\\.0"', '<font color="#0000FF">7.5</font>'), 'maybeNegative', 'both have a color');
});

test('a number that Excel did not show at all is named', () => {
  assert.equal(read(excel([['Cash', '####']])).cells[1].risk, 'notShown');
  assert.deepEqual(read(excel([['#', 'Company'], ['1', 'Acme']])).cells.map((cell) => cell.risk), [undefined, undefined, undefined, undefined], 'the header of a ranking');
});

test('a number that Excel shortened is named, also with a decimal comma', () => {
  const [point, comma, plain] = read(excel([['1.23457E+11', '-1,2E-05', '1E']])).cells;
  assert.deepEqual([point.risk, comma.risk, plain.risk], ['shortened', 'shortened', undefined]);
});

test('spaces that line up numbers go, spaces that indent words stay as an indent', () => {
  const [figure, label] = read(excel([[' 57.9 ', '  of which leases ']])).cells;
  assert.deepEqual([words(figure), figure.indentPt], ['57.9', undefined]);
  assert.deepEqual([words(label), label.indentPt], ['of which leases', 6]);
});

test('other languages and signs that would break the file', () => {
  assert.deepEqual(read(excel([['Doanh thu thuần', '57,9 €', 'a\u0007b']])).cells.map(words), ['Doanh thu thuần', '57,9 €', 'ab']);
});

test('a number that is struck out in Excel is struck out here, or it would look valid', () => {
  const sample = excel([['Revenue', '57.9 61.1']]);
  const struck = { ...sample, html: sample.html.replace('57.9 61.1', '<s>57.9</s> 61.1') };
  assert.deepEqual(read(struck).cells[1].runs, [{ text: '57.9 ', strike: true }, { text: '61.1' }]);
  const styled = { ...sample, html: sample.html.replace('<td>57.9 61.1', "<td style='text-decoration:line-through'>57.9 61.1") };
  assert.deepEqual(read(styled).cells[1].runs, [{ text: '57.9 61.1', strike: true }]);
});

test('a title that is merged over two rows, as Excel writes it', () => {
  // The second row has no cell of its own. The last one is only for the widths of the columns
  const html = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><table><tr><td colspan=3 rowspan=2>US$ in millions</td></tr><tr height=20></tr>
    <tr><td>Revenue</td><td>57.9</td><td>61.1</td></tr><![if supportMisalignedColumns]><tr height=0 style='display:none'><td></td><td></td><td></td></tr><![endif]></table></html>`;
  const block = read({ text: 'US$ in millions\t\t\r\n\t\t\r\nRevenue\t57.9\t61.1\r\n', html });
  assert.deepEqual([block.rows, block.cols, block.cells[0].bottom, block.cells[0].right], [3, 3, 1, 2]);
  assert.deepEqual(block.cells.map(words), ['US$ in millions', 'Revenue', '57.9', '61.1']);
});

test('a picture or chart over the cells is noticed', () => {
  const sample = excel([['Revenue', '57.9'], ['EBITDA', '']]);
  const withChart = { ...sample, html: sample.html.replace('<td></td>', '<td><!--[if gte vml 1]><v:shape/><![endif]--><img width=200 height=100 src="file:///C:/clip_image001.png"></td>') };
  assert.equal(read(withChart).hasPicture, true);
  assert.equal(read(sample).hasPicture, undefined);
  // Without any words the picture is what the user wants
  assert.equal(readCells('\r\n\r\n', withChart.html.replace(/Revenue|57\.9|EBITDA/g, '')), 'notCells');
});

const all = (block: CellBlock) => Array.from({ length: block.rows }, (_, row) => block.cells.filter((cell) => cell.top === row).map(words));

test('a selection that goes past the data brings only the data, as the text of Excel does', () => {
  assert.deepEqual(all(read(samples['too-large'])), [['Revenue', '57.9'], ['EBITDA', '13.9'], ['Net debt', '']]);
  assert.deepEqual(all(read(samples.around)), [['', '', ''], ['', 'Revenue', '57.9'], ['', 'EBITDA', '13.9'], ['', 'Net debt', '']], 'empty cells before the data stay');
  assert.deepEqual([read(samples['shaded-end']).rows, read(samples['shaded-end']).cols], [5, 4], 'an empty cell with a color counts for Excel');
  const title = read(samples['wide-title']);
  assert.deepEqual([title.rows, title.cols, title.cells[0].right], [2, 5, 4]);
});

test('words past the end of the text stop the paste', () => {
  const { text, html } = samples['too-large'];
  const cells = html.match(/<td[^>]*><\/td>/g) ?? [];
  assert.ok(cells.length > 20);
  const last = html.lastIndexOf('</td>');
  assert.equal(readCells(text, `${html.slice(0, last)}7.5${html.slice(last)}`), 'mismatch');
  assert.equal(readCells(text.replace('EBITDA\t13.9', 'EBITDA'), html), 'mismatch', 'a row that is shorter than the others');
});

test('a very long selection with little in it is read, and does not stop the browser', () => {
  const { text, html } = excel([['Revenue', '57.9']]);
  assert.deepEqual(all(read({ text, html: html.replace('</table>', `${'<tr><td></td><td></td></tr>'.repeat(20_000)}</table>`) })), [['Revenue', '57.9']]);
});

test('a chart over the cells hides neither their numbers nor their risk', () => {
  // Excel puts the cell under the corner of a chart into a table of its own
  const block = read(samples['chart-over']);
  assert.deepEqual(all(block), [['Net debt', '12.5', '8.5']]);
  assert.deepEqual([block.hasPicture, block.cells[1].risk, block.cells[1].align, block.cells[1].runs[0].color], [true, 'noMinus', 'right', 'FF0000']);
});

test('real Excel with a decimal comma, and with a title over two rows', () => {
  const comma = column(read(samples.comma), 2);
  assert.deepEqual(comma.slice(0, 7).map(words), ['57,9', '(3,0)', '12,3%', '$1.234.568', '$18,4M', '7,5x', '$(1.250,5)']);
  assert.deepEqual(risksOf(comma), [[11, 'shortened'], [14, 'noMinus'], [16, 'maybeNegative'], [18, 'error']]);
  const title = read(samples['title-struck']);
  assert.deepEqual([title.rows, title.cells[0].bottom, title.cells[2].runs], [4, 1, [{ text: '57.9', strike: true }]]);
});
