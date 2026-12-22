import { Copy, FolderOpen, Plus, Save, Trash2, Upload } from 'lucide-react';
import { ASPECT_PRESETS } from '@/lib/converter/convertUtils';
import type { SavedDeckRecord } from '@/lib/converter/storageRepository';

interface DecksViewProps {
  decks: SavedDeckRecord[];
  activeDeckId: string | null;
  currentDeckTitle: string;
  hasActiveSlides: boolean;
  onSaveCurrentDeck: () => void;
  onOpenDeck: (deck: SavedDeckRecord) => void;
  onDuplicateDeck: (deck: SavedDeckRecord) => void;
  onDeleteDeck: (id: string) => void;
  onUploadNew: () => void;
}

function formatRelativeDate(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function DecksView({
  decks,
  activeDeckId,
  currentDeckTitle,
  hasActiveSlides,
  onSaveCurrentDeck,
  onOpenDeck,
  onDuplicateDeck,
  onDeleteDeck,
  onUploadNew,
}: DecksViewProps) {
  return (
    <div className="studio-scroll flex-1 overflow-y-auto bg-[#f4f6f9] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Saved decks
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Stored locally in this browser so you can switch between projects anytime.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasActiveSlides && (
              <button
                type="button"
                onClick={onSaveCurrentDeck}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5 text-blue-700" />
                <span>Save &ldquo;{currentDeckTitle.trim() || 'Untitled'}&rdquo;</span>
              </button>
            )}
            <button
              type="button"
              onClick={onUploadNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload HTML</span>
            </button>
          </div>
        </div>

        {decks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
              <FolderOpen className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              No saved decks yet
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-600">
              Save your current presentation to keep multiple converted HTML decks ready for quick edits and export.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {hasActiveSlides && (
                <button
                  type="button"
                  onClick={onSaveCurrentDeck}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Save current deck</span>
                </button>
              )}
              <button
                type="button"
                onClick={onUploadNew}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload HTML</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {decks.map((deck) => {
              const preset = ASPECT_PRESETS[deck.aspectRatio] || ASPECT_PRESETS['16:9'];
              const isCurrent = deck.id === activeDeckId;
              return (
                <article
                  key={deck.id}
                  className={`flex flex-col justify-between rounded-xl border bg-white p-4 transition-colors ${
                    isCurrent
                      ? 'border-blue-600 ring-1 ring-blue-600/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-display text-sm font-bold text-slate-900 line-clamp-2">
                        {deck.title}
                      </h2>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 tabular-nums">
                        {preset.key}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                      <span>
                        {deck.slideCount} {deck.slideCount === 1 ? 'slide' : 'slides'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Updated {formatRelativeDate(deck.updatedAt)}</span>
                      {isCurrent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-blue-700">Active</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => onOpenDeck(deck)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Open</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Duplicate deck "${deck.title}"`}
                        onClick={() => onDuplicateDeck(deck)}
                        className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete deck "${deck.title}"`}
                        onClick={() => onDeleteDeck(deck.id)}
                        className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
