import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySvgVisual,
  parseNumericLabel,
  parseStraightSvgPath,
  resolveCssVars,
  strokeDashArrayToPptx,
} from './svgParsers.ts';

test('parseNumericLabel parses currency, percentages, and units while skipping bare years', () => {
  assert.deepEqual(parseNumericLabel('$18.4M'), {
    value: 18.4,
    prefix: '$',
    suffix: 'M',
    raw: '$18.4M',
  });
  assert.deepEqual(parseNumericLabel('124%'), {
    value: 124,
    prefix: '',
    suffix: '%',
    raw: '124%',
  });
  assert.deepEqual(parseNumericLabel('1,250'), {
    value: 1250,
    prefix: '',
    suffix: '',
    raw: '1,250',
  });
  assert.equal(parseNumericLabel('2026'), null);
  assert.equal(parseNumericLabel('Q4 2026'), null);
});

test('parseStraightSvgPath handles orthogonal connectors and flags curves', () => {
  const ortho = parseStraightSvgPath('M 10 20 H 100 V 80 L 140 80');
  assert.equal(ortho.hasCurves, false);
  assert.equal(ortho.segments.length, 3);
  assert.equal(ortho.segments[0].orientation, 'horizontal');
  assert.equal(ortho.segments[1].orientation, 'vertical');
  assert.equal(ortho.segments[2].orientation, 'horizontal');

  const curved = parseStraightSvgPath('M 0 0 C 20 50, 80 50, 100 0');
  assert.equal(curved.hasCurves, true);
  assert.equal(curved.segments.length, 0);
});

test('strokeDashArrayToPptx maps solid, dashed, and dotted correctly', () => {
  assert.equal(strokeDashArrayToPptx('none'), 'solid');
  assert.equal(strokeDashArrayToPptx('6 4'), 'dash');
  assert.equal(strokeDashArrayToPptx('2 2'), 'sysDot');
});

test('classifySvgVisual separates charts, clean diagrams, and complex SVGs', () => {
  const barChart = classifySvgVisual({
    ariaLabel: 'Quarterly ARR bar chart',
    rectCount: 4,
    boxLikeRectCount: 0,
    barLikeRectCount: 4,
    circleCount: 0,
    lineOrPathCount: 3,
    hasUseRef: false,
    hasForeignObject: false,
    hasFilterOrMask: false,
    hasCurvedPath: false,
    hasMarkerArrow: false,
    hasGradient: false,
    numericTextCount: 4,
    totalTextCount: 8,
    polylineCount: 0,
  });
  assert.equal(barChart.track, 'chart');

  const flowchart = classifySvgVisual({
    ariaLabel: 'Ad payout loop diagram',
    rectCount: 6,
    boxLikeRectCount: 6,
    barLikeRectCount: 0,
    circleCount: 6,
    lineOrPathCount: 10,
    hasUseRef: false,
    hasForeignObject: false,
    hasFilterOrMask: false,
    hasCurvedPath: false,
    hasMarkerArrow: true,
    hasGradient: false,
    numericTextCount: 0,
    totalTextCount: 16,
    polylineCount: 0,
  });
  assert.equal(flowchart.track, 'diagram');

  const complex = classifySvgVisual({
    ariaLabel: 'Architecture diagram',
    rectCount: 4,
    boxLikeRectCount: 4,
    barLikeRectCount: 0,
    circleCount: 2,
    lineOrPathCount: 5,
    hasUseRef: true,
    hasForeignObject: false,
    hasFilterOrMask: false,
    hasCurvedPath: false,
    hasMarkerArrow: true,
    hasGradient: false,
    numericTextCount: 0,
    totalTextCount: 8,
    polylineCount: 0,
  });
  assert.equal(complex.track, 'complex-svg');
});

test('resolveCssVars resolves nested variables and fallbacks', () => {
  const out = resolveCssVars('var(--brand, #000)', { '--brand': 'var(--cobalt)', '--cobalt': '#1d4ed8' });
  assert.equal(out, '#1d4ed8');
  assert.equal(resolveCssVars('var(--missing, #ffffff)', {}), '#ffffff');
});
