import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignElements,
  autoAlignAndDistribute,
  changeElements,
  clampSidebarWidth,
  computeSelectionBounds,
  computeSnapGuides,
  snapEdge,
  snapInRatio,
  snapResize,
  createHistory,
  createStepNamer,
  distributeElements,
  fitTableToBox,
  placeOfChange,
  pushHistory,
  redoHistory,
  SIDEBAR_WIDTH_BOUNDS,
  undoHistory,
} from './editorUtils.ts';
import type { ShapeElement, SlideData } from './types.ts';

test('history stack handles push, undo, redo, branch reset, and limit', () => {
  let h = createHistory(0, 3);
  h = pushHistory(h, 1);
  h = pushHistory(h, 2);
  h = pushHistory(h, 3);
  h = pushHistory(h, 4);
  assert.equal(h.past.length, 3);
  assert.equal(h.present, 4);

  h = undoHistory(h);
  assert.equal(h.present, 3);
  assert.deepEqual(h.future, [4]);

  h = redoHistory(h);
  assert.equal(h.present, 4);
  assert.deepEqual(h.future, []);

  // Pushing after undo clears redo branch
  h = undoHistory(h);
  h = pushHistory(h, 99);
  assert.equal(h.present, 99);
  assert.deepEqual(h.future, []);
});

test('typing in one text box is one undo step', () => {
  let h = createHistory('Revenue', 50);
  h = pushHistory(h, 'Revenue g', 'title-1');
  h = pushHistory(h, 'Revenue gr', 'title-1');
  h = pushHistory(h, 'Revenue grew', 'title-1');
  assert.equal(undoHistory(h).present, 'Revenue');
  assert.equal(redoHistory(undoHistory(h)).present, 'Revenue grew');

  // Another change ends the step, also when the user comes back to the same box
  h = pushHistory(h, 'moved');
  h = pushHistory(h, 'moved, typed', 'title-1');
  assert.equal(undoHistory(h).present, 'moved');
  assert.equal(undoHistory(undoHistory(h)).present, 'Revenue grew');
});

test('alignElements aligns edges and centers relative to selection or slide', () => {
  const items = [
    { id: 'a', x: 1, y: 1, w: 2, h: 1 },
    { id: 'b', x: 4, y: 3, w: 2, h: 2 },
  ];

  const bounds = computeSelectionBounds(items);
  assert.deepEqual(bounds, { x: 1, y: 1, w: 5, h: 4 });

  const leftSel = alignElements(items, 'left', 13.333, 7.5, 'selection');
  assert.equal(leftSel.get('a')?.x, 1);
  assert.equal(leftSel.get('b')?.x, 1);

  const rightSlide = alignElements(items, 'right', 10, 7.5, 'slide');
  assert.equal(rightSlide.get('a')?.x, 8);
  assert.equal(rightSlide.get('b')?.x, 8);

  const midSel = alignElements(items, 'centerY', 13.333, 7.5, 'selection');
  // Selection vertical bounds: y=1..5 -> center=3
  assert.equal(midSel.get('a')?.y, 2.5);
  assert.equal(midSel.get('b')?.y, 2);

  // Single element always aligns to slide
  const singleCenter = alignElements([items[0]], 'centerX', 10, 7.5, 'selection');
  assert.equal(singleCenter.get('a')?.x, 4);
});

test('distributeElements spaces 3+ elements with equal gaps', () => {
  const row = [
    { id: 'a', x: 1, y: 2, w: 1, h: 1 },
    { id: 'b', x: 2.2, y: 2, w: 1, h: 1 },
    { id: 'c', x: 7, y: 2, w: 1, h: 1 },
  ];
  // Span 1..8 (width 7), total element width 3 -> remaining 4 / 2 gaps = 2.0 each
  const distH = distributeElements(row, 'horizontal', 13.333, 7.5);
  assert.equal(distH.get('a')?.x, 1);
  assert.equal(distH.get('b')?.x, 4);
  assert.equal(distH.get('c')?.x, 7);

  const col = [
    { id: 'a', x: 1, y: 0.5, w: 2, h: 1 },
    { id: 'b', x: 1, y: 1.8, w: 2, h: 1 },
    { id: 'c', x: 1, y: 5.5, w: 2, h: 1 },
  ];
  // Span 0.5..6.5 (height 6), total height 3 -> gap = 1.5 each
  const distV = distributeElements(col, 'vertical', 13.333, 7.5);
  assert.equal(distV.get('a')?.y, 0.5);
  assert.equal(distV.get('b')?.y, 3);
  assert.equal(distV.get('c')?.y, 5.5);
});

