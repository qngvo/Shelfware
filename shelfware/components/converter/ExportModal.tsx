import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  Maximize2,
  PanelBottom,
  RotateCcw,
  Sparkles,
  SquareSplitHorizontal,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { ASPECT_PRESETS, sanitizeExportFilename } from '@/lib/converter/convertUtils';
import {
  DEFAULT_FONT_MAPPING,
  FONT_ROLE_CHOICES,
  TRANSITION_OPTIONS,
  TRANSITION_SPEED_OPTIONS,
  getTransitionSummaryLabel,
  normalizeHexColor,
  resolveExportSlideIndices,
  type ExportScope,
} from '@/lib/converter/exportSettings';
import type { BrandKitRecord } from '@/lib/converter/storageRepository';
import type {
  AspectRatioKey,
  ExportSettings,
  FontMappingSettings,
  SlideData,
  SlideTransitionType,
} from '@/lib/converter/types';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmExport: (scope: ExportScope, rangeInput: string) => void;
  isExporting: boolean;
  deckTitle: string;
  onChangeDeckTitle: (title: string) => void;
  aspectRatio: AspectRatioKey;
  slides: SlideData[];
  activeSlideIndex: number;
  includeNotes: boolean;
  onChangeIncludeNotes: (value: boolean) => void;
  settings: ExportSettings;
  onChangeSettings: (next: ExportSettings) => void;
  brandKits: BrandKitRecord[];
  onSaveBrandKit: (name: string, settings: ExportSettings) => Promise<string | void> | string | void;
  onDeleteBrandKit: (id: string) => Promise<void> | void;
  exportError: string | null;
}

type ModalTab = 'transitions' | 'fonts' | 'footer';

const FONT_ROLE_META: Array<{
  key: keyof FontMappingSettings;
  label: string;
  sample: string;
  fallbackFamily: string;
}> = [
  {
    key: 'sans',
    label: 'Body & UI sans-serif',
    sample: 'Quarterly revenue grew 24% across all regions.',
    fallbackFamily: 'sans-serif',
  },
  {
    key: 'display',
    label: 'Headings & display',
    sample: 'Strategic Roadmap 2027',
    fallbackFamily: 'sans-serif',
  },
  {
    key: 'serif',
    label: 'Serif accents & quotes',
    sample: 'Clarity compounds across every decision.',
    fallbackFamily: 'serif',
  },
  {
    key: 'mono',
    label: 'Code & monospace',
    sample: 'ARR +24.8%  |  NRR 118%',
    fallbackFamily: 'monospace',
  },
];

function renderTransitionIcon(type: SlideTransitionType) {
  switch (type) {
    case 'fade':
      return <Sparkles className="h-4 w-4" />;
    case 'push':
      return <ArrowLeft className="h-4 w-4" />;
    case 'wipe':
      return <Layers className="h-4 w-4" />;
    case 'cover':
      return <PanelBottom className="h-4 w-4" />;
    case 'split':
      return <SquareSplitHorizontal className="h-4 w-4" />;
    case 'zoom':
      return <Maximize2 className="h-4 w-4" />;
    default:
      return <X className="h-4 w-4 opacity-50" />;
  }
}

function rasterizeLogoFileToPngDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected logo file.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Invalid image file.'));
        return;
      }
      // Always normalize to compact PNG data URL for rock-solid PowerPoint compatibility
      const img = new Image();
      img.onload = () => {
        const maxDim = 160;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || maxDim, img.naturalHeight || maxDim));
        const w = Math.max(1, Math.round((img.naturalWidth || 64) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 64) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Unsupported logo format. Try a PNG, JPG, or SVG file.'));
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function ExportModal({
  open,
  onClose,
  onConfirmExport,
  isExporting,
  deckTitle,
  onChangeDeckTitle,
  aspectRatio,
  slides,
  activeSlideIndex,
  includeNotes,
  onChangeIncludeNotes,
  settings,
  onChangeSettings,
  brandKits,
  onSaveBrandKit,
  onDeleteBrandKit,
  exportError,
}: ExportModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('transitions');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [exportScope, setExportScope] = useState<ExportScope>('included');
  const [rangeInput, setRangeInput] = useState<string>('');
  const [selectedKitId, setSelectedKitId] = useState<string>('');
  const [showSaveKit, setShowSaveKit] = useState<boolean>(false);
  const [newKitName, setNewKitName] = useState<string>('');
  const logoInputRef = useRef<HTMLInputElement>(null);

  if (open && !rangeInput && slides.length > 0) {
    setRangeInput(slides.length === 1 ? '1' : `1-${slides.length}`);
  }

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        if (showSaveKit) setShowSaveKit(false);
        else onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, isExporting, showSaveKit, onClose]);

  if (!open) return null;

  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const includedSlidesCount = slides.filter((s) => !s.excluded).length;
  const resolved = resolveExportSlideIndices(slides, exportScope, activeSlideIndex, rangeInput);
  const exportCount = resolved.indices.length;
  const canExport = !isExporting && !resolved.error && exportCount > 0;
  const outputFilename = sanitizeExportFilename(deckTitle);
  const transitionSummary = getTransitionSummaryLabel(settings.transition);
  const footerTextHex = `#${normalizeHexColor(settings.footer.textColor, '64748B')}`;
  const footerAccentHex = `#${normalizeHexColor(settings.footer.accentColor, 'CBD5E1')}`;

  const handleSaveKitSubmit = async () => {
    const trimmed = newKitName.trim();
    if (!trimmed) return;
    const savedId = await onSaveBrandKit(trimmed, settings);
    if (typeof savedId === 'string' && savedId) {
      setSelectedKitId(savedId);
    }
    setNewKitName('');
    setShowSaveKit(false);
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    if (!file.type.startsWith('image/')) {
      setLogoError('Please choose a PNG, JPG, or SVG image.');
      return;
    }
    try {
      const pngDataUrl = await rasterizeLogoFileToPngDataUrl(file);
      onChangeSettings({
        ...settings,
        footer: { ...settings.footer, enabled: true, logoDataUrl: pngDataUrl },
      });
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to load logo.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-3.5 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <h2 id="export-modal-title" className="font-display text-base font-bold text-slate-900">
              Export settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {exportCount} of {slides.length} {slides.length === 1 ? 'slide' : 'slides'} selected · {preset.key} ({preset.widthIn}&quot; × {preset.heightIn}&quot;)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            aria-label="Close export settings"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Brand Kits Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <label htmlFor="brand-kit-select" className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
              Brand kit
            </label>
            <select
              id="brand-kit-select"
              value={selectedKitId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedKitId(id);
                const found = brandKits.find((k) => k.id === id);
                if (found) onChangeSettings(found.settings);
              }}
              className="min-w-[140px] max-w-[220px] rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
            >
              <option value="">
                {brandKits.length === 0 ? 'No saved kits yet' : 'Custom / unsaved'}
              </option>
              {brandKits.map((kit) => (
                <option key={kit.id} value={kit.id}>
                  {kit.name}
                </option>
              ))}
            </select>
            {selectedKitId && (
              <button
                type="button"
                aria-label="Delete selected brand kit"
                onClick={() => {
                  const id = selectedKitId;
                  setSelectedKitId('');
                  void onDeleteBrandKit(id);
                }}
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {showSaveKit ? (
            <div className="flex items-center gap-1.5">
              <label htmlFor="new-brand-kit-name" className="sr-only">
                Brand kit name
              </label>
              <input
                id="new-brand-kit-name"
                type="text"
                autoFocus
                value={newKitName}
                onChange={(e) => setNewKitName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveKitSubmit();
                  }
                }}
                placeholder="e.g. Corporate Q4"
                className="w-36 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={!newKitName.trim()}
                onClick={() => void handleSaveKitSubmit()}
                className="rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-45"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSaveKit(false);
                  setNewKitName('');
                }}
                className="rounded-md px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowSaveKit(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-blue-700" />
              <span>Save as kit</span>
            </button>
          )}
        </div>

        {/* Tab Bar */}
        <div
          role="tablist"
          aria-label="Export setting sections"
          className="flex gap-0.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3 pt-2.5 sm:gap-1 sm:px-5"
        >
          {(
            [
              { id: 'transitions', label: 'Transitions', icon: Sparkles },
              { id: 'fonts', label: 'Font mapping', icon: Type },
              { id: 'footer', label: 'Master footer', icon: PanelBottom },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-t-lg border border-b-0 px-2.5 py-2 text-[11px] font-semibold transition-colors whitespace-nowrap sm:gap-1.5 sm:px-3 sm:text-xs ${
                  active
                    ? 'border-slate-200 bg-white text-slate-900 -mb-px pb-[9px]'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="studio-scroll flex-1 overflow-y-auto px-3.5 py-4 sm:px-5 sm:py-5">
          {exportError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
            >
              {exportError}
            </div>
          )}

          {activeTab === 'transitions' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">Slide transition effect</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Applied across {exportCount || includedSlidesCount} exported {(exportCount || includedSlidesCount) === 1 ? 'slide' : 'slides'} as native PowerPoint transitions.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TRANSITION_OPTIONS.map((opt) => {
                    const selected = settings.transition.type === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          onChangeSettings({
                            ...settings,
                            transition: { ...settings.transition, type: opt.id },
                          })
                        }
                        className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                          selected
                            ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className={selected ? 'text-blue-700' : 'text-slate-500'}>
                          {renderTransitionIcon(opt.id)}
                        </span>
                        <span className="text-xs font-semibold">{opt.label}</span>
                        <span className="text-[11px] text-slate-500 leading-tight">{opt.description}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-900">
                    Transition speed
                  </span>
                  <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    {TRANSITION_SPEED_OPTIONS.map((spd) => {
                      const active = settings.transition.speed === spd.id;
                      return (
                        <button
                          key={spd.id}
                          type="button"
                          disabled={settings.transition.type === 'none'}
                          onClick={() =>
                            onChangeSettings({
                              ...settings,
                              transition: { ...settings.transition, speed: spd.id },
                            })
                          }
                          className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {spd.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="export-auto-advance"
                    className="mb-1.5 block text-xs font-semibold text-slate-900"
                  >
                    Auto-advance after (seconds)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="export-auto-advance"
                      type="number"
                      min={0}
                      max={120}
                      step={0.5}
                      value={settings.transition.advanceAfterSec}
                      onChange={(e) => {
                        const num = parseFloat(e.target.value);
                        onChangeSettings({
                          ...settings,
                          transition: {
                            ...settings.transition,
                            advanceAfterSec: Number.isFinite(num) ? Math.max(0, Math.min(120, num)) : 0,
                          },
                        });
                      }}
                      className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                    <span className="text-[11px] text-slate-500">
                      {settings.transition.advanceAfterSec > 0 ? 'Also advances on click' : '0 = click only'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'fonts' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Default PowerPoint font mappings</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Remap detected web font families to consistent PowerPoint fonts across every slide and table cell.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({
                      ...settings,
                      fontMapping: { ...DEFAULT_FONT_MAPPING },
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset defaults
                </button>
              </div>

              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {FONT_ROLE_META.map((role) => {
                  const selectedFont = settings.fontMapping[role.key];
                  return (
                    <div
                      key={role.key}
                      className="grid grid-cols-1 gap-2 p-3.5 sm:grid-cols-[190px_1fr] sm:items-center sm:gap-4"
                    >
                      <div className="space-y-1">
                        <label
                          htmlFor={`font-map-${role.key}`}
                          className="block text-xs font-semibold text-slate-800"
                        >
                          {role.label}
                        </label>
                        <select
                          id={`font-map-${role.key}`}
                          value={selectedFont}
                          onChange={(e) =>
                            onChangeSettings({
                              ...settings,
                              fontMapping: {
                                ...settings.fontMapping,
                                [role.key]: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {FONT_ROLE_CHOICES[role.key].map((font) => (
                            <option key={font} value={font}>
                              {font}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        <span
                          style={{
                            fontFamily: `"${selectedFont}", ${role.fallbackFamily}`,
                          }}
                          className="block truncate text-sm text-slate-900"
                        >
                          {role.sample}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          Exports as {selectedFont}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'footer' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.footer.enabled}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        footer: { ...settings.footer, enabled: e.target.checked },
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-700"
                  />
                  <span className="text-xs">
                    <span className="block font-semibold text-slate-900">
                      Apply custom master footer branding
                    </span>
                    <span className="text-slate-500">
                      Adds a native PowerPoint Slide Master footer across exported slides.
                    </span>
                  </span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!settings.footer.enabled}
                    checked={settings.footer.skipFirstSlide}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        footer: { ...settings.footer, skipFirstSlide: e.target.checked },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 accent-blue-700 disabled:opacity-45"
                  />
                  <span className={settings.footer.enabled ? '' : 'opacity-45'}>Skip title slide</span>
                </label>
              </div>

              <div className={`space-y-4 ${settings.footer.enabled ? '' : 'opacity-55'}`}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="footer-left-text"
                      className="mb-1 block text-xs font-semibold text-slate-800"
                    >
                      Left brand text
                    </label>
                    <input
                      id="footer-left-text"
                      type="text"
                      disabled={!settings.footer.enabled}
                      value={settings.footer.leftText}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          footer: { ...settings.footer, leftText: e.target.value },
                        })
                      }
                      placeholder="e.g. Northstar Corp · Q4 Review"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="footer-center-text"
                      className="mb-1 block text-xs font-semibold text-slate-800"
                    >
                      Center label
                    </label>
                    <input
                      id="footer-center-text"
                      type="text"
                      disabled={!settings.footer.enabled}
                      value={settings.footer.centerText}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          footer: { ...settings.footer, centerText: e.target.value },
                        })
                      }
                      placeholder="e.g. Confidential"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="footer-font-size"
                      className="mb-1 block text-[11px] font-semibold text-slate-700"
                    >
                      Font size (pt)
                    </label>
                    <input
                      id="footer-font-size"
                      type="number"
                      min={7}
                      max={14}
                      disabled={!settings.footer.enabled}
                      value={settings.footer.fontSizePt}
                      onChange={(e) => {
                        const v = parseInt(e.target.value, 10);
                        onChangeSettings({
                          ...settings,
                          footer: {
                            ...settings.footer,
                            fontSizePt: Number.isFinite(v) ? Math.max(7, Math.min(14, v)) : 9,
                          },
                        });
                      }}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="footer-text-color"
                      className="mb-1 block text-[11px] font-semibold text-slate-700"
                    >
                      Text color
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="footer-text-color"
                        type="color"
                        disabled={!settings.footer.enabled}
                        value={footerTextHex}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            footer: {
                              ...settings.footer,
                              textColor: e.target.value.replace('#', '').toUpperCase(),
                            },
                          })
                        }
                        className="h-8 w-8 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5 disabled:opacity-45"
                      />
                      <input
                        type="text"
                        aria-label="Footer text hex color"
                        disabled={!settings.footer.enabled}
                        value={settings.footer.textColor}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            footer: {
                              ...settings.footer,
                              textColor: e.target.value.replace('#', '').toUpperCase().slice(0, 6),
                            },
                          })
                        }
                        className="w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="footer-accent-color"
                      className="mb-1 block text-[11px] font-semibold text-slate-700"
                    >
                      Divider color
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="footer-accent-color"
                        type="color"
                        disabled={!settings.footer.enabled || !settings.footer.showDivider}
                        value={footerAccentHex}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            footer: {
                              ...settings.footer,
                              accentColor: e.target.value.replace('#', '').toUpperCase(),
                            },
                          })
                        }
                        className="h-8 w-8 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5 disabled:opacity-45"
                      />
                      <input
                        type="text"
                        aria-label="Footer divider hex color"
                        disabled={!settings.footer.enabled || !settings.footer.showDivider}
                        value={settings.footer.accentColor}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            footer: {
                              ...settings.footer,
                              accentColor: e.target.value.replace('#', '').toUpperCase().slice(0, 6),
                            },
                          })
                        }
                        className="w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col justify-center gap-1.5 pt-4">
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!settings.footer.enabled}
                        checked={settings.footer.showSlideNumber}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            footer: { ...settings.footer, showSlideNumber: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700"
                      />
                      <span>Slide #</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!settings.footer.enabled}
                        checked={settings.footer.showDivider}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            footer: { ...settings.footer, showDivider: e.target.checked },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700"
                      />
                      <span>Divider line</span>
                    </label>
                  </div>
                </div>

                {/* Brand Logo Upload */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {settings.footer.logoDataUrl ? (
                      <img
                        src={settings.footer.logoDataUrl}
                        alt="Uploaded brand logo preview"
                        className="h-7 w-7 rounded object-contain bg-slate-50 border border-slate-200 p-0.5"
                      />
                    ) : (
                      <ImagePlus className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800">
                        {settings.footer.logoDataUrl ? 'Footer brand logo attached' : 'Optional brand logo'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        PNG, JPG, or SVG — auto-sized for the bottom-left master footer.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        void handleLogoUpload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {settings.footer.logoDataUrl ? 'Replace' : 'Upload logo'}
                    </button>
                    {settings.footer.logoDataUrl && (
                      <button
                        type="button"
                        aria-label="Remove footer logo"
                        onClick={() =>
                          onChangeSettings({
                            ...settings,
                            footer: { ...settings.footer, logoDataUrl: undefined },
                          })
                        }
                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {logoError && (
                  <p role="alert" className="text-xs text-red-700">
                    {logoError}
                  </p>
                )}

                {/* Live Footer Preview */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-slate-600">
                    Live master footer preview
                  </span>
                  <div
                    data-testid="footer-preview-bar"
                    className="rounded-lg border border-slate-200 bg-white px-4 pt-5 pb-2.5 shadow-xs"
                  >
                    <div
                      className="grid grid-cols-3 items-center gap-2 pt-2"
                      style={{
                        borderTop: settings.footer.showDivider
                          ? `1px solid ${footerAccentHex}`
                          : '1px solid transparent',
                        fontFamily: `"${settings.fontMapping.sans}", Arial, sans-serif`,
                        fontSize: `${Math.max(9, Math.min(13, settings.footer.fontSizePt + 1))}px`,
                        color: footerTextHex,
                      }}
                    >
                      <div className="flex items-center gap-1.5 truncate text-left">
                        {settings.footer.logoDataUrl && (
                          <img
                            src={settings.footer.logoDataUrl}
                            alt=""
                            className="h-4 w-4 shrink-0 object-contain"
                          />
                        )}
                        <span className="truncate">
                          {settings.footer.leftText.trim() || (
                            <span className="italic opacity-45">Left brand text</span>
                          )}
                        </span>
                      </div>
                      <div className="truncate text-center">
                        {settings.footer.centerText.trim()}
                      </div>
                      <div className="text-right tabular-nums">
                        {settings.footer.showSlideNumber ? '2' : ''}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Bar */}
        <div className="space-y-3 border-t border-slate-200 bg-slate-50 px-3.5 py-3 sm:px-5 sm:py-3.5">
          {/* Slide Scope / Range Selector */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold text-slate-700">Slides</span>
              {(
                [
                  { id: 'included', label: `All included (${includedSlidesCount})` },
                  { id: 'current', label: `Current (#${activeSlideIndex + 1})` },
                  { id: 'range', label: 'Range' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={exportScope === opt.id}
                  onClick={() => setExportScope(opt.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    exportScope === opt.id
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {exportScope === 'range' && (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="export-slide-range" className="sr-only">
                    Slide range
                  </label>
                  <input
                    id="export-slide-range"
                    type="text"
                    value={rangeInput}
                    onChange={(e) => setRangeInput(e.target.value)}
                    placeholder={`e.g. 1-${Math.min(2, Math.max(1, slides.length))}`}
                    className={`w-28 rounded-md border bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:outline-none ${
                      resolved.error
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-slate-200 focus:border-blue-600'
                    }`}
                  />
                </div>
              )}
            </div>
            {resolved.error && (
              <span role="alert" className="text-[11px] font-medium text-red-700">
                {resolved.error}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1.5 min-w-0 sm:flex-1">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label htmlFor="export-filename-title" className="sr-only">
                  Export deck title
                </label>
                <input
                  id="export-filename-title"
                  type="text"
                  value={deckTitle}
                  onChange={(e) => onChangeDeckTitle(e.target.value)}
                  placeholder="Untitled presentation"
                  className="w-full sm:max-w-[200px] rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <span className="font-mono text-[11px] text-slate-500 truncate">
                  {outputFilename}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeNotes}
                    onChange={(e) => onChangeIncludeNotes(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700"
                  />
                  Speaker notes
                </label>
                <span>· {transitionSummary}</span>
                <span>· {settings.footer.enabled ? 'Master footer on' : 'No master footer'}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isExporting}
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canExport}
                onClick={() => onConfirmExport(exportScope, rangeInput)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-45 whitespace-nowrap"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>
                  {isExporting
                    ? 'Exporting…'
                    : `Export ${exportCount} ${exportCount === 1 ? 'slide' : 'slides'}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
