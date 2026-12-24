import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { COMMANDS, commandFor, focusOf, keysOf, type Focus } from './shortcuts.ts';

const press = (keys: string, focus: Focus, code = '') => {
  const parts = keys.split('+');
  return commandFor(
    {
      key: parts[parts.length - 1],
      code,
      ctrlKey: parts.includes('Ctrl'),
      metaKey: parts.includes('Cmd'),
      shiftKey: parts.includes('Shift'),
      altKey: parts.includes('Alt'),
    },
    focus
  );
};

test('on the slide every key has its command', () => {
  const expected = {
    'Ctrl+z': 'undo', 'Cmd+z': 'undo', 'Ctrl+Shift+Z': 'redo', 'Ctrl+y': 'redo', 'Ctrl+s': 'save', 'Ctrl+S': 'save', 'Ctrl+a': 'selectAll', 'Cmd+a': 'selectAll',
    'Ctrl+d': 'duplicate', Delete: 'delete', Backspace: 'delete', Escape: 'clear', ArrowLeft: 'move', 'Ctrl+ArrowLeft': 'moveFine',
    'Shift+ArrowDown': 'resize', 'Ctrl+Shift+ArrowDown': 'resizeFine', Tab: 'nextObject', 'Shift+Tab': 'previousObject', F2: 'editText', Enter: 'editText',
    PageUp: 'previousSlide', PageDown: 'nextSlide', 'Ctrl+g': 'group', 'Cmd+g': 'group', 'Ctrl+Shift+G': 'ungroup',
  };
  for (const [keys, command] of Object.entries(expected)) assert.equal(press(keys, 'slide'), command, keys);
  for (const keys of ['z', 's', 'y', 'a', 'd', 'g', 'Ctrl+Shift+s']) assert.equal(press(keys, 'slide'), null, keys);
});

test('Alt and an arrow never reach the browser, which would leave the page', () => {
  assert.equal(press('Alt+ArrowLeft', 'slide'), 'move');
});

test('Shift+Delete is Cut in Windows, so it must not delete', () => {
  assert.equal(press('Shift+Delete', 'slide'), null);
});

test('the order keys work by their place on the keyboard: with Shift the letter is another one', () => {
  assert.equal(press('Ctrl+Shift+}', 'slide', 'BracketRight'), 'forward');
  assert.equal(press('Ctrl+Shift+{', 'slide', 'BracketLeft'), 'backward');
  assert.equal(press('Ctrl+]', 'slide', 'BracketRight'), null);
});

test('copy, cut and paste are left to the browser, which then tells what is in the clipboard', () => {
  for (const keys of ['Ctrl+c', 'Ctrl+x', 'Ctrl+v']) assert.equal(press(keys, 'slide'), null, keys);
});

test('zoom has its keys on every keyboard, also on the number block', () => {
  // On many keyboards + is Shift and =, on others it has its own key
  const plus = (key: string, shiftKey: boolean) => commandFor({ key, code: '', ctrlKey: true, metaKey: false, shiftKey, altKey: false }, 'slide');
  for (const [key, shift] of [['+', true], ['+', false], ['=', false]] as const) assert.equal(plus(key, shift), 'zoomIn', key);
  for (const [key, shift] of [['-', false], ['_', true]] as const) assert.equal(plus(key, shift), 'zoomOut', key);
  assert.equal(press('Ctrl+Alt+o', 'slide'), 'zoomFit');
  assert.equal(press('Cmd+Alt+ø', 'slide', 'KeyO'), 'zoomFit', 'on a Mac, Alt writes another letter');
  assert.equal(press('+', 'slide'), null);
  assert.equal(press('-', 'slide'), null);
  assert.equal(press('Ctrl+0', 'slide'), null, 'the browser needs it to set the page back to its own size');
});

test('zoom works in every field and while typing, or the browser would zoom the page', () => {
  for (const focus of ['slide', 'control', 'choice', 'text'] as const) {
    assert.equal(press('Ctrl+=', focus), 'zoomIn', focus);
    assert.equal(press('Ctrl+-', focus), 'zoomOut', focus);
    assert.equal(press('Ctrl+Alt+o', focus), 'zoomFit', focus);
  }
  assert.equal(press('Ctrl+Alt+ó', 'text', 'KeyO'), null, 'in Polish these keys write a letter');
});

