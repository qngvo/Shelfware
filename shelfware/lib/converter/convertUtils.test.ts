import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDeckSummary,
  computeObjectFitBox,
  computeSlideFitTransform,
  detectSlideCountHint,
  mapFontFamily,
  parseBoxShadow,
  parseCssColor,
  parseLinearGradient,
  pxToInches,
  pxToPt,
  resolveShapeGeometry,
  sanitizeExportFilename,
  stripScriptsFromHtml,
  suggestAspectRatioForSize,
} from './convertUtils.ts';
import type { SlideData } from './types.ts';

test('parseCssColor handles hex, rgb, rgba, hsl, and transparent values', () => {
  assert.deepEqual(parseCssColor('#fff'), { hex: 'FFFFFF', alpha: 1 });
  assert.deepEqual(parseCssColor('#1d4ed8'), { hex: '1D4ED8', alpha: 1 });
  assert.deepEqual(parseCssColor('#0f172a80'), { hex: '0F172A', alpha: 0.502 });
  assert.deepEqual(parseCssColor('rgb(15, 23, 42)'), { hex: '0F172A', alpha: 1 });
  assert.deepEqual(parseCssColor('rgba(29, 78, 216, 0.25)'), { hex: '1D4ED8', alpha: 0.25 });
  assert.equal(parseCssColor('rgba(0, 0, 0, 0)'), null);
  assert.equal(parseCssColor('transparent'), null);
  assert.deepEqual(parseCssColor('hsl(0, 100%, 50%)'), { hex: 'FF0000', alpha: 1 });
});

test('pxToInches and pxToPt convert accurately for 16:9 widescreen', () => {
  assert.equal(pxToInches(640, 1280, 13.333), 6.667);
  assert.equal(pxToInches(720, 720, 7.5), 7.5);
  assert.equal(pxToPt(32, 1280, 13.333, 1), 24);
  assert.equal(pxToPt(16, 1280, 13.333, 1), 12);
});

test('mapFontFamily maps web stacks to PPTX-friendly fonts', () => {
  assert.equal(mapFontFamily('"Plus Jakarta Sans", sans-serif'), 'Calibri');
  assert.equal(mapFontFamily('"JetBrains Mono", monospace'), 'Consolas');
  assert.equal(mapFontFamily('Georgia, serif'), 'Georgia');
  assert.equal(mapFontFamily('Roboto, sans-serif'), 'Calibri');
  assert.equal(mapFontFamily('Arial, sans-serif'), 'Arial');
  assert.equal(mapFontFamily('"Times New Roman", serif'), 'Times New Roman');
});

test('resolveShapeGeometry detects rect, roundRect, and oval', () => {
  assert.deepEqual(resolveShapeGeometry(0, 200, 100), { shapeType: 'rect' });
  assert.deepEqual(resolveShapeGeometry(12, 200, 100), { shapeType: 'roundRect', rectRadius: 0.12 });
  assert.deepEqual(resolveShapeGeometry(60, 100, 100), { shapeType: 'oval' });
});

test('parseBoxShadow extracts shadow offset, blur, angle, and opacity', () => {
  const shadow = parseBoxShadow('0px 8px 24px rgba(15, 23, 42, 0.14)');
  assert.ok(shadow);
  assert.equal(shadow.color, '0F172A');
  assert.equal(shadow.angleDeg, 90);
  assert.equal(shadow.opacity, 0.14);
  assert.equal(parseBoxShadow('none'), undefined);
});

test('parseLinearGradient parses angle and stops into SVG data URL', () => {
  const grad = parseLinearGradient('linear-gradient(135deg, #0f172a 0%, #1d4ed8 100%)', 1280, 720);
  assert.ok(grad);
  assert.equal(grad.angleDeg, 135);
  assert.equal(grad.stops.length, 2);
  assert.ok(grad.svgDataUrl.startsWith('data:image/svg+xml;charset=utf-8,'));
});

test('computeObjectFitBox preserves aspect ratio on contain', () => {
  const box = computeObjectFitBox(200, 100, 0, 0, 4, 4, 'contain');
  assert.equal(box.w, 4);
  assert.equal(box.h, 2);
  assert.equal(box.y, 1);
});

test('sanitizeExportFilename strips unsafe characters and adds .pptx extension', () => {
  assert.equal(sanitizeExportFilename('Q4 Review: 2026! / Final'), 'q4-review-2026-final.pptx');
  assert.equal(sanitizeExportFilename('   '), 'shelfware-deck.pptx');
});

