import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blockOf, cellAt, changeText, clearText, cutOut, deleteColumns, deleteRows, distributeColumns, distributeRows, fitColumn, growRange, growRows,
  insertColumn, insertRow, moveColumnLine, moveRowLine, putCells, setAlign, setBorders, setFill, sharedLook, widenToWords, type CellRange, type TextLook,
} from './editTable.ts';
import type { CellBlock, CopiedCell } from './readCells.ts';
import type { BorderStyle, TableCellData, TableElement } from './types.ts';

const line = (widthPt = 1, color = 'CCCCCC'): BorderStyle => ({ color, alpha: 1, widthPt, dash: 'solid' });
const cell = (text: string, change: Partial<TableCellData> = {}): TableCellData => ({
  text, runs: text ? [{ text }] : [], color: '111111', fontSizePt: 12, fontFace: 'Arial', align: 'left', valign: 'middle',
  isHeader: false, borders: {}, paddingPt: { top: 4, right: 4, bottom: 4, left: 4 }, ...change,
});
/** A A C / D E F / D H I : a merged header and a merged first column. */
const table: TableElement = {
  id: 't', kind: 'table', x: 1, y: 1, w: 6, h: 1.5, zIndex: 1, colWidthsIn: [2, 2, 2], rowHeightsIn: [0.5, 0.5, 0.5],
  rows: [
    [cell('A', { colspan: 2, isHeader: true, fill: { hex: '0F172A', alpha: 1 } }), cell('C', { isHeader: true })],
    [cell('D', { rowspan: 2 }), cell('E', { borders: { bottom: line() } }), cell('F')],
    [cell('H'), cell('I')],
  ],
};
const range = (top: number, left: number, bottom = top, right = left): CellRange => ({ top, left, bottom, right });
/** "A>2" is two columns wide, "Dv2" is two rows high, "_" is a blank cell. */
const drawn = (t: TableElement) =>
  t.rows.map((row) => row.map((c) => `${c.text || '_'}${c.colspan ? `>${c.colspan}` : ''}${c.rowspan ? `v${c.rowspan}` : ''}`).join(' '));
const at = (t: TableElement, row: number, col: number) => {
  const place = cellAt(t, row, col);
  assert.ok(place, `a cell at ${row}, ${col}`);
  return place.cell;
};
const setTextLook = (t: TableElement, r: CellRange, look: TextLook) => changeText(t, r, (run) => ({ ...run, ...look }));
const near = (sizes: number[], expected: number[]) =>
  assert.ok(sizes.length === expected.length && sizes.every((v, i) => Math.abs(v - expected[i]) < 0.001), `${sizes} is not ${expected}`);

test('merged cells are found at every place they cover', () => {
  assert.equal(at(table, 0, 1).text, 'A');
  assert.equal(at(table, 2, 0).text, 'D');
  assert.equal(at(table, 2, 1).text, 'H');
});

test('a selection that touches a merged cell takes all of it, and what that touches', () => {
  assert.deepEqual(growRange(table, range(1, 1)), range(1, 1));
  assert.deepEqual(growRange(table, range(0, 1, 1, 1)), range(0, 0, 2, 1));
});

test('a column under a merged header is only that column', () => {
  const column = range(0, 1, 2, 1);
  const changed = setFill(table, column, 'DBEAFE');
  assert.deepEqual([at(changed, 0, 1).fill?.hex, at(changed, 1, 1).fill?.hex, at(changed, 2, 1).fill?.hex], ['0F172A', 'DBEAFE', 'DBEAFE']);
  assert.equal(sharedLook(changed, column).fill, 'DBEAFE');
  assert.equal(at(setBorders(table, column, 'all', line()), 0, 1).borders.left, undefined);
});

