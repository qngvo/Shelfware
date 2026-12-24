import { round2 } from './convertUtils.ts';
import { sanitizeExportSettings } from './exportSettings.ts';
import type {
  AspectRatioKey,
  BorderStyle,
  ConversionOptions,
  ExportSettings,
  ExtractionWarning,
  SlideData,
  SlideElement,
  TableCellData,
  TextElement,
} from './types.ts';

/** The converted slides with every edit the user made. Without it, reopening a deck would start over. */
export interface DeckWork {
  slides: SlideData[];
  warnings: ExtractionWarning[];
  detectedSlideSize: { width: number; height: number } | null;
}

export interface SavedDeckRecord {
  id: string;
  title: string;
  html: string;
  aspectRatio: AspectRatioKey;
  slideCount: number;
  options: ConversionOptions;
  work?: DeckWork;
  updatedAt: number;
  createdAt: number;
}

/** What is open in the converter right now, so a refresh continues where the user stopped. */
export interface StoredDraft {
  html: string;
  deckTitle: string;
  options: ConversionOptions;
  activeDeckId: string | null;
  work?: DeckWork;
}

export interface BrandKitRecord {
  id: string;
  name: string;
  settings: ExportSettings;
  updatedAt: number;
  createdAt: number;
}

/** What the user copied last. The clipboard of the computer gets only the ticket, never the objects. */
export interface CopiedObjects {
  ticket: string;
  objects: SlideElement[];
}

/** A place that keeps values by name. `update` reads and writes as one step, so two tabs cannot lose each other's work. */
export interface ValueStore {
  read(key: string): Promise<unknown>;
  update(key: string, change: (current: unknown) => unknown): Promise<void>;
}

/**
 * Storage-agnostic repository contract so browser persistence can be swapped
 * cleanly for a server later without rewriting UI components.
 */
export interface ConverterRepository {
  listDecks(): Promise<SavedDeckRecord[]>;
  saveDeck(deck: SavedDeckRecord): Promise<SavedDeckRecord>;
  deleteDeck(id: string): Promise<void>;
  listBrandKits(): Promise<BrandKitRecord[]>;
  saveBrandKit(kit: BrandKitRecord): Promise<BrandKitRecord>;
  deleteBrandKit(id: string): Promise<void>;
  loadDraft(): Promise<StoredDraft | null>;
  saveDraft(draft: StoredDraft): Promise<void>;
  saveCopied(copied: CopiedObjects): Promise<void>;
  /** null: this ticket is not from the last copy. */
  loadCopied(ticket: string): Promise<SlideElement[] | null>;
}

const DECKS_KEY = 'decks';
const BRAND_KITS_KEY = 'brand-kits';
const DRAFT_KEY = 'draft';
const COPIED_KEY = 'copied';

export const DEFAULT_OPTIONS: ConversionOptions = {
  aspectRatio: '16:9',
  splitMode: 'auto',
  preserveSvgs: true,
  convertDivTables: true,
  diagramMode: 'auto',
  unparsedChartFallback: 'blank',
  skipHidden: true,
  includeNotes: true,
  scaleText: 1,
  paddingPx: 0,
  // Sends a picture of every opened slide to Google and applies its fixes. Off until the user decides otherwise.
  autoQaQc: false,
};

