import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { DEFAULT_EXPORT_SETTINGS } from './exportSettings.ts';
import { FONT_CHOICES } from './fonts.ts';
import { generatePptxFromSlides } from './pptxExporter.ts';
import type { SlideData, SlideElement, TableCellData, TextElement } from './types.ts';

const text = (id: string, fontFace: string, runFont?: string): TextElement => ({
  id, kind: 'text', x: 1, y: 1, w: 4, h: 0.5, zIndex: 1, align: 'left', valign: 'top', fontFace, fontSizePt: 12,
  color: '111111', runs: [{ text: `Text in ${runFont ?? fontFace}`, fontFace: runFont }],
});
const cell = (value: string, fontFace: string): TableCellData => ({
  text: value, runs: value ? [{ text: value, fontFace }] : [], color: '111111', fontSizePt: 12, fontFace,
  align: 'left', valign: 'middle', borders: {}, paddingPt: { top: 0, right: 0, bottom: 0, left: 0 },
});
const base = { x: 1, y: 2, w: 4, h: 2, zIndex: 1 };
const elements: SlideElement[] = [
  text('a', 'Arial'),
  text('b', 'Calibri', 'Georgia'),
  { ...base, id: 't', kind: 'table', colWidthsIn: [2, 2], rowHeightsIn: [0.5], rows: [[cell('Cell', 'Verdana'), cell('', 'Consolas')]] },
  ...(['col', 'line'] as const).map((chartType): SlideElement => ({
    ...base, id: chartType, kind: 'chart', chartType, title: 'Sales', categories: ['Q1', 'Q2'], showLegend: true, showDataLabels: true,
    series: [{ name: 'Sales', values: [1, 2], color: '1D4ED8' }, { name: 'Margin', values: [3, 4], color: 'DC2626', asLine: chartType === 'col' }],
  })),
];

/** Every font named on the slide, its charts, and the footer. */
async function fontsInFile(deckFont: string | null, content = elements): Promise<Set<string>> {
  const slide: SlideData = { id: 's', index: 0, title: 'Test', background: { color: 'FFFFFF' }, elements: content };
  const footer = { ...DEFAULT_EXPORT_SETTINGS.footer, enabled: true, leftText: 'Northstar', centerText: 'Draft', skipFirstSlide: false };
  const { blob } = await generatePptxFromSlides([slide], 'Test', '16:9', false, { ...DEFAULT_EXPORT_SETTINGS, deckFont, footer });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const parts = Object.keys(zip.files).filter((name) => /^ppt\/(slides\/slide|charts\/chart|slideLayouts\/slideLayout)\d+\.xml$/.test(name));
  const xml = (await Promise.all(parts.map((name) => zip.file(name)!.async('string')))).join('');
  assert.ok(xml.includes('Northstar') && xml.includes('<c:chart>'), 'the footer and the charts are in the file');
  return new Set([...xml.matchAll(/<a:latin typeface="([^"+]+)"/g)].map((m) => m[1]));
}

test('"Keep original fonts" leaves every text as it is', async () => {
  const fonts = await fontsInFile(null);
  for (const font of ['Arial', 'Georgia', 'Verdana', 'Calibri']) assert.ok(fonts.has(font), font);
});

test('the deck font is the only font on slides, in tables, in charts and in the footer', async () => {
  assert.deepEqual([...(await fontsInFile('Open Sans'))], ['Open Sans']);
});

test('a font picked in the editor is the font in the PowerPoint file', async () => {
  const fonts = await fontsInFile(null, [...elements, ...FONT_CHOICES.map((font) => text(font, font))]);
  for (const font of FONT_CHOICES) assert.ok(fonts.has(font), font);
});
