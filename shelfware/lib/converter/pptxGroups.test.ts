import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { DEFAULT_EXPORT_SETTINGS } from './exportSettings.ts';
import { generatePptxFromSlides } from './pptxExporter.ts';
import type { ExportSettings, SlideData, SlideElement } from './types.ts';

/** Real files, read back: which shape lies in which group. */

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v5QBAARLAaU/Dnq2AAAAAElFTkSuQmCC';
let level = 0;
const base = (id: string, groups: string[], x: number, y: number, w: number, h: number) => ({
  id, label: id, x, y, w, h, zIndex: ++level, ...(groups.length ? { groups } : {}),
});
const box = (id: string, groups: string[] = [], x = 1, y = 1, w = 2, h = 1): SlideElement => ({
  ...base(id, groups, x, y, w, h), kind: 'shape', shapeType: 'rect', fill: { hex: 'DBEAFE', alpha: 1 },
});
const words = (id: string, groups: string[] = [], x = 1, y = 1, w = 2, h = 0.3): SlideElement => ({
  ...base(id, groups, x, y, w, h), kind: 'text', runs: [{ text: `</p:sp> ${id}` }], align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '111111',
});
const line = (id: string, groups: string[] = [], x = 1, y = 1, w = 2): SlideElement => ({
  ...base(id, groups, x, y, w, 0), kind: 'line', color: '111111', alpha: 1, widthPt: 1, orientation: 'horizontal', dash: 'solid',
});
const chart = (id: string, groups: string[] = []): SlideElement => ({
  ...base(id, groups, 6, 4, 4, 2.5), kind: 'chart', chartType: 'col', categories: ['FY24', 'FY25'], showLegend: false, showDataLabels: true,
  series: [{ name: 'Revenue', values: [48.6, 57.9], color: '1D4ED8' }],
});
const logo = (id: string, groups: string[] = []): SlideElement => ({ ...base(id, groups, 8, 1, 2, 1), kind: 'image', dataUrl: PIXEL, alt: id });
const table = (id: string): SlideElement => ({
  ...base(id, [], 1, 5, 4, 0.6), kind: 'table', colWidthsIn: [4], rowHeightsIn: [0.6],
  rows: [[{ text: '57.9', runs: [{ text: '57.9' }], color: '111111', fontSizePt: 12, fontFace: 'Arial', align: 'left', valign: 'middle', borders: {}, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 } }]],
});
const slide = (elements: SlideElement[], change: Partial<SlideData> = {}): SlideData => ({ id: 's', index: 0, title: 's', background: { color: 'FFFFFF' }, elements, ...change });

async function slideXml(slides: SlideData[], settings?: Partial<ExportSettings>): Promise<string[]> {
  const { blob } = await generatePptxFromSlides(slides, 'Test', '16:9', false, { ...DEFAULT_EXPORT_SETTINGS, ...settings });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return Promise.all(slides.map((_, i) => zip.file(`ppt/slides/slide${i + 1}.xml`)!.async('string')));
}
interface Node {
  kind: string;
  frame: number[];
  children: Node[];
}
/** Reads the shapes as PowerPoint does. Places in inches. */
function shapesOf(xml: string): Node[] {
  const { document } = new JSDOM(xml, { contentType: 'text/xml' }).window;
  const ids = [...document.getElementsByTagName('p:cNvPr')].map((el) => el.getAttribute('id'));
  assert.equal(new Set(ids).size, ids.length, `each shape has its own id: ${ids}`);
  const read = (parent: Element): Node[] =>
    [...parent.children]
      .filter((el) => ['p:sp', 'p:pic', 'p:graphicFrame', 'p:grpSp'].includes(el.tagName))
      .map((el) => {
        const numbers = (tag: string, a: string, b: string) => {
          const found = el.getElementsByTagName(tag)[0];
          return [a, b].map((name) => Math.round((Number(found.getAttribute(name)) / 914400) * 1000) / 1000);
        };
        const isGroup = el.tagName === 'p:grpSp';
        const frame = [...numbers('a:off', 'x', 'y'), ...numbers('a:ext', 'cx', 'cy')];
        // The inside of a group is not scaled or moved
        if (isGroup) assert.deepEqual([...numbers('a:chOff', 'x', 'y'), ...numbers('a:chExt', 'cx', 'cy')], frame);
        return { kind: el.tagName.slice(2), frame, children: isGroup ? read(el) : [] };
      });
  return read(document.getElementsByTagName('p:spTree')[0]);
}
/** "sp grpSp(sp pic)" */
const show = (nodes: Node[]): string => nodes.map(({ kind, children }) => kind + (children.length ? `(${show(children)})` : '')).join(' ');

