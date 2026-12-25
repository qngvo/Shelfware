import test from 'node:test';
import assert from 'node:assert/strict';
import { REFUSED, isStillThere, noPlaceFor, pasteNote, type PasteChange } from './pasteNote.ts';
import type { CellBlock, CellRisk } from './readCells.ts';
import type { TableElement, TextElement } from './types.ts';

/** Rows of words. A risk stands after "|". */
function block(rows: string[][]): CellBlock {
  const cells = rows.flatMap((row, top) =>
    row.map((cell, left) => {
      const [text, risk] = cell.split('|');
      return { top, left, bottom: top, right: left, runs: text ? [{ text }] : [], align: 'left' as const, ...(risk && { risk: risk as CellRisk }) };
    })
  );
  return { rows: rows.length, cols: rows[0].length, cells };
}
const note = (cells: CellBlock, change?: PasteChange) => {
  const found = pasteNote({ block: cells, change });
  assert.ok(found);
  return found;
};
const plain = block([['Revenue', '57.9'], ['EBITDA', '']]);

test('the note says how many cells came in, and that they are as Excel shows them', () => {
  assert.deepEqual(note(plain), { text: '3 cells pasted as Excel shows them.', isRisk: false });
  assert.deepEqual(note(block([['57.9']])), { text: '1 cell pasted as Excel shows it.', isRisk: false });
});

test('the note says what else changed', () => {
  const after = (change: PasteChange) => note(plain, change).text.replace('3 cells pasted as Excel shows them.', '');
  assert.equal(after({ rowsAdded: 2, columnsAdded: 0 }), ' 2 rows were added.');
  assert.equal(after({ rowsAdded: 0, columnsAdded: 1 }), ' 1 column was added.');
  assert.equal(after({ rowsAdded: 2, columnsAdded: 1 }), ' 2 rows and 1 column were added.');
  assert.equal(after({ rowsAdded: 1, columnsAdded: 1 }), ' 1 row and 1 column were added.');
  assert.equal(after({ textPt: 9 }), ' The text is 9 pt, so that the table fits.');
  assert.equal(after({ isPastSlide: true }), ' The table runs past the slide.');
  assert.equal(after({ hadMergedCells: true }), ' Cells that are merged in Excel are single cells here.');
  assert.equal(after({ textPt: 8, isPastSlide: true }), ' The text is 8 pt. The table runs past the slide.');
});

test('each risk is named by its row', () => {
  const linesFor = (...rows: string[][]) => note(block(rows)).text.split('\n').slice(1);
  assert.deepEqual(linesFor(['Net debt', '12.5|noMinus']), ['Net debt, 12.5 is negative in Excel, but has no minus sign.']);
  assert.deepEqual(linesFor(['Net debt', '7.5|maybeNegative']), ['Net debt, 7.5: Excel hides minus signs here. Check if it is negative.']);
  assert.deepEqual(linesFor(['Growth', '#DIV/0!|error']), ['Growth shows an Excel error: #DIV/0!']);
  assert.deepEqual(linesFor(['Cash', '1.23457E+11|shortened']), ['Cash, 1.23457E+11: Excel shortened this number.']);
  assert.deepEqual(linesFor(['Cash', '####|notShown']), ['Cash: Excel did not show this number. Make the column wider and copy again.']);
  assert.deepEqual(linesFor(['57.9', '12.5|noMinus']), ['Row 1, column 2, 12.5 is negative in Excel, but has no minus sign.'], 'no words in this row');
  assert.deepEqual(linesFor(['a', 'b'], ['', '####|notShown']), ['Row 2, column 2: Excel did not show this number. Make the column wider and copy again.']);
  assert.deepEqual(linesFor(['12.5|noMinus']), ['Row 1, column 1, 12.5 is negative in Excel, but has no minus sign.']);
});

test('a risky paste is marked, and a long list is cut without hiding how long it is', () => {
  const one = note(block([['Net debt', '12.5|noMinus']]));
  assert.equal(one.isRisk, true);
  assert.equal(one.text.split('\n')[0], '2 cells pasted as Excel shows them. Check 1 of them:');
  const many = note(block(['A', 'B', 'C', 'D', 'E'].map((name) => [`Item ${name}`, '#N/A|error'])), { rowsAdded: 1 });
  assert.deepEqual(many.text.split('\n'), [
    '10 cells pasted as Excel shows them. 1 row was added. Check 5 of them:',
    'Item A shows an Excel error: #N/A', 'Item B shows an Excel error: #N/A', 'Item C shows an Excel error: #N/A', 'and 2 more.',
  ]);
});

