import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsTouched, minScaleOf, moveTogether, nudgeBy, resizeBox, resizeByKey, scaleTogether, staysOnSlide } from './transform.ts';

const slide = { w: 13.333, h: 7.5 };
const at = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
const place = (moved: Map<string, { x: number; y: number }>, id: string) => [moved.get(id)?.x, moved.get(id)?.y];

test('all objects make the same move', () => {
  const moved = moveTogether([at('box', 1, 1, 2, 1), at('text', 1.5, 1.2, 1, 0.3)], 0.5, -0.25, slide);
  assert.deepEqual([place(moved, 'box'), place(moved, 'text')], [[1.5, 0.75], [2, 0.95]]);
  assert.deepEqual(moved.get('box'), { x: 1.5, y: 0.75, w: 2, h: 1 });
});

test('the first object at its limit stops all, so the space between them stays', () => {
  const moved = moveTogether([at('left', 9, 1, 2, 1), at('right', 11, 1, 2, 1)], 5, 0, slide);
  // A strip of 0.25 of the right one stays on the slide
  assert.deepEqual([place(moved, 'left'), place(moved, 'right')], [[11.083, 1], [13.083, 1]]);
});

test('a hidden object goes along, but never stops the others: nobody can see why', () => {
  const moved = moveTogether([at('box', 5, 1, 2, 1), { ...at('hidden', 12.9, 1, 2, 1), hidden: true }], 3, 0, slide);
  assert.deepEqual([place(moved, 'box'), place(moved, 'hidden')], [[8, 1], [15.9, 1]]);
  // Alone, it has the same limit as every object
  assert.deepEqual(place(moveTogether([{ ...at('hidden', 12, 1, 2, 1), hidden: true }], 3, 0, slide), 'hidden'), [13.083, 1]);
});

test('an object can hang over every edge, but a strip stays on the slide', () => {
  const box = [at('box', 5, 3, 2, 1)];
  assert.deepEqual(place(moveTogether(box, -50, -50, slide), 'box'), [-1.75, -0.75]);
  assert.deepEqual(place(moveTogether(box, 50, 50, slide), 'box'), [13.083, 7.25]);
  // A small object stays on the slide with all of it, and a line stays on the edge
  assert.deepEqual(place(moveTogether([at('dot', 5, 3, 0.1, 0.1)], -50, 0, slide), 'dot'), [0, 3]);
  assert.deepEqual(place(moveTogether([at('line', 5, 3, 2, 0)], 0, 50, slide), 'line'), [5, 7.5]);
});

test('an object that is off the slide already can come back, and does not jump', () => {
  const gone = [at('gone', -5, 1, 2, 1)];
  assert.deepEqual(place(moveTogether(gone, 0, 0, slide), 'gone'), [-5, 1]);
  assert.deepEqual(place(moveTogether(gone, -1, 0, slide), 'gone'), [-5, 1]);
  assert.deepEqual(place(moveTogether(gone, 4, 0, slide), 'gone'), [-1, 1]);
});

test('an arrow key moves a small step, or a fine one', () => {
  assert.deepEqual(nudgeBy('ArrowRight', false), { dx: 0.05, dy: 0 });
  assert.deepEqual(nudgeBy('ArrowUp', true), { dx: 0, dy: -0.01 });
});

test('zoomed in, an arrow key moves less of the slide, so it looks the same on the screen', () => {
  assert.equal(nudgeBy('ArrowRight', false, 2).dx, 0.025);
  assert.equal(nudgeBy('ArrowRight', false, 4).dx, 0.013);
  assert.equal(nudgeBy('ArrowRight', true, 4).dx, 0.003);
  for (const zoom of [0.25, 0.7, 1]) assert.equal(nudgeBy('ArrowRight', false, zoom).dx, 0.05, `never more than before, at ${zoom}`);
});

const start = { x: 2, y: 2, w: 4, h: 2 };
const free = { minScale: { x: 0.02, y: 0.04 } };

test('a resize square moves its own edges only', () => {
  assert.deepEqual(resizeBox(start, 'se', 1, 0.5, free), { x: 2, y: 2, w: 5, h: 2.5 });
  assert.deepEqual(resizeBox(start, 'nw', -0.5, -0.5, free), { x: 1.5, y: 1.5, w: 4.5, h: 2.5 });
  assert.deepEqual(resizeBox(start, 'e', 1, 9, free), { x: 2, y: 2, w: 5, h: 2 });
  assert.deepEqual(resizeBox(start, 'n', 9, 1, free), { x: 2, y: 3, w: 4, h: 1 });
});

test('an edge stops before the opposite edge', () => {
  assert.deepEqual(resizeBox(start, 'e', -10, 0, free), { x: 2, y: 2, w: 0.08, h: 2 });
  assert.deepEqual(resizeBox(start, 'w', 10, 0, free), { x: 5.92, y: 2, w: 0.08, h: 2 });
});

test('a corner can keep the proportions, and the opposite corner stays', () => {
  const rules = { ...free, keepRatio: true };
  assert.deepEqual(resizeBox(start, 'se', 2, 0.1, rules), { x: 2, y: 2, w: 6, h: 3 });
  assert.deepEqual(resizeBox(start, 'nw', -2, 0, rules), { x: 0, y: 1, w: 6, h: 3 });
  assert.deepEqual(resizeBox(start, 'se', -2, -1, rules), { x: 2, y: 2, w: 2, h: 1 });
  // A side square has no proportions to keep
  assert.deepEqual(resizeBox(start, 'e', 2, 0, rules), { x: 2, y: 2, w: 6, h: 2 });
});

