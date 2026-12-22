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
