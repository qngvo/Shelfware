import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTextEdit, editForCommand, lookOfObjects, lookOfText, nextFontSize, wordAround } from './textLook.ts';
import type { ShapeElement, TableCellData, TableElement, TextElement, TextRun } from './types.ts';

const box = (runs: TextRun[], change: Partial<TextElement> = {}): TextElement => ({
  id: 'box', kind: 'text', x: 1, y: 1, w: 5, h: 0.5, zIndex: 1, runs, align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 18, color: '111111', ...change,
});
const textBox = (el: unknown): TextElement => {
  assert.equal((el as TextElement).kind, 'text');
  return el as TextElement;
};
const cell = (value: string): TableCellData => ({
  text: value, runs: [{ text: value }], color: '111111', fontSizePt: 12, fontFace: 'Arial', align: 'left', valign: 'middle',
  borders: {}, paddingPt: { top: 4, right: 4, bottom: 4, left: 4 }, isHeader: false,
});
const table: TableElement = { id: 'table', kind: 'table', x: 0, y: 0, w: 4, h: 1, zIndex: 1, colWidthsIn: [2, 2], rowHeightsIn: [1], rows: [[cell('Revenue'), cell('57.9')]] };
const shape: ShapeElement = { id: 'shape', kind: 'shape', shapeType: 'rect', x: 0, y: 0, w: 1, h: 1, zIndex: 1 };

test('selected words change, and no letter is lost', () => {
  const changed = textBox(applyTextEdit(box([{ text: 'Revenue grew 24% in 2026' }]), { look: { bold: true, color: '1D4ED8' } }, { from: 13, to: 16 }));
  assert.deepEqual(changed.runs, [{ text: 'Revenue grew ' }, { text: '24%', bold: true, color: '1D4ED8' }, { text: ' in 2026' }]);
  assert.equal(changed.bold, undefined);
  assert.equal(changed.color, '111111');
});

test('taking the look off again leaves one piece, not three', () => {
  const start = box([{ text: 'Revenue grew 24% in 2026' }]);
  const bold = applyTextEdit(start, { look: { bold: true } }, { from: 13, to: 16 });
  assert.deepEqual(textBox(applyTextEdit(bold, { look: { bold: false } }, { from: 13, to: 16 })).runs, [{ text: 'Revenue grew 24% in 2026' }]);
});

test('words over a line break change on both lines, and links stay links', () => {
  const start = box([{ text: 'Net debt' }, { text: '', breakLine: true }, { text: 'audited', hyperlink: 'https://x.y' }]);
  const { runs } = textBox(applyTextEdit(start, { look: { italic: true } }, { from: 4, to: 12 }));
  assert.deepEqual(runs, [
    { text: 'Net ' }, { text: 'debt', italic: true }, { text: '', breakLine: true },
    { text: 'aud', italic: true, hyperlink: 'https://x.y' }, { text: 'ited', hyperlink: 'https://x.y' },
  ]);
});

test('without words, all of the box changes, also what is typed later', () => {
  const changed = textBox(applyTextEdit(box([{ text: 'Net ', bold: true }, { text: 'debt', fontSizePt: 24 }]), { look: { bold: false, fontSizePt: 20, underline: true } }));
  assert.deepEqual([changed.bold, changed.fontSizePt], [false, 20]);
  assert.deepEqual(changed.runs, [{ text: 'Net debt', bold: false, fontSizePt: 20, underline: true }]);
});

test('a size step goes from the size that each letter has', () => {
  const mixed = box([{ text: 'a' }, { text: 'b', fontSizePt: 11 }]);
  const sizes = (el: unknown) => textBox(el).runs.map((run) => run.fontSizePt);
  assert.deepEqual(sizes(applyTextEdit(mixed, { sizeStep: 1 })), [20, 12]);
  assert.deepEqual(sizes(applyTextEdit(mixed, { sizeBy: -1 })), [17, 10]);
});

test('bullets and levels change the paragraphs that are touched, and the buttons know', () => {
  const list = box([{ text: 'One' }, { text: '', breakLine: true }, { text: 'Two' }]);
  const second = textBox(applyTextEdit(list, { bullets: 'number' }, { from: 4, to: 4 }));
  assert.deepEqual([second.paragraph, second.runs[1].paragraph], [undefined, { bullet: { numbers: '1', hangPt: 27 }, leftPt: 27 }]);
  assert.deepEqual([lookOfText(second).bullets, lookOfText(second, { from: 4, to: 4 }).bullets], [null, 'number']);
  const all = textBox(applyTextEdit(second, { bullets: 'number' }));
  assert.equal(lookOfText(all).bullets, 'number');
  assert.equal(lookOfObjects([all, list])?.bullets, null);
  assert.equal(textBox(applyTextEdit(all, { level: 1 }, { from: 0, to: 0 })).paragraph?.level, 1);
  assert.equal(applyTextEdit(list, { level: 1 }), list, 'text without a bullet has no level');
  assert.equal(applyTextEdit(table, { bullets: 'sign' }), table, 'cells have no bullets');
});

