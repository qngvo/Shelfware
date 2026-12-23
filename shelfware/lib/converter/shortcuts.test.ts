import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { commandFor, focusOf, type Focus } from './shortcuts.ts';

const press = (keys: string, focus: Focus) => {
  const parts = keys.split('+');
  return commandFor(
    {
      key: parts[parts.length - 1],
      ctrlKey: parts.includes('Ctrl'),
      metaKey: parts.includes('Cmd'),
      shiftKey: parts.includes('Shift'),
    },
    focus
  );
};

test('on the slide every key has its command', () => {
  const expected = {
    'Ctrl+z': 'undo', 'Cmd+z': 'undo', 'Ctrl+Shift+Z': 'redo', 'Ctrl+y': 'redo', 'Ctrl+s': 'save', 'Ctrl+S': 'save', 'Ctrl+a': 'selectAll', 'Cmd+a': 'selectAll',
    Delete: 'delete', Backspace: 'delete', Escape: 'clear', ArrowLeft: 'nudge', 'Shift+ArrowDown': 'nudge',
  };
  for (const [keys, command] of Object.entries(expected)) assert.equal(press(keys, 'slide'), command, keys);
  for (const keys of ['z', 's', 'y', 'a', 'Enter', 'Tab', 'Ctrl+Shift+s']) assert.equal(press(keys, 'slide'), null, keys);
});

test('while the user types, only saving is ours', () => {
  assert.equal(press('Ctrl+s', 'text'), 'save');
  for (const keys of ['Ctrl+z', 'Ctrl+y', 'Ctrl+a', 'Delete', 'Backspace', 'ArrowLeft', 'Escape']) assert.equal(press(keys, 'text'), null, keys);
});

test('in a list or a finished number field, Undo is ours and the other keys are not', () => {
  assert.equal(press('Ctrl+z', 'choice'), 'undo');
  assert.equal(press('Ctrl+Shift+z', 'choice'), 'redo');
  for (const keys of ['ArrowDown', 'Delete', 'Backspace', 'Escape']) assert.equal(press(keys, 'choice'), null, keys);
});

test('focusOf knows where the user types', () => {
  const { document } = new JSDOM(`
    <button id="slide-button"></button><input id="slide-color" type="color"><input id="slide-check" type="checkbox">
    <select id="choice-font"></select><input id="choice-number" type="number">
    <input id="text-number" type="number" data-typing="true"><input id="text-title" type="text"><input id="text-plain">
    <textarea id="text-chat"></textarea><span contenteditable="plaintext-only"><b id="text-bold">x</b></span>`).window;
  for (const el of document.querySelectorAll('[id]')) assert.equal(focusOf(el), el.id.split('-')[0], el.id);
  assert.equal(focusOf(document.body), 'slide');
  assert.equal(focusOf(null), 'slide');
});
