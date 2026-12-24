import assert from 'node:assert/strict';
import test from 'node:test';
import { deckColors } from './deckColors.ts';
import type { SlideData } from './types.ts';

test('the colors used most in the deck come first, each one once', () => {
  const box = (fill: string, i: number) => ({ id: `${fill}${i}`, kind: 'shape' as const, x: 0, y: 0, w: 1, h: 1, zIndex: 1, shapeType: 'rect' as const, fill: { hex: fill, alpha: 1 } });
  const slide = (elements: SlideData['elements']): SlideData => ({ id: 's', index: 0, title: '', background: { color: 'FFFFFF' }, elements });
  const colors = deckColors([slide([box('1D4ED8', 1), box('1D4ED8', 2), box('F59E0B', 1)]), slide([box('1d4ed8', 3), box('F59E0B', 2)])]);
  assert.deepEqual(colors.slice(0, 2), ['1D4ED8', 'F59E0B']);
  assert.equal(new Set(colors).size, colors.length);
});

test('the color of a bullet is a color of the deck', () => {
  const list: SlideData['elements'][number] = {
    id: 'list', kind: 'text', x: 1, y: 1, w: 4, h: 1, zIndex: 1, align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 14, color: '111111',
    paragraph: { bullet: { sign: '•', hangPt: 14, color: '0E5A47' }, leftPt: 14 }, runs: [{ text: 'One' }],
  };
  assert.ok(deckColors([{ id: 's', index: 0, title: '', background: { color: 'FFFFFF' }, elements: [list] }]).includes('0E5A47'));
});
