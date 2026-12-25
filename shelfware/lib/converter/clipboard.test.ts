import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { CELLS_TYPE, TICKET_TYPE, readClipboard, textOfCells, ticketOfCells, wordsOf } from './clipboard.ts';
import type { SlideElement, TableCellData, TableElement, TextElement } from './types.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;

/** Excel's own mark. Without it, one cell or one column is only text in a table, as in many mails. */
const EXCEL = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">';
const clipboard = (content: Record<string, string>, files: Array<{ name: string; type: string }> = []) =>
  ({ getData: (type: string) => content[type] ?? '', files: files as unknown as FileList });

test('our own objects win, then text, then pictures', () => {
  const png = { name: 'image.png', type: 'image/png' };
  assert.deepEqual(readClipboard(clipboard({ [TICKET_TYPE]: 'abc', 'text/plain': 'Title' })), { kind: 'objects', ticket: 'abc' });
  // PowerPoint gives a text box as text and as a picture
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': 'Title' }, [png])), { kind: 'text', text: 'Title' });
  const picture = readClipboard(clipboard({ 'text/html': '<img src="x">' }, [png, { name: 'a.pdf', type: 'application/pdf' }]));
  assert.deepEqual(picture, { kind: 'pictures', files: [png] });
  assert.equal(readClipboard(clipboard({ 'text/plain': ' \n ' })), null);
  assert.equal(readClipboard(clipboard({ 'text/html': '<b>x</b>' })), null, 'foreign HTML alone is nothing');
});

test('only signs that a file can hold come in', () => {
  // PowerPoint writes a line break inside a paragraph as the old sign for a vertical tab
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': '\u0000Net\u000bdebt\r\n2.4x\u0007\r\n\r\n' })), { kind: 'text', text: 'Net\ndebt\n2.4x' });
});

test('cells from Excel are read, and nothing comes in when they cannot be trusted', () => {
  const html = `${EXCEL}<table><tr><td>Revenue</td><td>57.9</td></tr></table>`;
  const png = { name: 'image.png', type: 'image/png' };
  const cells = readClipboard(clipboard({ 'text/plain': 'Revenue\t57.9\r\n', 'text/html': html }, [png]));
  assert.ok(cells?.kind === 'cells');
  assert.deepEqual([cells.block.rows, cells.block.cols], [1, 2]);
  const one = readClipboard(clipboard({ 'text/plain': '57.9\r\n', 'text/html': `${EXCEL}<table><td>57.9</td></table>` }));
  assert.ok(one?.kind === 'cells' && one.block.cells.length === 1);
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': 'Revenue\t61.1\r\n', 'text/html': html }, [png])), { kind: 'refused', why: 'mismatch' });
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': '1.\tBackground' })), { kind: 'text', text: '1.\tBackground' });
});

test('empty cells do not come in as the white picture that Excel sends with them', () => {
  const png = { name: 'image.png', type: 'image/png' };
  const empty = clipboard({ 'text/plain': '\r\n\r\n', 'text/html': `${EXCEL}<table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>` }, [png]);
  assert.deepEqual(readClipboard(empty), { kind: 'refused', why: 'empty' });
});

test('other programs get the words of the text boxes, from back to front', () => {
  const text = (words: string, zIndex: number): TextElement => ({
    id: words, kind: 'text', x: 0, y: 0, w: 1, h: 1, zIndex, runs: [{ text: words }], align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '000000',
  });
  const line: SlideElement = { id: 'l', kind: 'line', x: 0, y: 0, w: 1, h: 0, zIndex: 1, color: '000000', alpha: 1, widthPt: 1, orientation: 'horizontal', dash: 'solid' };
  assert.equal(wordsOf([text('57.9', 2), line, text('Revenue', 1)]), 'Revenue\n57.9');
  assert.equal(wordsOf([line]), '');
  // A hidden object can come along with its group, but nobody saw its words
  assert.equal(wordsOf([text('57.9', 2), { ...text('Old', 1), hidden: true }]), '57.9');
});

const tableOf = (rows: Array<Array<string | Partial<TableCellData>>>): TableElement => ({
  id: 't', kind: 'table', x: 0, y: 0, w: 1, h: 1, zIndex: 1, colWidthsIn: rows[0].map(() => 1), rowHeightsIn: rows.map(() => 1),
  rows: rows.map((row) => row.map((value) => {
    const change = typeof value === 'string' ? { runs: value ? [{ text: value }] : [] } : value;
    return { text: '', runs: [], color: '000000', fontSizePt: 12, fontFace: 'Arial', align: 'left', valign: 'top', borders: {}, paddingPt: { top: 0, right: 0, bottom: 0, left: 0 }, ...change };
  })),
});

test('Excel gets copied cells in their rows and columns', () => {
  const twoLines = { runs: [{ text: 'FY24 "A"' }, { text: '', breakLine: true }, { text: 'actual' }] };
  assert.equal(textOfCells(tableOf([['Revenue', '57.9'], ['"Adjusted"', ''], [twoLines, '(3.0)']])), 'Revenue\t57.9\r\n"Adjusted"\t\r\n"FY24 ""A""\nactual"\t(3.0)\r\n');
  const merged = tableOf([['x', 'y', 'z'], ['1', '2', '3']]);
  merged.rows[0] = [{ ...merged.rows[0][0], colspan: 3 }];
  assert.equal(textOfCells(merged), 'x\t\t\r\n1\t2\t3\r\n', 'the places under a merged cell are empty, as in Excel');
});

test('our own cells are known by their ticket, and one alone brings its words', () => {
  const many = tableOf([['Revenue', '57.9']]);
  assert.deepEqual(readClipboard(clipboard({ [CELLS_TYPE]: ticketOfCells('abc', many), 'text/plain': textOfCells(many) })), { kind: 'ownCells', ticket: 'abc' });
  for (const [one, words] of [[tableOf([['57.9']]), '57.9'], [tableOf([[{ runs: [{ text: 'a "b"' }, { text: '', breakLine: true }, { text: 'c' }] }]]), 'a "b"\nc']] as const) {
    assert.deepEqual(readClipboard(clipboard({ [CELLS_TYPE]: ticketOfCells('abc', one), 'text/plain': textOfCells(one) })), { kind: 'ownCells', ticket: 'abc', words });
  }
});
