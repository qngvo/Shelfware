import { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bold,
  BringToFront,
  CircleDashed,
  Eye,
  EyeOff,
  Group,
  Image as ImageIcon,
  Italic,
  Layers,
  Minus,
  PanelRightClose,
  SendToBack,
  Square,
  Table as TableIcon,
  Trash2,
  Type,
  Ungroup,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { round2 } from '@/lib/converter/convertUtils';
import type { AlignAction, AlignTarget, DistributeAction } from '@/lib/converter/editorUtils';
import { FONT_CHOICES, FONT_GROUPS } from '@/lib/converter/fonts';
import { canGroup, canUngroup, selectedUnits } from '@/lib/converter/groups';
import { isPie, pieWarnings } from '@/lib/converter/pieChart';
import { COMMANDS, keysOf, type Command } from '@/lib/converter/shortcuts';
import { placeOf, type OrderChange } from '@/lib/converter/slideObjects';
import type { ChartElement, ChartKind, SlideData, SlideElement } from '@/lib/converter/types';
import { NumberField } from './NumberField';

interface ElementInspectorProps {
  slide: SlideData;
  selectedElementIds: string[];
  onSelectElement: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectAll: () => void;
  /** Quick changes of the same `field`, such as letters or shades of a color, are one step for Undo. */
  onUpdateElement: (elementId: string, updater: (el: SlideElement) => SlideElement, field?: string) => void;
  onDeleteElement: (elementId: string) => void;
  onDeleteSelected: () => void;
  onAlignSelected: (action: AlignAction, target: AlignTarget) => void;
  onDistributeSelected: (axis: DistributeAction) => void;
  onAutoAlignAndDistribute: () => void;
  onChangeOrder: (change: OrderChange) => void;
  onGroup: (command: GroupCommand) => void;
  onCollapse?: () => void;
}

export type GroupCommand = Extract<Command, 'group' | 'ungroup'>;
export const GROUP_ICONS: Record<GroupCommand, LucideIcon> = { group: Group, ungroup: Ungroup };

/** From the front to the back. The right-click menu has the same commands with the same icons. */
export const ORDER_ICONS: Record<OrderChange, LucideIcon> = {
  toFront: BringToFront,
  forward: ArrowUp,
  backward: ArrowDown,
  toBack: SendToBack,
};

const CHART_TYPE_OPTIONS: Array<{ value: ChartKind; label: string }> = [
  { value: 'col', label: 'Column' },
  { value: 'bar', label: 'Bar (Horizontal)' },
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' },
  { value: 'pie', label: 'Pie' },
  { value: 'doughnut', label: 'Doughnut' },
];

/** A name and its buttons, at the bottom of the panel. */
function CommandRow<C extends Command>({
  name,
  icons,
  isDisabled,
  onRun,
}: {
  name: string;
  icons: Record<C, LucideIcon>;
  isDisabled?: (command: C) => boolean;
  onRun: (command: C) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-semibold text-slate-800">{name}</span>
      <div role="group" aria-label={name} className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
        {(Object.keys(icons) as C[]).map((command) => {
          const Icon: LucideIcon = icons[command];
          const { label } = COMMANDS[command];
          const keys = keysOf(command);
          return (
            <button
              key={command}
              type="button"
              aria-label={label}
              title={keys ? `${label} (${keys})` : label}
              disabled={isDisabled?.(command)}
              onClick={() => onRun(command)}
              className="flex items-center justify-center rounded-md px-2 py-1.5 text-slate-600 transition-colors hover:bg-white hover:text-blue-700 hover:shadow-xs disabled:pointer-events-none disabled:opacity-40"
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ChartValueInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

/**
 * A chart number. While the text is not a number yet (empty, or only a minus sign), the chart keeps
 * the number it has. Reading that text as 0 would put a figure in the deck that nobody typed.
 */
function ChartValueInput({ label, value, onChange }: ChartValueInputProps) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      step="any"
      aria-label={label}
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.target.value);
        const number = e.target.valueAsNumber;
        if (Number.isFinite(number)) onChange(number);
      }}
      onBlur={() => setTyped(null)}
      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
    />
  );
}

/** The slices of a pie need their names. Other charts need a legend only to tell series apart. */
function withChartType(chart: ChartElement, chartType: ChartKind): ChartElement {
  if (isPie(chartType) === isPie(chart.chartType)) return { ...chart, chartType };
  return { ...chart, chartType, showLegend: isPie(chartType) || chart.series.length > 1 };
}

function kindIcon(kind: SlideElement['kind']) {
  if (kind === 'text') return <Type className="h-3.5 w-3.5 shrink-0" />;
  if (kind === 'shape') return <Square className="h-3.5 w-3.5 shrink-0" />;
  if (kind === 'table') return <TableIcon className="h-3.5 w-3.5 shrink-0" />;
  if (kind === 'chart') return <BarChart3 className="h-3.5 w-3.5 shrink-0 text-sky-700" />;
  if (kind === 'blank') return <CircleDashed className="h-3.5 w-3.5 shrink-0 text-amber-600" />;
  if (kind === 'image') return <ImageIcon className="h-3.5 w-3.5 shrink-0" />;
  return <Minus className="h-3.5 w-3.5 shrink-0" />;
}

const ALIGN_BUTTONS: Array<{
  action: AlignAction;
  label: string;
  icon: typeof AlignStartVertical;
}> = [
  { action: 'left', label: 'Align left edges', icon: AlignStartVertical },
  { action: 'centerX', label: 'Align horizontal centers', icon: AlignCenterVertical },
  { action: 'right', label: 'Align right edges', icon: AlignEndVertical },
  { action: 'top', label: 'Align top edges', icon: AlignStartHorizontal },
  { action: 'centerY', label: 'Align vertical centers', icon: AlignCenterHorizontal },
  { action: 'bottom', label: 'Align bottom edges', icon: AlignEndHorizontal },
];

function AlignDistributePanel({
  selectionCount,
  onAlign,
  onDistribute,
  onAutoAlignAndDistribute,
}: {
  selectionCount: number;
  onAlign: (action: AlignAction, target: AlignTarget) => void;
  onDistribute: (axis: DistributeAction) => void;
  onAutoAlignAndDistribute: () => void;
}) {
  const isMulti = selectionCount >= 2;
  const canDistribute = selectionCount >= 3;
  const [target, setTarget] = useState<AlignTarget>('selection');
  const effectiveTarget: AlignTarget = isMulti ? target : 'slide';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800">
          Align &amp; Distribute
        </span>
        {isMulti ? (
          <div className="flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-medium">
            {(['selection', 'slide'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={target === mode}
                onClick={() => setTarget(mode)}
                className={`rounded px-1.5 py-0.5 capitalize transition-colors ${
                  target === mode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-[10px] text-slate-400">To slide</span>
        )}
      </div>

      <button
        type="button"
        onClick={onAutoAlignAndDistribute}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
      >
        <Wand2 className="h-3.5 w-3.5" />
        <span>Auto-Align &amp; Distribute</span>
      </button>

      <div
        role="group"
        aria-label="Align edges and centers"
        className="grid grid-cols-6 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1"
      >
        {ALIGN_BUTTONS.map(({ action, label, icon: Icon }) => (
          <button
            key={action}
            type="button"
            aria-label={label}
            title={label}
            onClick={() => onAlign(action, effectiveTarget)}
            className="flex items-center justify-center rounded-md py-1.5 text-slate-600 transition-colors hover:bg-white hover:text-blue-700 hover:shadow-xs"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      {isMulti && (
        <div className="space-y-1">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!canDistribute}
              onClick={() => onDistribute('horizontal')}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <AlignHorizontalDistributeCenter className="h-3.5 w-3.5" />
              <span>Distribute H</span>
            </button>
            <button
              type="button"
              disabled={!canDistribute}
              onClick={() => onDistribute('vertical')}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <AlignVerticalDistributeCenter className="h-3.5 w-3.5" />
              <span>Distribute V</span>
            </button>
          </div>
          {!canDistribute && (
            <p className="text-[10px] text-slate-400">
              Select 3+ elements to distribute spacing evenly.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ElementInspector({
  slide,
  selectedElementIds,
  onSelectElement,
  onSelectAll,
  onUpdateElement,
  onDeleteElement,
  onDeleteSelected,
  onAlignSelected,
  onDistributeSelected,
  onAutoAlignAndDistribute,
  onChangeOrder,
  onGroup,
  onCollapse,
}: ElementInspectorProps) {
  const [layersChecklistMode, setLayersChecklistMode] = useState(false);
  const usesMouse = useRef(false);
  if (selectedElementIds.length === 0 && layersChecklistMode) {
    setLayersChecklistMode(false);
  }
  const selectedSet = new Set(selectedElementIds);
  const selectedElements = slide.elements.filter((e) => selectedSet.has(e.id));
  const selected = selectedElements.length === 1 ? selectedElements[0] : null;
  const visibleCount = slide.elements.filter((e) => !e.hidden).length;
  const isMultiSelected = selectedElements.length >= 2;
  /** A group is aligned as one object. */
  const unitCount = selectedUnits(slide.elements, selectedElementIds).length;
  const canDo: Record<GroupCommand, boolean> = {
    group: canGroup(slide.elements, selectedElementIds),
    ungroup: canUngroup(slide.elements, selectedElementIds),
  };
  const showLayersList =
    selectedElements.length === 0 || (layersChecklistMode && selectedElements.length > 0);

  return (
    <div
      className="flex h-full flex-col bg-white min-w-0 overflow-hidden"
      // A choice made with the mouse gives the keys back to the slide, as in PowerPoint. Else the next arrow
      // key would change the font again. With the keyboard, the list keeps the keys.
      onPointerDownCapture={() => {
        usesMouse.current = true;
      }}
      onKeyDownCapture={() => {
        usesMouse.current = false;
      }}
      onChange={(e) => {
        if (usesMouse.current && e.target instanceof HTMLSelectElement) e.target.blur();
      }}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-3">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 min-w-0">
          <Layers className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="truncate whitespace-nowrap">
            {isMultiSelected
              ? `${selectedElements.length} Selected`
              : selected && !layersChecklistMode
                ? 'Edit Element'
                : 'Slide Layers'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500 tabular-nums shrink-0">
          {selectedElements.length > 0 ? (
            <>
              {layersChecklistMode && selected && (
                <button
                  type="button"
                  onClick={() => setLayersChecklistMode(false)}
                  className="font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                >
                  Edit
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setLayersChecklistMode(false);
                  onSelectElement(null);
                }}
                className="font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                {layersChecklistMode ? 'Clear' : 'All layers'}
              </button>
            </>
          ) : (
            <>
              <span>{visibleCount} active</span>
              {visibleCount >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setLayersChecklistMode(false);
                    onSelectAll();
                  }}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  Select all
                </button>
              )}
            </>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Collapse layers panel"
              title="Collapse layers panel"
              className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {isMultiSelected && !showLayersList ? (
        <div className="studio-scroll flex-1 overflow-y-auto p-4 space-y-5">
          <AlignDistributePanel
            selectionCount={unitCount}
            onAlign={onAlignSelected}
            onDistribute={onDistributeSelected}
            onAutoAlignAndDistribute={onAutoAlignAndDistribute}
          />

          <div className="border-t border-slate-100 pt-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600">
                Selected layers ({selectedElements.length})
              </span>
              <button
                type="button"
                onClick={onDeleteSelected}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete all</span>
              </button>
            </div>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {selectedElements.map((el) => (
                <li key={el.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                  <span className="text-slate-400">{kindIcon(el.kind)}</span>
                  <span className="flex-1 truncate font-medium text-slate-800">
                    {el.label || el.kind}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${el.label || el.kind} from selection`}
                    onClick={() => onSelectElement(el.id, { additive: true })}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-500">
              Tip: Hold Shift and click elements on the slide to add or remove them.
            </p>
          </div>
        </div>
      ) : selected && !showLayersList ? (
        <div className="studio-scroll flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-slate-600">{kindIcon(selected.kind)}</span>
              <span className="text-sm font-semibold text-slate-900 truncate capitalize">
                {selected.kind}
                {selected.sourceTag ? ` (${selected.sourceTag})` : ''}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label={selected.hidden ? 'Show element' : 'Hide element'}
                onClick={() =>
                  onUpdateElement(selected.id, (el) => ({ ...el, hidden: !el.hidden }))
                }
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                {selected.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <button
                type="button"
                aria-label="Delete element"
                onClick={() => onDeleteElement(selected.id)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {selected.kind === 'text' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="inspector-font"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Font family
                  </label>
                  <select
                    id="inspector-font"
                    value={selected.fontFace}
                    onChange={(e) => {
                      const fontFace = e.target.value;
                      onUpdateElement(selected.id, (el) =>
                        el.kind === 'text'
                          ? {
                              ...el,
                              fontFace,
                              runs: el.runs.map((r) => ({ ...r, fontFace })),
                            }
                          : el
                      );
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {!FONT_CHOICES.includes(selected.fontFace) && (
                      <option value={selected.fontFace}>{selected.fontFace}</option>
                    )}
                    {FONT_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.fonts.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inspector-font-size"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Size (pt)
                  </label>
                  <NumberField
                    key={selected.id}
                    id="inspector-font-size"
                    min={6}
                    max={140}
                    step={0.5}
                    value={round2(selected.fontSizePt)}
                    onCommit={(fontSizePt) =>
                      onUpdateElement(
                        selected.id,
                        (el) =>
                          el.kind === 'text'
                            ? {
                                ...el,
                                fontSizePt,
                                runs: el.runs.map((r) => ({ ...r, fontSizePt })),
                              }
                            : el,
                        'font size'
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-3">
                <div className="shrink-0">
                  <span className="mb-1.5 block text-xs font-medium text-slate-600">Style</span>
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                    <button
                      type="button"
                      aria-label="Toggle bold"
                      onClick={() =>
                        onUpdateElement(selected.id, (el) =>
                          el.kind === 'text'
                            ? {
                                ...el,
                                bold: !el.bold,
                                runs: el.runs.map((r) => ({ ...r, bold: !el.bold || undefined })),
                              }
                            : el
                        )
                      }
                      className={`rounded-md p-1.5 transition-colors ${
                        selected.bold ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Toggle italic"
                      onClick={() =>
                        onUpdateElement(selected.id, (el) =>
                          el.kind === 'text'
                            ? {
                                ...el,
                                italic: !el.italic,
                                runs: el.runs.map((r) => ({ ...r, italic: !el.italic || undefined })),
                              }
                            : el
                        )
                      }
                      className={`rounded-md p-1.5 transition-colors ${
                        selected.italic ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="shrink-0">
                  <span className="mb-1.5 block text-xs font-medium text-slate-600">Alignment</span>
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                    {(['left', 'center', 'right'] as const).map((al) => (
                      <button
                        key={al}
                        type="button"
                        aria-label={`Align ${al}`}
                        onClick={() =>
                          onUpdateElement(selected.id, (el) =>
                            el.kind === 'text' ? { ...el, align: al } : el
                          )
                        }
                        className={`rounded-md p-1.5 transition-colors ${
                          selected.align === al
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {al === 'left' && <AlignLeft className="h-3.5 w-3.5" />}
                        {al === 'center' && <AlignCenter className="h-3.5 w-3.5" />}
                        {al === 'right' && <AlignRight className="h-3.5 w-3.5" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="shrink-0">
                  <label
                    htmlFor="inspector-text-color"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Color
                  </label>
                  <input
                    id="inspector-text-color"
                    type="color"
                    value={`#${selected.color}`}
                    onChange={(e) => {
                      const hex = e.target.value.replace('#', '').toUpperCase();
                      onUpdateElement(
                        selected.id,
                        (el) =>
                          el.kind === 'text'
                            ? {
                                ...el,
                                color: hex,
                                runs: el.runs.map((r) => ({ ...r, color: hex })),
                              }
                            : el,
                        'color'
                      );
                    }}
                    className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                </div>
              </div>
            </div>
          )}

          {selected.kind === 'shape' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="inspector-shape-fill"
                  className="text-xs font-medium text-slate-600"
                >
                  Fill color
                </label>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-slate-500">
                    {selected.fill ? `#${selected.fill.hex}` : 'None'}
                  </span>
                  <input
                    id="inspector-shape-fill"
                    type="color"
                    value={`#${selected.fill?.hex || 'FFFFFF'}`}
                    onChange={(e) => {
                      const hex = e.target.value.replace('#', '').toUpperCase();
                      onUpdateElement(
                        selected.id,
                        (el) =>
                          el.kind === 'shape'
                            ? { ...el, fill: { hex, alpha: el.fill?.alpha ?? 1 }, gradientDataUrl: undefined }
                            : el,
                        'fill'
                      );
                    }}
                    className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                </div>
              </div>
              {selected.border && (
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="inspector-shape-border"
                    className="text-xs font-medium text-slate-600"
                  >
                    Border color
                  </label>
                  <input
                    id="inspector-shape-border"
                    type="color"
                    value={`#${selected.border.color}`}
                    onChange={(e) => {
                      const color = e.target.value.replace('#', '').toUpperCase();
                      onUpdateElement(
                        selected.id,
                        (el) =>
                          el.kind === 'shape' && el.border
                            ? { ...el, border: { ...el.border, color } }
                            : el,
                        'border color'
                      );
                    }}
                    className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                </div>
              )}
            </div>
          )}

          {selected.kind === 'table' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
              <p className="font-medium text-slate-900">Native editable PowerPoint table</p>
              <p className="tabular-nums">
                {selected.rows.length} rows · {selected.colWidthsIn.length} columns
              </p>
              <p>All cells, fills, borders, and column widths export as editable OOXML table cells.</p>
            </div>
          )}

          {selected.kind === 'chart' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2.5 text-xs text-sky-900">
                Exports as a native editable PowerPoint chart with embedded data.
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="inspector-chart-type" className="mb-1 block text-xs font-medium text-slate-600">
                    Chart type
                  </label>
                  <select
                    id="inspector-chart-type"
                    value={selected.chartType}
                    onChange={(e) => {
                      const chartType = e.target.value as ChartKind;
                      onUpdateElement(selected.id, (el) =>
                        el.kind === 'chart' ? withChartType(el, chartType) : el
                      );
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {CHART_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="inspector-chart-color" className="mb-1 block text-xs font-medium text-slate-600">
                    {isPie(selected.chartType) ? 'First slice color' : 'Series color'}
                  </label>
                  <input
                    id="inspector-chart-color"
                    type="color"
                    value={`#${selected.series[0]?.color || '1D4ED8'}`}
                    onChange={(e) => {
                      const color = e.target.value.replace('#', '').toUpperCase();
                      onUpdateElement(
                        selected.id,
                        (el) =>
                          el.kind === 'chart'
                            ? {
                                ...el,
                                series: el.series.map((s, idx) => (idx === 0 ? { ...s, color } : s)),
                              }
                            : el,
                        'series color'
                      );
                    }}
                    className="h-8 w-full cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                </div>
              </div>

              {pieWarnings(selected).map((warning) => (
                <p key={warning} className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  {warning}
                </p>
              ))}

              <div>
                <label htmlFor="inspector-chart-title" className="mb-1 block text-xs font-medium text-slate-600">
                  Chart title
                </label>
                <input
                  id="inspector-chart-title"
                  type="text"
                  value={selected.title || ''}
                  placeholder="Optional title"
                  onChange={(e) => {
                    const title = e.target.value;
                    onUpdateElement(
                      selected.id,
                      (el) =>
                        el.kind === 'chart' ? { ...el, title: title || undefined } : el,
                      'title'
                    );
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.showDataLabels}
                    onChange={(e) =>
                      onUpdateElement(selected.id, (el) =>
                        el.kind === 'chart' ? { ...el, showDataLabels: e.target.checked } : el
                      )
                    }
                    className="h-3.5 w-3.5 accent-blue-700"
                  />
                  <span>Data labels</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.showLegend}
                    onChange={(e) =>
                      onUpdateElement(selected.id, (el) =>
                        el.kind === 'chart' ? { ...el, showLegend: e.target.checked } : el
                      )
                    }
                    className="h-3.5 w-3.5 accent-blue-700"
                  />
                  <span>Legend</span>
                </label>
              </div>

              {selected.series.map((series, seriesIdx) => (
                <div key={seriesIdx} className="space-y-2 border-t border-slate-100 pt-3">
                  <span className="block text-xs font-medium text-slate-600">
                    Editable data ({series.name})
                  </span>
                  <div className="space-y-1.5">
                    {selected.categories.map((cat, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_76px] gap-2">
                        <input
                          type="text"
                          aria-label={`Category ${idx + 1}`}
                          value={cat}
                          onChange={(e) => {
                            const val = e.target.value;
                            onUpdateElement(selected.id, (el) => {
                              if (el.kind !== 'chart') return el;
                              const categories = [...el.categories];
                              categories[idx] = val;
                              return { ...el, categories };
                            }, `category ${idx}`);
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <ChartValueInput
                          label={`Value for ${cat}`}
                          value={series.values[idx]}
                          onChange={(value) =>
                            onUpdateElement(selected.id, (el) => {
                              if (el.kind !== 'chart') return el;
                              const series = el.series.map((s, sIdx) => {
                                if (sIdx !== seriesIdx) return s;
                                const values = [...s.values];
                                values[idx] = value;
                                return { ...s, values };
                              });
                              return { ...el, series };
                            }, `value ${seriesIdx} ${idx}`)
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {selected.fallbackPngDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateElement(selected.id, (el) => ({
                        ...placeOf(el),
                        kind: 'image',
                        dataUrl: el.fallbackPngDataUrl || '',
                        alt: el.label || 'Chart reference',
                        isSvg: true,
                        objectFit: 'contain',
                        label: `${el.label || 'Chart'} (PNG)`,
                        sourceTag: 'svg',
                      }))
                    }
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Switch to 2× PNG
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateElement(selected.id, (el) => ({
                      ...placeOf(el),
                      kind: 'blank',
                      originalKind: 'chart',
                      reason: 'Manually set to leave blank on export.',
                      label: `${el.label || 'Chart'} (left blank)`,
                      sourceTag: 'svg-chart',
                    }))
                  }
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Leave blank
                </button>
              </div>
            </div>
          )}

          {selected.kind === 'blank' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">Left blank on PPTX export</p>
                <p className="leading-relaxed">{selected.reason}</p>
              </div>
              {selected.fallbackPngDataUrl && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateElement(selected.id, (el) => ({
                      ...placeOf(el),
                      kind: 'image',
                      dataUrl: el.fallbackPngDataUrl || '',
                      alt: el.label || 'Visual reference',
                      isSvg: true,
                      objectFit: 'contain',
                      label: el.label?.replace(/\s*\(left blank\)$/i, '') || 'PNG reference',
                      sourceTag: 'svg',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Embed 2× PNG reference instead
                </button>
              )}
            </div>
          )}

          {selected.kind === 'image' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1.5">
              <p className="font-medium text-slate-900">
                {selected.isSvg ? 'Style-inlined SVG graphic (2× PNG)' : 'Embedded slide image'}
              </p>
              <p>{selected.alt}</p>
              {selected.warningReason && (
                <p className="text-amber-800">{selected.warningReason}</p>
              )}
            </div>
          )}

          <div className="border-t border-slate-100 pt-4">
            <AlignDistributePanel
              selectionCount={1}
              onAlign={onAlignSelected}
              onDistribute={onDistributeSelected}
              onAutoAlignAndDistribute={onAutoAlignAndDistribute}
            />
          </div>

          <div className="border-t border-slate-100 pt-4">
            <span className="mb-2 block text-xs font-medium text-slate-600">
              Position &amp; Size (inches)
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {(['x', 'y', 'w', 'h'] as const).map((field) => (
                <div key={field} className="flex items-center gap-2">
                  <label
                    htmlFor={`inspector-${field}`}
                    className="w-4 text-xs font-mono uppercase text-slate-500"
                  >
                    {field}
                  </label>
                  <NumberField
                    key={selected.id}
                    id={`inspector-${field}`}
                    step={0.05}
                    min={field === 'w' || field === 'h' ? 0.05 : undefined}
                    value={round2(selected[field])}
                    onCommit={(value) => onUpdateElement(selected.id, (el) => ({ ...el, [field]: value }), field)}
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col min-h-0">
          {selectedElements.length > 0 && (
            <div className="border-b border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
              <AlignDistributePanel
                selectionCount={unitCount}
                onAlign={onAlignSelected}
                onDistribute={onDistributeSelected}
                onAutoAlignAndDistribute={onAutoAlignAndDistribute}
              />
            </div>
          )}
          <div className="studio-scroll flex-1 overflow-y-auto divide-y divide-slate-100">
            {slide.elements.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No editable elements extracted on this slide.
              </div>
            ) : (
              [...slide.elements].reverse().map((el) => (
                <div
                  key={el.id}
                  className={`flex items-center gap-2 px-4 py-2.5 text-xs transition-colors hover:bg-slate-50 ${
                    el.hidden ? 'opacity-45' : ''
                  } ${selectedSet.has(el.id) ? 'bg-blue-50/60' : ''}`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${el.label || el.kind}`}
                    checked={selectedSet.has(el.id)}
                    onChange={() => {
                      const nextCount = selectedSet.has(el.id)
                        ? selectedElements.length - 1
                        : selectedElements.length + 1;
                      setLayersChecklistMode(nextCount > 0);
                      onSelectElement(el.id, { additive: true });
                    }}
                    className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-blue-700 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
                      setLayersChecklistMode(additive);
                      onSelectElement(el.id, { additive });
                    }}
                    className="flex flex-1 items-center gap-2 min-w-0 text-left"
                  >
                    <span className="text-slate-400">{kindIcon(el.kind)}</span>
                    <span className="truncate font-medium text-slate-800">
                      {el.label || el.kind}
                    </span>
                  </button>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                    {el.kind}
                  </span>
                  <button
                    type="button"
                    aria-label={el.hidden ? `Show ${el.label || el.kind}` : `Hide ${el.label || el.kind}`}
                    onClick={() =>
                      onUpdateElement(el.id, (item) => ({ ...item, hidden: !item.hidden }))
                    }
                    className="rounded p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                  >
                    {el.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {selectedElements.length > 0 && (
        <div className="shrink-0 space-y-2 border-t border-slate-200 px-4 py-2.5">
          {(canDo.group || canDo.ungroup) && (
            <CommandRow name="Group" icons={GROUP_ICONS} isDisabled={(command) => !canDo[command]} onRun={onGroup} />
          )}
          <CommandRow name="Layer order" icons={ORDER_ICONS} onRun={onChangeOrder} />
        </div>
      )}
    </div>
  );
}
