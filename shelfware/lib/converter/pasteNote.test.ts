import test from 'node:test';
import assert from 'node:assert/strict';
import { REFUSED, noPlaceFor, pasteNote } from './pasteNote.ts';
import type { CellBlock, CellRisk } from './readCells.ts';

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
const plain = block([['Revenue', '57.9'], ['EBITDA', '']]);

test('the note says how many cells came in, and that they are as Excel shows them', () => {
  assert.deepEqual(pasteNote(plain), { text: '3 cells pasted as Excel shows them.', isRisk: false });
  assert.deepEqual(pasteNote(block([['57.9']])), { text: '1 cell pasted as Excel shows it.', isRisk: false });
});

test('the note says what else changed', () => {
  const after = (change: Parameters<typeof pasteNote>[1]) => pasteNote(plain, change).text.replace('3 cells pasted as Excel shows them.', '');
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
  const linesFor = (...rows: string[][]) => pasteNote(block(rows)).text.split('\n').slice(1);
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
  const one = pasteNote(block([['Net debt', '12.5|noMinus']]));
  assert.equal(one.isRisk, true);
  assert.equal(one.text.split('\n')[0], '2 cells pasted as Excel shows them. Check 1 of them:');
  const many = pasteNote(block(['A', 'B', 'C', 'D', 'E'].map((name) => [`Item ${name}`, '#N/A|error'])), { rowsAdded: 1 });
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
