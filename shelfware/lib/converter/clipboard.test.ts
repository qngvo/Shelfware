import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { TICKET_TYPE, readClipboard, wordsOf } from './clipboard.ts';
import type { SlideElement, TextElement } from './types.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;

const clipboard = (content: Record<string, string>, files: Array<{ name: string; type: string }> = []) =>
  ({ getData: (type: string) => content[type] ?? '', files: files as unknown as FileList });

test('our own objects win, then text, then pictures', () => {
  const png = { name: 'image.png', type: 'image/png' };
  assert.deepEqual(readClipboard(clipboard({ [TICKET_TYPE]: 'abc', 'text/plain': 'Title' })), { kind: 'objects', ticket: 'abc' });
  // PowerPoint gives a text box as text and as a picture
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': 'Title' }, [png])), { kind: 'text', text: 'Title' });
  const picture = readClipboard(clipboard({ 'text/html': '<img src="x">' }, [png, { name: 'a.pdf', type: 'application/pdf' }]));
  assert.deepEqual(picture, { kind: 'pictures', files: [png] });
  assert.equal(readClipboard(clipboard({ 'text/plain': ' \n ' })), null);
  assert.equal(readClipboard(clipboard({ 'text/html': '<b>x</b>' })), null, 'foreign HTML alone is nothing');
});

test('only signs that a file can hold come in', () => {
  // PowerPoint writes a line break inside a paragraph as the old sign for a vertical tab
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': '\u0000Net\u000bdebt\r\n2.4x\u0007\r\n\r\n' })), { kind: 'text', text: 'Net\ndebt\n2.4x' });
});

test('cells from Excel are read, and nothing comes in when they cannot be trusted', () => {
  const html = '<table><tr><td>Revenue</td><td>57.9</td></tr></table>';
  const png = { name: 'image.png', type: 'image/png' };
  const cells = readClipboard(clipboard({ 'text/plain': 'Revenue\t57.9\r\n', 'text/html': html }, [png]));
  assert.ok(cells?.kind === 'cells');
  assert.deepEqual([cells.block.rows, cells.block.cols], [1, 2]);
  const one = readClipboard(clipboard({ 'text/plain': '57.9\r\n', 'text/html': '<table><td>57.9</td></table>' }));
  assert.ok(one?.kind === 'cells' && one.block.cells.length === 1);
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': 'Revenue\t61.1\r\n', 'text/html': html }, [png])), { kind: 'refused', why: 'mismatch' });
  assert.deepEqual(readClipboard(clipboard({ 'text/plain': '1.\tBackground' })), { kind: 'text', text: '1.\tBackground' });
});

test('empty cells do not come in as the white picture that Excel sends with them', () => {
  const png = { name: 'image.png', type: 'image/png' };
  const empty = clipboard({ 'text/plain': '\r\n\r\n', 'text/html': '<table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>' }, [png]);
  assert.deepEqual(readClipboard(empty), { kind: 'refused', why: 'empty' });
});

test('other programs get the words of the text boxes, from back to front', () => {
  const text = (words: string, zIndex: number): TextElement => ({
    id: words, kind: 'text', x: 0, y: 0, w: 1, h: 1, zIndex, runs: [{ text: words }], align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '000000',
  });
  const line: SlideElement = { id: 'l', kind: 'line', x: 0, y: 0, w: 1, h: 0, zIndex: 1, color: '000000', alpha: 1, widthPt: 1, orientation: 'horizontal', dash: 'solid' };
  assert.equal(wordsOf([text('57.9', 2), line, text('Revenue', 1)]), 'Revenue\n57.9');
  assert.equal(wordsOf([line]), '');
  // A hidden object can come along with its group, but nobody saw its words
  assert.equal(wordsOf([text('57.9', 2), { ...text('Old', 1), hidden: true }]), '57.9');
});