test('stripScriptsFromHtml removes scripts and inline event handlers', () => {
  const safe = stripScriptsFromHtml('<div onclick="alert(1)"><script>evil()</script><h1>Hello</h1></div>');
  assert.equal(safe.includes('<script>'), false);
  assert.equal(safe.includes('onclick'), false);
  assert.ok(safe.includes('<h1>Hello</h1>'));
});

test('detectSlideCountHint respects split mode', () => {
  const sample = '<section class="slide">One</section><section class="slide">Two</section>';
  assert.equal(detectSlideCountHint(sample, 'auto'), 2);
  assert.equal(detectSlideCountHint(sample, 'single'), 1);
  assert.equal(detectSlideCountHint('<p>A</p><hr><p>B</p><hr><p>C</p>', 'hr'), 3);
});

test('computeDeckSummary excludes hidden elements and excluded slides', () => {
  const slides: SlideData[] = [
    {
      id: 's1',
      index: 0,
      title: 'Intro',
      background: { color: 'FFFFFF' },
      elements: [
        {
          id: 'e1',
          kind: 'text',
          x: 0,
          y: 0,
          w: 4,
          h: 1,
          zIndex: 1,
          runs: [{ text: 'Title' }],
          align: 'left',
          valign: 'top',
          fontFace: 'Calibri',
          fontSizePt: 24,
          color: '000000',
        },
        {
          id: 'e2',
          kind: 'shape',
          x: 0,
          y: 1,
          w: 2,
          h: 2,
          zIndex: 0,
          shapeType: 'rect',
          hidden: true,
        },
      ],
    },
    {
      id: 's2',
      index: 1,
      title: 'Skipped',
      excluded: true,
      background: { color: 'FFFFFF' },
      elements: [
        {
          id: 'e3',
          kind: 'line',
          x: 0,
          y: 0,
          w: 5,
          h: 0,
          zIndex: 1,
          color: '000000',
          alpha: 1,
          widthPt: 1,
          orientation: 'horizontal',
          dash: 'solid',
        },
      ],
    },
  ];
  const summary = computeDeckSummary(slides);
  assert.equal(summary.totalSlides, 2);
  assert.equal(summary.includedSlides, 1);
  assert.equal(summary.totalElements, 1);
  assert.equal(summary.textCount, 1);
  assert.equal(summary.shapeCount, 0);
  assert.equal(summary.lineCount, 0);
});

test('computeSlideFitTransform preserves authored aspect ratio and centers mismatched slides', () => {
  const exact = computeSlideFitTransform(1280, 720, 1280, 720);
  assert.equal(exact.fitScale, 1);
  assert.equal(exact.offsetX, 0);
  assert.equal(exact.offsetY, 0);
  assert.equal(exact.ratioMismatch, false);

  const oversized = computeSlideFitTransform(1440, 810, 1280, 720);
  assert.equal(oversized.fitScale, 0.889);
  assert.equal(oversized.offsetX, 0);
  assert.equal(oversized.offsetY, 0);
  assert.equal(oversized.ratioMismatch, false);

  const smaller = computeSlideFitTransform(960, 540, 1280, 720);
  assert.equal(smaller.fitScale, 1.333);
  assert.equal(smaller.ratioMismatch, false);

  const wideIn43 = computeSlideFitTransform(1280, 720, 1024, 768);
  assert.equal(wideIn43.fitScale, 0.8);
  assert.equal(wideIn43.offsetX, 0);
  assert.equal(wideIn43.offsetY, 96);
  assert.equal(wideIn43.ratioMismatch, true);
  assert.equal(wideIn43.suggestedAspectRatio, '16:9');

  const tallIn169 = computeSlideFitTransform(1280, 800, 1280, 720);
  assert.equal(tallIn169.fitScale, 0.9);
  assert.equal(tallIn169.offsetX, 64);
  assert.equal(tallIn169.offsetY, 0);
  assert.equal(tallIn169.ratioMismatch, true);
  assert.equal(tallIn169.suggestedAspectRatio, '16:10');

  assert.equal(suggestAspectRatioForSize(1024, 768), '4:3');
  assert.equal(suggestAspectRatioForSize(1280, 720), '16:9');
  assert.equal(suggestAspectRatioForSize(1280, 800), '16:10');
});