test('autoAlignAndDistribute aligns cross-axis and distributes primary axis', () => {
  const messyRow = [
    { id: 'a', x: 1, y: 1.0, w: 2, h: 1 },
    { id: 'b', x: 3.5, y: 2.0, w: 2, h: 1 },
    { id: 'c', x: 9, y: 1.4, w: 2, h: 1 },
  ];
  const resRow = autoAlignAndDistribute(messyRow, 13.333, 7.5);
  assert.equal(resRow.orientation, 'row');
  // Cross-axis (y) centers unified
  assert.equal(resRow.updates.get('a')?.y, resRow.updates.get('b')?.y);
  assert.equal(resRow.updates.get('b')?.y, resRow.updates.get('c')?.y);
  // Primary axis (x) evenly spaced: span 1..11 (10), totalW=6, gap=2 -> 1, 5, 9
  assert.equal(resRow.updates.get('a')?.x, 1);
  assert.equal(resRow.updates.get('b')?.x, 5);
  assert.equal(resRow.updates.get('c')?.x, 9);

  const messyCol = [
    { id: 'a', x: 2.0, y: 0.5, w: 2, h: 1 },
    { id: 'b', x: 2.8, y: 1.8, w: 2, h: 1 },
    { id: 'c', x: 2.2, y: 5.5, w: 2, h: 1 },
  ];
  const resCol = autoAlignAndDistribute(messyCol, 13.333, 7.5);
  assert.equal(resCol.orientation, 'column');
  assert.equal(resCol.updates.get('a')?.x, resCol.updates.get('b')?.x);
  assert.equal(resCol.updates.get('b')?.x, resCol.updates.get('c')?.x);
  assert.equal(resCol.updates.get('b')?.y, 3);
});

test('computeSnapGuides snaps to slide center with full-span guide lines', () => {
  const slideW = 10;
  const slideH = 6;
  // Center of element: x = 4.05 + 1 = 5.05 (within 0.12 of 5.0), y = 2.04 + 1 = 3.04 (within 0.12 of 3.0)
  const proposed = { x: 4.05, y: 2.04, w: 2, h: 2 };
  const result = computeSnapGuides(proposed, [], slideW, slideH, 0.12);

  assert.equal(result.bounds.x, 4);
  assert.equal(result.bounds.y, 2);
  assert.equal(result.guides.length, 2);

  const vx = result.guides.find((g) => g.axis === 'x');
  const hy = result.guides.find((g) => g.axis === 'y');
  assert.deepEqual(vx, { axis: 'x', position: 5, from: 0, to: 6, kind: 'slide' });
  assert.deepEqual(hy, { axis: 'y', position: 3, from: 0, to: 10, kind: 'slide' });
});

test('computeSnapGuides snaps to neighboring element edges and spans both elements', () => {
  const candidates = [{ id: 'ref', x: 1.5, y: 1, w: 3, h: 1.5 }];
  // Proposed left edge 1.56 is within 0.12 of ref left edge 1.5
  const proposed = { x: 1.56, y: 4, w: 2, h: 1 };
  const result = computeSnapGuides(proposed, candidates, 13.333, 7.5, 0.12);

  assert.equal(result.bounds.x, 1.5);
  assert.equal(result.bounds.y, 4);
  const vx = result.guides.find((g) => g.axis === 'x' && g.position === 1.5);
  assert.ok(vx);
  assert.equal(vx.kind, 'element');
  assert.equal(vx.from, 1);
  assert.equal(vx.to, 5);
});

