import test from 'node:test';
import assert from 'node:assert/strict';
import { bulletTypeOf, changeLevel, joinPlace, moveLevel, pasteText, paragraphsOf, replaceText, setBullets, setBulletType, signFont, splitParagraph } from './paragraphs.ts';
import type { ParagraphLook, TextElement, TextRun } from './types.ts';

const DOT: ParagraphLook = { bullet: { sign: '•', hangPt: 13.5 }, leftPt: 13.5 };
const DEEP: ParagraphLook = { bullet: { sign: '•', hangPt: 13.5 }, level: 1, leftPt: 49.5 };
const NUMBER: ParagraphLook = { bullet: { numbers: '1', hangPt: 18 }, leftPt: 18 };

/** A text box from its lines. Each line has the look of its paragraph. */
const box = (lines: Array<[string | TextRun[], ParagraphLook?]>, change: Partial<TextElement> = {}): TextElement => ({
  id: 'box', kind: 'text', x: 1, y: 1, w: 5, h: 1, zIndex: 1, align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '111111',
  runs: lines.flatMap(([text, look], i): TextRun[] => [
    ...(i > 0 ? [{ text: '', breakLine: true, ...(look ? { paragraph: look } : {}) }] : []),
    ...(typeof text === 'string' ? (text ? [{ text }] : []) : text),
  ]),
  ...(lines[0][1] ? { paragraph: lines[0][1] } : {}),
  ...change,
});
/** What the user sees: one line for each paragraph, deeper levels further in, ⏎ for a new line in the same paragraph. */
const seen = (el: TextElement) =>
  paragraphsOf(el).map(({ look, sign, runs }) => '  '.repeat(look.level ?? 0) + (sign ? `${sign} ` : '') + runs.map(({ run }) => (run.breakLine ? '⏎' : run.text)).join(''));
const LIST = box([['Revenue grew 24%', DOT], ['Margin is 18.4%', DOT], ['Debt fell', DOT]]);

test('a text is read as paragraphs, and a line break in a paragraph starts no new one', () => {
  const el = box([[[{ text: 'Net debt' }, { text: '', breakLine: true, paragraph: 'same' }, { text: 'fell' }], DOT], ['Plain']]);
  assert.deepEqual(seen(el), ['• Net debt⏎fell', 'Plain']);
  assert.deepEqual(paragraphsOf(el).map(({ from, to }) => [from, to]), [[0, 13], [14, 19]]);
});

test('numbers count as in PowerPoint', () => {
  const at = (look: ParagraphLook, level: number): ParagraphLook => ({ ...look, level });
  const signs = (looks: Array<ParagraphLook | undefined>, empty: number[] = []) =>
    paragraphsOf(box(looks.map((look, i) => [empty.includes(i) ? '' : 'x', look]))).map(({ sign }) => sign);
  const n = NUMBER;
  assert.deepEqual(signs([n, n, n]), ['1.', '2.', '3.']);
  assert.deepEqual(signs([n, undefined, n]), ['1.', null, '1.'], 'a text between them starts the count again');
  assert.deepEqual(signs([n, DOT, n]), ['1.', '•', '1.']);
  assert.deepEqual(signs([n, at(n, 1), at(n, 1), n, at(n, 1)]), ['1.', '1.', '2.', '2.', '1.'], 'a deeper level has its own count');
  assert.deepEqual(signs([n, at(DOT, 1), n]), ['1.', '•', '2.']);
  assert.deepEqual(signs([n, n, n, n], [1, 2]), ['1.', '2.', '2.', '2.'], 'an empty one is not counted');
  const from4: ParagraphLook = { bullet: { numbers: '1', hangPt: 18, startAt: 4 } };
  assert.deepEqual(signs([from4, from4]), ['4.', '5.']);
  assert.deepEqual(signs([{ bullet: { numbers: 'a', hangPt: 18, startAt: 26 } }, { bullet: { numbers: 'a', hangPt: 18, startAt: 26 } }]), ['z.', 'aa.']);
  assert.deepEqual(signs([{ bullet: { numbers: 'I', hangPt: 18, startAt: 4 } }, { bullet: { numbers: 'i', hangPt: 18, startAt: 9 } }]), ['IV.', 'ix.']);
});

test('Enter gives the next bullet the same look, and cuts the text where the cursor is', () => {
  assert.deepEqual(seen(splitParagraph(LIST, { from: 16, to: 16 })), ['• Revenue grew 24%', '• ', '• Margin is 18.4%', '• Debt fell']);
  assert.deepEqual(seen(splitParagraph(LIST, { from: 7, to: 8 })), ['• Revenue', '• grew 24%', '• Margin is 18.4%', '• Debt fell']);
  assert.deepEqual(seen(splitParagraph(LIST, { from: 0, to: 0 })), ['• ', '• Revenue grew 24%', '• Margin is 18.4%', '• Debt fell']);
  assert.deepEqual(seen(splitParagraph(LIST, { from: 7, to: 7 }, 'same')), ['• Revenue⏎ grew 24%', '• Margin is 18.4%', '• Debt fell']);
});