test('a look goes to every word of the selected cells and to no other cell', () => {
  const mixed = { ...table, rows: [table.rows[0], table.rows[1], [cell('H x', { runs: [{ text: 'H ' }, { text: 'x', bold: true, color: 'FF0000' }] }), cell('I')]] };
  const changed = setTextLook(mixed, range(2, 1), { bold: true, color: '1D4ED8' });
  assert.deepEqual(at(changed, 2, 1).runs, [{ text: 'H ', bold: true, color: '1D4ED8' }, { text: 'x', bold: true, color: '1D4ED8' }]);
  assert.deepEqual(at(changed, 2, 2), at(mixed, 2, 2));
  assert.deepEqual(at(setTextLook(changed, range(2, 1), { bold: false }), 2, 1).runs.map((r) => Boolean(r.bold)), [false, false]);
});

test('text typed later in a formatted blank cell can be seen: the slide color is not its text color', () => {
  const filler = { ...cell('', { color: 'FFFFFF' }), isHeader: undefined };
  const withFiller = { ...table, rows: [table.rows[0], table.rows[1], [cell('H'), filler]] };
  const changed = at(setTextLook(withFiller, range(2, 2), { bold: true }), 2, 2);
  assert.equal(changed.runs[0].color ?? changed.color, '111111');
  assert.equal(changed.runs[0].bold, true);
});

test('bigger text gets more room between its lines', () => {
  const tight = { ...table, rows: [table.rows[0], table.rows[1], [cell('H', { lineSpacingPt: 15 }), cell('I', { runs: [{ text: 'I', fontSizePt: 20 }] })]] };
  const changed = changeText(tight, range(2, 1, 2, 2), (run, { fontSizePt }) => ({ ...run, fontSizePt: (run.fontSizePt ?? fontSizePt) + 4 }));
  assert.deepEqual([at(changed, 2, 1).fontSizePt, at(changed, 2, 1).runs[0].fontSizePt, at(changed, 2, 1).lineSpacingPt], [16, 16, 20]);
  assert.equal(at(changed, 2, 2).runs[0].fontSizePt, 24, 'each text grows from its own size');
});

test('the toolbar shows what the selected cells have in common', () => {
  const bold = setTextLook(table, range(1, 1), { bold: true });
  assert.equal(sharedLook(bold, range(1, 1)).bold, true);
  assert.equal(sharedLook(bold, range(1, 1, 1, 2)).bold, undefined, 'mixed');
  assert.equal(sharedLook(bold, range(1, 1, 1, 2)).fontSizePt, 12);
  assert.equal(sharedLook(table, range(0, 0, 0, 1)).fill, '0F172A');
  assert.equal(sharedLook(table, range(1, 1)).fill, null, 'no shading');
});

test('shading and alignment change only the selected cells', () => {
  const changed = setAlign(setFill(table, range(1, 1, 1, 2), 'DBEAFE'), range(1, 1), { align: 'right', valign: 'top' });
  assert.deepEqual(at(changed, 1, 2).fill, { hex: 'DBEAFE', alpha: 1 });
  assert.deepEqual([at(changed, 1, 1).align, at(changed, 1, 1).valign, at(changed, 1, 2).align], ['right', 'top', 'left']);
  assert.equal(at(setFill(changed, range(1, 1), null), 1, 1).fill, undefined);
  assert.equal(at(changed, 2, 1).fill, undefined);
});

test('a line between two cells belongs to both, so browser and PowerPoint draw the same one', () => {
  const thick = line(2, '000000');
  const top = setBorders(table, range(2, 1, 2, 2), 'top', thick);
  assert.deepEqual([at(top, 2, 1).borders.top, at(top, 1, 1).borders.bottom], [thick, thick]);
  assert.equal(at(top, 2, 1).borders.left, undefined);
  assert.equal(at(top, 1, 0).borders.bottom, undefined, 'the merged cell next to it is not touched');

  const none = setBorders(top, range(1, 1), 'none', thick);
  assert.deepEqual([at(none, 1, 1).borders, at(none, 2, 1).borders.top], [{}, undefined]);
});