test('a type of bullet and the space of a level are changes too', () => {
  const list = textBox(applyTextEdit(box([{ text: 'One' }, { text: '', breakLine: true }, { text: 'Two' }]), { bulletType: { sign: '✓' } }));
  assert.deepEqual([lookOfText(list).bullets, lookOfText(list).bulletType], ['sign', '✓']);
  const deeper = textBox(applyTextEdit(list, { level: 1 }, { from: 4, to: 4 }));
  const moved = textBox(applyTextEdit(deeper, { moveLevel: { level: 1, byPt: 10 } }, { from: 0, to: 0 }));
  assert.deepEqual(moved.runs[1].paragraph, { bullet: { sign: '✓', hangPt: 22.5 }, level: 1, leftPt: 68.5 }, 'wherever the cursor is');
  assert.equal(applyTextEdit(table, { bulletType: { sign: '✓' } }), table);
});

test('bold, size and color leave the bullets as they are', () => {
  const look = { bullet: { sign: '•', hangPt: 22.5 }, leftPt: 22.5 };
  const list = box([{ text: 'One' }, { text: '', breakLine: true, paragraph: look }, { text: 'Two' }], { paragraph: look });
  const changed = textBox(applyTextEdit(list, { look: { bold: true, fontSizePt: 28 } }, { from: 1, to: 6 }));
  assert.deepEqual([changed.paragraph, changed.runs.find((run) => run.breakLine)?.paragraph], [look, look]);
});

test('a line spacing of one paragraph grows with its letters, and one for the box counts for all', () => {
  const list = box([{ text: 'One' }, { text: '', breakLine: true, paragraph: { lineSpacingPt: 20 } }, { text: 'Two' }], { lineSpacingPt: 30, fontSizePt: 20 });
  assert.deepEqual(textBox(applyTextEdit(list, { look: { fontSizePt: 40 } })).runs[1].paragraph, { lineSpacingPt: 40 });
  assert.equal(textBox(applyTextEdit(list, { lineSpacing: 1 })).runs[1].paragraph, undefined);
});

test('font sizes go through the steps of PowerPoint, and stay in the limits', () => {
  assert.deepEqual([10, 10.5, 11, 12, 13, 18, 20, 96].map((size) => nextFontSize(size, 1)), [10.5, 11, 12, 14, 14, 20, 24, 115]);
  assert.deepEqual([10.5, 11, 13, 14, 115].map((size) => nextFontSize(size, -1)), [10, 10.5, 12, 12, 96]);
  assert.deepEqual([nextFontSize(6, -1), nextFontSize(140, 1)], [6, 140]);
});

test('a fixed line spacing grows with the biggest letters, and only with them', () => {
  const start = box([{ text: 'Net debt fell' }], { lineSpacingPt: 22 });
  assert.equal(textBox(applyTextEdit(start, { look: { fontSizePt: 36 } }, { from: 0, to: 3 })).lineSpacingPt, 44);
  assert.equal(textBox(applyTextEdit(start, { look: { fontSizePt: 9 } }, { from: 0, to: 3 })).lineSpacingPt, 22);
  assert.equal(textBox(applyTextEdit(start, { look: { fontSizePt: 9 } })).lineSpacingPt, 11);
  assert.equal(textBox(applyTextEdit(box([{ text: 'x' }]), { look: { fontSizePt: 36 } })).lineSpacingPt, undefined);
});

test('align, vertical align and line spacing are for the full box, also with words selected', () => {
  const start = box([{ text: 'Net debt' }]);
  assert.equal(textBox(applyTextEdit(start, { align: 'center' }, { from: 0, to: 3 })).align, 'center');
  assert.equal(textBox(applyTextEdit(start, { valign: 'middle' })).valign, 'middle');
  // Single spacing is 1.2 times the letters
  assert.equal(textBox(applyTextEdit(start, { lineSpacing: 1.5 })).lineSpacingPt, 32.4);
});

