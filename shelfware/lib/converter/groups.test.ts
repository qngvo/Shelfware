import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrangeUnits,
  canGroup,
  canUngroup,
  fitSelection,
  groupEntered,
  selectByClick,
  selectedUnits,
  selectInList,
  tidyGroups,
  tidySlides,
  wholeGroups,
} from './groups.ts';
import type { ShapeElement, SlideData, SlideElement } from './types.ts';

const shape = (id: string, groups?: string[], change: Partial<ShapeElement> = {}): ShapeElement => ({
  id, kind: 'shape', shapeType: 'rect', x: 1, y: 1, w: 2, h: 1, zIndex: 1, ...(groups ? { groups } : {}), ...change,
});
/** `x` alone, a card of a, b and c (hidden), and a group `out` of d and the inner group `in` of e and f. */
const deck: SlideElement[] = [
  shape('x'),
  shape('a', ['card']), shape('b', ['card']), shape('c', ['card'], { hidden: true }),
  shape('d', ['out']), shape('e', ['out', 'in']), shape('f', ['out', 'in']),
];
const click = (ids: string, id: string, isAdding = false) => selectByClick(deck, [...ids], id, isAdding).sort().join('');

test('the first click takes the group with its hidden objects, the next one the object in it', () => {
  assert.equal(click('', 'a'), 'abc');
  assert.equal(click('abc', 'a'), 'a');
  assert.equal(click('', 'x'), 'x');
  assert.equal(click('x', 'x'), 'x');
});

test('the second click goes straight to the object, also through an inner group', () => {
  assert.equal(click('', 'e'), 'def');
  assert.equal(click('def', 'e'), 'e');
});

test('inside a group, a click on another object of it selects that one, and a click elsewhere leaves the group', () => {
  assert.equal(click('a', 'b'), 'b');
  assert.equal(click('e', 'd'), 'd');
  assert.equal(click('a', 'x'), 'x');
  assert.equal(click('a', 'd'), 'def');
});

test('a click on a group that is selected together with others takes only the group', () => {
  assert.equal(click('abcx', 'a'), 'abc');
});

test('Shift+click adds and removes groups as one, and inside a group single objects', () => {
  assert.equal(click('x', 'a', true), 'abcx');
  assert.equal(click('abcx', 'b', true), 'x');
  assert.equal(click('a', 'b', true), 'ab');
  assert.equal(click('ab', 'a', true), 'b');
});

test('a part of a group is never selected together with something else', () => {
  assert.equal(click('a', 'x', true), 'abcx');
  assert.equal(click('a', 'd', true), 'abcdef');
  assert.deepEqual(fitSelection(deck, ['a', 'x']).sort(), ['a', 'b', 'c', 'x']);
  assert.deepEqual(fitSelection(deck, ['a']), ['a']);
  assert.deepEqual(fitSelection(deck, ['x']), ['x']);
});

test('the layers list selects single objects, also in a group', () => {
  const pick = (ids: string, id: string, isAdding = false) => selectInList(deck, [...ids], id, isAdding).sort().join('');
  assert.equal(pick('', 'a'), 'a');
  assert.equal(pick('a', 'b', true), 'ab');
  assert.equal(pick('abc', 'c', true), 'ab');
  assert.equal(pick('a', 'x', true), 'abcx');
  // The rest of the group could not stay next to x, so all of it goes
  assert.equal(pick('abcx', 'a', true), 'x');
  assert.equal(pick('a', 'a', true), '');
});

test('the user is inside a group while a part of it, and nothing else, is selected', () => {
  assert.equal(groupEntered(deck, ['a']), 'card');
  assert.equal(groupEntered(deck, ['e', 'f']), 'out');
  assert.equal(groupEntered(deck, ['a', 'b', 'c']), null);
  assert.equal(groupEntered(deck, ['a', 'x']), null);
  assert.equal(groupEntered(deck, ['x']), null);
  assert.equal(groupEntered(deck, []), null);
});

