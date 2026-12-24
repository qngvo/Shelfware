import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OPTIONS,
  createRepository,
  type BrandKitRecord,
  type SavedDeckRecord,
  type ValueStore,
} from './storageRepository.ts';
import { DEFAULT_EXPORT_SETTINGS } from './exportSettings.ts';
import type { SlideData } from './types.ts';

function createMemoryStore(): ValueStore {
  const map = new Map<string, unknown>();
  return {
    read: async (key) => structuredClone(map.get(key)),
    update: async (key, change) => {
      map.set(key, structuredClone(change(map.get(key))));
    },
  };
}

const deckA: SavedDeckRecord = {
  id: 'deck-a',
  title: 'Board Review',
  html: '<section class="slide"><h1>Board</h1></section>',
  aspectRatio: '16:9',
  slideCount: 1,
  options: DEFAULT_OPTIONS,
  createdAt: 100,
  updatedAt: 100,
};
const editedSlide: SlideData = {
  id: 's1',
  index: 0,
  title: 'Edited by hand',
  background: { color: 'FFFFFF' },
  elements: [],
};

test('repository saves, lists, updates, and deletes decks', async () => {
  const repo = createRepository(createMemoryStore());
  await repo.saveDeck(deckA);
  await repo.saveDeck({ ...deckA, id: 'deck-b', title: 'Sales Kickoff', slideCount: 3 });
  const listed = await repo.listDecks();
  assert.deepEqual(new Set(listed.map((d) => d.id)), new Set(['deck-a', 'deck-b']));

  await repo.saveDeck({ ...deckA, title: 'Board Review v2' });
  const afterUpdate = await repo.listDecks();
  assert.equal(afterUpdate.length, 2);
  assert.equal(afterUpdate.find((d) => d.id === 'deck-a')?.title, 'Board Review v2');

  await repo.deleteDeck('deck-b');
  assert.deepEqual((await repo.listDecks()).map((d) => d.id), ['deck-a']);
});

test('a saved deck keeps the edited slides, not only the original HTML', async () => {
  const repo = createRepository(createMemoryStore());
  await repo.saveDeck({ ...deckA, work: { slides: [editedSlide], warnings: [], detectedSlideSize: null } });
  const [deck] = await repo.listDecks();
  assert.equal(deck.work?.slides[0].title, 'Edited by hand');
});

test('the draft survives a refresh with its edits; a broken one is ignored', async () => {
  const store = createMemoryStore();
  const repo = createRepository(store);
  assert.equal(await repo.loadDraft(), null);
  await repo.saveDraft({
    html: deckA.html,
    deckTitle: 'Draft',
    options: DEFAULT_OPTIONS,
    activeDeckId: 'deck-a',
    work: { slides: [editedSlide], warnings: [], detectedSlideSize: { width: 1280, height: 720 } },
  });
  const draft = await repo.loadDraft();
  assert.equal(draft?.activeDeckId, 'deck-a');
  assert.equal(draft?.work?.slides[0].title, 'Edited by hand');

  await store.update('draft', () => ({ deckTitle: 'no html' }));
  assert.equal(await repo.loadDraft(), null);
});

test('repository manages brand kits and sanitizes settings', async () => {
  const repo = createRepository(createMemoryStore());
  const kit: BrandKitRecord = {
    id: 'kit-1',
    name: 'Northstar Brand',
    settings: {
      ...DEFAULT_EXPORT_SETTINGS,
      footer: {
        ...DEFAULT_EXPORT_SETTINGS.footer,
        enabled: true,
        leftText: 'Northstar',
        textColor: '#0f172a',
      },
    },
    createdAt: 100,
    updatedAt: 100,
  };

  const saved = await repo.saveBrandKit(kit);
  assert.equal(saved.settings.footer.textColor, '0F172A');
  assert.deepEqual((await repo.listBrandKits()).map((k) => k.name), ['Northstar Brand']);

  await repo.deleteBrandKit('kit-1');
  assert.equal((await repo.listBrandKits()).length, 0);
});