export function generateRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function sortByUpdatedDesc<T extends { updatedAt: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function upsertById<T extends { id: string; updatedAt: number }>(items: T[], record: T): T[] {
  const idx = items.findIndex((item) => item.id === record.id);
  const next = idx === -1 ? [record, ...items] : items.map((item, i) => (i === idx ? record : item));
  return sortByUpdatedDesc(next);
}

/** How decks saved until 2026-12-22 hold a table: plain text, and one line above and below each cell. */
interface OldTableLook {
  borderColor?: string;
  borderWidthPt?: number;
}
type OldTableCell = Omit<TableCellData, 'runs' | 'borders' | 'paddingPt' | 'lineSpacingPt'> &
  OldTableLook & { paddingPt?: TableCellData['paddingPt']; lineHeight?: number };

function upgradeCell(cell: TableCellData | OldTableCell, table: OldTableLook): TableCellData {
  if ('runs' in cell) return cell;
  const { borderColor, borderWidthPt, lineHeight, ...kept } = cell;
  const line: BorderStyle = {
    color: borderColor ?? table.borderColor ?? 'CBD5E1',
    alpha: 1,
    widthPt: borderWidthPt ?? table.borderWidthPt ?? 0.75,
    dash: 'solid',
  };
  const lines = cell.text ? cell.text.split('\n') : [];
  return {
    ...kept,
    runs: lines.map((text, i) => ({
      text,
      bold: cell.bold,
      italic: cell.italic,
      ...(i < lines.length - 1 ? { breakLine: true } : {}),
    })),
    borders: { top: line, bottom: line },
    paddingPt: cell.paddingPt ?? { top: 5, right: 7, bottom: 5, left: 7 },
    lineSpacingPt: lineHeight ? round2(lineHeight * cell.fontSizePt) : undefined,
    isHeader: Boolean(cell.isHeader),
  };
}

/** How decks saved until 2026-12-24 hold a bullet: one for the full box. The slide showed it on the first line only. */
type OldTextBox = TextElement & { bullet?: 'bullet' | 'number' | false; indentLevel?: number; isList?: boolean; uppercase?: boolean };

function upgradeTextBox(el: OldTextBox): TextElement {
  const { bullet, ...kept } = el;
  for (const unused of ['indentLevel', 'isList', 'uppercase'] as const) delete kept[unused];
  if (!bullet) return kept;
  const hangPt = bullet === 'number' ? 16 : 14;
  return {
    ...kept,
    paragraph: { bullet: bullet === 'number' ? { numbers: '1', hangPt } : { sign: '•', hangPt }, leftPt: hangPt },
    runs: el.runs.map((run) => (run.breakLine ? { ...run, paragraph: 'same' } : run)),
  };
}

/** Decks are upgraded each time they are read, so an old deck opens and nothing saved is rewritten behind the user's back. */
function upgradeElement(el: SlideElement): SlideElement {
  if (el.kind === 'text') return upgradeTextBox(el);
  if (el.kind !== 'table') return el;
  return { ...el, rows: el.rows.map((row) => row.map((cell) => upgradeCell(cell, el as OldTableLook))) };
}

function sanitizeWork(raw: unknown): DeckWork | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const work = raw as Partial<DeckWork>;
  if (!Array.isArray(work.slides) || work.slides.length === 0) return undefined;
  return {
    slides: work.slides.map((slide) => ({ ...slide, elements: slide.elements.map(upgradeElement) })),
    warnings: Array.isArray(work.warnings) ? work.warnings : [],
    detectedSlideSize: work.detectedSlideSize ?? null,
  };
}

function sanitizeOptions(raw: unknown, aspectRatio: AspectRatioKey): ConversionOptions {
  return { ...DEFAULT_OPTIONS, aspectRatio, ...(raw && typeof raw === 'object' ? raw : {}) };
}

export function sanitizeDeckRecord(raw: unknown): SavedDeckRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SavedDeckRecord>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.html !== 'string') return null;
  const aspectRatio: AspectRatioKey =
    r.aspectRatio === '16:10' || r.aspectRatio === '4:3' ? r.aspectRatio : '16:9';
  const now = Date.now();
  return {
    id: r.id,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Untitled presentation',
    html: r.html,
    aspectRatio,
    slideCount: typeof r.slideCount === 'number' && Number.isFinite(r.slideCount) ? Math.max(0, Math.round(r.slideCount)) : 1,
    options: sanitizeOptions(r.options, aspectRatio),
    work: sanitizeWork(r.work),
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : now,
  };
}