test('outside and inside borders', () => {
  const sides = (t: TableElement, row: number, col: number) => Object.keys(at(t, row, col).borders).sort().join(' ');
  const block = range(1, 1, 2, 2);
  const plain = setBorders(table, range(0, 0, 2, 2), 'none', line());
  assert.equal(sides(setBorders(plain, block, 'outside', line()), 1, 1), 'left top');
  assert.equal(sides(setBorders(plain, block, 'inside', line()), 1, 1), 'bottom right');
  assert.equal(sides(setBorders(plain, block, 'all', line()), 1, 1), 'bottom left right top');
});

test('a new row looks like its neighbor, has no text, and makes the table taller', () => {
  const shaded = setFill(setTextLook(table, range(2, 1), { bold: true }), range(2, 1), 'DBEAFE');
  const changed = insertRow(shaded, 3, 2);
  assert.deepEqual(drawn(changed), ['A>2 C', 'Dv2 E F', 'H I', '_ _ _']);
  assert.deepEqual([at(changed, 3, 1).fill?.hex, at(changed, 3, 1).runs], ['DBEAFE', [{ text: '', bold: true }]]);
  assert.equal(changed.h, 2);
  near(changed.rowHeightsIn, [0.5, 0.5, 0.5, 0.5]);
});

test('a row inserted inside a merged cell makes that cell taller', () => {
  assert.deepEqual(drawn(insertRow(table, 2, 1)), ['A>2 C', 'Dv3 E F', '_ _', 'H I']);
});

test('a row next to the header is a normal row', () => {
  const changed = insertRow(table, 1, 0);
  assert.deepEqual(drawn(changed), ['A>2 C', '_ _ _', 'Dv2 E F', 'H I']);
  assert.deepEqual([at(changed, 1, 0).fill, at(changed, 1, 0).isHeader], [undefined, false]);
});

test('a new column keeps the table on the slide: the others give it room', () => {
  const changed = insertColumn(table, 3, 2, [0, 0, 0], 6);
  assert.deepEqual(drawn(changed), ['A>2 C _', 'Dv2 E F _', 'H I _']);
  assert.equal(changed.w, 6);
  near(changed.colWidthsIn, [1.5, 1.5, 1.5, 1.5]);
  assert.deepEqual(drawn(insertColumn(table, 1, 0, [0, 0, 0], 6)), ['A>3 C', 'Dv2 _ E F', '_ H I']);
});

test('a new column never makes a figure break: a column at its longest word stays, then the table grows', () => {
  near(insertColumn(table, 3, 2, [1.9, 0.5, 0.5], 6).colWidthsIn, [1.9, 4.1 / 3, 4.1 / 3, 4.1 / 3]);
  const full = insertColumn(table, 3, 2, [2, 2, 2], 6.2);
  assert.ok(full.w > 6 && full.w <= 6.2, `${full.w}`);
});

test('deleting rows shrinks a merged cell and keeps its text until its last row goes', () => {
  assert.deepEqual(drawn(deleteRows(table, 1, 1)), ['A>2 C', 'D H I']);
  assert.deepEqual(drawn(deleteRows(table, 2, 2)), ['A>2 C', 'D E F']);
  assert.deepEqual(drawn(deleteRows(table, 1, 2)), ['A>2 C']);
  assert.equal(deleteRows(table, 1, 1).h, 1);
});

test('deleting columns keeps the width of the table', () => {
  const changed = deleteColumns(table, 0, 0);
  assert.deepEqual(drawn(changed), ['A C', 'E F', 'H I']);
  assert.equal(changed.w, 6);
  assert.deepEqual(drawn(deleteColumns(table, 1, 2)), ['A', 'D'], 'no row is left without cells');
});

