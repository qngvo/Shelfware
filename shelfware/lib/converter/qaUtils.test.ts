import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyQaPatchesToElements,
  expandSingleLineBounds,
  resolveSingleLineTextBounds,
  validateAndClampQaPatch,
} from './qaUtils.ts';
import type { SlideElement, TextElement } from './types.ts';

function makeText(overrides: Partial<TextElement>): TextElement {
  return {
    id: 'txt-1',
    kind: 'text',
    x: 1,
    y: 0.4,
    w: 1.5,
    h: 0.28,
    zIndex: 1,
    runs: [{ text: 'Summary', fontSizePt: 10 }],
    align: 'left',
    valign: 'top',
    fontFace: 'Calibri',
    fontSizePt: 10,
    color: '0F172A',
    ...overrides,
  };
}

test('expandSingleLineBounds preserves anchor for left, center, and right aligned text', () => {
  const left = expandSingleLineBounds(1.0, 1.0, 0.4, 'left', 13.333);
  assert.equal(left.x, 1.0);
  assert.equal(left.w, 1.4);

  const right = expandSingleLineBounds(11.0, 1.0, 0.4, 'right', 13.333);
  assert.equal(right.x, 10.6);
  assert.equal(right.w, 1.4);

  const center = expandSingleLineBounds(5.0, 1.0, 0.4, 'center', 13.333);
  assert.equal(center.x, 4.8);
  assert.equal(center.w, 1.4);
});

test('resolveSingleLineTextBounds clamps widened footer text before right page number', () => {
  const footer = makeText({
    id: 'footer-left',
    x: 0.5,
    y: 7.0,
    w: 12.2,
    noWrap: true,
    align: 'left',
  });
  const pageNum = makeText({
    id: 'footer-num',
    x: 12.3,
    y: 7.0,
    w: 0.5,
    noWrap: true,
    align: 'right',
    runs: [{ text: '1' }],
  });

  const resolved = resolveSingleLineTextBounds([footer, pageNum], 13.333, 0.06);
  const updatedFooter = resolved.find((e) => e.id === 'footer-left') as TextElement;
  assert.ok(updatedFooter.w <= 12.3 - 0.5 - 0.06 + 0.001);
});

test('validateAndClampQaPatch rejects unknown ids and clamps runaway coordinates', () => {
  const el = makeText({ id: 'nav-1', x: 1.0, y: 0.4, w: 0.8, h: 0.25, fontSizePt: 10 });
  assert.equal(validateAndClampQaPatch({ id: 'other', w: 2 }, el, 13.333, 7.5), null);

  const clamped = validateAndClampQaPatch(
    { id: 'nav-1', x: -5, y: 99, w: 50, fontSizePt: 2, noWrap: true, reason: 'Fix wrap' },
    el,
    13.333,
    7.5
  );
  assert.ok(clamped);
  assert.equal(clamped.noWrap, true);
  assert.ok((clamped.x ?? 0) >= 0);
  assert.ok((clamped.y ?? 0) <= 7.5);
  assert.ok((clamped.fontSizePt ?? 0) >= 8);
});

test('applyQaPatchesToElements updates text runs font size proportionally and skips invalid patches', () => {
  const elements: SlideElement[] = [
    makeText({
      id: 'hdr-1',
      w: 0.6,
      fontSizePt: 10,
      runs: [{ text: 'Summary', fontSizePt: 10 }],
    }),
  ];

  const res = applyQaPatchesToElements(
    elements,
    [
      { id: 'hdr-1', w: 1.05, fontSizePt: 9.5, noWrap: true, reason: 'Prevent last-letter wrap' },
      { id: 'ghost-99', w: 2.0, reason: 'Should be ignored' },
    ],
    13.333,
    7.5
  );

  assert.equal(res.appliedCount, 1);
  const updated = res.elements[0] as TextElement;
  assert.equal(updated.w, 1.05);
  assert.equal(updated.noWrap, true);
  assert.equal(updated.fontSizePt, 9.5);
  assert.equal(updated.runs[0].fontSizePt, 9.5);
});