test('the middle can stay where it is', () => {
  assert.deepEqual(resizeBox(start, 'e', 1, 0, { ...free, fromCenter: true }), { x: 1, y: 2, w: 6, h: 2 });
  assert.deepEqual(resizeBox(start, 'nw', 1, 0.5, { ...free, fromCenter: true }), { x: 3, y: 2.5, w: 2, h: 1 });
});

test('an arrow key resizes from the middle: right is wider, up is taller', () => {
  assert.deepEqual(resizeByKey(start, 'ArrowRight', false, free), { x: 1.95, y: 2, w: 4.1, h: 2 });
  assert.deepEqual(resizeByKey(start, 'ArrowLeft', false, free), { x: 2.05, y: 2, w: 3.9, h: 2 });
  assert.deepEqual(resizeByKey(start, 'ArrowUp', false, free), { x: 2, y: 1.95, w: 4, h: 2.1 });
  assert.deepEqual(resizeByKey(start, 'ArrowDown', true, free), { x: 2, y: 2.01, w: 4, h: 1.98 });
});

test('zoomed in, an arrow key resizes less, and there and back is the same place again', () => {
  assert.deepEqual(resizeByKey(start, 'ArrowRight', false, { ...free, zoom: 2 }), { x: 1.975, y: 2, w: 4.05, h: 2 });
  assert.deepEqual(resizeByKey(start, 'ArrowRight', false, { ...free, zoom: 0.5 }), { x: 1.95, y: 2, w: 4.1, h: 2 });
  for (const zoom of [1.1, 1.5, 3, 4]) {
    for (const isFine of [false, true]) {
      let box = start;
      for (let i = 0; i < 20; i++) box = resizeByKey(box, 'ArrowRight', isFine, { ...free, zoom });
      assert.ok(Math.abs(box.x + box.w / 2 - 4) < 0.0001, `the middle stays, at ${zoom}`);
      for (let i = 0; i < 20; i++) box = resizeByKey(box, 'ArrowLeft', isFine, { ...free, zoom });
      assert.deepEqual(box, start, `at ${zoom}`);
    }
  }
});

test('an arrow key keeps the proportions of a picture, larger and smaller', () => {
  const rules = { ...free, keepRatio: true };
  assert.deepEqual(resizeByKey(start, 'ArrowRight', false, rules), { x: 1.95, y: 1.975, w: 4.1, h: 2.05 });
  assert.deepEqual(resizeByKey(start, 'ArrowDown', false, rules), { x: 2.1, y: 2.05, w: 3.8, h: 1.9 });
});

test('an arrow key gives a flat line no height, and stops at the smallest size', () => {
  assert.deepEqual(resizeByKey({ x: 2, y: 2, w: 4, h: 0 }, 'ArrowUp', false, free), { x: 2, y: 2, w: 4, h: 0 });
  assert.equal(resizeByKey({ x: 2, y: 2, w: 0.1, h: 1 }, 'ArrowLeft', false, { minScale: { x: 0.8, y: 0.08 } }).w, 0.08);
});

test('several objects scale as one, places and sizes', () => {
  const items = [at('box', 2, 2, 4, 2), at('text', 3, 2.5, 2, 0.5), at('line', 2, 4, 4, 0)];
  const scaled = scaleTogether(items, start, { x: 2, y: 2, w: 8, h: 1 });
  assert.deepEqual([...scaled.values()], [
    { x: 2, y: 2, w: 8, h: 1 },
    { x: 4, y: 2.25, w: 4, h: 0.25 },
    { x: 2, y: 3, w: 8, h: 0 },
  ]);
});

test('no object in a selection gets smaller than the smallest size', () => {
  const items = [at('big', 0, 0, 4, 4), at('small', 0, 0, 0.16, 0.32), at('line', 0, 0, 4, 0)];
  assert.deepEqual(minScaleOf(items), { x: 0.5, y: 0.25 });
  assert.deepEqual(minScaleOf([at('tiny', 0, 0, 0.05, 1)]), { x: 1, y: 0.08 });
  assert.deepEqual(minScaleOf([at('line', 0, 0, 4, 0)]), { x: 0.02, y: 0 });
});

test('staysOnSlide wants a strip on the slide in both directions', () => {
  assert.equal(staysOnSlide({ x: -1.75, y: 0, w: 2, h: 1 }, slide), true);
  assert.equal(staysOnSlide({ x: -1.9, y: 0, w: 2, h: 1 }, slide), false);
  assert.equal(staysOnSlide({ x: 1, y: 7.4, w: 2, h: 1 }, slide), false);
  assert.equal(staysOnSlide({ x: 1, y: 7.4, w: 2, h: 0.1 }, slide), true);
});

test('a selection box takes everything it touches', () => {
  const items = [at('in', 1, 1, 1, 1), at('half', 2.5, 1, 1, 1), at('around', 0, 0, 8, 5), at('line', 1, 2.5, 2, 0), at('out', 6, 6, 1, 1)];
  assert.deepEqual(itemsTouched({ x: 0.9, y: 0.9, w: 2.2, h: 2 }, items), ['in', 'half', 'around', 'line']);
  // Side by side is not touched
  assert.deepEqual(itemsTouched({ x: 7, y: 6, w: 1, h: 1 }, items), []);
});

test('a slanted line is touched where it is drawn, not in the empty corners of its box', () => {
  const down = { ...at('down', 1, 1, 4, 2), slant: 'down' as const };
  const up = { ...at('up', 1, 1, 4, 2), slant: 'up' as const };
  const bottomLeft = { x: 1, y: 2.5, w: 1, h: 0.6 };
  const middle = { x: 2.8, y: 1.8, w: 0.4, h: 0.4 };
  assert.deepEqual(itemsTouched(bottomLeft, [down, up]), ['up']);
  assert.deepEqual(itemsTouched(middle, [down, up]), ['down', 'up']);
});