test('a column line moves width from one side to the other and stops at the longest word', () => {
  near(moveColumnLine(table, 1, 0.5, [0.4, 0.4, 0.4]).colWidthsIn, [2.5, 1.5, 2]);
  near(moveColumnLine(table, 1, -5, [0.4, 0.4, 0.4]).colWidthsIn, [0.4, 3.6, 2]);
  near(moveColumnLine(table, 1, 5, [0.4, 1.2, 0.4]).colWidthsIn, [2.8, 1.2, 2]);
  assert.equal(moveColumnLine(table, 1, 0.5, [0, 0, 0]).w, 6);
  near(moveColumnLine(table, 1, 0, [3, 0, 0]).colWidthsIn, [2, 2, 2]);
});

test('a row line changes one row and the height of the table, and stops at the text', () => {
  const taller = moveRowLine(table, 1, 0.5, [0.3, 0.3, 0.3]);
  near(taller.rowHeightsIn, [0.5, 1, 0.5]);
  assert.equal(taller.h, 2);
  near(moveRowLine(table, 1, -5, [0.3, 0.3, 0.3]).rowHeightsIn, [0.5, 0.3, 0.5]);
});

test('fit gives a column the width of its longest text', () => {
  near(fitColumn(table, 1, 2.6, [0.4, 0.4, 0.4]).colWidthsIn, [2, 2.6, 1.4]);
  near(fitColumn(table, 2, 1, [0.4, 0.4, 0.4]).colWidthsIn, [2, 3, 1]);
  near(fitColumn(table, 1, 9, [0.4, 0.4, 0.4]).colWidthsIn, [2, 3.6, 0.4]);
});

test('distribute makes the chosen columns or rows equal, and no figure breaks', () => {
  const uneven = { ...table, colWidthsIn: [3, 2, 1], rowHeightsIn: [0.3, 0.4, 0.8] };
  near(distributeColumns(uneven, 1, 2, [0, 0, 0]).colWidthsIn, [3, 1.5, 1.5]);
  near(distributeColumns(uneven, 1, 1, [0, 0, 0]).colWidthsIn, [2, 2, 2]);
  near(distributeColumns(uneven, 0, 2, [2.6, 0, 0]).colWidthsIn, [2.6, 1.7, 1.7]);
  near(distributeRows(uneven, 0, 2, [0, 0, 0]).rowHeightsIn, [0.5, 0.5, 0.5]);
  assert.equal(distributeRows(uneven, 0, 2, [0, 0, 0]).h, 1.5);
});

test('sizes follow the box of the table, not the stored widths', () => {
  near(moveColumnLine({ ...table, w: 12 }, 1, 1, [0, 0, 0]).colWidthsIn, [5, 3, 4]);
});

test('a table grows to the height its text needs, and else stays the same object', () => {
  assert.equal(growRows(table, [0.5, 0.5, 0.45]), table);
  const grown = growRows(table, [0.5, 0.9, 0.5]);
  near(grown.rowHeightsIn, [0.5, 0.9, 0.5]);
  assert.ok(Math.abs(grown.h - 1.9) < 0.001);
});

test('clearing text keeps the look of the cell', () => {
  const styled = setTextLook(table, range(1, 1), { italic: true });
  assert.deepEqual([at(clearText(styled, range(1, 1)), 1, 1).text, at(clearText(styled, range(1, 1)), 1, 1).runs], ['', [{ text: '', italic: true }]]);
});

// ---------------------------------------------------------------- pasted cells

/** "A>2" is merged over two columns, "" is an empty cell. */
function copied(rows: string[][], change: Partial<CopiedCell> = {}): CellBlock {
  const cells = rows.flatMap((row, top) => {
    let left = 0;
    return row.map((word) => {
      const [text, cols] = word.split('>');
      const cell: CopiedCell = { top, left, bottom: top, right: left + Number(cols ?? 1) - 1, runs: text ? [{ text }] : [], align: 'right', bold: true, ...change };
      left = cell.right + 1;
      return cell;
    });
  });
  return { rows: rows.length, cols: Math.max(...cells.map((c) => c.right + 1)), cells };
}
/** 0.0 0.1 0.2 / 1.0 1.1 1.2 / 2.0 2.1 2.2 */
const plain: TableElement = {
  ...table,
  rows: [0, 1, 2].map((r) => [0, 1, 2].map((c) => cell(`${r}.${c}`, { fill: { hex: `00000${r}`, alpha: 1 }, borders: { bottom: line() }, runs: [{ text: `${r}.${c}`, italic: true, fontSizePt: 10 }] }))),
};
const put = (t: TableElement, row: number, col: number, block: CellBlock) => {
  const result = putCells(t, { row, col }, block, [1, 1, 1]);
  assert.ok(typeof result === 'object' && 'table' in result, JSON.stringify(result));
  return result;
};

