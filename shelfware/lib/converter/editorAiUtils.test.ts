import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySlideEditPlan,
  formatEditorPrompt,
  normalizeHex,
  sanitizeSlideEditPlan,
  serializeSlideForEditor,
} from './editorAiUtils.ts';
import type { SlideData } from './types.ts';

function makeSampleSlide(): SlideData {
  return {
    id: 's1',
    index: 0,
    title: 'Sample Slide',
    background: { color: 'FFFFFF' },
    elements: [
      {
        id: 't1',
        kind: 'text',
        label: 'Headline',
        x: 1,
        y: 1,
        w: 6,
        h: 1,
        zIndex: 2,
        align: 'left',
        valign: 'top',
        fontFace: 'Calibri',
        fontSizePt: 24,
        color: '0F172A',
        runs: [{ text: 'Old Headline', fontFace: 'Calibri', fontSizePt: 24, color: '0F172A' }],
      },
      {
        id: 'sh1',
        kind: 'shape',
        label: 'Card',
        x: 1,
        y: 2.5,
        w: 4,
        h: 2,
        zIndex: 1,
        shapeType: 'rect',
        fill: { hex: 'E2E8F0', alpha: 1 },
      },
      {
        id: 'ln1',
        kind: 'line',
        label: 'Rule',
        x: 1,
        y: 2.2,
        w: 8,
        h: 0.05,
        zIndex: 1,
        color: '94A3B8',
        alpha: 1,
        widthPt: 1,
        orientation: 'horizontal',
        dash: 'solid',
      },
    ],
  };
}

test('normalizeHex accepts 3- and 6-char hex codes and rejects invalid input', () => {
  assert.equal(normalizeHex('#0af'), '00AAFF');
  assert.equal(normalizeHex('1d4ed8'), '1D4ED8');
  assert.equal(normalizeHex('  #e2e8f0 '), 'E2E8F0');
  assert.equal(normalizeHex('blue'), undefined);
  assert.equal(normalizeHex('#12345'), undefined);
});

test('serializeSlideForEditor marks selected elements and includes text and box styling', () => {
  const snap = serializeSlideForEditor(makeSampleSlide(), ['t1', 'sh1'], 13.333, 7.5);
  assert.deepEqual(snap.selectedIds, ['t1', 'sh1']);
  assert.equal(snap.elements[0].selected, true);
  assert.equal(snap.elements[0].text, 'Old Headline');
  assert.equal(snap.elements[1].shapeType, 'rect');
  assert.equal(snap.elements[1].fillColor, 'E2E8F0');
  assert.equal(snap.elements[2].selected, undefined);
});

test('sanitizeSlideEditPlan drops unknown IDs, clamps values, and preserves valid ops', () => {
  const allowed = new Set(['t1', 'sh1']);
  const plan = sanitizeSlideEditPlan(
    {
      reply: 'Updated style.',
      backgroundColor: '#0f172a',
      ops: [
        { op: 'update', id: 'ghost', color: '#FFFFFF' },
        { op: 'update', id: 't1', fontSizePt: 999, x: -5, color: '#fff', fontFace: 'Comic Sans' },
        { op: 'update', id: 'sh1', fillColor: '2563eb', fillAlpha: 2, shapeType: 'roundRect' },
        { op: 'update', id: 'sh1' }, // empty op, should drop
      ],
    },
    allowed,
    13.333,
    7.5
  );

  assert.equal(plan.backgroundColor, '0F172A');
  assert.equal(plan.ops.length, 2);
  assert.equal(plan.ops[0].id, 't1');
  assert.equal(plan.ops[0].fontSizePt, 140);
  assert.equal(plan.ops[0].x, 0);
  assert.equal(plan.ops[0].color, 'FFFFFF');
  assert.equal(plan.ops[0].fontFace, undefined);
  assert.equal(plan.ops[1].fillAlpha, 1);
  assert.equal(plan.ops[1].shapeType, 'roundRect');
});

