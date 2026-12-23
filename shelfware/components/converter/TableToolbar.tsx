import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Baseline,
  Bold,
  ChevronDown,
  Columns3,
  Grid2x2,
  Italic,
  Minus,
  PaintBucket,
  PanelBottom,
  PanelTop,
  Plus,
  Rows3,
  Square,
  SquareDashed,
  Table2,
  Trash2,
  Underline,
  type LucideIcon,
} from 'lucide-react';
import { newStep } from '@/lib/converter/editorUtils';
import { limitFontSize, type BorderChoice, type SharedLook, type TextLook } from '@/lib/converter/editTable';
import { FONT_GROUPS, previewFontStack } from '@/lib/converter/fonts';
import type { BorderStyle, TableCellData } from '@/lib/converter/types';

export type MenuName = 'font' | 'color' | 'fill' | 'borders' | 'valign' | 'rows';

export interface OpenMenu {
  name: MenuName;
  /** Where the user right-clicked. Without it, the menu is under its button. */
  at?: { x: number; y: number };
}

/** Changes with the same `step` are one step for Undo. */
export interface TableCommands {
  setText: (look: TextLook, step?: string) => void;
  stepFontSize: (byPt: number) => void;
  setFill: (hex: string | null, step?: string) => void;
  setAlign: (align: Partial<Pick<TableCellData, 'align' | 'valign'>>) => void;
  setBorders: (choice: BorderChoice, line: BorderStyle) => void;
  distributeColumns: () => void;
  distributeRows: () => void;
  insertRow: (where: 'above' | 'below') => void;
  insertColumn: (where: 'left' | 'right') => void;
  /** Missing when all rows or columns are selected: then the user deletes the table itself. */
  deleteRows?: () => void;
  deleteColumns?: () => void;
}

interface TableToolbarProps {
  tableRef: RefObject<HTMLTableElement | null>;
  look: SharedLook;
  deckColors: string[];
  menu: OpenMenu | null;
  onMenu: (menu: OpenMenu | null) => void;
  commands: TableCommands;
  isPastSlide: boolean;
}

const BUTTON =
  'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md px-1.5 text-slate-700 transition-colors hover:bg-slate-100 aria-pressed:bg-blue-100 aria-pressed:text-blue-700 aria-expanded:bg-slate-100';
const MENU = 'rounded-lg border border-slate-200 bg-white p-1.5 text-xs text-slate-700 shadow-lg';
const ITEM = 'flex w-full items-center gap-2 whitespace-nowrap rounded-md px-2 py-1.5 text-left hover:bg-slate-100';
const ICON = 'h-3.5 w-3.5 shrink-0';

const VERTICAL: Array<{ value: TableCellData['valign']; label: string; Icon: LucideIcon }> = [
  { value: 'top', label: 'Top', Icon: AlignVerticalJustifyStart },
  { value: 'middle', label: 'Middle', Icon: AlignVerticalJustifyCenter },
  { value: 'bottom', label: 'Bottom', Icon: AlignVerticalJustifyEnd },
];
const HORIZONTAL: Array<{ value: TableCellData['align']; Icon: LucideIcon }> = [
  { value: 'left', Icon: AlignLeft },
  { value: 'center', Icon: AlignCenter },
  { value: 'right', Icon: AlignRight },
];
const BORDERS: Array<{ value: BorderChoice; label: string; Icon: LucideIcon }> = [
  { value: 'all', label: 'All borders', Icon: Grid2x2 },
  { value: 'outside', label: 'Outside border', Icon: Square },
  { value: 'inside', label: 'Inside borders', Icon: Plus },
  { value: 'top', label: 'Top border', Icon: PanelTop },
  { value: 'bottom', label: 'Bottom border', Icon: PanelBottom },
  { value: 'none', label: 'No borders', Icon: SquareDashed },
];
const THICKNESS = [0.5, 1, 1.5, 2.25, 3];

