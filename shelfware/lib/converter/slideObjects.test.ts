import test from 'node:test';
import assert from 'node:assert/strict';
import { addOnTop, changeOrder, copyOf, drawOrder, emptySpot, freePlace, newPicture, newTextBox, nextObject } from './slideObjects.ts';
import type { ShapeElement, SlideData, SlideElement, TextElement } from './types.ts';

const shape = (id: string, zIndex: number, change: Partial<ShapeElement> = {}): ShapeElement => ({
  id, kind: 'shape', shapeType: 'rect', x: 1, y: 1, w: 2, h: 1, zIndex, label: id, fill: { hex: 'DBEAFE', alpha: 1 }, ...change,
});
const text = (id: string, words: string, change: Partial<TextElement> = {}): TextElement => ({
  id, kind: 'text', x: 1, y: 1, w: 2, h: 0.3, zIndex: 1, runs: [{ text: words }], align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '111111', ...change,
});
const slide = (elements: SlideElement[], color = 'FFFFFF'): SlideData => ({ id: 's', index: 0, title: 's', background: { color }, elements });
const size = { w: 13.333, h: 7.5 };
const names = (elements: SlideElement[]) => elements.map((el) => el.id).join('');

test('objects with the same level are drawn in the order of the list', () => {
  assert.equal(names(drawOrder([shape('b', 2), shape('a', 1), shape('c', 2)])), 'abc');
});

test('each order command gives the same order on the slide, in the panel and in the file', () => {
  // Levels as the import makes them: fractions, and some of them equal
  const deck = [shape('a', 0.5), shape('b', 1), shape('c', 1), shape('d', 1.05), shape('e', 7)];
  const cases: Array<[Parameters<typeof changeOrder>[2], string[], string]> = [
    ['toFront', ['b'], 'acdeb'],
    ['toBack', ['d'], 'dabce'],
    ['forward', ['b'], 'acbde'],
    ['backward', ['c'], 'acbde'],
    ['toFront', ['d', 'a'], 'bcead'],
    ['toBack', ['e', 'b'], 'beacd'],
    ['forward', ['b', 'c'], 'adbce'],
    ['backward', ['c', 'd'], 'acdbe'],
    // The one at the top stays, the other one still goes up
    ['forward', ['b', 'e'], 'acbde'],
  ];
  for (const [change, ids, expected] of cases) {
    const after = changeOrder(deck, ids, change);
    assert.equal(names(after), expected, `${change} ${ids}: the list`);
    assert.equal(names(drawOrder(after)), expected, `${change} ${ids}: the slide`);
  }
});

test('an order command changes only the objects that were chosen', () => {
  const deck = [shape('a', 1), shape('b', 2), shape('c', 3)];
  const after = changeOrder(deck, ['a'], 'toFront');
  assert.ok(after.includes(deck[1]) && after.includes(deck[2]) && !after.includes(deck[0]));
});

test('an order command that changes nothing gives the same list back', () => {
  const deck = [shape('a', 1), shape('b', 2)];
  assert.equal(changeOrder(deck, ['b'], 'toFront'), deck);
  assert.equal(changeOrder(deck, ['b'], 'forward'), deck);
  assert.equal(changeOrder(deck, ['a'], 'toBack'), deck);
  assert.equal(changeOrder(deck, ['a', 'b'], 'backward'), deck);
});

test('one step passes hidden objects too, because passing only them shows nothing', () => {
  const deck = [shape('a', 1), shape('x', 2, { hidden: true }), shape('b', 3), shape('y', 4, { hidden: true })];
  assert.equal(names(changeOrder(deck, ['a'], 'forward')), 'xbay');
  assert.equal(names(changeOrder(deck, ['b'], 'backward')), 'baxy');
  assert.equal(changeOrder(deck, ['b'], 'forward'), deck);
});

test('new objects lie on top, in their own order', () => {
  const after = addOnTop([shape('b', 5), shape('a', 1)], [shape('x', 9), shape('y', 9)]);
  assert.equal(names(after), 'abxy');
  assert.equal(names(drawOrder(after)), 'abxy');
  assert.equal(names(addOnTop([], [shape('x', 3)])), 'x');
});

test('copies come from back to front, with new names', () => {
  const originals = [shape('b', 2), shape('a', 1)];
  const copies = copyOf(originals);
  assert.deepEqual(copies.map((el) => el.label), ['a', 'b']);
  assert.equal(new Set([...copies, ...originals].map((el) => el.id)).size, 4);
});

test('a copy keeps its place where that is free, and moves aside where the same object lies', () => {
  const original = shape('a', 1);
  const copy = shape('copy', 1);
  assert.deepEqual(freePlace([copy], [], size), [copy]);
  assert.deepEqual(freePlace([copy], [text('t', 'x', { h: 1 })], size), [copy]);
  const [second] = freePlace([copy], [original], size);
  assert.deepEqual([second.x, second.y], [1.2, 1.2]);
  const [third] = freePlace([copy], [original, second], size);
  assert.deepEqual([third.x, third.y], [1.4, 1.4]);
});

