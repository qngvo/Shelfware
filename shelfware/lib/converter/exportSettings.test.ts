import test from 'node:test';
import { FONT_CHOICES } from './fonts.ts';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXPORT_SETTINGS,
  buildTransitionXml,
  getTransitionSummaryLabel,
  injectTransitionsIntoSlideXml,
  normalizeHexColor,
  parseSlideRange,
  resolveExportSlideIndices,
  DEFAULT_FONT_MAPPING,
  resolveMappedFont,
  sanitizeExportSettings,
} from './exportSettings.ts';

test('resolveMappedFont remaps sans, display, serif, and mono roles cleanly', () => {
  const mapping = {
    sans: 'Segoe UI',
    display: 'Aptos Display',
    serif: 'Garamond',
    mono: 'Courier New',
  };
  assert.equal(resolveMappedFont('Calibri', mapping), 'Segoe UI');
  assert.equal(resolveMappedFont('Arial', mapping), 'Aptos Display');
  assert.equal(resolveMappedFont('Georgia', mapping), 'Garamond');
  assert.equal(resolveMappedFont('Consolas', mapping), 'Courier New');
  assert.equal(resolveMappedFont('CustomBrandFont', mapping), 'CustomBrandFont');
});

test('a font picked in the editor is the font in the PowerPoint file', () => {
  for (const font of FONT_CHOICES) assert.equal(resolveMappedFont(font, DEFAULT_FONT_MAPPING), font);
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