test('each refusal says that nothing was pasted, and what to do', () => {
  assert.equal(REFUSED.mismatch, 'Nothing was pasted. The cells could not be read with certainty. You can paste a screenshot of them as a picture.');
  assert.equal(REFUSED.tooMany, 'Nothing was pasted. A table can have at most 75 rows and 75 columns. Copy only the cells you need.');
  assert.equal(REFUSED.empty, 'Nothing was pasted. The copied cells are empty.');
  assert.equal(REFUSED.inTextBox, 'Nothing was pasted. Click outside the text box first. Then Ctrl+V makes a table.');
  assert.equal(noPlaceFor('57.9'), 'Nothing was pasted. The table has a merged cell where 57.9 would go.');
});

const tableOf = (rows: string[][]): TableElement => ({
  id: 't', kind: 'table', x: 0, y: 0, w: 1, h: 1, zIndex: 1, colWidthsIn: rows[0].map(() => 1), rowHeightsIn: rows.map(() => 1),
  rows: rows.map((row) => row.map((text) => ({
    text, runs: [{ text }], color: '000000', fontSizePt: 12, fontFace: 'Arial', align: 'left', valign: 'top', borders: {}, paddingPt: { top: 0, right: 0, bottom: 0, left: 0 },
  }))),
});

test('in a table that was there, a number is named by the row where it is now', () => {
  const table = tableOf([['US$m', 'FY24', 'FY25'], ['Revenue', '42.1', '57.9'], ['', '8.1', '12.5']]);
  const lines = (row: number) => pasteNote({ block: block([['12.5|noMinus']]), into: { table, row, col: 2 } })?.text.split('\n')[1];
  assert.equal(lines(1), 'Revenue, 12.5 is negative in Excel, but has no minus sign.');
  assert.equal(lines(2), 'Row 3, column 3, 12.5 is negative in Excel, but has no minus sign.', 'counted in the table on the slide');
});

test('a picture over the cells is not left out in silence', () => {
  const { text, isRisk } = note({ ...plain, hasPicture: true });
  assert.deepEqual([text, isRisk], ['3 cells pasted as Excel shows them. A picture or chart that lay over the cells was not pasted.', true]);
});

test('one cell among other words, and cells of our own, only get a note if there is something to say', () => {
  assert.equal(pasteNote({ block: block([['57.9']]), kind: 'words' }), null);
  assert.match(pasteNote({ block: block([['12.5|noMinus']]), kind: 'words' })?.text ?? '', /12\.5 is negative/);
  assert.equal(pasteNote({ block: plain, kind: 'own' }), null);
  assert.deepEqual(pasteNote({ block: plain, kind: 'own', change: { rowsAdded: 1, isPastSlide: true } }), { text: '1 row was added. The table runs past the slide.', isRisk: false });
});

test('a note lasts as long as its numbers are on the slide', () => {
  const risky = block([['Net debt', '12.5|noMinus'], ['Cash', '8.5']]);
  assert.equal(isStillThere(tableOf([['x', 'y'], ['Net debt', '12.5']]), risky), true);
  assert.equal(isStillThere(tableOf([['x', 'y'], ['Net debt', '(12.5)']]), risky), false, 'the user corrected it');
  assert.equal(isStillThere(undefined, risky), false);
  assert.equal(isStillThere(tableOf([['Net debt', '8.1']]), block([['Net debt', '7.4']])), true, 'without a risk, any of the words will do');
  const box = (text: string): TextElement => ({ id: 'b', kind: 'text', x: 0, y: 0, w: 1, h: 1, zIndex: 1, runs: [{ text }], align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '000000' });
  assert.equal(isStillThere(box('Net debt of 12.5 in FY25'), block([['12.5|noMinus']])), true);
  assert.equal(isStillThere(tableOf([['of 12.5']]), block([['12.5|noMinus']])), true, 'one cell, typed among other words');
});
