import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Baseline,
  Bold,
  ChevronDown,
  Italic,
  Minus,
  Plus,
  Underline,
  type LucideIcon,
} from 'lucide-react';
import { newStep } from '@/lib/converter/editorUtils';
import { limitFontSize, type TextLook } from '@/lib/converter/editTable';
import { FONT_GROUPS, previewFontStack } from '@/lib/converter/fonts';
import type { TableCellData } from '@/lib/converter/types';
import type { Box } from '@/lib/converter/zoom';
import { ICON, ITEM, MENU } from './RightClickMenu';
import { visibleBox } from './scrollArea';

/** The parts of a toolbar that floats above what is selected. Tables and text use the same ones. */

const BUTTON =
  'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md px-1.5 text-slate-700 transition-colors hover:bg-slate-100 aria-pressed:bg-blue-100 aria-pressed:text-blue-700 aria-expanded:bg-slate-100';
const SLIM_BUTTON = 'inline-flex h-7 w-4 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 aria-expanded:bg-slate-100';

interface FloatingBarProps {
  label: string;
  /** What the bar belongs to, on the screen. */
  getBox: () => Box | null;
  /** The part of the page that scrolls. */
  getArea: () => HTMLElement | null;
  /** The free space between the bar and what is below it, for frames and squares. */
  gap: number;
  children: ReactNode;
  /** Under the bar. */
  note?: ReactNode;
}

/** Above the box. Below it when there is no room above, and else at the top of what can be seen. */
function placeFor(box: Box, area: Box, bar: HTMLElement, gap: number): { left: number; top: number; isVisible: boolean } {
  const above = box.top - bar.offsetHeight - gap;
  const below = box.bottom + 14;
  const top = above >= area.top + 4 ? above : below + bar.offsetHeight <= area.bottom - 4 ? below : area.top + 4;
  // Zoomed in, the box can start under the slide list or end under the side panel. The bar covers neither, if it fits between
  const right = area.right - area.left >= bar.offsetWidth + 16 ? area.right : window.innerWidth;
  return {
    left: Math.round(Math.max(8, Math.min(Math.max(box.left, area.left + 8), right - bar.offsetWidth - 8))),
    top: Math.round(top),
    isVisible: box.bottom > area.top && box.top < area.bottom && box.right > area.left && box.left < area.right,
  };
}

export function FloatingBar({ label, getBox, getArea, gap, children, note }: FloatingBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0, isVisible: false });
  const find = useRef({ getBox, getArea });
  useLayoutEffect(() => {
    find.current = { getBox, getArea };
  });

  // What it belongs to moves on the screen when the user scrolls, opens a panel or resizes the window
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const box = find.current.getBox();
      if (!box || !barRef.current) return;
      const next = placeFor(box, visibleBox(find.current.getArea()), barRef.current, gap);
      setPlace((now) => (now.left === next.left && now.top === next.top && now.isVisible === next.isVisible ? now : next));
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [gap]);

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
      onClick={(e) => {
        e.stopPropagation();
        // A field that is left for a button gives the keys back to the text, also when its menu closes
        const field = document.activeElement;
        if (field instanceof HTMLInputElement && field !== e.target && e.currentTarget.contains(field)) field.blur();
      }}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div
        role="toolbar"
        aria-label={label}
        className="flex w-max max-w-[calc(100vw-16px)] flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-md"
      >
        {children}
      </div>
      {note}
    </div>,
    document.body
  );
}

export const BarLine = () => <span className="mx-0.5 h-4 w-px shrink-0 bg-slate-200" aria-hidden="true" />;

export const Swatch = ({ hex }: { hex: string | null | undefined }) => (
  <span className="h-3 w-3 shrink-0 rounded-xs border border-slate-300" style={{ backgroundColor: hex ? `#${hex}` : '#ffffff' }} />
);

export function BarButton({ label, Icon, onClick, isOn }: { label: string; Icon: LucideIcon; onClick: () => void; isOn?: boolean }) {
  return (
    <button type="button" className={BUTTON} aria-label={label} title={label} aria-pressed={isOn} onClick={onClick}>
      <Icon className={ICON} />
    </button>
  );
}

interface BarMenuProps {
  label: string;
  /** What the button shows. */
  face: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
  side?: 'left' | 'right';
  /** Only an arrow, beside a button that it belongs to. */
  isSlim?: boolean;
}

export function BarMenu({ label, face, isOpen, onToggle, children, side = 'left', isSlim }: BarMenuProps) {
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className={isSlim ? SLIM_BUTTON : BUTTON} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={isOpen} onClick={onToggle}>
        {face}
      </button>
      {isOpen && (
        <div role="menu" aria-label={label} className={MENU} style={{ position: 'absolute', zIndex: 1, top: 'calc(100% + 6px)', [side]: 0 }}>
          {children}
        </div>
      )}
    </div>
  );
}

/** Which menu of a toolbar is open. One at a time. */
export interface OpenMenu<Name extends string> {
  menu: Name | null;
  onMenu: (menu: Name | null) => void;
}

interface TextToolsProps extends OpenMenu<'font' | 'color'> {
  /** A value that is missing is not the same everywhere. */
  look: TextLook;
  deckColors: string[];
  setText: (look: TextLook, step?: string) => void;
  stepFontSize: (byPt: number) => void;
  /** More buttons, next to underline. */
  children?: ReactNode;
}