test('computeSnapGuides returns unchanged bounds and no guides outside threshold', () => {
  const candidates = [{ id: 'ref', x: 1.5, y: 1, w: 2, h: 1 }];
  const proposed = { x: 4.5, y: 3.1, w: 1.2, h: 0.8 };
  const result = computeSnapGuides(proposed, candidates, 13.333, 7.5, 0.12);

  assert.deepEqual(result.bounds, proposed);
  assert.equal(result.guides.length, 0);
});

test('computeSnapGuides picks the closest candidate when multiple are within threshold', () => {
  const candidates = [
    { id: 'far', x: 2.1, y: 0.5, w: 1, h: 1 },
    { id: 'near', x: 2.02, y: 0.5, w: 1, h: 1 },
  ];
  const proposed = { x: 2.0, y: 3, w: 1, h: 1 };
  const result = computeSnapGuides(proposed, candidates, 13.333, 7.5, 0.12);

  assert.equal(result.bounds.x, 2.02);
  assert.ok(result.guides.some((g) => g.axis === 'x' && g.position === 2.02));
});

test('computeSnapGuides can snap in one direction only, for a move in a straight line', () => {
  const candidates = [{ id: 'other', x: 5, y: 1, w: 2, h: 1 }];
  const { bounds, guides } = computeSnapGuides({ x: 5.05, y: 1.05, w: 1, h: 1 }, candidates, 13.333, 7.5, 0.12, 'x');
  assert.deepEqual([bounds.x, bounds.y], [5, 1.05]);
  assert.deepEqual([...new Set(guides.map((g) => g.axis))], ['x']);
});

test('computeSnapGuides leaves an object that hangs over the edge of the slide where it is', () => {
  const over = { x: -0.6, y: 6.7, w: 2, h: 1.2 };
  assert.deepEqual(computeSnapGuides(over, [], 13.333, 7.5, 0.12), { bounds: over, guides: [] });
});

test('snapInRatio snaps the nearest edge and keeps the proportions', () => {
  // The right edge is 0.05 away from the box at 6, the bottom edge is 0.1 away from its bottom at 3.6
  const box = { id: 'box', x: 6, y: 1, w: 3, h: 2.6 };
  const { bounds, guides } = snapInRatio({ x: 1.95, y: 1.5, w: 4, h: 2 }, 'se', [box], 13.333, 7.5);
  assert.deepEqual(bounds, { x: 1.95, y: 1.5, w: 4.05, h: 2.025 });
  assert.deepEqual(guides.map((g) => [g.axis, g.position]), [['x', 6]]);
});

test('snapInRatio on a top left corner keeps the bottom right corner where it is', () => {
  const { bounds } = snapInRatio({ x: 1.05, y: 2, w: 4, h: 2 }, 'nw', [{ id: 'title', x: 1, y: 0.5, w: 3, h: 0.5 }], 13.333, 7.5);
  assert.deepEqual(bounds, { x: 1, y: 1.975, w: 4.05, h: 2.025 });
  const far = { x: 2, y: 2.4, w: 4, h: 2 };
  assert.deepEqual(snapInRatio(far, 'nw', [], 13.333, 7.5), { bounds: far, guides: [] });
});

test('clampSidebarWidth bounds drag-resized column widths to safe ranges', () => {
  const { min, max } = SIDEBAR_WIDTH_BOUNDS.left;
  assert.equal(clampSidebarWidth(50, min, max), min);
  assert.equal(clampSidebarWidth(900, min, max), max);
  assert.equal(clampSidebarWidth(280.6, min, max), 281);
  assert.equal(clampSidebarWidth(NaN, min, max), min);
});

test('fitTableToBox shares a new size over the columns and rows, in proportion', () => {
  const table = { w: 6, h: 1, colWidthsIn: [8, 2, 2], rowHeightsIn: [0.5, 1.5] };
  assert.deepEqual(fitTableToBox(table), { colWidthsIn: [4, 1, 1], rowHeightsIn: [0.25, 0.75] });
  assert.deepEqual(fitTableToBox({ ...table, w: 12, h: 2 }), { colWidthsIn: [8, 2, 2], rowHeightsIn: [0.5, 1.5] }, 'not resized');
  assert.deepEqual(fitTableToBox({ w: 6, h: 1, colWidthsIn: [], rowHeightsIn: [0] }), { colWidthsIn: [], rowHeightsIn: [0] });
});

