/**
 * Safety test for tables made of layout blocks. It checks what counts as a table and what does not.
 * Run it with: npm test
 *
 * jsdom does not lay out pages, so each block carries the box that a browser would measure:
 * data-box="left,top,width,height"
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { findDivTables, type FoundDivTable } from './divTable.ts';
import { extractTableElement } from './tableExtractor.ts';

function load(html: string): { win: Window & typeof globalThis; root: HTMLElement } {
  const win = new JSDOM(`<body>${html}</body>`).window as unknown as Window & typeof globalThis;
  globalThis.Node = win.Node;
  win.Element.prototype.getBoundingClientRect = function (this: Element) {
    const box = this.closest('[data-box]')?.getAttribute('data-box') || '0,0,0,0';
    const [left, top, width, height] = box.split(',').map(Number);
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  };
  return { win, root: win.document.body.firstElementChild as HTMLElement };
}

function find(html: string): FoundDivTable[] {
  const { win, root } = load(html);
  return findDivTables({ win, unit: 1 }, root);
}

interface Look {
  row?: string;
  cell?: string;
  colGap?: number;
  rowGap?: number;
  cellWidth?: number;
  rowHeight?: number;
}

const LINE = 'border-bottom:1px solid #cccccc;';
const DATA = [
  ['Company', 'Revenue', 'Margin'],
  ['Alpha', '120', '30%'],
  ['Beta', '98', '(4%)'],
];

function rowHtml(texts: string[], r: number, look: Look = {}): string {
  const { row = '', cell = '', colGap = 0, rowGap = 0, cellWidth = 200, rowHeight = 30 } = look;
  const top = r * (rowHeight + rowGap);
  const cells = texts.map(
    (text, c) => `<div style="${cell}" data-box="${c * (cellWidth + colGap)},${top},${cellWidth},${rowHeight}">${text}</div>`
  );
  const width = texts.length * (cellWidth + colGap) - colGap;
  return `<div style="display:flex;${row}" data-box="0,${top},${width},${rowHeight}">${cells.join('')}</div>`;
}

const rowsHtml = (data: string[][], look?: Look) => data.map((texts, r) => rowHtml(texts, r, look)).join('');
const block = (inner: string, style = '') => `<div style="${style}" data-box="0,0,600,400">${inner}</div>`;

test('rows of blocks with lines between them become one table', () => {
  const [found, ...others] = find(block(rowsHtml(DATA, { row: LINE })));
  assert.equal(others.length, 0);
  assert.equal(found.consumed.length, 3);
  assert.deepEqual(found.layout.colLines, [0, 200, 400, 600]);
  assert.deepEqual(found.layout.cells.map((c) => [c.row, c.col]).slice(0, 4), [[0, 0], [0, 1], [0, 2], [1, 0]]);
});

test('columns of numbers are a table even with no lines', () => {
  assert.equal(find(block(rowsHtml(DATA))).length, 1);
});

test('one grid that holds all cells becomes a table', () => {
  const cells = DATA.flatMap((texts, r) =>
    texts.map((text, c) => `<div style="${LINE}" data-box="${c * 200},${r * 30},200,30">${text}</div>`)
  );
  const [found] = find(block(cells.join(''), 'display:grid'));
  assert.equal(found.layout.rowNodes.length, 3);
  assert.equal(found.layout.colLines.length, 4);
});

test('a title that is not part of the rows stays outside the table', () => {
  const title = '<h3 data-box="0,0,600,20">Trading comps</h3>';
  const [found] = find(block(title + rowsHtml(DATA, { row: LINE })));
  assert.ok(found.consumed.every((el) => el.tagName === 'DIV'));
});

test('a table made of blocks exports text, lines and fills in cells', () => {
  const html = block(rowsHtml(DATA, { row: `${LINE}background-color:#eeeeee;` }));
  const { win, root } = load(html);
  const [found] = findDivTables({ win, unit: 1 }, root);
  const toIn = (px: number) => px / 96;
  const { element } = extractTableElement({
    win,
    table: root,
    divLayout: found.layout,
    id: 't',
    zIndex: 1,
    slideBgHex: 'FFFFFF',
    coords: { toInX: toIn, toInY: toIn, toInW: toIn, toInH: toIn, viewportW: 1280, widthIn: 13.333, heightIn: 7.5, fitScale: 1 },
    scaleText: 1,
    isVisible: () => true,
  })!;
  const texts = element.rows.map((row) => row.map((cell) => cell.runs!.map((run) => run.text).join('')));
  assert.deepEqual(texts, DATA);
  assert.equal(element.rows[1][1].fill?.hex, 'EEEEEE');
  assert.equal(element.rows[0][0].borders?.bottom?.color, 'CCCCCC');
});

const card = 'background-color:#eeeeee;border-radius:10px;';
const notTables: Array<[string, string]> = [
  ['cards with space between them', block(rowsHtml(DATA, { cell: card, colGap: 16, rowGap: 16, rowHeight: 80 }))],
  ['each row is its own card', block(rowsHtml(DATA, { row: card, rowGap: 12 }))],
  ['big figures with captions', block(rowsHtml([1, 2, 3].map((i) => [1, 2, 3].map((j) => `<div style="font-size:32px">${i * j}%</div><div style="font-size:13px">Metric</div>`)), { row: LINE }))],
  ['numbered steps', block(rowsHtml([['1', 'Plan the work'], ['2', 'Do the work'], ['3', 'Check the work']], { row: LINE }))],
  ['bullet lists side by side', block(rowsHtml([1, 2].map(() => ['<ul><li>One</li></ul>', '<ul><li>Two</li></ul>']), { row: LINE }))],
  ['pairs of text with no lines', block(rowsHtml([['Goal', 'Grow in Asia'], ['Plan', 'Open two offices']]))],
  ['one row only', block(rowsHtml([DATA[0]], { row: LINE }))],
  ['columns that do not line up', block(rowHtml(DATA[0], 0, { row: LINE }) + rowHtml(DATA[1], 1, { row: LINE, cellWidth: 150 }))],
];
for (const [name, html] of notTables) {
  test(`not a table: ${name}`, () => assert.equal(find(html).length, 0));
}
