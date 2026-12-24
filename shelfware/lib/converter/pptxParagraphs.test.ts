import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { DEFAULT_EXPORT_SETTINGS } from './exportSettings.ts';
import { generatePptxFromSlides } from './pptxExporter.ts';
import type { ParagraphLook, SlideData, TextElement, TextRun } from './types.ts';

/** Real files, read back: paragraphs, bullets and levels. */

const box = (lines: Array<[TextRun[], ParagraphLook?]>, change: Partial<TextElement> = {}): TextElement => ({
  id: 'box', kind: 'text', x: 1, y: 1, w: 5, h: 1, zIndex: 1, align: 'left', valign: 'top', fontFace: 'Georgia', fontSizePt: 12, color: '111111',
  runs: lines.flatMap(([runs, look], i): TextRun[] => [...(i > 0 ? [{ text: '', breakLine: true, ...(look ? { paragraph: look } : {}) }] : []), ...runs]),
  ...(lines[0][1] ? { paragraph: lines[0][1] } : {}),
  ...change,
});
async function paragraphs(...elements: TextElement[]): Promise<string[]> {
  const slides: SlideData[] = [{ id: 's', index: 0, title: 's', background: { color: 'FFFFFF' }, elements }];
  const { blob } = await generatePptxFromSlides(slides, 'Test', '16:9', false, DEFAULT_EXPORT_SETTINGS);
  const xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file('ppt/slides/slide1.xml')!.async('string');
  return xml.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [];
}
const attributes = (paragraph: string) => Object.fromEntries([...(paragraph.match(/<a:pPr([^>]*)>/)?.[1] ?? '').matchAll(/(\w+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
const inside = (paragraph: string) => (paragraph.match(/<a:pPr[^>]*>([\s\S]*?)<\/a:pPr>/)?.[1] ?? '').match(/<a:(\w+)/g)?.map((tag) => tag.slice(3)).filter((tag) => !['spcPts', 'srgbClr'].includes(tag));
const words = (paragraph: string) => paragraph.replace(/<a:br>[\s\S]*?<\/a:br>|<a:br\/>/g, '⏎').replace(/<[^>]*>/g, '');
const pt = (points: number) => String(points * 12700);

test('a list is one text box with real bullets, levels, indents and spaces', async () => {
  const all = await paragraphs(box([
    [[{ text: 'Revenue ' }, { text: '24%', bold: true }], { bullet: { sign: '•', hangPt: 13.5 }, leftPt: 13.5 }],
    [[{ text: 'Deeper' }], { bullet: { sign: '✓', hangPt: 10, color: '15803D' }, level: 1, leftPt: 40, spaceBeforePt: 6, lineSpacingPt: 15 }],
    [[{ text: 'Plain' }]],
  ], { lineSpacingPt: 18 }));
  assert.deepEqual(all.map(words), ['Revenue 24%', 'Deeper', 'Plain']);
  const [first, deeper, plain] = all;
  assert.deepEqual(attributes(first), { algn: 'l', marL: pt(13.5), indent: pt(-13.5) });
  assert.match(first, /<a:buFont typeface="Arial"\/><a:buChar char="•"\/>/);
  assert.deepEqual(attributes(deeper), { algn: 'l', marL: pt(40), indent: pt(-10), lvl: '1' });
  // PowerPoint repairs or ignores a file with another order
  assert.deepEqual(inside(deeper), ['lnSpc', 'spcBef', 'buClr', 'buFont', 'buChar']);
  assert.match(deeper, /<a:lnSpc><a:spcPts val="1500"\/><\/a:lnSpc><a:spcBef><a:spcPts val="600"\/><\/a:spcBef><a:buClr><a:srgbClr val="15803D"\/><\/a:buClr><a:buFont typeface="Segoe UI Symbol"\/><a:buChar char="✓"\/>/);
  assert.deepEqual([attributes(plain).marL, inside(plain)], ['0', ['lnSpc', 'buNone']]);
  assert.equal(all.join('').match(/<a:pPr/g)?.length, 3, 'one for each paragraph');
});

test('numbers count on their own in PowerPoint, and start where the list starts', async () => {
  const number = (numbers: '1' | 'a' | 'I', startAt?: number): ParagraphLook => ({ bullet: { numbers, hangPt: 18, ...(startAt ? { startAt } : {}) }, leftPt: 18 });
  const all = await paragraphs(box([[[{ text: 'One' }], number('1')], [[{ text: 'Four' }], number('1', 4)], [[{ text: 'b' }], number('a')], [[{ text: 'IV' }], number('I', 4)]]));
  assert.deepEqual(all.map((paragraph) => paragraph.match(/<a:buAutoNum[^>]*>/)?.[0]), [
    '<a:buAutoNum type="arabicPeriod"/>', '<a:buAutoNum type="arabicPeriod" startAt="4"/>', '<a:buAutoNum type="alphaLcPeriod"/>', '<a:buAutoNum type="romanUcPeriod" startAt="4"/>',
  ]);
});

test('a new line in a paragraph starts no new bullet, also an empty one', async () => {
  const same: TextRun = { text: '', breakLine: true, paragraph: 'same' };
  const look: ParagraphLook = { bullet: { sign: '•', hangPt: 13.5 }, leftPt: 13.5 };
  const all = await paragraphs(box([[[{ text: 'Net debt' }, same, { text: 'fell' }], look], [[{ text: 'Two' }, same, same, { text: 'lines' }], look], [[same, { text: 'after' }], look], [[{ text: 'End' }, same], look]]));
  assert.deepEqual(all.map(words), ['Net debt⏎fell', 'Two⏎⏎lines', '⏎after', 'End⏎']);
});

test('an empty bullet and an empty line stay, at the size of the text', async () => {
  const look: ParagraphLook = { bullet: { sign: '•', hangPt: 13.5 }, leftPt: 13.5 };
  const all = await paragraphs(box([[[{ text: 'One' }], look], [[], look], [[{ text: '', bold: true }], look], [[]], [[{ text: 'End' }]]]));
  assert.deepEqual(all.map(words), ['One', '', '', '', 'End']);
  assert.deepEqual(all.map((paragraph) => /buChar/.test(paragraph)), [true, true, true, false, false]);
  assert.ok(all.slice(1, 4).every((paragraph) => /<a:endParaRPr[^>]*sz="1200"/.test(paragraph)));
});

test('each list gets its own bullets, in a group too, and words that look like code do no harm', async () => {
  const first = box([[[{ text: '<a:pPr> & </a:p>' }], { bullet: { sign: '•', hangPt: 13.5 }, leftPt: 13.5 }]], { groups: ['g'] });
  const plain = box([[[{ text: 'Title' }]]], { id: 'title', groups: ['g'], zIndex: 2 });
  const last = box([[[{ text: 'Three' }], { bullet: { numbers: '1', hangPt: 18 }, leftPt: 18 }]], { id: 'last', zIndex: 3 });
  const all = await paragraphs(first, plain, last);
  assert.deepEqual(all.map((paragraph) => inside(paragraph)?.at(-1)), ['buChar', 'buNone', 'buAutoNum']);
});