test('snapResize moves only the edge that is dragged, and draws the guide over both objects', () => {
  const label = { id: 'label', x: 10, y: 6, w: 2.6, h: 0.3 };
  const result = snapResize({ x: 1, y: 2, w: 11.55, h: 3 }, 'e', [label], 13.333, 7.5);
  assert.deepEqual(result.bounds, { x: 1, y: 2, w: 11.6, h: 3 });
  assert.deepEqual(result.guides, [{ axis: 'x', position: 12.6, from: 2, to: 6.3, kind: 'element' }]);
});

test('snapResize on a left edge keeps the right edge where it is', () => {
  const { bounds } = snapResize({ x: 1.06, y: 2, w: 5, h: 3 }, 'w', [{ id: 'title', x: 1, y: 1, w: 4, h: 0.5 }], 13.333, 7.5);
  assert.deepEqual(bounds, { x: 1, y: 2, w: 5.06, h: 3 });
});

test('snapResize on a corner snaps both edges', () => {
  const { bounds, guides } = snapResize({ x: 1, y: 2, w: 4.95, h: 3.06 }, 'se', [{ id: 'box', x: 6, y: 3, w: 3, h: 2 }], 13.333, 7.5);
  assert.deepEqual(bounds, { x: 1, y: 2, w: 5, h: 3 });
  assert.deepEqual(guides.map((g) => [g.axis, g.position]), [['x', 6], ['y', 5]]);
});

test('snapResize finds the width that leaves the same margin left and right', () => {
  const { bounds } = snapResize({ x: 0.8, y: 2, w: 11.68, h: 3 }, 'e', [], 13.333, 7.5);
  assert.ok(Math.abs(bounds.x + bounds.w - (13.333 - 0.8)) < 0.002, `${bounds.w}`);
});

test('snapResize leaves the size alone when nothing is near, or when it would become too small', () => {
  const far = { x: 1, y: 2, w: 5, h: 3 };
  assert.deepEqual(snapResize(far, 'e', [{ id: 'box', x: 8, y: 3, w: 3, h: 2 }], 13.333, 7.5), { bounds: far, guides: [] });
  const thin = { x: 1, y: 2, w: 0.1, h: 3 };
  assert.deepEqual(snapResize(thin, 'e', [{ id: 'line', x: 1, y: 0, w: 0, h: 1 }], 13.333, 7.5).bounds, thin);
});

test('the snap distance is given by who asks: when zoomed in, a short way on the screen is even shorter on the slide', () => {
  const box = { id: 'box', x: 4, y: 3, w: 2, h: 2 };
  const near = { x: 1, y: 2, w: 4.95, h: 2.5 };
  assert.equal(snapEdge('x', 5.95, { from: 2, to: 4 }, [box], 13.333, 7.5, { thresholdIn: 0.02 }).position, 5.95);
  assert.deepEqual(snapResize(near, 'e', [box], 13.333, 7.5, 0.02), { bounds: near, guides: [] });
  assert.equal(snapResize(near, 'e', [box], 13.333, 7.5, 0.06).bounds.w, 5);
  assert.deepEqual(snapInRatio(near, 'se', [box], 13.333, 7.5, 0.02), { bounds: near, guides: [] });
});

test('snapEdge snaps to edges and not to the middle of an object', () => {
  const box = { id: 'box', x: 4, y: 0, w: 2, h: 1 };
  assert.equal(snapEdge('x', 5.95, { from: 2, to: 4 }, [box], 13.333, 7.5).position, 6);
  assert.deepEqual(snapEdge('x', 5.05, { from: 2, to: 4 }, [box], 13.333, 7.5), { position: 5.05, guides: [] });
});

