import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRuns, growOneLineBox } from './editText.ts';

const box = { x: 2, w: 3, align: 'left' as const, noWrap: true };

test('a one-line box keeps its size while the text fits', () => {
  assert.deepEqual(growOneLineBox(box, 2.5, 13.333), { x: 2, w: 3, noWrap: true });
});

test('a one-line box grows away from the side its text is aligned to', () => {
  assert.deepEqual(growOneLineBox(box, 5, 13.333), { x: 2, w: 5, noWrap: true });
  assert.deepEqual(growOneLineBox({ ...box, align: 'right' }, 4, 13.333), { x: 1, w: 4, noWrap: true });
  assert.deepEqual(growOneLineBox({ ...box, align: 'center' }, 5, 13.333), { x: 1, w: 5, noWrap: true });
});

test('a one-line box wraps at the edge of the slide instead of running off it', () => {
  assert.deepEqual(growOneLineBox(box, 20, 10), { x: 2, w: 8, noWrap: undefined });
  assert.deepEqual(growOneLineBox({ ...box, align: 'right' }, 20, 10), { x: 0, w: 5, noWrap: undefined });
  assert.deepEqual(growOneLineBox({ ...box, align: 'center' }, 20, 10), { x: 0, w: 7, noWrap: undefined });
});

test('a box that already wraps keeps its width', () => {
  assert.deepEqual(growOneLineBox({ ...box, noWrap: undefined }, 20, 10), { x: 2, w: 3, noWrap: undefined });
});

test('only the chosen words change, and line breaks stay where they are', () => {
  const bold = (run: { text: string }) => ({ ...run, bold: true });
  const runs = [{ text: 'Net debt', breakLine: true }, { text: '(audited)', color: '64748B' }];
  assert.deepEqual(formatRuns(runs, 4, 8, bold), [{ text: 'Net ' }, { text: 'debt', bold: true, breakLine: true }, runs[1]]);
  assert.deepEqual(formatRuns(runs, 4, 12, bold), [
    { text: 'Net ' }, { text: 'debt', bold: true, breakLine: true }, { text: '(au', color: '64748B', bold: true }, { text: 'dited)', color: '64748B' },
  ]);
  assert.deepEqual(formatRuns(runs, 3, 3, bold), runs);
});