/** The part of the screen where the slide can be seen: the area around it scrolls. */
function visibleArea(el: HTMLElement): { top: number; bottom: number } {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) {
      const { top, bottom } = parent.getBoundingClientRect();
      return { top: Math.max(0, top), bottom: Math.min(window.innerHeight, bottom) };
    }
  }
  return { top: 0, bottom: window.innerHeight };
}

/** Above the table. Below it when there is no room above, and else at the top of what can be seen. */
function placeFor(table: HTMLElement, bar: HTMLElement): { left: number; top: number; isVisible: boolean } {
  const rect = table.getBoundingClientRect();
  const area = visibleArea(table);
  const above = rect.top - bar.offsetHeight - 22;
  const below = rect.bottom + 14;
  const top = above >= area.top + 4 ? above : below + bar.offsetHeight <= area.bottom - 4 ? below : area.top + 4;
  return {
    left: Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - bar.offsetWidth - 8))),
    top: Math.round(top),
    isVisible: rect.bottom > area.top && rect.top < area.bottom,
  };
}

export function TableToolbar({ tableRef, look, deckColors, menu, onMenu, commands, isPastSlide }: TableToolbarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0, isVisible: false });

  // The table moves on the screen when the user scrolls, opens a panel or resizes the window
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      if (!tableRef.current || !barRef.current) return;
      const next = placeFor(tableRef.current, barRef.current);
      setPlace((now) => (now.left === next.left && now.top === next.top && now.isVisible === next.isVisible ? now : next));
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [tableRef]);

  const button = (label: string, Icon: LucideIcon, onClick: () => void, isOn?: boolean) => (
    <button type="button" className={BUTTON} aria-label={label} title={label} aria-pressed={isOn} onClick={onClick}>
      <Icon className={ICON} />
    </button>
  );
  const menuButton = (name: MenuName, label: string, face: ReactNode, content: ReactNode, side: 'left' | 'right' = 'left') => {
    const isOpen = menu?.name === name && !menu.at;
    return (
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className={BUTTON}
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onClick={() => onMenu(isOpen ? null : { name })}
        >
          {face}
        </button>
        {isOpen && (
          <div role="menu" aria-label={label} className={MENU} style={{ position: 'absolute', zIndex: 1, top: 'calc(100% + 6px)', [side]: 0 }}>
            {content}
          </div>
        )}
      </div>
    );
  };
  const separator = <span className="mx-0.5 h-4 w-px shrink-0 bg-slate-200" aria-hidden="true" />;
  const swatch = (hex: string | null | undefined) => (
    <span className="h-3 w-3 shrink-0 rounded-xs border border-slate-300" style={{ backgroundColor: hex ? `#${hex}` : '#ffffff' }} />
  );
  const VerticalIcon = VERTICAL.find(({ value }) => value === look.valign)?.Icon ?? AlignVerticalJustifyCenter;
  const rowsMenu = <RowsMenu commands={commands} onDone={() => onMenu(null)} />;

  return createPortal(
    <div
      data-keeps-typing
      style={{ position: 'fixed', zIndex: 40, left: place.left, top: place.top, visibility: place.isVisible ? 'visible' : 'hidden' }}
      ref={barRef}
      // The text that the user types in keeps the focus, so its selected words stay selected
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="toolbar"
        aria-label="Table tools"
        className="flex w-max items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-md"
      >
        {menuButton(
          'font',
          'Font',
          <>
            <span className="w-20 truncate text-left">{look.fontFace ?? 'Mixed fonts'}</span>
            <ChevronDown className="h-3 w-3 shrink-0" />
          </>,
          <div className="studio-scroll w-48" style={{ maxHeight: 260, overflowY: 'auto' }}>
            {FONT_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="px-2 pt-1.5 pb-1 text-[11px] text-slate-500">{group.label}</p>
                {group.fonts.map((font) => (
                  <button
                    key={font}
                    type="button"
                    role="menuitem"
                    className={ITEM}
                    style={{ fontFamily: previewFontStack(font) }}
                    onClick={() => {
                      onMenu(null);
                      commands.setText({ fontFace: font });
                    }}
                  >
                    {font}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        {separator}
        {button('Smaller text', Minus, () => commands.stepFontSize(-1))}
        <SizeField size={look.fontSizePt} onChange={(fontSizePt) => commands.setText({ fontSizePt })} />
        {button('Larger text', Plus, () => commands.stepFontSize(1))}
        {separator}
        {button('Bold', Bold, () => commands.setText({ bold: !look.bold }), look.bold ?? false)}
        {button('Italic', Italic, () => commands.setText({ italic: !look.italic }), look.italic ?? false)}
        {button('Underline', Underline, () => commands.setText({ underline: !look.underline }), look.underline ?? false)}
        {separator}
        {menuButton(
          'color',
          'Text color',
          <>
            <Baseline className={ICON} />
            {swatch(look.color)}
          </>,
          <ColorMenu colors={deckColors} current={look.color} onDone={() => onMenu(null)} onPick={(color, step) => commands.setText({ color }, step)} />
        )}
        {menuButton(
          'fill',
          'Shading',
          <>
            <PaintBucket className={ICON} />
            {swatch(look.fill)}
          </>,
          <ColorMenu
            colors={deckColors}
            current={look.fill ?? undefined}
            onDone={() => onMenu(null)}
            onPick={commands.setFill}
            onNone={() => commands.setFill(null)}
          />
        )}
        {menuButton('borders', 'Borders', <Grid2x2 className={ICON} />, <BordersMenu colors={deckColors} onPick={commands.setBorders} />)}
        {separator}
        {HORIZONTAL.map(({ value, Icon }) => (
          <span key={value} className="contents">
            {button(`Align ${value}`, Icon, () => commands.setAlign({ align: value }), look.align === value)}
          </span>
        ))}
        {menuButton(
          'valign',
          'Vertical alignment',
          <VerticalIcon className={ICON} />,
          VERTICAL.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitem"
              className={ITEM}
              onClick={() => {
                onMenu(null);
                commands.setAlign({ valign: value });
              }}
            >
              <Icon className={ICON} />
              {label}
            </button>
          ))
        )}
        {separator}
        {button('Distribute columns', Columns3, commands.distributeColumns)}
        {button('Distribute rows', Rows3, commands.distributeRows)}
        {menuButton(
          'rows',
          'Rows and columns',
          <>
            <Table2 className={ICON} />
            <ChevronDown className="h-3 w-3" />
          </>,
          rowsMenu,
          'right'
        )}
      </div>
      {isPastSlide && (
        <p role="status" className="mt-1 w-max rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900">
          The table runs past the slide. Make rows lower or the text smaller.
        </p>
      )}
      {menu?.at && (
        <div
          role="menu"
          aria-label="Rows and columns"
          className={MENU}
          style={{ position: 'fixed', left: `min(${menu.at.x}px, 100vw - 200px)`, top: `min(${menu.at.y}px, 100vh - 220px)` }}
        >
          {rowsMenu}
        </div>
      )}
    </div>,
    document.body
  );
}

function RowsMenu({ commands, onDone }: { commands: TableCommands; onDone: () => void }) {
  const item = (label: string, Icon: LucideIcon, run: () => void) => (
    <button
      type="button"
      role="menuitem"
      className={ITEM}
      onClick={() => {
        onDone();
        run();
      }}
    >
      <Icon className={ICON} />
      {label}
    </button>
  );
  return (
    <>
      {item('Insert row above', ArrowUpToLine, () => commands.insertRow('above'))}
      {item('Insert row below', ArrowDownToLine, () => commands.insertRow('below'))}
      {item('Insert column left', ArrowLeftToLine, () => commands.insertColumn('left'))}
      {item('Insert column right', ArrowRightToLine, () => commands.insertColumn('right'))}
      {commands.deleteRows && item('Delete row', Trash2, commands.deleteRows)}
      {commands.deleteColumns && item('Delete column', Trash2, commands.deleteColumns)}
    </>
  );
}

/** Enter sets the size. Leaving the field without Enter changes nothing. */
function SizeField({ size, onChange }: { size: number | undefined; onChange: (size: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      aria-label="Font size"
      title="Font size: type a number and press Enter"
      inputMode="decimal"
      className="h-7 w-9 rounded-md border border-slate-200 bg-white text-center tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
      value={typed ?? (size === undefined ? '' : String(Math.round(size * 10) / 10))}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => setTyped(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.blur();
        if (e.key !== 'Enter') return;
        // The focus goes back to the text. This key must not go there too: it would replace the selected words
        e.preventDefault();
        const wanted = Number(typed?.replace(',', '.'));
        e.currentTarget.blur();
        if (typed?.trim() && wanted > 0) onChange(limitFontSize(wanted));
      }}
    />
  );
}

function Swatches({ colors, current, onPick }: { colors: string[]; current?: string; onPick: (hex: string) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 22px)', gap: 5 }}>
      {colors.map((hex) => (
        <button
          key={hex}
          type="button"
          role="menuitem"
          aria-label={`Color ${hex}`}
          title={`#${hex}`}
          className={`rounded-md border ${hex === current ? 'border-blue-700 ring-2 ring-blue-200' : 'border-slate-300'}`}
          style={{ width: 22, height: 22, backgroundColor: `#${hex}` }}
          onClick={() => onPick(hex)}
        />
      ))}
    </div>
  );
}

interface ColorMenuProps {
  colors: string[];
  current?: string;
  onPick: (hex: string, step?: string) => void;
  onNone?: () => void;
  onDone: () => void;
}

function ColorMenu({ colors, current, onPick, onNone, onDone }: ColorMenuProps) {
  // Moving through the color window gives many colors. Together they are one step for Undo
  const [step] = useState(newStep);
  return (
    <div className="p-0.5">
      <p className="mb-1.5 text-[11px] text-slate-500">Colors in this deck</p>
      <Swatches
        colors={colors}
        current={current}
        onPick={(hex) => {
          onDone();
          onPick(hex);
        }}
      />
      <div className="mt-2 flex items-center gap-2 border-t border-slate-100 pt-1.5">
        {onNone && (
          <button
            type="button"
            role="menuitem"
            className="whitespace-nowrap rounded-md px-2 py-1 hover:bg-slate-100"
            onClick={() => {
              onDone();
              onNone();
            }}
          >
            No shading
          </button>
        )}
        <label className="flex items-center gap-2 whitespace-nowrap px-1">
          Other color
          <input
            type="color"
            value={`#${current ?? 'FFFFFF'}`}
            className="h-6 w-8 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
            onChange={(e) => onPick(e.target.value.slice(1).toUpperCase(), step)}
          />
        </label>
      </div>
    </div>
  );
}

function BordersMenu({ colors, onPick }: { colors: string[]; onPick: (choice: BorderChoice, line: BorderStyle) => void }) {
  const [color, setColor] = useState('94A3B8');
  const [widthPt, setWidthPt] = useState(1);
  return (
    <div className="p-0.5">
      <p className="mb-1.5 text-[11px] text-slate-500">Line</p>
      <div className="mb-2 flex gap-1">
        {THICKNESS.map((pt) => (
          <button
            key={pt}
            type="button"
            role="menuitem"
            aria-label={`${pt} pt`}
            title={`${pt} pt`}
            className={`flex h-7 flex-1 items-center rounded-md border px-1 ${pt === widthPt ? 'border-blue-700 bg-blue-50' : 'border-slate-200 hover:bg-slate-100'}`}
            onClick={() => setWidthPt(pt)}
          >
            <span className="w-full" style={{ height: Math.max(1, pt * 1.33), backgroundColor: `#${color}` }} />
          </button>
        ))}
      </div>
      <Swatches colors={[...new Set(['94A3B8', ...colors])].slice(0, 16)} current={color} onPick={setColor} />
      <div className="mt-2 border-t border-slate-100 pt-1.5">
        {BORDERS.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={() => onPick(value, { color, alpha: 1, widthPt, dash: 'solid' })}
          >
            <Icon className={ICON} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