test('a deck saved with old tables opens with the same text, look and lines', async () => {
  const store = createMemoryStore();
  const old = { color: '111111', fontSizePt: 10, fontFace: 'Calibri', align: 'left', valign: 'middle', lineHeight: 1.5 };
  const table = {
    id: 't', kind: 'table', x: 1, y: 1, w: 4, h: 1, zIndex: 1, colWidthsIn: [2, 2], rowHeightsIn: [0.5], borderColor: 'CBD5E1', borderWidthPt: 0.75,
    rows: [[{ ...old, text: 'Net debt\nFY25', bold: true, borderColor: 'FF0000', borderWidthPt: 2 }, { ...old, text: '' }]],
  };
  const { convertDivTables: _, ...oldOptions } = DEFAULT_OPTIONS;
  void _;
  const work = { slides: [{ ...editedSlide, elements: [table] }], warnings: [], detectedSlideSize: null };
  await store.update('decks', () => [{ ...deckA, options: oldOptions, work }]);
  await store.update('draft', () => ({ html: deckA.html, options: oldOptions, work }));

  const repo = createRepository(store);
  const [deck] = await repo.listDecks();
  for (const opened of [deck, await repo.loadDraft()]) {
    assert.equal(opened?.options.convertDivTables, true);
    const element = opened?.work?.slides[0].elements[0];
    assert.ok(element?.kind === 'table');
    const [first, empty] = element.rows[0];
    assert.deepEqual(first.runs.map((run) => [run.text, run.bold, Boolean(run.breakLine)]), [['Net debt', true, true], ['FY25', true, false]]);
    assert.deepEqual(first.borders, {
      top: { color: 'FF0000', alpha: 1, widthPt: 2, dash: 'solid' },
      bottom: { color: 'FF0000', alpha: 1, widthPt: 2, dash: 'solid' },
    });
    assert.equal(first.lineSpacingPt, 15);
    assert.deepEqual(empty.runs, []);
    assert.equal(empty.borders.top?.color, 'CBD5E1');
    assert.deepEqual(empty.paddingPt, { top: 5, right: 7, bottom: 5, left: 7 });
  }

  // Saving and opening again changes nothing more
  await repo.saveDeck(deck);
  assert.deepEqual((await repo.listDecks())[0].work, deck.work);
});

test('copied objects are found with their ticket, and only the last ones', async () => {
  const repo = createRepository(createMemoryStore());
  const line = { id: 'l', kind: 'line', x: 0, y: 0, w: 1, h: 0, zIndex: 1, color: '000000', alpha: 1, widthPt: 1, orientation: 'horizontal', dash: 'solid' } as const;
  assert.equal(await repo.loadCopied('first'), null);
  await repo.saveCopied({ ticket: 'first', objects: [line] });
  assert.deepEqual(await repo.loadCopied('first'), [line]);
  await repo.saveCopied({ ticket: 'second', objects: [] });
  assert.equal(await repo.loadCopied('first'), null);
});

test('a bullet saved before 2026-12-24 opens as it looked: one sign, and the lines below it without one', async () => {
  const store = createMemoryStore();
  const old = (id: string, bullet: unknown, extra: object = {}) => ({
    id, kind: 'text', x: 1, y: 1, w: 4, h: 0.5, zIndex: 1, align: 'left', valign: 'top', fontFace: 'Arial', fontSizePt: 12, color: '111111', isList: true, ...extra,
    ...(bullet === undefined ? {} : { bullet }), runs: [{ text: 'First' }, { text: '', breakLine: true }, { text: 'second line' }],
  });
  const elements = [old('dot', 'bullet'), old('number', 'number'), old('none', false), old('plain', undefined)] as unknown as SlideData['elements'];
  await createRepository(store).saveDeck({ ...deckA, work: { slides: [{ ...editedSlide, elements }], warnings: [], detectedSlideSize: null } });

  const read = (await createRepository(store).listDecks())[0].work!.slides[0].elements;
  const looks = read.map((el) => (el.kind === 'text' ? [el.paragraph, el.runs[1].paragraph, 'bullet' in el, 'isList' in el] : null));
  assert.deepEqual(looks, [
    [{ bullet: { sign: '•', hangPt: 14 }, leftPt: 14 }, 'same', false, false],
    [{ bullet: { numbers: '1', hangPt: 16 }, leftPt: 16 }, 'same', false, false],
    [undefined, undefined, false, false],
    [undefined, undefined, false, false],
  ]);
});