test('several copies move aside together, and an endless row of copies ends at the edge', () => {
  const pair = [shape('a', 1), shape('b', 1, { x: 4 })];
  assert.deepEqual(freePlace(pair, [shape('o', 1, { x: 4 })], size).map((el) => el.x), [1.2, 4.2]);
  const corner = shape('c', 1, { x: 13.083, y: 7.25 });
  assert.equal(freePlace([corner], [shape('o', 1, { x: 13.083, y: 7.25 })], size)[0].x, 13.083);
});

test('a copy from a wider slide comes back onto the slide', () => {
  const [placed] = freePlace([shape('a', 1, { x: 12, y: 2 })], [], { w: 10, h: 7.5 });
  assert.deepEqual([placed.x, placed.y], [8, 2]);
});

test('Tab goes from the back to the front and around, and never to a hidden object', () => {
  const deck = [shape('c', 3), shape('a', 1), shape('x', 2, { hidden: true }), shape('b', 2)];
  assert.equal(nextObject(deck, ['a'], 1), 'b');
  assert.equal(nextObject(deck, ['c'], 1), 'a');
  assert.equal(nextObject(deck, ['a'], -1), 'c');
  assert.equal(nextObject(deck, ['a', 'b'], 1), 'c');
  assert.equal(nextObject(deck, ['b', 'c'], -1), 'a');
  assert.equal(nextObject([], [], 1), null);
});

test('a new text box has the main font of the slide and can be read on a dark one', () => {
  const words = [text('t', 'A long body text', { fontFace: 'Georgia' }), text('n', '12', { fontFace: 'Arial' })];
  const onWhite = newTextBox([slide(words)], 0, { x: 3, y: 2 }, size);
  assert.deepEqual([onWhite.fontFace, onWhite.fontSizePt, onWhite.color, onWhite.x, onWhite.y], ['Georgia', 18, '1E293B', 3, 2]);
  assert.equal(newTextBox([slide(words, '0F172A')], 0, { x: 3, y: 2 }, size).color, 'FFFFFF');
  const band = shape('band', 1, { x: 0, y: 0, w: 13, h: 3, fill: { hex: '0F172A', alpha: 1 } });
  assert.equal(newTextBox([slide([band])], 0, { x: 3, y: 2 }, size).color, 'FFFFFF');
  assert.equal(newTextBox([slide([{ ...band, hidden: true }])], 0, { x: 3, y: 2 }, size).color, '1E293B');
  // A slide without text takes the font of the deck
  assert.equal(newTextBox([slide([]), slide(words)], 0, { x: 3, y: 2 }, size).fontFace, 'Georgia');
});

test('a new text box stays on the slide', () => {
  const { x, y, w, h } = newTextBox([slide([])], 0, { x: 13.2, y: 7.45 }, size);
  assert.ok(x + w <= size.w + 0.001 && y + h <= size.h + 0.001);
});

test('a new text box from the button goes to the empty spot that is nearest to the middle', () => {
  assert.deepEqual(emptySpot([], size), { x: 5.667, y: 3.594 });
  const wide = text('t', 'Title', { x: 1, y: 3, w: 11, h: 1.5 });
  const spot = emptySpot([wide], size);
  assert.ok(spot.y + 0.313 <= 3 || spot.y >= 4.5, `${spot.y}`);
  assert.equal(spot.x, 5.667);
  // A panel behind it is no obstacle, a hidden object neither
  assert.deepEqual(emptySpot([shape('panel', 1, { x: 1, y: 1, w: 11, h: 6 }), { ...wide, hidden: true }], size), { x: 5.667, y: 3.594 });
  // A full slide has no empty spot
  assert.deepEqual(emptySpot([text('all', 'x', { x: 0, y: 0, w: 13.333, h: 7.5 })], size), { x: 5.667, y: 3.594 });
});

test('a picture gets its real size around the middle, and is never larger than the slide', () => {
  const file = { dataUrl: 'data:image/png;base64,AA', name: 'Acme logo.png' };
  const logo = newPicture({ ...file, widthPx: 192, heightPx: 96 }, { x: 6, y: 3 }, size);
  assert.deepEqual([logo.x, logo.y, logo.w, logo.h, logo.label], [5, 2.5, 2, 1, 'Acme logo']);
  const wide = newPicture({ ...file, widthPx: 3840, heightPx: 960 }, { x: 1, y: 3 }, size);
  assert.deepEqual([wide.x, wide.w, Math.round((wide.w / wide.h) * 100) / 100], [0, 13.333, 4]);
});