test('pasted cells change the words from the chosen cell to the right and down, and nothing else', () => {
  const { table: changed, range: where, rowsAdded, columnsAdded } = put(plain, 1, 1, copied([['57.9', '61.1'], ['', '13.9']]));
  assert.deepEqual(drawn(changed), ['0.0 0.1 0.2', '1.0 57.9 61.1', '2.0 _ 13.9'], 'an empty cell empties, or an old number would look new');
  assert.deepEqual([where, rowsAdded, columnsAdded], [range(1, 1, 2, 2), 0, 0]);
  const before = at(plain, 1, 1);
  assert.deepEqual(at(changed, 1, 1), { ...before, text: '57.9', runs: [{ text: '57.9', italic: true, fontSizePt: 10 }], lineSpacingPt: undefined });
  assert.deepEqual(at(changed, 2, 1).runs, [{ text: '', italic: true, fontSizePt: 10 }], 'what is typed there later looks the same');
  assert.equal(at(changed, 0, 0), at(plain, 0, 0));
  assert.deepEqual(drawn(plain), ['0.0 0.1 0.2', '1.0 1.1 1.2', '2.0 2.1 2.2'], 'the table that went in is not changed');
});

test('a block that is larger than the table makes it larger, as in PowerPoint', () => {
  const { table: changed, range: where, rowsAdded, columnsAdded } = put(plain, 2, 2, copied([['a', 'b'], ['c', 'd']]));
  assert.deepEqual(drawn(changed), ['0.0 0.1 0.2 _', '1.0 1.1 1.2 _', '2.0 2.1 a b', '_ _ c d']);
  assert.deepEqual([where, rowsAdded, columnsAdded], [range(2, 2, 3, 3), 1, 1]);
  assert.deepEqual([at(changed, 3, 3).fill?.hex, at(changed, 3, 3).runs[0].italic], ['000002', true], 'like its neighbor');
  assert.deepEqual([changed.colWidthsIn.length, changed.rowHeightsIn.length], [4, 4]);
  near([changed.w], [6]);
});

test('no number is lost in a merged cell: then nothing is pasted', () => {
  // A covers 0,0 and 0,1. D covers 1,0 and 2,0
  assert.deepEqual(putCells(table, { row: 0, col: 0 }, copied([['x', '57.9']]), [1, 1, 1]), { noPlaceFor: '57.9' });
  assert.deepEqual(putCells(table, { row: 0, col: 1 }, copied([['12.5']]), [1, 1, 1]), { noPlaceFor: '12.5' });
  assert.deepEqual(drawn(put(table, 0, 0, copied([['x', '', 'y'], ['1', '2', '3'], ['', '4', '5']])).table), ['x>2 y', '1v2 2 3', '4 5']);
});

test('cells that are merged in Excel go into single cells', () => {
  assert.deepEqual(drawn(put(plain, 0, 0, copied([['US$ in millions>3'], ['1', '2', '3']])).table), ['US$ in millions _ _', '1 2 3', '2.0 2.1 2.2']);
});

