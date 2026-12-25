import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { rgbToCss } from '@/lib/converter/convertUtils';
import { createStepNamer, fitTableToBox, newStep, type EdgeSnap, type SnapGuide } from '@/lib/converter/editorUtils';
import {
  cellAt,
  changeText as changeCellText,
  clearText,
  cutOut,
  deleteColumns,
  deleteRows,
  distributeColumns,
  distributeRows,
  fitColumn,
  growRange,
  growRows,
  insertColumn,
  insertRow,
  moveColumnLine,
  moveRowLine,
  placeCells,
  putCells,
  setAlign,
  setBorders,
  setCellRuns,
  setFill,
  sharedLook,
  wholeTable,
  widenToWords,
  type CellRange,
  type PlacedCell,
} from '@/lib/converter/editTable';
import { formatRuns, readTypedRuns, runsToTypeIn } from '@/lib/converter/editText';
import { previewFontStack } from '@/lib/converter/fonts';
import { noPlaceFor, REFUSED, type Pasted } from '@/lib/converter/pasteNote';
import type { CellBlock } from '@/lib/converter/readCells';
import { commandFor } from '@/lib/converter/shortcuts';
import { changeOfRun, editForCommand, type TextEdit } from '@/lib/converter/textLook';
import type { AspectPreset, BorderStyle, TableCellData, TableElement, TextRun } from '@/lib/converter/types';
import { drawnRowHeights, neededColumnWidths, neededRowHeights } from './measureTable';
import { KEEP_IN_MENU } from './RightClickMenu';
import { showInArea } from './scrollArea';
import { SlideTextEditor } from './SlideTextEditor';
import { TableFrame } from './TableFrame';
import { RowsMenu, TableToolbar, type MenuName, type TableCommands } from './TableToolbar';
import { trackPointer } from './trackPointer';
import type { Resized } from './useSlidePointer';

/** What the clipboard can do with the cells that are selected, or that the user types in. */
export interface CellsHandle {
  isTyping: boolean;
  /** Puts copied cells in, from the first selected cell to the right and down. `refused`: why nothing changed. */
  put: (block: CellBlock) => Pick<Pasted, 'change' | 'into'> | { refused: string };
  /** The selected cells as a table of their own. */
  copied: () => TableElement;
  /** Empties them. The rows stay. */
  clear: () => void;
}

interface SlideTableProps {
  table: TableElement;
  preset: AspectPreset;
  /** Screen pixels for one pixel of the slide. */
  scale: number;
  /** The table can be changed here. If not, it is only a picture of the table. */
  hasTools: boolean;
  /** The only thing that is selected on the slide. */
  isSelected: boolean;
  /** Selected together with other objects. */
  isOneOfSeveral: boolean;
  /** The user resizes or moves it now. */
  isMoving: boolean;
  /** Selects and moves the table, as for every object on the slide. */
  frameProps: HTMLAttributes<HTMLDivElement>;
  className: string;
  deckColors: string[];
  onSelect: () => void;
  /** Changes with the same `step` are one step for Undo. */
  onEdit: (step: string, change: (table: TableElement) => TableElement) => void;
  onUndo?: () => void;
  onStartTyping?: () => void;
  /** While the user types or drags a line, the handles around the table are in the way. */
  onBusy: (isBusy: boolean) => void;
  /** The last time this table got another size, alone or with other objects. */
  resized: Resized | null;
  /** The place for rows and columns in the right-click menu, while that is open on a cell. */
  menuSlot: HTMLElement | null;
  onCloseMenu: () => void;
  /** Gets the selected cells, or null. */
  cellsRef?: Ref<CellsHandle | null>;
  /** Measures what is around the table. The answer snaps a line of the table to it. All in inches on the slide. */
  getSnap: () => (axis: 'x' | 'y', position: number, cross: { from: number; to: number }) => EdgeSnap;
  onGuides: (guides: SnapGuide[]) => void;
}

interface GridPlace {
  row: number;
  col: number;
}

interface Selection {
  anchor: GridPlace;
  focus: GridPlace;
  /** Full rows or columns, picked at the edge of the table. */
  strip?: 'row' | 'column';
}

/** The cell that the user types in: `table.rows[row][index]`. */
interface Typing {
  /** A new key draws the text again, for example with other bold words. */
  key: string;
  step: string;
  /** The table before the first key. */
  start: TableElement;
  row: number;
  index: number;
  point?: { x: number; y: number };
  select?: 'all' | { from: number; to: number };
  hasTyped?: boolean;
}