export function sanitizeBrandKitRecord(raw: unknown): BrandKitRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<BrandKitRecord>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  const now = Date.now();
  return {
    id: r.id,
    name: r.name.trim().slice(0, 60),
    settings: sanitizeExportSettings(r.settings),
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : now,
  };
}

function sanitizeDraft(raw: unknown): StoredDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const draft = raw as Partial<StoredDraft>;
  if (typeof draft.html !== 'string') return null;
  return {
    html: draft.html,
    deckTitle: typeof draft.deckTitle === 'string' ? draft.deckTitle : '',
    options: sanitizeOptions(draft.options, '16:9'),
    activeDeckId: typeof draft.activeDeckId === 'string' ? draft.activeDeckId : null,
    work: sanitizeWork(draft.work),
  };
}

function readList<T>(raw: unknown, sanitize: (item: unknown) => T | null): T[] {
  return Array.isArray(raw) ? raw.map(sanitize).filter((item): item is T => item !== null) : [];
}

export function createRepository(store: ValueStore): ConverterRepository {
  return {
    async listDecks() {
      return sortByUpdatedDesc(readList(await store.read(DECKS_KEY), sanitizeDeckRecord));
    },
    async saveDeck(deck) {
      const record = sanitizeDeckRecord({ ...deck, updatedAt: Date.now() });
      if (!record) throw new Error('Invalid deck record.');
      await store.update(DECKS_KEY, (raw) => upsertById(readList(raw, sanitizeDeckRecord), record));
      return record;
    },
    async deleteDeck(id) {
      await store.update(DECKS_KEY, (raw) => readList(raw, sanitizeDeckRecord).filter((d) => d.id !== id));
    },
    async listBrandKits() {
      return sortByUpdatedDesc(readList(await store.read(BRAND_KITS_KEY), sanitizeBrandKitRecord));
    },
    async saveBrandKit(kit) {
      const record = sanitizeBrandKitRecord({ ...kit, updatedAt: Date.now() });
      if (!record) throw new Error('Invalid brand kit name.');
      await store.update(BRAND_KITS_KEY, (raw) => upsertById(readList(raw, sanitizeBrandKitRecord), record));
      return record;
    },
    async deleteBrandKit(id) {
      await store.update(BRAND_KITS_KEY, (raw) => readList(raw, sanitizeBrandKitRecord).filter((k) => k.id !== id));
    },
    async loadDraft() {
      return sanitizeDraft(await store.read(DRAFT_KEY));
    },
    async saveDraft(draft) {
      await store.update(DRAFT_KEY, () => draft);
    },
    async saveCopied(copied) {
      await store.update(COPIED_KEY, () => copied);
    },
    async loadCopied(ticket) {
      const copied = (await store.read(COPIED_KEY)) as Partial<CopiedObjects> | undefined;
      return copied?.ticket === ticket && Array.isArray(copied.objects) ? copied.objects.map(upgradeElement) : null;
    },
  };
}

/** The browser's own database. It holds decks with pictures; the simpler localStorage stops at about 5 MB. */
function createBrowserStore(): ValueStore {
  let opening: Promise<IDBDatabase> | null = null;
  const open = () => {
    opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('shelfware-converter', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('values');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        opening = null;
        reject(request.error);
      };
    });
    return opening;
  };
  return {
    async read(key) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const request = db.transaction('values').objectStore('values').get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    },
    async update(key, change) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction('values', 'readwrite');
        const values = transaction.objectStore('values');
        const request = values.get(key);
        request.onsuccess = () => values.put(change(request.result), key);
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('Saving was stopped.'));
        transaction.onerror = () => reject(transaction.error);
      });
    },
  };
}

let activeRepository: ConverterRepository | null = null;

export function getActiveRepository(): ConverterRepository {
  activeRepository ??= createRepository(createBrowserStore());
  return activeRepository;
}