test('text over several bullets goes away, and what is left has the look of the upper one', () => {
  const mixed = box([['Revenue grew', DOT], ['Margin', DEEP], ['Debt fell', NUMBER]]);
  assert.deepEqual(seen(replaceText(mixed, { from: 7, to: 24 })), ['• Revenue fell']);
  assert.deepEqual(seen(replaceText(mixed, { from: 12, to: 13 })), ['• Revenue grewMargin', '1. Debt fell']);
  assert.deepEqual(seen(replaceText(mixed, { from: 0, to: 29 }, [{ text: 'New' }])), ['• New']);
});

test('no letter keeps another look than it had, and links stay links', () => {
  const el = box([[[{ text: 'Net ' }, { text: 'debt', bold: true }], DOT], [[{ text: 'audited', hyperlink: 'https://x.y' }], DOT]]);
  assert.deepEqual(replaceText(el, { from: 6, to: 11 }).runs, [{ text: 'Net ' }, { text: 'de', bold: true }, { text: 'dited', hyperlink: 'https://x.y' }]);
});

test('an emptied bullet remembers its look for the next letter', () => {
  const el = box([['Net debt', DOT], [[{ text: '24%', bold: true, color: 'FF0000' }], DOT], ['End', DOT]]);
  assert.deepEqual(replaceText(el, { from: 9, to: 12 }).runs[2], { text: '', bold: true, color: 'FF0000' });
  assert.deepEqual(replaceText(LIST, { from: 0, to: 42 }).runs, [{ text: '' }]);
});

test('an empty bullet keeps its look when the user types in another one', () => {
  const blank: TextRun = { text: '', bold: true };
  const el = box([['Net debt', DOT], [[blank], DOT], ['End', DOT]]);
  assert.deepEqual(replaceText(el, { from: 10, to: 10 }, [{ text: 'The ' }]).runs[2], blank);
  assert.deepEqual(replaceText(el, { from: 3, to: 3 }, [{ text: '!' }]).runs[2], blank);
  assert.deepEqual(replaceText(el, { from: 9, to: 9 }, [{ text: 'x', bold: true }]).runs[2], { text: 'x', bold: true });
});

test('at the edge of a paragraph, a delete key takes the break between the two', () => {
  assert.deepEqual(joinPlace(LIST, 17, 'back'), { from: 16, to: 17 });
  assert.deepEqual(joinPlace(LIST, 16, 'forward'), { from: 16, to: 17 });
  assert.equal(joinPlace(LIST, 0, 'back'), null);
  assert.equal(joinPlace(LIST, 42, 'forward'), null);
  assert.equal(joinPlace(LIST, 5, 'back'), undefined, 'inside a text the browser does it');
});

test('bullets go on for all paragraphs that are touched, with the room that PowerPoint gives them', () => {
  const plain = box([['One'], ['Two'], ['Three']]);
  const all = setBullets(plain, 'sign');
  assert.deepEqual(seen(all), ['• One', '• Two', '• Three']);
  assert.deepEqual(all.paragraph, DOT);
  assert.deepEqual(seen(setBullets(plain, 'number', { from: 4, to: 9 })), ['One', '1. Two', '2. Three']);
  assert.deepEqual(seen(setBullets(plain, 'sign', { from: 4, to: 8 })), ['One', '• Two', 'Three'], 'up to the start of a line is not in that line');
  assert.deepEqual(seen(setBullets(plain, 'sign', { from: 4, to: 4 })), ['One', '• Two', 'Three']);
  const room = (fontSizePt: number, kind: 'sign' | 'number') => setBullets({ ...plain, fontSizePt }, kind).paragraph?.bullet?.hangPt;
  assert.deepEqual([12, 13, 18, 20, 32, 40, 54].map((size) => room(size, 'sign')), [13.5, 22.5, 22.5, 27, 36, 45, 54]);
  assert.deepEqual([12, 13, 18, 20, 32, 40, 54].map((size) => room(size, 'number')), [18, 27, 27, 36, 40.5, 58.5, 72]);
});

test('bullets go off, and the level and the space above stay', () => {
  const el = box([['One', { ...DEEP, spaceBeforePt: 6 }], ['Two', DOT]]);
  assert.deepEqual(setBullets(el, null, { from: 0, to: 0 }).paragraph, { level: 1, leftPt: 36, spaceBeforePt: 6 });
  assert.deepEqual(setBullets(LIST, null).runs, [{ text: 'Revenue grew 24%' }, { text: '', breakLine: true }, { text: 'Margin is 18.4%' }, { text: '', breakLine: true }, { text: 'Debt fell' }]);
  assert.equal(setBullets(LIST, null).paragraph, undefined);
});

