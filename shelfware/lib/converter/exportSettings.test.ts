import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXPORT_SETTINGS,
  buildTransitionXml,
  getTransitionSummaryLabel,
  injectTransitionsIntoSlideXml,
  normalizeHexColor,
  parseSlideRange,
  resolveExportSlideIndices,
  sanitizeExportSettings,
} from './exportSettings.ts';

test('settings saved with four fonts open with one deck font', () => {
  const four = { sans: 'Calibri', display: 'Arial', serif: 'Georgia', mono: 'Consolas' };
  const deckFontOf = (fontMapping: unknown) => sanitizeExportSettings({ fontMapping }).deckFont;
  assert.equal(deckFontOf(four), null, 'never changed: keep original fonts');
  assert.equal(deckFontOf({ ...four, sans: 'Segoe UI', display: 'Verdana' }), 'Segoe UI', 'the body font');
  assert.equal(deckFontOf({ ...four, serif: 'Garamond' }), 'Calibri', 'the body font, also if another one was changed');
  assert.equal(deckFontOf(undefined), null);
  assert.equal(sanitizeExportSettings({ deckFont: 'Open Sans', fontMapping: four }).deckFont, 'Open Sans');
  assert.equal(sanitizeExportSettings({ deckFont: null, fontMapping: { ...four, sans: 'Verdana' } }).deckFont, null);
});

test('buildTransitionXml emits spec-compliant OOXML for effects and auto-advance', () => {
  assert.equal(buildTransitionXml({ type: 'none', speed: 'med', advanceAfterSec: 0 }), null);
  assert.equal(
    buildTransitionXml({ type: 'fade', speed: 'fast', advanceAfterSec: 0 }),
    '<p:transition spd="fast"><p:fade/></p:transition>'
  );
  assert.equal(
    buildTransitionXml({ type: 'push', speed: 'slow', advanceAfterSec: 5 }),
    '<p:transition spd="slow" advTm="5000" advClick="1"><p:push dir="l"/></p:transition>'
  );
  assert.equal(
    buildTransitionXml({ type: 'none', speed: 'med', advanceAfterSec: 3.5 }),
    '<p:transition spd="med" advTm="3500" advClick="1"/>'
  );
});

test('injectTransitionsIntoSlideXml places transition before timing/extLst and is idempotent', () => {
  const baseXml = '<p:sld><p:cSld></p:cSld><p:clrMapOvr/><p:extLst/></p:sld>';
  const once = injectTransitionsIntoSlideXml(baseXml, { type: 'wipe', speed: 'med', advanceAfterSec: 0 });
  assert.equal(
    once,
    '<p:sld><p:cSld></p:cSld><p:clrMapOvr/><p:transition spd="med"><p:wipe dir="l"/></p:transition><p:extLst/></p:sld>'
  );
  const twice = injectTransitionsIntoSlideXml(once, { type: 'zoom', speed: 'fast', advanceAfterSec: 0 });
  assert.equal(
    twice,
    '<p:sld><p:cSld></p:cSld><p:clrMapOvr/><p:transition spd="fast"><p:zoom/></p:transition><p:extLst/></p:sld>'
  );
  assert.equal(
    injectTransitionsIntoSlideXml(twice, { type: 'none', speed: 'med', advanceAfterSec: 0 }),
    baseXml
  );
});

test('normalizeHexColor and sanitizeExportSettings safely clamp invalid inputs', () => {
  assert.equal(normalizeHexColor('#1d4', '64748B'), '11DD44');
  assert.equal(normalizeHexColor('#0f172a', '64748B'), '0F172A');
  assert.equal(normalizeHexColor('bad-hex', '64748B'), '64748B');

  const sanitized = sanitizeExportSettings({
    transition: { type: 'invalid', speed: 'turbo', advanceAfterSec: 999 },
    footer: { enabled: true, fontSizePt: 2, textColor: '#abc', logoDataUrl: 'javascript:alert(1)' },
  });
  assert.equal(sanitized.transition.type, DEFAULT_EXPORT_SETTINGS.transition.type);
  assert.equal(sanitized.transition.speed, 'med');
  assert.equal(sanitized.transition.advanceAfterSec, 120);
  assert.equal(sanitized.footer.fontSizePt, 7);
  assert.equal(sanitized.footer.textColor, 'AABBCC');
  assert.equal(sanitized.footer.logoDataUrl, undefined);
});

test('getTransitionSummaryLabel formats concise human-readable summary', () => {
  assert.equal(
    getTransitionSummaryLabel({ type: 'none', speed: 'med', advanceAfterSec: 0 }),
    'No transition'
  );
  assert.equal(
    getTransitionSummaryLabel({ type: 'fade', speed: 'fast', advanceAfterSec: 4 }),
    'Fade (fast) · 4s auto'
  );
});

test('parseSlideRange parses, sorts, deduplicates, and rejects invalid ranges', () => {
  assert.deepEqual(parseSlideRange('1, 3-5, 4', 6), {
    indices: [0, 2, 3, 4],
    error: null,
  });
  assert.equal(parseSlideRange('', 4).error !== null, true);
  assert.equal(parseSlideRange('9', 4).error !== null, true);
  assert.equal(parseSlideRange('4-2', 5).error !== null, true);
  assert.equal(parseSlideRange('abc', 5).error !== null, true);
});

test('resolveExportSlideIndices handles included, current, and range scopes', () => {
  const slides = [{ excluded: false }, { excluded: true }, { excluded: false }, { excluded: false }];
  assert.deepEqual(resolveExportSlideIndices(slides, 'included', 1, '').indices, [0, 2, 3]);
  assert.deepEqual(resolveExportSlideIndices(slides, 'current', 1, '').indices, [1]);
  assert.deepEqual(resolveExportSlideIndices(slides, 'range', 0, '2-4').indices, [1, 2, 3]);
});