test('footnote marks and the red of a negative come along, a link of the old number goes', () => {
  const linked = { ...plain, rows: [[cell('Old', { runs: [{ text: 'Old', hyperlink: 'https://example.com', color: '1D4ED8' }] })]], colWidthsIn: [6], rowHeightsIn: [1.5] };
  const runs = [{ text: 'EBITDA' }, { text: '1', script: 'super' as const }];
  assert.deepEqual(at(put(linked, 0, 0, copied([['x']], { runs })).table, 0, 0).runs, [{ text: 'EBITDA', color: '1D4ED8' }, { text: '1', script: 'super', color: '1D4ED8' }]);
  assert.equal(at(put(linked, 0, 0, copied([['x']], { runs: [{ text: '12.5', color: 'FF0000' }] })).table, 0, 0).runs[0].color, 'FF0000');
});

test('a table never gets more rows or columns than PowerPoint can have', () => {
  const long = (rows: number) => copied(Array.from({ length: rows }, (_, i) => [String(i)]));
  assert.equal(put(plain, 0, 0, long(75)).table.rows.length, 75);
  assert.equal(putCells(plain, { row: 1, col: 0 }, long(75), [1, 1, 1]), 'tooMany');
  const wide = copied([Array.from({ length: 74 }, (_, i) => String(i))]);
  assert.equal(putCells(plain, { row: 0, col: 2 }, wide, [1, 1, 1]), 'tooMany');
  // A table of the HTML can be longer. New numbers for its rows are no problem
  const huge = { ...plain, rows: Array.from({ length: 80 }, () => plain.rows[0]), rowHeightsIn: Array.from({ length: 80 }, () => 0.1) };
  assert.equal(put(huge, 0, 0, long(3)).table.rows.length, 80);
});

test('a cell that the HTML did not have can be filled, in a color that can be seen', () => {
  const filler = cell('', { isHeader: undefined, color: 'FFFFFF' });
  const withFiller = { ...plain, rows: [[plain.rows[0][0], plain.rows[0][1], filler], ...plain.rows.slice(1)] };
  const filled = at(put(withFiller, 0, 2, copied([['7.5']])).table, 0, 2);
  assert.deepEqual([filled.runs[0].color, filled.isHeader], ['111111', false]);
});

test('a column gets as wide as its longest number, and the others give the width', () => {
  near(widenToWords(plain, { from: 1, to: 1 }, [1, 3, 1]).colWidthsIn, [1.5, 3, 1.5]);
  assert.equal(widenToWords(plain, { from: 1, to: 1 }, [1, 2, 1]), plain, 'wide enough');
  assert.equal(widenToWords(plain, { from: 0, to: 0 }, [1, 3, 1]), plain, 'only what was pasted');
  // Better past the slide, where the note says so, than numbers that run into each other
  const grown = widenToWords(plain, { from: 0, to: 2 }, [3, 3, 3]);
  near([grown.w, ...grown.colWidthsIn], [9, 3, 3, 3]);
});

// ---------------------------------------------------------------- copied cells

test('copied cells are a small table with their look, at their place on the slide', () => {
  const part = cutOut(table, range(1, 1, 2, 2));
  assert.deepEqual(drawn(part), ['E F', 'H I']);
  assert.deepEqual([part.x, part.y, part.w, part.h, part.colWidthsIn, part.rowHeightsIn], [3, 1.5, 4, 1, [2, 2], [0.5, 0.5]]);
  assert.deepEqual(at(part, 0, 0), { ...at(table, 1, 1), colspan: undefined, rowspan: undefined });
  assert.deepEqual(drawn(cutOut(table, range(1, 0, 2, 1))), ['Dv2 E', 'H'], 'a merged cell stays merged');
  assert.deepEqual(drawn(table), ['A>2 C', 'Dv2 E F', 'H I'], 'the table is not changed');
});