test('a new bullet looks like the others in the box', () => {
  const check: ParagraphLook = { bullet: { sign: '✓', hangPt: 20, color: '15803D' }, leftPt: 24 };
  const el = box([['One', check], ['Two'], ['Three', check]]);
  assert.deepEqual(setBullets(el, 'sign').runs[1].paragraph, check);
  assert.deepEqual(seen(setBullets(el, 'number')), ['1. One', '2. Two', '3. Three']);
  assert.equal(setBullets(el, 'number').paragraph?.leftPt, 22, 'only the room for the sign changes');
});

test('the level changes for bullets only, and stays within the nine levels', () => {
  assert.deepEqual(seen(changeLevel(LIST, 1, { from: 17, to: 17 })), ['• Revenue grew 24%', '  • Margin is 18.4%', '• Debt fell']);
  assert.deepEqual(changeLevel(LIST, 1).paragraph, DEEP, '36 pt further in');
  assert.deepEqual(changeLevel(box([['One', DEEP]]), -1).paragraph, DOT);
  assert.equal(changeLevel(LIST, -1), LIST);
  const plain = box([['One']]);
  assert.equal(changeLevel(plain, 1), plain);
  let deepest = LIST;
  for (let i = 0; i < 12; i++) deepest = changeLevel(deepest, 1);
  assert.equal(deepest.paragraph?.level, 8);
});

test('a level that is in the box already gives its indent and its sign', () => {
  const dash: ParagraphLook = { bullet: { sign: '–', hangPt: 10 }, level: 1, leftPt: 30 };
  const el = box([['One', DOT], ['Two', dash], ['Three', DOT]]);
  assert.deepEqual(changeLevel(el, 1, { from: 9, to: 9 }).runs.at(-2)?.paragraph, dash);
  const numbers = box([['One', NUMBER], ['Two', dash], ['Three', NUMBER]]);
  assert.deepEqual(changeLevel(numbers, 1, { from: 9, to: 9 }).runs.at(-2)?.paragraph, { bullet: { numbers: '1', hangPt: 18 }, level: 1, leftPt: 30 }, 'a number stays a number, with its words where the others of that level have them');
});

test('another type of bullet keeps the room, the color and the start of the list', () => {
  const green: ParagraphLook = { bullet: { sign: '•', hangPt: 20, color: '15803D' }, level: 1, leftPt: 56 };
  const el = box([['One', green], ['Two', DOT], ['Three', DOT]]);
  const ticked = setBulletType(el, { sign: '✓' }, { from: 0, to: 5 });
  assert.deepEqual(seen(ticked), ['  ✓ One', '✓ Two', '• Three']);
  assert.deepEqual(ticked.paragraph, { ...green, bullet: { sign: '✓', hangPt: 20, color: '15803D' } });
  assert.equal(setBulletType(ticked, { sign: '✓' }, { from: 0, to: 5 }), ticked);
  const from4 = box([['One', { bullet: { numbers: '1', hangPt: 18, startAt: 4 }, leftPt: 18 }]]);
  assert.deepEqual(seen(setBulletType(from4, { numbers: 'a' })), ['d. One']);
});

test('a type also turns bullets on, and changes a sign to a number with the room it needs', () => {
  assert.deepEqual(seen(setBulletType(box([['One'], ['Two']]), { sign: '→' })), ['→ One', '→ Two']);
  const numbers = setBulletType(LIST, { numbers: 'i' });
  assert.deepEqual(seen(numbers), ['i. Revenue grew 24%', 'ii. Margin is 18.4%', 'iii. Debt fell']);
  assert.deepEqual(numbers.paragraph, { bullet: { numbers: 'i', hangPt: 18 }, leftPt: 18 });
});

test('the type that all lines have in common, for the menu', () => {
  const el = setBulletType(LIST, { sign: '✓' }, { from: 0, to: 0 });
  assert.deepEqual([bulletTypeOf(el), bulletTypeOf(el, { from: 0, to: 0 }), bulletTypeOf(el, { from: 20, to: 40 })], [null, '✓', '•']);
  assert.equal(bulletTypeOf(setBulletType(LIST, { numbers: 'A' })), 'A.');
  assert.equal(bulletTypeOf(box([['Plain']])), null);
});

test('the slide and the file take the same font for a sign', () => {
  assert.deepEqual(['•', '–', '✓', '→', '▸'].map(signFont), ['Arial', 'Arial', 'Segoe UI Symbol', 'Segoe UI Symbol', 'Segoe UI Symbol']);
});