const box = (id: string): ShapeElement => ({ id, kind: 'shape', shapeType: 'rect', x: 1, y: 1, w: 1, h: 1, zIndex: 1 });
const deckOf = (...slides: string[][]): SlideData[] =>
  slides.map((ids, index) => ({ id: `s${index + 1}`, index, title: `Slide ${index + 1}`, background: { color: 'FFFFFF' }, elements: ids.map(box) }));

test('a change that changes nothing is not a step', () => {
  const h = pushHistory(createHistory('a'), 'b');
  assert.equal(pushHistory(h, 'b'), h);
  const undone = undoHistory(h);
  assert.equal(redoHistory(pushHistory(undone, 'a')).present, 'b');
});

test('changeElements changes objects of one slide, and gives the same deck back when nothing changed', () => {
  const deck = deckOf(['a', 'b'], ['c']);
  const moved = changeElements(deck, 0, (el) => (el.id === 'b' ? { ...el, x: 2 } : el));
  assert.equal(moved[0].elements[1].x, 2);
  assert.equal(moved[0].elements[0], deck[0].elements[0]);
  assert.equal(moved[1], deck[1]);
  assert.equal(changeElements(deck, 0, (el) => el), deck);
});

test('quick changes of the same kind are one step, a pause or another kind starts a new one', () => {
  const stepFor = createStepNamer(1000);
  const first = stepFor('move a', 0);
  assert.equal(stepFor('move a', 900), first);
  assert.equal(stepFor('move a', 1800), first);
  const later = stepFor('move a', 3000);
  assert.notEqual(later, first);
  const other = stepFor('move b', 3100);
  assert.notEqual(other, later);
  assert.notEqual(stepFor('move a', 3200), later);
});

test('placeOfChange finds the slide and the objects that changed', () => {
  const before = deckOf(['a', 'b'], ['c'], ['d', 'e']);
  const after = changeElements(before, 2, (el) => ({ ...el, x: 5 }));
  assert.deepEqual(placeOfChange(before, after, 0), { slideIndex: 2, elementIds: ['d', 'e'] });
});

test('placeOfChange selects an object that came back, and nothing when one went away', () => {
  const full = deckOf(['a'], ['b', 'c']);
  const less = full.map((s, i) => (i === 1 ? { ...s, elements: s.elements.slice(0, 1) } : s));
  assert.deepEqual(placeOfChange(less, full, 0), { slideIndex: 1, elementIds: ['c'] });
  assert.deepEqual(placeOfChange(full, less, 0), { slideIndex: 1, elementIds: [] });
});

test('placeOfChange stays on the shown slide when many slides changed', () => {
  const before = deckOf(['a'], ['b'], ['c']);
  const after = before.map((s) => ({ ...s, elements: s.elements.map((el) => ({ ...el, x: 3 })) }));
  assert.deepEqual(placeOfChange(before, after, 1), { slideIndex: 1, elementIds: [] });
});

test('placeOfChange follows slides that were moved, added or removed', () => {
  const [s1, s2, s3] = deckOf(['a'], ['b'], ['c']);
  const renumber = (slides: SlideData[]) => slides.map((s, index) => ({ ...s, index }));
  // Slide 2 went back down; it was shown at the top
  assert.deepEqual(placeOfChange(renumber([s2, s1, s3]), renumber([s1, s2, s3]), 0), { slideIndex: 1, elementIds: [] });
  // The copy that was shown is gone: show the slide before it
  assert.deepEqual(placeOfChange(renumber([s1, s2, s3]), renumber([s1, s2]), 2), { slideIndex: 1, elementIds: [] });
  assert.deepEqual(placeOfChange(renumber([s1, s2, s3]), renumber([s2, s3]), 0), { slideIndex: 0, elementIds: [] });
  // A slide came back
  assert.deepEqual(placeOfChange(renumber([s1, s3]), renumber([s1, s2, s3]), 1), { slideIndex: 1, elementIds: [] });
  assert.deepEqual(placeOfChange(renumber([s1]), [], 0), { slideIndex: 0, elementIds: [] });
});