function borderCss(border: BorderStyle | undefined, ptToPx: (pt: number) => number): string {
  if (!border) return 'none';
  const style = border.dash === 'solid' ? 'solid' : 'dashed';
  return `${Math.max(1, ptToPx(border.widthPt))}px ${style} #${border.color}`;
}

/** The cells of a selection. Undo can make the table smaller than the selection was. */
function rangeOf(table: TableElement, selection: Selection | null): CellRange {
  const whole = wholeTable(table);
  if (!selection) return whole;
  const { anchor, focus, strip } = selection;
  const range = {
    top: strip === 'column' ? 0 : Math.min(whole.bottom, anchor.row, focus.row),
    bottom: strip === 'column' ? whole.bottom : Math.min(whole.bottom, Math.max(anchor.row, focus.row)),
    left: strip === 'row' ? 0 : Math.min(whole.right, anchor.col, focus.col),
    right: strip === 'row' ? whole.right : Math.min(whole.right, Math.max(anchor.col, focus.col)),
  };
  return strip ? range : growRange(table, range);
}

/** Where each row or column starts, and at the end where the last one stops. */
const startsOf = (sizes: number[]) => sizes.reduce((starts, size) => [...starts, starts[starts.length - 1] + size], [0]);

export function SlideTable({
  table,
  preset,
  scale,
  hasTools,
  isSelected,
  isOneOfSeveral,
  isMoving,
  frameProps,
  className,
  deckColors,
  onSelect,
  onEdit,
  onUndo,
  onStartTyping,
  onBusy,
  resized,
  menuSlot,
  onCloseMenu,
  cellsRef,
  getSnap,
  onGuides,
}: SlideTableProps) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [typing, setTyping] = useState<Typing | null>(null);
  /** The words selected in the cell that the user types in. */
  const [words, setWords] = useState<{ from: number; to: number } | null>(null);
  const [draft, setDraft] = useState<TableElement | null>(null);
  const [menu, setMenu] = useState<MenuName | null>(null);
  const [rowHeights, setRowHeights] = useState<number[]>([]);
  /** The last change by the user, if its rows are not measured yet. */
  const stepToMeasure = useRef<string | null>(null);
  /** Columns with new words, which can be too narrow for them. */
  const columnsToFit = useRef<{ from: number; to: number } | null>(null);
  const lastResize = useRef(resized);
  const [stepFor] = useState(() => createStepNamer());

  const isActive = hasTools && isSelected;
  const [wasActive, setWasActive] = useState(isActive);
  if (isActive !== wasActive) {
    setWasActive(isActive);
    if (!isActive) {
      setSelection(null);
      setTyping(null);
      setMenu(null);
    }
  }

  const screenPxPerIn = (preset.viewportW / preset.widthIn) * Math.max(0.05, scale);
  const inToPx = (inches: number) => (inches / preset.widthIn) * preset.viewportW;
  const downToPx = (inches: number) => (inches / preset.heightIn) * preset.viewportH;
  const ptToPx = (pt: number) => (pt * (preset.viewportW / preset.widthIn)) / 72;

  const shown = draft ?? table;
  const sizes = fitTableToBox(shown);
  const places = placeCells(shown);
  const range = rangeOf(table, selection);

  const edit = (change: (table: TableElement) => TableElement, step = newStep()) => {
    stepToMeasure.current = step;
    onEdit(step, change);
  };

  // Only the browser knows how tall the rows are with their text. After a change, the table gets those heights
  // eslint-disable-next-line react-hooks/exhaustive-deps -- any drawing can change the heights; it sets them only when they differ
  useLayoutEffect(() => {
    const isResized = resized !== null && resized !== lastResize.current;
    if (!hasTools || !(isActive || isResized) || !tableRef.current) return;
    const drawn = drawnRowHeights(tableRef.current, screenPxPerIn);
    setRowHeights((now) => (now.length === drawn.length && now.every((h, i) => Math.abs(h - drawn[i]) < 0.002) ? now : drawn));
    const step = isResized ? resized.step : stepToMeasure.current;
    lastResize.current = resized;
    if (!step || draft) return;
    if (columnsToFit.current) {
      const [columns, wordsIn] = [columnsToFit.current, neededColumnWidths(tableRef.current, screenPxPerIn, 'word')];
      columnsToFit.current = null;
      const widen = (now: TableElement) => widenToWords(now, columns, wordsIn);
      // The rows are measured after that, or a number that broke would leave its row too high
      if (widen(table) !== table) return onEdit(step, widen);
    }
    stepToMeasure.current = null;
    if (growRows(table, drawn) === table) return;
    onEdit(step, (now) => {
      const grown = growRows(now, drawn);
      return isResized && resized.fromMiddle ? { ...grown, y: now.y - (grown.h - now.h) / 2 } : grown;
    });
  });

  const isBusy = Boolean(typing || draft);
  useEffect(() => {
    onBusy(isBusy);
    return () => onBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of isBusy matters
  }, [isBusy]);

  // ---------------------------------------------------------------- typing

  const selectCell = ({ top, left }: PlacedCell) => setSelection({ anchor: { row: top, col: left }, focus: { row: top, col: left } });

  const startTyping = (place: PlacedCell, at: Pick<Typing, 'point' | 'select'> = {}) => {
    onStartTyping?.();
    selectCell(place);
    setWords(null);
    setMenu(null);
    setTyping({ key: newStep(), step: newStep(), start: table, row: place.row, index: place.index, ...at });
  };

  const typeInCell = (editor: HTMLElement, { start, row, index, step }: Typing) => {
    const runs = readTypedRuns(editor, runsToTypeIn(start, row, index));
    setTyping((now) => now && { ...now, hasTyped: true });
    edit((now) => ({ ...setCellRuns(now, row, index, runs), rowHeightsIn: start.rowHeightsIn, h: start.h }), step);
  };

  /** The next cell to read, or the one before it. */
  const nextTo = (row: number, index: number, by: number) => {
    const inOrder = placeCells(table);
    return inOrder[inOrder.findIndex((place) => place.row === row && place.index === index) + by];
  };

  const onTypingKey = (e: KeyboardEvent<HTMLElement>, { row, index, hasTyped }: Typing) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const next = nextTo(row, index, e.shiftKey ? -1 : 1);
      if (next) startTyping(next, { select: 'all' });
    } else if (doLookKey(e.nativeEvent)) {
      e.preventDefault();
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !hasTyped) {
      // The browser can only take back typing. There is none, so the user means the change before it
      e.preventDefault();
      setTyping(null);
      onUndo?.();
    }
  };

  // ---------------------------------------------------------------- the look of text

  const typedCell = typing && table.rows[typing.row]?.[typing.index];
  const hasWords = Boolean(typedCell && words && words.to > words.from);
  const selectedRuns: TextRun[] = [];
  if (typedCell && words && hasWords) {
    formatRuns(typedCell.runs, words.from, words.to, (run) => {
      selectedRuns.push(run);
      return run;
    });
  }
  const look = sharedLook(table, range, hasWords ? selectedRuns : undefined);

  /** Changes the selected words, or all text in the selected cells. */
  const changeText = (inWords: (run: TextRun) => TextRun, inCells: (table: TableElement) => TableElement, step = newStep()) => {
    const change = (now: TableElement) => {
      if (!typing || !words || !hasWords) return inCells(now);
      const { row, index } = typing;
      return setCellRuns(now, row, index, formatRuns(now.rows[row][index].runs, words.from, words.to, inWords));
    };
    edit(change, step);
    if (typing) {
      setTyping({ key: newStep(), step: newStep(), start: change(table), row: typing.row, index: typing.index, select: words ?? undefined });
    }
  };
  const doEdit = (wanted: TextEdit, step?: string) => {
    const change = changeOfRun(wanted);
    const base = { fontSizePt: typedCell?.fontSizePt ?? 12 };
    if (change) changeText((run) => change(run, base), (now) => changeCellText(now, range, change), step);
    else if ('align' in wanted || 'valign' in wanted) edit((now) => setAlign(now, range, wanted));
  };

  /** The keys for the look of text. Returns true if the key was one of them. */
  const doLookKey = (e: globalThis.KeyboardEvent): boolean => {
    const { bold = false, italic = false, underline = false } = look;
    const wanted = editForCommand(commandFor(e, 'typing'), { ...look, bold, italic, underline, strike: false });
    // A held key is one step
    if (wanted) doEdit(wanted, 'sizeStep' in wanted ? stepFor('size', e.timeStamp) : undefined);
    return wanted !== null;
  };

  // ---------------------------------------------------------------- rows, columns and sizes

  const measureColumns = (fit: 'word' | 'text') => (tableRef.current ? neededColumnWidths(tableRef.current, screenPxPerIn, fit) : []);
  const measureRows = () => (tableRef.current ? neededRowHeights(tableRef.current, screenPxPerIn) : []);

  /** Ends the typing first: the cell can move or go away. */
  const changeGrid = (change: (table: TableElement) => TableElement) => {
    setTyping(null);
    edit(change);
  };
  const { bottom: lastRow, right: lastCol } = wholeTable(table);

  const commands: TableCommands = {
    setText: (wanted, step) => doEdit({ look: wanted }, step),
    stepFontSize: (sizeBy) => doEdit({ sizeBy }),
    setFill: (hex, step) => edit((now) => setFill(now, range, hex), step),
    setAlign: (align) => edit((now) => setAlign(now, range, align)),
    setBorders: (choice, line) => edit((now) => setBorders(now, range, choice, line)),
    distributeColumns: () => {
      const minima = measureColumns('word');
      changeGrid((now) => distributeColumns(now, range.left, range.right, minima));
    },
    distributeRows: () => {
      const minima = measureRows();
      changeGrid((now) => distributeRows(now, range.top, range.bottom, minima));
    },
    insertRow: (where) => {
      const [at, like] = where === 'above' ? [range.top, range.top] : [range.bottom + 1, range.bottom];
      changeGrid((now) => insertRow(now, at, like));
      setSelection({ anchor: { row: at, col: range.left }, focus: { row: at, col: range.left } });
    },
    insertColumn: (where) => {
      const [at, like] = where === 'left' ? [range.left, range.left] : [range.right + 1, range.right];
      const minima = measureColumns('word');
      changeGrid((now) => insertColumn(now, at, like, minima, preset.widthIn - now.x));
      setSelection({ anchor: { row: range.top, col: at }, focus: { row: range.top, col: at } });
    },
    deleteRows: range.top === 0 && range.bottom === lastRow ? undefined : () => changeGrid((now) => deleteRows(now, range.top, range.bottom)),
    deleteColumns: range.left === 0 && range.right === lastCol ? undefined : () => changeGrid((now) => deleteColumns(now, range.left, range.right)),
  };

  /** The slide that the table lies on. */
  const slideOnScreen = () => tableRef.current?.closest('[data-slide-surface]');

  /** Shows the table while a line is dragged, and changes it once at the end. `lineIn`: where the line is on the slide. */
  const dragLine = (
    e: PointerEvent,
    axis: 'x' | 'y',
    from: TableElement,
    change: (byIn: number) => TableElement,
    lineIn: (table: TableElement) => number
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setTyping(null);
    setMenu(null);
    const snap = getSnap();
    const start = lineIn(from);
    const cross = axis === 'x' ? { from: from.y, to: from.y + from.h } : { from: from.x, to: from.x + from.w };
    let changed: TableElement | null = null;
    trackPointer(
      e,
      (now) => {
        const wanted = start + (axis === 'x' ? now.dx : now.dy) / screenPxPerIn;
        // Alt switches snapping off, as for objects on the slide
        const { position, guides } = now.altKey ? { position: wanted, guides: [] } : snap(axis, wanted, cross);
        changed = change(position - start);
        setDraft(changed);
        // The text can stop the line before it gets there
        onGuides(Math.abs(lineIn(changed) - position) < 0.005 ? guides : []);
      },
      (how) => {
        setDraft(null);
        onGuides([]);
        if (!changed || how === 'cancelled') return;
        const { colWidthsIn, rowHeightsIn, w, h } = changed;
        edit((now) => ({ ...now, colWidthsIn, rowHeightsIn, w, h }));
      },
      { surface: slideOnScreen() }
    );
  };

  const fitColumnToText = (col: number) => {
    const [text, minima] = [measureColumns('text'), measureColumns('word')];
    edit((now) => fitColumn(now, col, text[col], minima));
  };

  // ---------------------------------------------------------------- selecting

  const pickCell = (e: PointerEvent, { top, left }: PlacedCell) => {
    // The first click on a table selects it, or moves it
    if (!isActive || e.button !== 0 || e.ctrlKey || e.metaKey) return;
    e.stopPropagation();
    setTyping(null);
    setMenu(null);
    const here = { row: top, col: left };
    const anchor = e.shiftKey && selection ? selection.anchor : here;
    setSelection({ anchor, focus: here });
    const pick = (now: { clientX: number; clientY: number }) => {
      const over = document.elementFromPoint(now.clientX, now.clientY)?.closest<HTMLElement>('td[data-cell]');
      if (!over?.dataset.cell || !tableRef.current?.contains(over)) return;
      const [row, col] = over.dataset.cell.split(',').map(Number);
      setSelection({ anchor, focus: { row, col } });
    };
    trackPointer(e, pick, undefined, { surface: slideOnScreen() });
  };

  const clickCell = (e: MouseEvent, place: PlacedCell) => {
    if (e.ctrlKey || e.metaKey) return;
    // Shift made the block bigger. For the slide it would mean: take the table out of the selection
    if (e.shiftKey && isActive) e.stopPropagation();
    if (!e.shiftKey && !selection) selectCell(place);
  };

  const pickStrip = (e: PointerEvent<HTMLElement>, strip: 'row' | 'column', at: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setTyping(null);
    setMenu(null);
    const from = e.shiftKey && selection ? selection.anchor : { row: at, col: at };
    const pick = (to: number) => setSelection({ strip, anchor: from, focus: { row: to, col: to } });
    pick(at);
    const strips = e.currentTarget.parentElement;
    const follow = (now: { clientX: number; clientY: number }) => {
      const over = document.elementFromPoint(now.clientX, now.clientY)?.closest<HTMLElement>(`[data-strip=${strip}]`);
      if (over && strips?.contains(over)) pick(Number(over.dataset.at));
    };
    trackPointer(e, follow, undefined, { surface: slideOnScreen() });
  };

  /** The slide opens the menu. The table only makes sure that the menu is about the cell under the mouse. */
  const aimMenu = (place: PlacedCell) => {
    if (isOneOfSeveral) return;
    if (!isActive) onSelect();
    setTyping(null);
    setMenu(null);
    const isInRange = place.top >= range.top && place.bottom <= range.bottom && place.left >= range.left && place.right <= range.right;
    if (!selection || !isInRange) selectCell(place);
  };

  /** The same for a full row or column. */
  const aimStrip = (strip: 'row' | 'column', at: number) => {
    if (isOneOfSeveral) return;
    setTyping(null);
    setMenu(null);
    const [from, to] = strip === 'row' ? [range.top, range.bottom] : [range.left, range.right];
    if (selection?.strip !== strip || at < from || at > to) setSelection({ strip, anchor: { row: at, col: at }, focus: { row: at, col: at } });
  };

  /** Zoomed in, the next cell can be out of view. */
  const showCell = (row: number, col: number) => {
    const place = cellAt(table, row, col);
    const cell = place && tableRef.current?.querySelector(`td[data-cell="${place.top},${place.left}"]`);
    if (cell) showInArea(cell, cell.getBoundingClientRect());
  };

  /** Returns true if the key was for the table. */
  const onKey = (e: globalThis.KeyboardEvent, isOnButton: boolean): boolean => {
    if (doLookKey(e)) return true;
    if (selection && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      setSelection({ anchor: { row: 0, col: 0 }, focus: { row: lastRow, col: lastCol } });
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const isEnter = e.key === 'Enter' && !isOnButton;
    const focus = selection && cellAt(table, Math.min(selection.focus.row, lastRow), Math.min(selection.focus.col, lastCol));
    if (!focus) {
      if (isEnter) selectCell(places[0]);
      return isEnter;
    }
    const step: Record<string, GridPlace> = {
      ArrowUp: { row: focus.top - 1, col: focus.left },
      ArrowDown: { row: focus.bottom + 1, col: focus.left },
      ArrowLeft: { row: focus.top, col: focus.left - 1 },
      ArrowRight: { row: focus.top, col: focus.right + 1 },
    };
    if (step[e.key]) {
      const { row, col } = step[e.key];
      const to = { row: Math.max(0, Math.min(lastRow, row)), col: Math.max(0, Math.min(lastCol, col)) };
      setSelection({ anchor: e.shiftKey && selection ? selection.anchor : to, focus: to });
      showCell(to.row, to.col);
      return true;
    }
    if (e.key === 'Tab' && !isOnButton) {
      const next = nextTo(focus.row, focus.index, e.shiftKey ? -1 : 1);
      if (next) {
        selectCell(next);
        showCell(next.top, next.left);
      }
      // At the last cell too, or the key would go on to the next object
      return true;
    }
    if (isEnter || e.key === 'F2') startTyping(focus);
    else if (e.key === 'Delete' || e.key === 'Backspace') edit((now) => clearText(now, range));
    else if (e.key === 'Escape') setSelection(null);
    else return false;
    return true;
  };

  // Before the shortcuts of the slide: there, Delete would remove the table and the arrow keys would move it
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-right-click-menu]')) return;
      const isMenuKey = e.key === 'Escape' && menu !== null;
      if (isMenuKey) setMenu(null);
      else if (target?.closest('input, textarea, select, [contenteditable]') || !onKey(e, Boolean(target?.closest('button, a')))) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  useImperativeHandle<CellsHandle | null, CellsHandle | null>(cellsRef, () =>
    isActive && selection
      ? {
          isTyping: typing !== null,
          copied: () => cutOut(table, range),
          clear: () => edit((now) => clearText(now, range)),
          put: (block) => {
            const typedIn = typing && places.find((place) => place.row === typing.row && place.index === typing.index);
            const { top, left } = typedIn ?? range;
            const put = putCells(table, { row: top, col: left }, block, measureColumns('word'));
            if (put === 'tooMany') return { refused: REFUSED.tooMany };
            if ('noPlaceFor' in put) return { refused: noPlaceFor(put.noPlaceFor) };
            const { table: filled, range: at, rowsAdded, columnsAdded } = put;
            columnsToFit.current = { from: at.left, to: at.right };
            changeGrid(() => filled);
            setSelection({ anchor: { row: at.top, col: at.left }, focus: { row: at.bottom, col: at.right } });
            const hadMergedCells = block.cells.some((cell) => cell.right > cell.left || cell.bottom > cell.top);
            return { change: { rowsAdded, columnsAdded, hadMergedCells }, into: { table: filled, row: at.top, col: at.left } };
          },
        }
      : null
  );

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('[data-keeps-typing]'))) setMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [menu]);

  // ---------------------------------------------------------------- drawing

  const drawRuns = (cell: TableCellData, runs: TextRun[]) =>
    runs.map((run, runIdx) => (
      <span
        key={runIdx}
        data-run={runIdx}
        style={{
          fontWeight: run.bold ? 700 : 400,
          fontStyle: run.italic ? 'italic' : 'normal',
          textDecoration: [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean).join(' ') || undefined,
          color: `#${run.color ?? cell.color}`,
          fontSize: `${ptToPx(run.fontSizePt ?? cell.fontSizePt) * (run.script ? 0.66 : 1)}px`,
          verticalAlign: run.script,
          lineHeight: run.script ? 0 : undefined,
          backgroundColor: run.highlight ? `#${run.highlight}` : undefined,
          fontFamily: previewFontStack(run.fontFace ?? cell.fontFace),
        }}
      >
        {run.text}
        {run.breakLine && <br />}
      </span>
    ));

  const drawCell = (place: PlacedCell) => {
    const { cell, row, index } = place;
    const isTypedIn = typing?.row === row && typing.index === index;
    const cellProps: HTMLAttributes<HTMLTableCellElement> = !hasTools
      ? {}
      : isTypedIn
        ? {}
        : {
            onPointerDown: (e) => pickCell(e, place),
            onClick: (e) => clickCell(e, place),
            onDoubleClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              startTyping(place, { point: { x: e.clientX, y: e.clientY } });
            },
            onContextMenu: () => aimMenu(place),
          };
    return (
      <td
        key={index}
        data-cell={`${place.top},${place.left}`}
        colSpan={cell.colspan}
        rowSpan={cell.rowspan}
        {...cellProps}
        style={{
          boxSizing: 'border-box',
          padding: `${ptToPx(cell.paddingPt.top)}px ${ptToPx(cell.paddingPt.right)}px ${ptToPx(cell.paddingPt.bottom)}px ${ptToPx(cell.paddingPt.left)}px`,
          fontSize: `${ptToPx(cell.fontSizePt)}px`,
          fontFamily: previewFontStack(cell.fontFace),
          fontWeight: cell.bold ? 700 : 400,
          fontStyle: cell.italic ? 'italic' : 'normal',
          color: `#${cell.color}`,
          backgroundColor: cell.fill ? rgbToCss(cell.fill) : undefined,
          writingMode: cell.textDirection ? (cell.textDirection === 'vert270' ? 'sideways-lr' : 'vertical-rl') : undefined,
          textAlign: cell.align,
          verticalAlign: cell.valign,
          borderTop: borderCss(cell.borders.top, ptToPx),
          borderRight: borderCss(cell.borders.right, ptToPx),
          borderBottom: borderCss(cell.borders.bottom, ptToPx),
          borderLeft: borderCss(cell.borders.left, ptToPx),
          lineHeight: cell.lineSpacingPt ? `${ptToPx(cell.lineSpacingPt)}px` : 1.2,
          whiteSpace: 'pre-wrap',
        }}
      >
        {typing && isTypedIn ? (
          <SlideTextEditor
            key={typing.key}
            label="Table cell text"
            point={typing.point}
            select={typing.select}
            onKey={(e) => onTypingKey(e, typing)}
            onType={(editor) => typeInCell(editor, typing)}
            onSelect={setWords}
            onDone={() => setTyping((now) => (now?.key === typing.key ? null : now))}
          >
            {drawRuns(cell, runsToTypeIn(shown, row, index))}
          </SlideTextEditor>
        ) : (
          drawRuns(cell, cell.runs)
        )}
      </td>
    );
  };

  return (
    <div
      // While the user types, the keys and clicks belong to the text, not to the box around it
      {...(typing ? { onPointerDown: (e: PointerEvent) => e.stopPropagation() } : frameProps)}
      className={className}
      style={{
        position: 'absolute',
        left: inToPx(shown.x),
        top: downToPx(shown.y),
        width: Math.max(2, inToPx(shown.w)),
        minHeight: Math.max(2, downToPx(shown.h)),
      }}
    >
      <table ref={tableRef} style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <colgroup>
          {sizes.colWidthsIn.map((width, idx) => (
            <col key={idx} style={{ width: `${(width / Math.max(0.1, shown.w)) * 100}%` }} />
          ))}
        </colgroup>
        <tbody>
          {shown.rows.map((_, row) => (
            <tr key={row} style={{ height: `${ptToPx((sizes.rowHeightsIn[row] ?? 0) * 72)}px` }}>
              {places.filter((place) => place.row === row).map(drawCell)}
            </tr>
          ))}
        </tbody>
      </table>
      {isActive && (
        <TableFrame
          columns={startsOf(sizes.colWidthsIn).map(inToPx)}
          rows={startsOf(rowHeights.length === shown.rows.length ? rowHeights : sizes.rowHeightsIn).map(inToPx)}
          room={{ left: inToPx(shown.x), top: inToPx(shown.y) }}
          unit={1 / Math.max(0.25, scale)}
          range={selection && range}
          strip={selection?.strip}
          isTyping={typing !== null}
          onPickStrip={pickStrip}
          onAimStrip={aimStrip}
          onDragColumn={(e, col) => {
            const minima = measureColumns('word');
            dragLine(e, 'x', table, (byIn) => moveColumnLine(table, col, byIn, minima), (now) => now.x + startsOf(fitTableToBox(now).colWidthsIn)[col]);
          }}
          onFitColumn={fitColumnToText}
          onDragRow={(e, row) => {
            const minima = measureRows();
            // The rows as the user sees them: the browser can draw them taller than the table says
            const drawn = growRows(table, rowHeights);
            dragLine(e, 'y', drawn, (byIn) => moveRowLine(drawn, row, byIn, minima), (now) => now.y + startsOf(fitTableToBox(now).rowHeightsIn)[row + 1]);
          }}
          onGrip={(e) => {
            setTyping(null);
            setMenu(null);
            // The frame of the table moves it
            frameProps.onPointerDown?.(e as unknown as PointerEvent<HTMLDivElement>);
          }}
          onSelectAll={() => setSelection(null)}
        />
      )}
      {/* The toolbar would cover the text above the table that the user lines it up with */}
      {isActive && !draft && !isMoving && (
        <TableToolbar
          tableRef={tableRef}
          look={look}
          deckColors={deckColors}
          menu={menu}
          onMenu={setMenu}
          commands={commands}
          isPastSlide={table.y + table.h > preset.heightIn + 0.01}
        />
      )}
      {isActive && menuSlot && createPortal(
        <div {...KEEP_IN_MENU}>
          <RowsMenu commands={commands} onDone={onCloseMenu} />
        </div>,
        menuSlot
      )}
    </div>
  );
}