// Three levels, with text that has no bullet in between
const DEEPEST: ParagraphLook = { bullet: { sign: '•', hangPt: 13.5 }, level: 2, leftPt: 85.5 };
const LEVELS = box([['One', DOT], ['Two', DEEP], ['Three', DEEPEST], ['Plain'], ['Four', DEEP], ['Five', DOT]]);
const lefts = (el: TextElement) => paragraphsOf(el).map(({ look }) => look.leftPt ?? 0);

test('moving a bullet moves its full level and the deeper ones, and nothing else', () => {
  assert.deepEqual(lefts(LEVELS), [13.5, 49.5, 85.5, 0, 49.5, 13.5]);
  assert.deepEqual(lefts(moveLevel(LEVELS, 1, 20)), [13.5, 69.5, 105.5, 0, 69.5, 13.5]);
  assert.deepEqual(lefts(moveLevel(LEVELS, 0, 10)), [23.5, 59.5, 95.5, 0, 59.5, 23.5]);
  assert.equal(moveLevel(LEVELS, 1, 0), LEVELS);
  assert.deepEqual(paragraphsOf(moveLevel(LEVELS, 1, 20))[1].look.bullet, DEEP.bullet, 'the room between sign and text stays');
});

test('a level stays in the box, and never goes left of the level above', () => {
  assert.deepEqual(lefts(moveLevel(LEVELS, 1, -500)), [13.5, 13.5, 49.5, 0, 13.5, 13.5]);
  assert.deepEqual(lefts(moveLevel(moveLevel(LEVELS, 0, 10), 0, -500)), lefts(LEVELS));
  // The box is 5 inches wide. Half an inch is left for the words of the deepest level
  assert.equal(lefts(moveLevel(LEVELS, 1, 500))[2], 324);
  const narrow = { ...LEVELS, w: 1 };
  assert.equal(moveLevel(narrow, 1, 5), narrow, 'no room: it stays, and does not jump back');
  assert.deepEqual(lefts(moveLevel(narrow, 1, -10)), [13.5, 39.5, 75.5, 0, 39.5, 13.5]);
  assert.equal(lefts(moveLevel({ ...box([['One', DOT]]), w: 0.4, noWrap: true }, 0, 50))[0], 63.5, 'a box that grows with its text has room');
});

test('the space that the user set is the space of the next Tab, also when no bullet is left on that level', () => {
  const moved = moveLevel(box([['One', DOT], ['Two', DEEP]]), 1, 24);
  assert.equal(moved.levelPt, 60);
  const back = changeLevel(moved, -1, { from: 4, to: 4 });
  assert.deepEqual(lefts(back), [13.5, 13.5]);
  assert.deepEqual(lefts(changeLevel(back, 1, { from: 4, to: 4 })), [13.5, 73.5]);
  assert.deepEqual(lefts(changeLevel(moved, 1, { from: 4, to: 4 })), [13.5, 133.5], 'and one level deeper');
  assert.equal(moveLevel(LEVELS, 0, 10).levelPt, undefined, 'the first level has no step');
});

test('without a space of its own, a new level is as far in as the levels that are there', () => {
  const near: ParagraphLook = { ...DEEP, leftPt: 30 };
  assert.deepEqual(lefts(changeLevel(box([['One', DOT], ['Two', near]]), 1, { from: 4, to: 4 })), [13.5, 46.5]);
});

test('pasted lines become bullets of the list, without a second sign', () => {
  const paste = (el: TextElement, at: number, text: string) => {
    const { el: next, cursor } = pasteText(el, { from: at, to: at }, text);
    return [...seen(next), cursor];
  };
  assert.deepEqual(paste(LIST, 16, ', up\nNext'), ['• Revenue grew 24%, up', '• Next', '• Margin is 18.4%', '• Debt fell', 25]);
  assert.deepEqual(paste(box([['', DOT]]), 0, '•\tOne\n•\tTwo'), ['• One', '• Two', 7]);
  assert.deepEqual(paste(box([['']]), 0, '•\tOne\n\to\tTwo\n• Three'), ['• One', '  • Two', '• Three', 13]);
  assert.deepEqual(paste(box([['See:']]), 4, '•\tOne'), ['See:One', 7], 'in the middle of a text it is only a sign');
});

test('a number in front of a pasted line is never taken away', () => {
  const pasted = (text: string) => seen(pasteText(box([['']]), { from: 0, to: 0 }, text).el);
  assert.deepEqual(pasted('1.\tOne\n2.\tTwo'), ['1.\tOne', '2.\tTwo']);
  assert.deepEqual(pasted('- 5.2'), ['- 5.2']);
  assert.deepEqual(pasted('-\t57.9\t61.0'), ['-\t57.9\t61.0'], 'a row of a table, with a dash for an empty cell');
});