test('a group in the file has its objects in it, and its frame is around them', async () => {
  const [xml] = await slideXml([slide([box('x'), box('a', ['g'], 1, 1), words('b', ['g'], 2.5, 1.9), logo('y')])]);
  const shapes = shapesOf(xml);
  assert.equal(show(shapes), 'sp grpSp(sp sp) pic');
  assert.deepEqual(shapes[1].frame, [1, 1, 3.5, 1.2]);
  assert.deepEqual(shapes[1].children[1].frame, [2.5, 1.9, 2, 0.3]);
});

test('groups in groups, and two groups next to each other', async () => {
  const [xml] = await slideXml([slide([box('a', ['out']), box('b', ['out', 'in']), box('c', ['out', 'in']), box('d', ['two']), box('e', ['two'])])]);
  assert.equal(show(shapesOf(xml)), 'grpSp(sp grpSp(sp sp)) grpSp(sp sp)');
});

test('a chart, a picture and a line can be in a group, and a table next to it stays a table', async () => {
  const [xml] = await slideXml([slide([table('t'), chart('c', ['g']), logo('l', ['g']), line('n', ['g']), chart('d')])]);
  const shapes = shapesOf(xml);
  assert.equal(show(shapes), 'graphicFrame grpSp(graphicFrame pic sp) graphicFrame');
  assert.deepEqual(shapes[1].frame, [1, 1, 9, 5.5]);
});

test('a group with only flat lines, and one over the left and top edge', async () => {
  const [xml] = await slideXml([slide([line('a', ['g']), line('b', ['g'], 4), box('c', ['h'], -1, -0.5), words('d', ['h'], 2, 2)])]);
  const [flat, over] = shapesOf(xml);
  assert.deepEqual(flat.frame, [1, 1, 5, 0]);
  assert.deepEqual(over.frame, [-1, -0.5, 5, 2.8]);
});

test('a shape with a gradient and a border is two shapes in the file, and both are in the group', async () => {
  const below = box('x');
  const card: SlideElement = { ...base('g', ['g'], 1, 1, 2, 1), kind: 'shape', shapeType: 'rect', gradientDataUrl: PIXEL, border: { color: '111111', alpha: 1, widthPt: 1, dash: 'solid' } };
  const [xml] = await slideXml([slide([below, card, words('b', ['g']), box('y')], { background: { color: 'FFFFFF', gradientDataUrl: PIXEL } })]);
  assert.equal(show(shapesOf(xml)), 'pic sp grpSp(pic sp sp) sp');
});

test('what is not in the file is not in the group either, and one object alone is no group', async () => {
  const blank: SlideElement = { ...base('b', ['g'], 1, 1, 2, 1), kind: 'blank', reason: '', originalKind: 'chart' };
  const hidden = { ...box('h', ['g'], 9, 6), hidden: true };
  const [some, one, none] = await slideXml([
    slide([box('a', ['g']), blank, hidden, box('c', ['g'], 2)]),
    slide([box('a', ['g']), blank, hidden]),
    slide([blank, hidden]),
  ]);
  assert.equal(show(shapesOf(some)), 'grpSp(sp sp)');
  assert.deepEqual(shapesOf(some)[0].frame, [1, 1, 3, 1]);
  assert.equal(show(shapesOf(one)), 'sp');
  assert.equal(show(shapesOf(none)), '');
});

test('each slide keeps its own groups, also with an excluded slide, a transition and a footer', async () => {
  const footer = { ...DEFAULT_EXPORT_SETTINGS.footer, enabled: true, leftText: 'Acme', showSlideNumber: true };
  const transition = { ...DEFAULT_EXPORT_SETTINGS.transition, type: 'fade' as const };
  const { blob } = await generatePptxFromSlides(
    [slide([box('q', ['g']), box('r', ['g'])], { excluded: true }), slide([box('a')]), slide([box('b'), box('c', ['g']), box('d', ['g'])])],
    'Test', '16:9', false, { ...DEFAULT_EXPORT_SETTINGS, footer, transition }
  );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const [first, second] = await Promise.all([1, 2].map((n) => zip.file(`ppt/slides/slide${n}.xml`)!.async('string')));
  assert.equal(show(shapesOf(first)), 'sp');
  // The last one is the slide number
  assert.equal(show(shapesOf(second)), 'sp grpSp(sp sp) sp');
  assert.match(second, /<p:transition/);
});

test('without a group, the file is the same as before', async () => {
  const [xml] = await slideXml([slide([box('a'), words('b')])]);
  assert.equal(show(shapesOf(xml)), 'sp sp');
});