test('the line spacing is known for every text box, also in points as PowerPoint shows it', () => {
  // 1 is single spacing: 1.2 times the letters. A box without a spacing of its own is single
  assert.deepEqual([lookOfText(box([{ text: 'a' }], { lineSpacingPt: 27 })).lineSpacing, lookOfText(box([{ text: 'a' }], { lineSpacingPt: 27 })).lineSpacingPt], [1.25, 27]);
  assert.deepEqual([lookOfText(box([{ text: 'a' }])).lineSpacing, lookOfText(box([{ text: 'a' }])).lineSpacingPt], [1, undefined]);
  const both = (first: number, second: number) => lookOfObjects([box([{ text: 'a' }], { lineSpacingPt: first }), box([{ text: 'b' }], { lineSpacingPt: second })]);
  assert.deepEqual([both(27, 27)?.lineSpacing, both(27, 30)?.lineSpacing], [1.25, undefined]);
});

test('a line spacing stays in the limits', () => {
  const pt = (lineSpacing: number) => textBox(applyTextEdit(box([{ text: 'a' }]), { lineSpacing })).lineSpacingPt;
  assert.deepEqual([pt(1.33), pt(0.1), pt(50)], [28.73, 10.8, 215.78]);
});

test('all cells of a table change, and other objects stay the very same', () => {
  const changed = applyTextEdit(table, { look: { fontFace: 'Georgia' } }) as TableElement;
  assert.deepEqual(changed.rows[0].map((c) => c.runs[0].fontFace), ['Georgia', 'Georgia']);
  assert.equal((applyTextEdit(table, { align: 'right' }) as TableElement).rows[0][1].align, 'right');
  assert.equal(applyTextEdit(shape, { look: { bold: true } }), shape);
  assert.equal(applyTextEdit(table, { lineSpacing: 2 }), table);
  const same = box([{ text: 'Net', bold: true }], { bold: true });
  assert.equal(applyTextEdit(same, { look: { bold: true } }), same);
});

test('the look: sizes, fonts and colors only if they are the same, bold as in the first letter', () => {
  const mixed = box([{ text: 'Net', bold: true }, { text: ' ' }, { text: 'debt', fontSizePt: 24, color: 'FF0000' }]);
  assert.deepEqual(lookOfText(mixed), {
    bold: true, italic: false, underline: false, strike: false, fontFace: 'Arial', fontSizePt: undefined, color: undefined, bullets: null, bulletType: null, align: 'left', valign: 'top', lineSpacing: 1, lineSpacingPt: undefined,
  });
  const words = lookOfText(mixed, { from: 4, to: 8 });
  assert.deepEqual([words.bold, words.fontSizePt, words.color], [false, 24, 'FF0000']);
  // A cursor has the look of the letter before it
  assert.equal(lookOfText(mixed, { from: 3, to: 3 }).bold, true);
  assert.equal(lookOfText(mixed, { from: 5, to: 5 }).fontSizePt, 24);
  assert.equal(lookOfText(mixed, { from: 0, to: 0 }).bold, true);
});

test('the look of several objects is what they have in common', () => {
  const look = lookOfObjects([shape, box([{ text: 'a' }]), box([{ text: 'b' }], { fontSizePt: 12, align: 'center' }), table]);
  assert.deepEqual([look?.fontFace, look?.fontSizePt, look?.align, look?.color], ['Arial', undefined, undefined, '111111']);
  assert.equal(lookOfObjects([shape]), null);
});

test('the word around a cursor, and none at its start or end', () => {
  const text = 'Net debt, $18.4M\nfell';
  assert.deepEqual(wordAround(text, 5), { from: 4, to: 8 });
  assert.deepEqual(wordAround(text, 13), { from: 10, to: 16 });
  assert.deepEqual(wordAround(text, 18), { from: 17, to: 21 });
  for (const at of [0, 3, 4, 8, 9, 10, 16, 17, 21]) assert.equal(wordAround(text, at), null, String(at));
});

test('a command becomes a change, from the look that is there', () => {
  const look = lookOfText(box([{ text: 'a', bold: true }]));
  assert.deepEqual(editForCommand('bold', look), { look: { bold: false } });
  assert.deepEqual(editForCommand('italic', look), { look: { italic: true } });
  assert.deepEqual(editForCommand('largerText', look), { sizeStep: 1 });
  assert.deepEqual(editForCommand('alignCenter', look), { align: 'center' });
  assert.equal(editForCommand('copy', look), null);
});
