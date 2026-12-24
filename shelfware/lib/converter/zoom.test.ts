import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTROL_ROOM_PX, edgeSpeed, keepPoint, layoutStage, nextZoom, scrollToShow, zoomByWheel, type Room } from './zoom.ts';

const WIDE = { w: 1280, h: 720 };
const room = (w: number, h: number, change: Partial<Room> = {}): Room => ({ w, h, pad: 24, head: 36, ...change });

/** How far the user can scroll, down and to the right. */
const scrollRange = (r: Room, zoom: number | null) => {
  const { sheet, margin } = layoutStage(r, WIDE, zoom);
  const [x, y] = [margin.left * 2 + sheet.w - r.w, margin.top + r.head + sheet.h + margin.bottom - r.h];
  return { x: Math.round(x) + 0, y: Math.round(y) + 0 };
};

test('Fit shows the full slide, in the width and in the height', () => {
  const tall = layoutStage(room(900, 1200), WIDE, null);
  assert.equal(tall.slide.w, 900 - 48);
  const low = layoutStage(room(2000, 600), WIDE, null);
  assert.ok(24 + 36 + low.slide.h + CONTROL_ROOM_PX <= 600, 'the slide ends above the zoom control');
  assert.ok(low.slide.h > 490, `uses the height that is there: ${low.slide.h}`);
  for (const r of [room(900, 1200), room(2000, 600)]) assert.deepEqual(scrollRange(r, null), { x: 0, y: 0 });
});

test('Fit is not limited to 920 pixels, but never larger than the largest zoom', () => {
  assert.equal(layoutStage(room(1700, 1400), WIDE, null).slide.w, 1652);
  assert.equal(layoutStage(room(20000, 20000), WIDE, null).scale, 4);
});

test('with enough height the slide is in the middle, as before there was a zoom', () => {
  const { margin, slide } = layoutStage(room(900, 1200), WIDE, null);
  assert.ok(Math.abs(margin.top - (1200 - 36 - slide.h) / 2) <= 1);
});

test('a window without any room gives no broken numbers', () => {
  const { slide, margin } = layoutStage(room(0, 0), WIDE, null);
  assert.ok(slide.w > 0 && slide.h > 0 && margin.top >= 0 && margin.left >= 0);
});

test('100% is the real size, and a smaller slide stays in the middle of the place it has at Fit', () => {
  assert.equal(layoutStage(room(900, 700), WIDE, 1).slide.w, 1280);
  const small = layoutStage(room(900, 700), WIDE, 0.25);
  const fit = layoutStage(room(900, 700), WIDE, null);
  const middle = (l: typeof fit) => [l.at.x + l.slide.w / 2, l.at.y + l.slide.h / 2].map(Math.round);
  assert.deepEqual(middle(small), middle(fit));
  assert.deepEqual(scrollRange(room(900, 700), 0.25), { x: 0, y: 0 });
});

test('zoom keeps the point under the mouse, also at a corner of the slide', () => {
  const r = room(900, 700);
  const fit = layoutStage(r, WIDE, null);
  const zoomed = layoutStage(r, WIDE, 3);
  const factor = zoomed.scale / fit.scale;
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1], [0.3, 0.9]];
  for (const [partX, partY] of corners) {
    const mouse = { x: fit.at.x + partX * fit.slide.w, y: fit.at.y + partY * fit.slide.h };
    const place = keepPoint({ x: -fit.at.x, y: -fit.at.y }, mouse, factor);
    const scroll = { x: zoomed.at.x + place.x, y: zoomed.at.y + place.y };
    const range = scrollRange(r, 3);
    assert.ok(scroll.x >= -1 && scroll.y >= -1 && scroll.x <= range.x + 1 && scroll.y <= range.y + 1, `can be scrolled there: ${partX}, ${partY}`);
    assert.ok(Math.abs(place.x + mouse.x - partX * zoomed.slide.w) < 0.01);
    assert.ok(Math.abs(place.y + mouse.y - partY * zoomed.slide.h) < 0.01);
  }
});

test('Ctrl + and − go through fixed steps, and stop at 25% and 400%', () => {
  assert.equal(nextZoom(0.72, 1), 0.75);
  assert.equal(nextZoom(0.72, -1), 0.67);
  assert.equal(nextZoom(1, 1), 1.1);
  assert.equal(nextZoom(0.9999, 1), 1.1, 'almost 100% shows as 100%, so the next step is a real one');
  assert.equal(nextZoom(4, 1), 4);
  assert.equal(nextZoom(0.25, -1), 0.25);
  assert.equal(nextZoom(0.2, -1), 0.2, 'a very small window: Fit can be under 25%, and minus must not make it bigger');
});

test('the wheel: one notch is the same in one large turn or many small ones, and back is back', () => {
  const once = zoomByWheel(1, -100, false);
  assert.ok(once > 1.1 && once < 1.25, String(once));
  let many = 1;
  for (let i = 0; i < 8; i++) many = zoomByWheel(many, -12.5, false);
  assert.ok(Math.abs(many - once) < 0.001);
  assert.ok(Math.abs(zoomByWheel(once, 100, false) - 1) < 0.001);
  assert.equal(zoomByWheel(3.9, -1000, false), 4);
  assert.equal(zoomByWheel(0.26, 1000, false), 0.25);
  assert.equal(zoomByWheel(0.2, 100, false), 0.2);
});

test('a pinch follows the fingers, but one odd jump changes little', () => {
  assert.ok(Math.abs(zoomByWheel(1, -100 * Math.log(1.05), true) - 1.05) < 0.001);
  assert.ok(zoomByWheel(1, -500, true) < 1.25);
});

const view = { left: 0, top: 0, right: 800, bottom: 600 };
test('scrolls only as far as needed to show an object', () => {
  assert.deepEqual(scrollToShow({ left: 300, top: 300, right: 400, bottom: 400 }, view), { x: 0, y: 0 });
  assert.deepEqual(scrollToShow({ left: 900, top: 300, right: 1000, bottom: 400 }, view), { x: 1000 - 800 + CONTROL_ROOM_PX, y: 0 });
  assert.deepEqual(scrollToShow({ left: 300, top: -50, right: 400, bottom: 20 }, view), { x: 0, y: -50 - CONTROL_ROOM_PX });
});

test('an object larger than the view: nothing moves while it fills the view, else its near edge comes in', () => {
  assert.deepEqual(scrollToShow({ left: -500, top: 100, right: 900, bottom: 200 }, view), { x: 0, y: 0 });
  assert.deepEqual(scrollToShow({ left: 700, top: 100, right: 2000, bottom: 200 }, view), { x: 700 - CONTROL_ROOM_PX, y: 0 });
  assert.deepEqual(scrollToShow({ left: -2000, top: 100, right: -100, bottom: 200 }, view), { x: -100 - 800 + CONTROL_ROOM_PX, y: 0 });
});

test('a drag scrolls only near the edge it goes to, faster further out', () => {
  assert.equal(edgeSpeed(400, 0, 800, 100), 0);
  assert.equal(edgeSpeed(790, 0, 800, -100), 0, 'it started at the right edge and goes to the left');
  const [near, at, out] = [780, 800, 900].map((x) => edgeSpeed(x, 0, 800, 100));
  assert.ok(near > 0 && at > near && out > at);
  assert.ok(edgeSpeed(5, 0, 800, -100) < 0);
  assert.equal(edgeSpeed(5000, 0, 800, 100), edgeSpeed(9000, 0, 800, 100), 'there is a largest speed');
});