test('a column under a merged title does not bring the title, and does not wipe out another one', () => {
  const column = cutOut(table, range(0, 1, 2, 1));
  assert.deepEqual(drawn(column), ['_', 'E', 'H']);
  assert.equal(at(column, 0, 0).fill?.hex, '0F172A', 'the look is there');
  assert.deepEqual(blockOf(column).cells.map((c) => c.runs.map((run) => run.text).join('')), ['E', 'H']);
  const into = put({ ...table, rows: [table.rows[0], [cell('D'), cell('E'), cell('F')], [cell('G'), cell('H'), cell('I')]] }, 0, 0, blockOf(column));
  assert.deepEqual(drawn(into.table), ['A>2 C', 'E E F', 'H H I']);
});

test('copied words keep footnote marks, and lose links and the look of their old place', () => {
  const noted = cell('EBITDA1', { runs: [{ text: 'EBITDA', bold: true, hyperlink: 'https://example.com' }, { text: '1', script: 'super' }, { text: '', breakLine: true }, { text: 'adjusted' }] });
  const one = { ...plain, rows: [[noted, cell('')]], colWidthsIn: [3, 3], rowHeightsIn: [1.5] };
  assert.deepEqual(blockOf(one).cells.map((c) => c.runs), [[{ text: 'EBITDA' }, { text: '1', script: 'super' }, { text: '', breakLine: true }, { text: 'adjusted' }], []]);
});

test('a negative that only its red color shows stays red in its new place', () => {
  const colored = (text: string, color: string) => cell(text, { runs: [{ text, color }] });
  const numbers = { ...plain, rows: [[colored('12.5', 'FF0000'), colored('(12.5)', 'FF0000'), colored('Loss', 'FF0000')], [colored('8.5', '1D4ED8'), cell('8.5', { color: 'DC2626' }), cell('')]], rowHeightsIn: [0.75, 0.75] };
  assert.deepEqual(blockOf(numbers).cells.map((c) => c.runs[0]?.color), ['FF0000', undefined, undefined, undefined, 'DC2626', undefined]);
});

test('an empty place of the HTML that is copied empties the cell it goes to', () => {
  const gap = { ...plain, rows: [[cell('a'), cell('', { isHeader: undefined })]], colWidthsIn: [3, 3], rowHeightsIn: [1.5] };
  assert.deepEqual(drawn(put(plain, 0, 0, blockOf(cutOut(gap, range(0, 0, 0, 1)))).table)[0], 'a _ 0.2');
});

test('many new columns squeeze no other column below its words', () => {
  const months = copied([Array.from({ length: 20 }, () => '1,210.5')]);
  const { table: wide } = put(plain, 0, 1, months);
  const fitted = widenToWords(wide, { from: 1, to: 20 }, wide.colWidthsIn.map((_, i) => (i === 0 ? 1 : 0.8)));
  assert.ok(fitted.colWidthsIn[0] >= 1 - 1e-6 && fitted.colWidthsIn.slice(1).every((width) => width >= 0.8 - 1e-6), String(fitted.colWidthsIn));
});

test('every kind of red that shows a negative goes along, other colors do not', () => {
  const colored = (color: string) => ({ ...plain, rows: [[cell('12.5', { runs: [{ text: '12.5', color }] })]], colWidthsIn: [6], rowHeightsIn: [1.5] });
  const kept = (color: string) => blockOf(colored(color)).cells[0].runs[0].color !== undefined;
  for (const red of ['FF0000', 'C00000', '9C0006', '991B1B', '800000', 'DC2626', 'EF4444']) assert.equal(kept(red), true, red);
  for (const other of ['111111', 'FFFFFF', '1D4ED8', 'F97316', 'B45309', '64748B']) assert.equal(kept(other), false, other);
});

test('a strike belongs to the number, not to the cell', () => {
  const struck = { ...plain, rows: [[cell('Old', { runs: [{ text: 'Old', strike: true }] }), cell('b')]], colWidthsIn: [3, 3], rowHeightsIn: [1.5] };
  assert.equal(at(put(struck, 0, 0, copied([['57.9']])).table, 0, 0).runs[0].strike, undefined);
  assert.equal(at(put(plain, 0, 0, blockOf(struck)).table, 0, 0).runs[0].strike, true);
});