test('Space takes the slide in the hand, but not where it writes or opens something', () => {
  assert.equal(press(' ', 'slide'), 'pan');
  assert.equal(press(' ', 'control'), 'pan');
  assert.equal(press(' ', 'choice'), null);
  assert.equal(press(' ', 'text'), null);
  assert.equal(press('Shift+ ', 'slide'), null);
});

test('the keys for the look of text work on the slide and while typing there, but not in a field', () => {
  const keys = { 'Ctrl+b': 'bold', 'Cmd+i': 'italic', 'Ctrl+u': 'underline', 'Ctrl+l': 'alignLeft', 'Ctrl+e': 'alignCenter', 'Ctrl+r': 'alignRight' };
  for (const [each, command] of Object.entries(keys)) {
    for (const focus of ['slide', 'control', 'typing'] as const) assert.equal(press(each, focus), command, `${each} ${focus}`);
    for (const focus of ['text', 'choice'] as const) assert.equal(press(each, focus), null, `${each} ${focus}`);
  }
  assert.equal(press('Ctrl+Shift+>', 'typing', 'Period'), 'largerText');
  assert.equal(press('Ctrl+Shift+;', 'slide', 'Comma'), 'smallerText', 'on some keyboards Shift writes another sign there');
});

test('while the user types, only saving, zoom and the level of a bullet are ours', () => {
  assert.deepEqual([press('Tab', 'typing'), press('Shift+Tab', 'typing')], ['deeperLevel', 'higherLevel']);
  assert.equal(press('Ctrl+s', 'text'), 'save');
  for (const keys of ['Ctrl+z', 'Ctrl+y', 'Ctrl+a', 'Ctrl+d', 'Delete', 'Backspace', 'ArrowLeft', 'Escape', 'Tab', 'Enter', 'F2', 'PageDown']) {
    assert.equal(press(keys, 'text'), null, keys);
    if (keys !== 'Tab') assert.equal(press(keys, 'typing'), null, keys);
  }
});

test('in a list or a finished number field, Undo is ours and the other keys are not', () => {
  assert.equal(press('Ctrl+z', 'choice'), 'undo');
  assert.equal(press('Ctrl+Shift+z', 'choice'), 'redo');
  for (const keys of ['ArrowDown', 'Delete', 'Backspace', 'Escape', 'Tab', 'PageDown', 'Ctrl+d']) assert.equal(press(keys, 'choice'), null, keys);
});

test('on a button, Tab and Enter are for the button, and the other keys still work on the slide', () => {
  for (const keys of ['Tab', 'Shift+Tab', 'Enter']) assert.equal(press(keys, 'control'), null, keys);
  assert.equal(press('Delete', 'control'), 'delete');
  assert.equal(press('Ctrl+d', 'control'), 'duplicate');
});

test('the menu shows the same keys that work', () => {
  const codes: Record<string, string> = { ']': 'BracketRight', '[': 'BracketLeft', '>': 'Period', '<': 'Comma' };
  for (const [command, { label, keys = [] }] of Object.entries(COMMANDS)) {
    if (!label || !keys[0] || ['copy', 'cut', 'paste'].includes(command)) continue;
    const key = keys[0].split('+').at(-1)!;
    const written = keys[0].replace('Minus', '-').replace('Plus', '=');
    assert.equal(press(written, 'slide', codes[key]), command, keys[0]);
  }
  assert.equal(keysOf('duplicate', false), 'Ctrl+D');
  assert.equal(keysOf('duplicate', true), 'Cmd+D');
  assert.equal(keysOf('toFront', false), undefined);
});

test('focusOf knows where the user types', () => {
  const { document } = new JSDOM(`
    <button id="control-button"></button><input id="control-color" type="color"><input id="control-check" type="checkbox"><div id="control-edge" role="separator" tabindex="0"></div>
    <div id="slide-object" role="button" tabindex="0"></div><button id="slide-square" data-handle="se"></button>
    <select id="choice-font"></select><input id="choice-number" type="number">
    <input id="text-number" type="number" data-typing="true"><input id="text-title" type="text"><input id="text-plain">
    <textarea id="text-chat"></textarea><span contenteditable="plaintext-only"><b id="typing-bold">x</b></span>`).window;
  for (const el of document.querySelectorAll('[id]')) assert.equal(focusOf(el), el.id.split('-')[0], el.id);
  assert.equal(focusOf(document.body), 'slide');
  assert.equal(focusOf(null), 'slide');
});