test('applySlideEditPlan applies text, shape, background, and delete ops atomically', () => {
  const result = applySlideEditPlan(
    makeSampleSlide(),
    {
      reply: 'Applied dark card styling.',
      backgroundColor: '0B1120',
      ops: [
        { op: 'update', id: 't1', text: 'New Title\nLine 2', bold: true, color: 'FFFFFF', fontSizePt: 30 },
        { op: 'update', id: 'sh1', shapeType: 'roundRect', fillColor: '1E293B', borderColor: '38BDF8', borderWidthPt: 1.5 },
        { op: 'delete', id: 'ln1' },
      ],
    },
    13.333,
    7.5
  );

  assert.equal(result.slide.background.color, '0B1120');
  assert.equal(result.slide.elements.length, 2);
  assert.deepEqual(result.deletedIds, ['ln1']);
  assert.equal(result.changedBackground, true);

  const textEl = result.slide.elements[0];
  assert.equal(textEl.kind, 'text');
  if (textEl.kind === 'text') {
    assert.equal(textEl.bold, true);
    assert.equal(textEl.color, 'FFFFFF');
    assert.equal(textEl.fontSizePt, 30);
    assert.equal(textEl.runs.map((r) => (r.breakLine ? '\n' : r.text)).join(''), 'New Title\nLine 2');
  }

  const shapeEl = result.slide.elements[1];
  assert.equal(shapeEl.kind, 'shape');
  if (shapeEl.kind === 'shape') {
    assert.equal(shapeEl.shapeType, 'roundRect');
    assert.equal(shapeEl.fill?.hex, '1E293B');
    assert.equal(shapeEl.border?.color, '38BDF8');
    assert.equal(shapeEl.border?.widthPt, 1.5);
  }
  assert.deepEqual(result.summaryLabels, ['Updated 2 elements', 'Removed 1 element', 'Background #0B1120']);
});

test('new words from the AI keep the bullets, and a sign that it writes is not a second one', () => {
  const look = { bullet: { sign: '✓', hangPt: 14, color: '15803D' }, leftPt: 14 };
  const deeper = { ...look, level: 1, leftPt: 50 };
  const list: SlideData['elements'][number] = {
    id: 'list', kind: 'text', x: 1, y: 1, w: 4, h: 1, zIndex: 1, align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 14, color: '111111', paragraph: look,
    runs: [{ text: 'One' }, { text: '', breakLine: true, paragraph: deeper }, { text: 'Two' }, { text: '', breakLine: true, paragraph: 'same' }, { text: 'more' }],
  };
  const slide: SlideData = { id: 's', index: 0, title: 's', background: { color: 'FFFFFF' }, elements: [list] };
  const rewritten = (text: string) => {
    const [el] = applySlideEditPlan(slide, { reply: '', ops: [{ op: 'update', id: 'list', text }] }, 13.333, 7.5).slide.elements;
    assert.ok(el.kind === 'text');
    return [el.paragraph, ...el.runs.map((run) => (run.breakLine ? run.paragraph : run.text))];
  };
  assert.deepEqual(rewritten('First\nSecond\nand more'), [look, 'First', deeper, 'Second', 'same', 'and more']);
  assert.deepEqual(rewritten('• First\n• Second'), [look, 'First', deeper, 'Second']);
  assert.deepEqual(rewritten('A\nB\nC\nD'), [look, 'A', deeper, 'B', 'same', 'C', deeper, 'D']);
});

test('formatEditorPrompt includes active slide JSON, bounded history, and current request', () => {
  const prompt = formatEditorPrompt(
    [
      { role: 'user', text: 'Make it blue' },
      { role: 'assistant', text: 'Changed fill to blue.' },
    ],
    'Now make it slightly wider',
    '{"title":"Slide 1"}'
  );
  assert.match(prompt, /ACTIVE SLIDE JSON/);
  assert.match(prompt, /Make it blue/);
  assert.match(prompt, /Now make it slightly wider/);
});
