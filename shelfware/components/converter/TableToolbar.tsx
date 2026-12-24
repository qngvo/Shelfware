import { useState, type RefObject } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  ChevronDown,
  Columns3,
  Grid2x2,
  PaintBucket,
  PanelBottom,
  PanelTop,
  Plus,
  Rows3,
  Square,
  SquareDashed,
  Table2,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import type { BorderChoice, SharedLook, TextLook } from '@/lib/converter/editTable';
import type { BorderStyle, TableCellData } from '@/lib/converter/types';
import { AlignTools, BarButton, BarLine, BarMenu, ColorMenu, FloatingBar, Swatch, Swatches, TextTools } from './FloatingBar';
import { ICON, ITEM } from './RightClickMenu';
import { scrollAreaOf } from './scrollArea';

export type MenuName = 'font' | 'color' | 'fill' | 'borders' | 'valign' | 'rows';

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
  menu: MenuName | null;
  onMenu: (menu: MenuName | null) => void;
  commands: TableCommands;
  isPastSlide: boolean;
}

const BORDERS: Array<{ value: BorderChoice; label: string; Icon: LucideIcon }> = [
  { value: 'all', label: 'All borders', Icon: Grid2x2 },
  { value: 'outside', label: 'Outside border', Icon: Square },
  { value: 'inside', label: 'Inside borders', Icon: Plus },
  { value: 'top', label: 'Top border', Icon: PanelTop },
  { value: 'bottom', label: 'Bottom border', Icon: PanelBottom },
  { value: 'none', label: 'No borders', Icon: SquareDashed },
];
const THICKNESS = [0.5, 1, 1.5, 2.25, 3];

export function TableToolbar({ tableRef, look, deckColors, menu, onMenu, commands, isPastSlide }: TableToolbarProps) {
  const toggle = (name: MenuName) => () => onMenu(menu === name ? null : name);
  const done = () => onMenu(null);
  return (
    <FloatingBar
      label="Table tools"
      gap={22}
      getBox={() => tableRef.current?.getBoundingClientRect() ?? null}
      getArea={() => tableRef.current && scrollAreaOf(tableRef.current)}
      note={
        isPastSlide && (
          <p role="status" className="mt-1 w-max rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900">
            The table runs past the slide. Make rows lower or the text smaller.
          </p>
        )
      }
    >
      <TextTools
        look={look}
        deckColors={deckColors}
        menu={menu === 'font' || menu === 'color' ? menu : null}
        onMenu={onMenu}
        setText={commands.setText}
        stepFontSize={commands.stepFontSize}
      />
      <BarMenu
        label="Shading"
        isOpen={menu === 'fill'}
        onToggle={toggle('fill')}
        face={
          <>
            <PaintBucket className={ICON} />
            <Swatch hex={look.fill} />
          </>
        }
      >
        <ColorMenu colors={deckColors} current={look.fill ?? undefined} onDone={done} onPick={commands.setFill} onNone={() => commands.setFill(null)} />
      </BarMenu>
      <BarMenu label="Borders" isOpen={menu === 'borders'} onToggle={toggle('borders')} face={<Grid2x2 className={ICON} />}>
        <BordersMenu colors={deckColors} onPick={commands.setBorders} />
      </BarMenu>
      <BarLine />
      <AlignTools align={look.align} valign={look.valign} setAlign={commands.setAlign} menu={menu === 'valign' ? menu : null} onMenu={onMenu} />
      <BarLine />
      <BarButton label="Distribute columns" Icon={Columns3} onClick={commands.distributeColumns} />
      <BarButton label="Distribute rows" Icon={Rows3} onClick={commands.distributeRows} />
      <BarMenu
        label="Rows and columns"
        side="right"
        isOpen={menu === 'rows'}
        onToggle={toggle('rows')}
        face={
          <>
            <Table2 className={ICON} />
            <ChevronDown className="h-3 w-3" />
          </>
        }
      >
        <RowsMenu commands={commands} onDone={done} />
      </BarMenu>
    </FloatingBar>
  );
}

/** Also a part of the right-click menu. */
export function RowsMenu({ commands, onDone }: { commands: TableCommands; onDone: () => void }) {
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