test('a group counts as one of the selected objects, and inside it each object counts', () => {
  const units = (ids: string) => selectedUnits(deck, [...ids]).map((unit) => unit.map((el) => el.id).join(''));
  assert.deepEqual(units('xabcdef'), ['x', 'abc', 'def']);
  assert.deepEqual(units('ab'), ['a', 'b']);
});

test('Group needs two objects or groups, and not a part of a group. Ungroup needs a group', () => {
  const can = (ids: string) => [canGroup(deck, [...ids]), canUngroup(deck, [...ids])];
  assert.deepEqual(can(''), [false, false]);
  assert.deepEqual(can('x'), [false, false]);
  assert.deepEqual(can('abc'), [false, true]);
  assert.deepEqual(can('ab'), [false, true]);
  assert.deepEqual(can('xabc'), [true, true]);
  assert.deepEqual([canGroup([shape('m'), shape('n')], ['m', 'n']), canUngroup([shape('m'), shape('n')], ['m', 'n'])], [true, false]);
});

test('a group with one object left is no group any more, and nothing else changes', () => {
  const groupsOf = (elements: SlideElement[]) => elements.map((el) => [el.id, ...(el.groups ?? [])].join('/'));
  const left = deck.filter((el) => !['b', 'c'].includes(el.id));
  const tidy = tidyGroups(left);
  assert.deepEqual(groupsOf(tidy), ['x', 'a', 'd/out', 'e/out/in', 'f/out/in']);
  assert.ok(!('groups' in tidy[1]));
  assert.equal(tidy[3], left[3]);
  // A group with only a group in it becomes that group, as in PowerPoint
  assert.deepEqual(groupsOf(tidyGroups(deck.filter((el) => el.id !== 'd'))).slice(-2), ['e/in', 'f/in']);
  // The inner group is gone, the outer one stays
  assert.deepEqual(groupsOf(tidyGroups(deck.filter((el) => el.id !== 'f'))).slice(-2), ['d/out', 'e/out']);
  assert.deepEqual(groupsOf(tidyGroups([deck[4 + 1]])), ['e']);
});

test('with nothing to tidy, the same list and the same deck come back', () => {
  const slide = (id: string, elements: SlideElement[]): SlideData => ({ id, index: 0, title: id, background: { color: 'FFFFFF' }, elements });
  assert.equal(tidyGroups(deck), deck);
  const slides = [slide('one', deck), slide('two', [shape('y')])];
  assert.equal(tidySlides(slides), slides);
  const broken = [slides[1], slide('one', [shape('y'), shape('a', ['card'])])];
  const tidy = tidySlides(broken);
  assert.equal(tidy[0], broken[0]);
  assert.equal(tidy[1].elements[1].groups, undefined);
});

test('wholeGroups completes every group that is touched', () => {
  assert.deepEqual(wholeGroups(deck, ['x', 'e']), ['x', 'd', 'e', 'f']);
  assert.deepEqual(wholeGroups(deck, []), []);
});

test('a group is aligned as one object, and a hidden object in it goes along', () => {
  const card = [shape('a', ['card'], { x: 4 }), shape('b', ['card'], { x: 5, y: 1.2, w: 0.5 }), shape('c', ['card'], { x: 9, hidden: true })];
  const places = arrangeUnits([[shape('x', undefined, { x: 1 })], card], (frames) => {
    assert.deepEqual(frames.map(({ x, y, w, h }) => [x, y, w, h]), [[1, 1, 2, 1], [4, 1, 2, 1.2]]);
    return new Map(frames.map(({ id, ...frame }) => [id, { ...frame, x: 1 }]));
  });
  assert.deepEqual([...places].map(([id, { x, y, w }]) => [id, x, y, w]), [['x', 1, 1, 2], ['a', 1, 1, 2], ['b', 2, 1.2, 0.5], ['c', 6, 1, 2]]);
});
