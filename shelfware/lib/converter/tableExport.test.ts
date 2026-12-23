/**
 * Safety test for table export. It turns an HTML table into a real .pptx file and reads the file back.
 * Run it with: npm test
 *
 * jsdom does not lay out pages, so the test supplies the cell sizes that a browser would measure.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { generatePptxFromSlides } from './pptxExporter.ts';
import { extractTableElement } from './tableExtractor.ts';
import type { TableElement } from './types.ts';

const PX_PER_IN = 96;
const EMU_PER_IN = 914400;

function extract(tableHtml: string, colWidthsPx: number[], rowHeightPx: number): TableElement {
  const dom = new JSDOM(`<body>${tableHtml}</body>`);
  const win = dom.window as unknown as Window & typeof globalThis;
  globalThis.Node = win.Node;
  const table = win.document.querySelector('table') as HTMLTableElement;
  const rowCount = Array.from(table.rows).filter((tr) => tr.style.display !== 'none').length;
  const tableWidth = colWidthsPx.reduce((a, b) => a + b, 0);

  const isGone = (el: Element) => win.getComputedStyle(el).display === 'none';
  const shownRows = Array.from(table.rows).filter((tr) => !isGone(tr));
  win.Element.prototype.getBoundingClientRect = function (this: Element) {
    const box = (left: number, top: number, width: number, height: number) =>
      ({ left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;
    if (this.tagName === 'TABLE') return box(96, 96, tableWidth, rowHeightPx * rowCount);
    const tr = this.closest('tr');
    if (!tr) return box(96, 96, 20, 12);
    const top = 96 + shownRows.indexOf(tr as HTMLTableRowElement) * rowHeightPx;
    if (this === tr) return box(96, top, tableWidth, rowHeightPx);
    const cell = this.closest('td, th')!;
    const cols = (cell.getAttribute('data-cols') || '0').split(',').map(Number);
    const left = 96 + colWidthsPx.slice(0, cols[0]).reduce((x, y) => x + y, 0);
    if (this !== cell) return box(left, top, 20, 12);
    return box(left, top, cols.reduce((sum, i) => sum + colWidthsPx[i], 0), rowHeightPx * (cell as HTMLTableCellElement).rowSpan);
  };

  const toIn = (px: number) => px / PX_PER_IN;
  const result = extractTableElement({
    win,
    table,
    id: 'tbl-1',
    zIndex: 1,
    slideBgHex: 'FFFFFF',
    coords: {
      toInX: toIn, toInY: toIn, toInW: toIn, toInH: toIn,
      viewportW: 1280, widthIn: 13.333, heightIn: 7.5, fitScale: 1,
    },
    scaleText: 1,
    isVisible: (node) => {
      const cs = win.getComputedStyle(node);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    },
  });
  assert.ok(result, 'the table should be found');
  return result.element;
}

async function exportXml(el: TableElement): Promise<Document> {
  const { blob } = await generatePptxFromSlides(
    [{ id: 's1', index: 0, title: 'Test', background: { color: 'FFFFFF' }, elements: [el] }],
    'Test', '16:9', false
  );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string');
  const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
  // PowerPoint calls a file damaged when a row does not have one cell for each column.
  const colCount = all(doc, 'a:gridCol').length;
  all(doc, 'a:tr').forEach((tr, i) => assert.equal(all(tr, 'a:tc').length, colCount, `row ${i + 1} must fill every column`));
  return doc;
}

const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagName(tag));
const cellWith = (doc: Document, text: string) => {
  const cell = all(doc, 'a:tc').find((tc) => (tc.textContent || '').includes(text));
  assert.ok(cell, `the file should have a cell with "${text}"`);
  return cell;
};
const hasLine = (cell: Element, tag: 'a:lnT' | 'a:lnR' | 'a:lnB' | 'a:lnL') =>
  all(cell, tag).some((ln) => all(ln, 'a:solidFill').length > 0);

test('table keeps line breaks, bold words and colored numbers', async () => {
  const doc = await exportXml(
    extract(
      `<table><tr>
        <td data-cols="0"><b>Alpha</b> design<br>(filed 2018)</td>
        <td data-cols="1"><span style="color:#dc2626">(12)</span></td>
        <td data-cols="2"><div>First</div><div>Second</div></td>
      </tr></table>`,
      [200, 100, 100], 40
    )
  );
  const alpha = cellWith(doc, 'Alpha');
  assert.deepEqual(all(alpha, 'a:p').map((p) => p.textContent?.trim()), ['Alpha design', '(filed 2018)']);
  const boldOf = (text: string) =>
    all(alpha, 'a:r').find((r) => r.textContent?.includes(text))!.getElementsByTagName('a:rPr')[0].getAttribute('b');
  assert.equal(boldOf('Alpha'), '1');
  assert.notEqual(boldOf('design'), '1');
  assert.equal(all(cellWith(doc, '(12)'), 'a:srgbClr')[0].getAttribute('val'), 'DC2626');
  assert.deepEqual(all(cellWith(doc, 'First'), 'a:p').map((p) => p.textContent), ['First', 'Second']);
});

test('table draws only the lines that the HTML has', async () => {
  const doc = await exportXml(
    extract(
      `<table style="border-collapse:collapse">
        <tr><td data-cols="0">Sales</td><td data-cols="1" style="border-left:1px solid #000000">40</td></tr>
        <tr><td data-cols="0">Cost</td><td data-cols="1">18</td></tr>
        <tr style="border-top:1px solid #000000"><td data-cols="0">Total</td><td data-cols="1">22</td></tr>
      </table>`,
      [200, 100], 24
    )
  );
  assert.equal(hasLine(cellWith(doc, 'Sales'), 'a:lnT'), false, 'no line was asked for above Sales');
  assert.equal(hasLine(cellWith(doc, 'Sales'), 'a:lnB'), false, 'no line was asked for below Sales');
  assert.equal(hasLine(cellWith(doc, '40'), 'a:lnL'), true, 'the left line should be kept');
  assert.equal(hasLine(cellWith(doc, 'Total'), 'a:lnT'), true, 'the total line should be kept');
  assert.equal(hasLine(cellWith(doc, 'Total'), 'a:lnB'), false, 'no line was asked for below Total');
});

test('table keeps the real height of small rows', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => `<tr><td data-cols="0">Row ${i}</td></tr>`).join('');
  const doc = await exportXml(extract(`<table>${rows}</table>`, [300], 16));
  const totalIn = all(doc, 'a:tr').reduce((sum, tr) => sum + Number(tr.getAttribute('h')), 0) / EMU_PER_IN;
  assert.ok(Math.abs(totalIn - (20 * 16) / PX_PER_IN) < 0.02, `table height is ${totalIn.toFixed(2)} inches`);
});

test('table keeps column widths when a header is merged downward', async () => {
  const doc = await exportXml(
    extract(
      `<table>
        <tr><th data-cols="0" rowspan="2">US$ m</th><th data-cols="1,2" colspan="2">Actual</th><th data-cols="3">Plan</th></tr>
        <tr><th data-cols="1">2024</th><th data-cols="2">2025</th><th data-cols="3">2026</th></tr>
        <tr><td data-cols="0">Sales</td><td data-cols="1">1</td><td data-cols="2">2</td><td data-cols="3">3</td></tr>
      </table>`,
      [384, 96, 96, 192], 24
    )
  );
  const widths = all(doc, 'a:gridCol').map((g) => Math.round((Number(g.getAttribute('w')) / EMU_PER_IN) * 100) / 100);
  assert.deepEqual(widths, [4, 1, 1, 2]);
});

test('table keeps thin empty spacer rows thin', async () => {
  const doc = await exportXml(extract('<table><tr><td data-cols="0"></td></tr></table>', [300], 6));
  const sizes = all(doc, 'a:tc').flatMap((tc) => [...all(tc, 'a:rPr'), ...all(tc, 'a:endParaRPr')]);
  assert.ok(sizes.length > 0);
  sizes.forEach((node) => {
    const pt = Number(node.getAttribute('sz')) / 100;
    assert.ok(pt > 0 && pt <= 4.5, `an empty 6px row must not hold ${pt || 18}pt text`);
  });
});

test('table fills missing cells and handles rowspan 0', async () => {
  const doc = await exportXml(
    extract(
      `<table>
        <tr><td data-cols="0" rowspan="0">To the end</td><td data-cols="1">a</td><td data-cols="2">b</td></tr>
        <tr><td data-cols="1">only one</td></tr>
        <tr><td data-cols="1">c</td><td data-cols="2">d</td></tr>
      </table>`,
      [100, 100, 100], 24
    )
  );
  assert.equal(cellWith(doc, 'To the end').getAttribute('rowSpan'), '3');
});

test('table leaves out hidden rows and columns and puts the footer last', async () => {
  const hide = 'style="display:none"';
  const doc = await exportXml(
    extract(
      `<table>
        <thead><tr><th data-cols="0">Keep</th><th ${hide}>Drop</th><th data-cols="1">Also</th></tr></thead>
        <tfoot><tr><td data-cols="0">Total</td><td ${hide}>Drop</td><td data-cols="1">9</td></tr></tfoot>
        <tbody>
          <tr ${hide}><td>Drop</td><td>Drop</td><td>Drop</td></tr>
          <tr><td data-cols="0">Body</td><td ${hide}>Drop</td><td data-cols="1"><span style="visibility:hidden">Drop</span>4</td></tr>
        </tbody>
      </table>`,
      [100, 100], 24
    )
  );
  assert.deepEqual(all(doc, 'a:tr').map((tr) => all(tr, 'a:tc').map((tc) => tc.textContent?.trim())), [
    ['Keep', 'Also'], ['Body', '4'], ['Total', '9'],
  ]);
});

test('table keeps footnote marks, indents, list numbers and typed line breaks', async () => {
  const doc = await exportXml(
    extract(
      `<table><tr>
        <td data-cols="0">Revenue<sup style="vertical-align:super">1</sup></td>
        <td data-cols="1">&nbsp;&nbsp;Other</td>
        <td data-cols="2"><ol><li>First</li><li>Second</li></ol></td>
        <td data-cols="3" style="white-space:pre-line">Line one\nLine two</td>
      </tr></table>`,
      [100, 100, 100, 100], 40
    )
  );
  assert.ok(all(cellWith(doc, 'Revenue'), 'a:rPr').some((r) => Number(r.getAttribute('baseline')) > 0));
  assert.match(cellWith(doc, 'Other').textContent!, /\u00a0\u00a0Other/);
  const lines = (text: string) => all(cellWith(doc, text), 'a:p').map((p) => p.textContent?.trim());
  assert.deepEqual(lines('First'), ['1. First', '2. Second']);
  assert.deepEqual(lines('Line one'), ['Line one', 'Line two']);
});

test('white text on a colored label stays readable', async () => {
  const doc = await exportXml(
    extract(
      `<table><tr>
        <td data-cols="0"><span style="background-color:#166534;color:#ffffff">Done</span></td>
        <td data-cols="1" style="background-image:linear-gradient(90deg, rgb(29, 78, 216), rgb(29, 78, 216));color:#ffffff">Head</td>
      </tr></table>`,
      [100, 100], 24
    )
  );
  const label = all(cellWith(doc, 'Done'), 'a:highlight')[0];
  assert.equal(all(label, 'a:srgbClr')[0].getAttribute('val'), '166534');
  const fill = Array.from(all(cellWith(doc, 'Head'), 'a:tcPr')[0].children).find((n) => n.tagName === 'a:solidFill')!;
  assert.equal(all(fill, 'a:srgbClr')[0].getAttribute('val'), '1D4ED8');
});