/** Font, size, bold, italic, underline and color. */
export function TextTools({ look, deckColors, menu, onMenu, setText, stepFontSize, children }: TextToolsProps) {
  return (
    <>
      <BarMenu
        label="Font"
        isOpen={menu === 'font'}
        onToggle={() => onMenu(menu === 'font' ? null : 'font')}
        face={
          <>
            <span className="w-20 truncate text-left">{look.fontFace ?? 'Mixed fonts'}</span>
            <ChevronDown className="h-3 w-3 shrink-0" />
          </>
        }
      >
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
                    setText({ fontFace: font });
                  }}
                >
                  {font}
                </button>
              ))}
            </div>
          ))}
        </div>
      </BarMenu>
      <BarLine />
      <BarButton label="Smaller text" Icon={Minus} onClick={() => stepFontSize(-1)} />
      <BarNumber
        label="Font size"
        title="Font size: type a number and press Enter"
        className="w-9"
        value={look.fontSizePt}
        format={(size) => String(Math.round(size * 10) / 10)}
        onChange={(size) => setText({ fontSizePt: limitFontSize(size) })}
      />
      <BarButton label="Larger text" Icon={Plus} onClick={() => stepFontSize(1)} />
      <BarLine />
      <BarButton label="Bold" Icon={Bold} onClick={() => setText({ bold: !look.bold })} isOn={look.bold ?? false} />
      <BarButton label="Italic" Icon={Italic} onClick={() => setText({ italic: !look.italic })} isOn={look.italic ?? false} />
      <BarButton label="Underline" Icon={Underline} onClick={() => setText({ underline: !look.underline })} isOn={look.underline ?? false} />
      {children}
      <BarLine />
      <BarMenu
        label="Text color"
        isOpen={menu === 'color'}
        onToggle={() => onMenu(menu === 'color' ? null : 'color')}
        face={
          <>
            <Baseline className={ICON} />
            <Swatch hex={look.color} />
          </>
        }
      >
        <ColorMenu colors={deckColors} current={look.color} onDone={() => onMenu(null)} onPick={(color, step) => setText({ color }, step)} />
      </BarMenu>
    </>
  );
}

type Valign = TableCellData['valign'];
type Align = TableCellData['align'];
const VERTICAL: Array<{ value: Valign; label: string; Icon: LucideIcon }> = [
  { value: 'top', label: 'Top', Icon: AlignVerticalJustifyStart },
  { value: 'middle', label: 'Middle', Icon: AlignVerticalJustifyCenter },
  { value: 'bottom', label: 'Bottom', Icon: AlignVerticalJustifyEnd },
];
const HORIZONTAL: Array<{ value: Align; Icon: LucideIcon }> = [
  { value: 'left', Icon: AlignLeft },
  { value: 'center', Icon: AlignCenter },
  { value: 'right', Icon: AlignRight },
];

interface AlignToolsProps extends OpenMenu<'valign'> {
  /** `justify` has no button: it comes from the HTML only. */
  align?: Align | 'justify';
  valign?: Valign;
  setAlign: (align: { align: Align } | { valign: Valign }) => void;
}

export function AlignTools({ align, valign, setAlign, menu, onMenu }: AlignToolsProps) {
  const VerticalIcon = VERTICAL.find(({ value }) => value === valign)?.Icon ?? AlignVerticalJustifyCenter;
  return (
    <>
      {HORIZONTAL.map(({ value, Icon }) => (
        <BarButton key={value} label={`Align ${value}`} Icon={Icon} onClick={() => setAlign({ align: value })} isOn={align === value} />
      ))}
      <BarMenu
        label="Vertical alignment"
        isOpen={menu === 'valign'}
        onToggle={() => onMenu(menu === 'valign' ? null : 'valign')}
        face={<VerticalIcon className={ICON} />}
      >
        {VERTICAL.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={() => {
              onMenu(null);
              setAlign({ valign: value });
            }}
          >
            <Icon className={ICON} />
            {label}
          </button>
        ))}
      </BarMenu>
    </>
  );
}

interface BarNumberProps {
  label: string;
  title: string;
  /** Missing: not the same everywhere. */
  value: number | undefined;
  /** As it is shown. */
  format: (value: number) => string;
  className: string;
  onChange: (value: number) => void;
  /** Takes the focus when it appears, so that the user can type at once. */
  isFirst?: boolean;
  /** After Enter or Esc. */
  onDone?: () => void;
}

/** A number that Enter sets. Leaving the field without Enter changes nothing. */
export function BarNumber({ label, title, value, format, className, onChange, isFirst, onDone }: BarNumberProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = value === undefined ? '' : format(value);
  return (
    <input
      aria-label={label}
      title={title}
      inputMode="decimal"
      autoFocus={isFirst}
      className={`h-7 rounded-md border border-slate-200 bg-white text-center tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none ${className}`}
      value={typed ?? shown}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => setTyped(null)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return;
        // The focus goes back to the text. This key must not go there too: it would replace the selected words
        e.preventDefault();
        const wanted = Number(typed?.replace(',', '.'));
        e.currentTarget.blur();
        onDone?.();
        if (e.key === 'Enter' && typed?.trim() && typed !== shown && wanted > 0) onChange(wanted);
      }}
    />
  );
}

export function Swatches({ colors, current, onPick }: { colors: string[]; current?: string; onPick: (hex: string) => void }) {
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

export function ColorMenu({ colors, current, onPick, onNone, onDone }: ColorMenuProps) {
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
