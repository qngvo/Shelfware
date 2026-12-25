import { plainText, runsToTypeIn } from './editText.ts';
import { fitTableToBox } from './editorUtils.ts';
import { isFigure } from './printedNumbers.ts';
import type { CellBlock } from './readCells.ts';
import type { BorderStyle, TableCellBorders, TableCellData, TableElement, TextRun } from './types.ts';

/**
 * What a user can do to a table. Each function takes a table and returns a changed one.
 * Rows and columns are places in the grid, so a merged cell counts at every place it covers.
 */

/** Rows and columns from first to last, both included. */
export interface CellRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** A cell with the places it covers. `table.rows[row][index]` is the cell itself. */
export interface PlacedCell<Cell = TableCellData> extends CellRange {
  row: number;
  index: number;
  cell: Cell;
}

/** As many rows and columns as a new table in PowerPoint can have. */
export const MAX_TABLE = 75;

type Grid = Pick<TableElement, 'rows'>;
type Side = keyof TableCellBorders;

// ---------------------------------------------------------------- where cells are

export function placeCells<Cell extends { colspan?: number; rowspan?: number }>(table: { rows: Cell[][] }): PlacedCell<Cell>[] {
  const taken = table.rows.map((): boolean[] => []);
  const places: PlacedCell<Cell>[] = [];
  table.rows.forEach((cells, row) => {
    let left = 0;
    cells.forEach((cell, index) => {
      while (taken[row][left]) left += 1;
      const right = left + (cell.colspan ?? 1) - 1;
      const bottom = Math.min(row + (cell.rowspan ?? 1), table.rows.length) - 1;
      for (let r = row; r <= bottom; r += 1) for (let c = left; c <= right; c += 1) taken[r][c] = true;
      places.push({ row, index, cell, top: row, left, bottom, right });
      left = right + 1;
    });
  });
  return places;
}

const touches = (place: CellRange, range: CellRange) =>
  place.top <= range.bottom && place.bottom >= range.top && place.left <= range.right && place.right >= range.left;

/** A change is for the cells that are fully in the range. A column under a merged header is only that column. */
const isInside = (place: CellRange, range: CellRange) =>
  place.top >= range.top && place.bottom <= range.bottom && place.left >= range.left && place.right <= range.right;

const covering = (places: PlacedCell[], row: number, col: number) =>
  places.find((place) => touches(place, { top: row, bottom: row, left: col, right: col }));

export function cellAt(table: Grid, row: number, col: number): PlacedCell | undefined {
  return covering(placeCells(table), row, col);
}

export function wholeTable(table: Pick<TableElement, 'rows' | 'colWidthsIn'>): CellRange {
  return { top: 0, left: 0, bottom: table.rows.length - 1, right: table.colWidthsIn.length - 1 };
}

/** The range with all of every merged cell it touches. */
export function growRange(table: Grid, range: CellRange): CellRange {
  const grown = { ...range };
  for (const place of placeCells(table).filter((p) => touches(p, range))) {
    grown.top = Math.min(grown.top, place.top);
    grown.left = Math.min(grown.left, place.left);
    grown.bottom = Math.max(grown.bottom, place.bottom);
    grown.right = Math.max(grown.right, place.right);
  }
  const isSame = grown.top === range.top && grown.left === range.left && grown.bottom === range.bottom && grown.right === range.right;
  return isSame ? grown : growRange(table, grown);
}

function changeCells(table: TableElement, range: CellRange, change: (place: PlacedCell) => TableCellData): TableElement {
  const rows = table.rows.map((row) => [...row]);
  for (const place of placeCells(table)) if (isInside(place, range)) rows[place.row][place.index] = change(place);
  return { ...table, rows };
}

// ---------------------------------------------------------------- how cells look

export type TextLook = Partial<Pick<TextRun, 'bold' | 'italic' | 'underline' | 'strike' | 'color' | 'fontSizePt' | 'fontFace'>>;

const FONT_SIZE = { min: 6, max: 140 };
export const limitFontSize = (sizePt: number) => Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, sizePt));

/** The cell with other runs. Its fixed line height follows its biggest text, or the lines would overlap. */
function withRuns(cell: TableCellData, runs: TextRun[]): TableCellData {
  const biggest = (list: TextRun[]) => Math.max(...list.map((run) => run.fontSizePt ?? cell.fontSizePt));
  const before = cell.runs.length > 0 ? biggest(cell.runs) : cell.fontSizePt;
  const growth = runs.length > 0 ? biggest(runs) / before : 1;
  return {
    ...cell,
    runs,
    text: plainText(runs),
    lineSpacingPt: cell.lineSpacingPt && Math.round(cell.lineSpacingPt * growth * 100) / 100,
  };
}

/** Puts typed or formatted text in one cell. */
export function setCellRuns(table: TableElement, row: number, index: number, runs: TextRun[]): TableElement {
  return {
    ...table,
    rows: table.rows.map((cells, r) => (r === row ? cells.map((cell, i) => (i === index ? withRuns(cell, runs) : cell)) : cells)),
  };
}

/** Changes every run in the cells, and the look of what is typed there later. */
export function changeText(table: TableElement, range: CellRange, change: (run: TextRun, cell: TableCellData) => TextRun): TableElement {
  return changeCells(table, range, ({ row, index, cell }) => {
    const runs = runsToTypeIn(table, row, index);
    // The HTML had no cell here: its own color is the color of the slide, so text would not be seen
    const isFiller = cell.isHeader === undefined;
    const { bold, italic, color, fontSizePt, fontFace } = isFiller ? { ...cell, ...runs[0] } : cell;
    const own = change({ text: '', bold, italic, color, fontSizePt, fontFace }, cell);
    return {
      ...withRuns(cell, runs.map((run) => change(run, cell))),
      isHeader: cell.isHeader ?? false,
      bold: own.bold,
      italic: own.italic,
      color: own.color ?? cell.color,
      fontSizePt: own.fontSizePt ?? cell.fontSizePt,
      fontFace: own.fontFace ?? cell.fontFace,
    };
  });
}

export function setFill(table: TableElement, range: CellRange, hex: string | null): TableElement {
  return changeCells(table, range, ({ cell }) => ({ ...cell, fill: hex ? { hex, alpha: 1 } : undefined }));
}

export function setAlign(table: TableElement, range: CellRange, align: Partial<Pick<TableCellData, 'align' | 'valign'>>): TableElement {
  return changeCells(table, range, ({ cell }) => ({ ...cell, ...align }));
}

export function clearText(table: TableElement, range: CellRange): TableElement {
  return changeCells(table, range, ({ cell }) => ({ ...cell, text: '', runs: cell.runs.length > 0 ? [blankRun(cell.runs[0])] : [] }));
}

/** An empty run, so that text typed later looks the same. A link or footnote mark belongs to the old text. */
function blankRun(run: TextRun): TextRun {
  const blank: TextRun = { ...run, text: '' };
  delete blank.breakLine;
  delete blank.hyperlink;
  delete blank.script;
  return blank;
}

/** What the cells have in common. A value that is missing is not the same in all of them. */
export interface SharedLook {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  fontSizePt?: number;
  fontFace?: string;
  /** null: no shading. */
  fill?: string | null;
  align?: TableCellData['align'];
  valign?: TableCellData['valign'];
}

const textLook = (cell: TableCellData, run?: TextRun) => ({
  bold: Boolean(run ? run.bold : cell.bold),
  italic: Boolean(run ? run.italic : cell.italic),
  underline: Boolean(run?.underline),
  color: run?.color ?? cell.color,
  fontSizePt: run?.fontSizePt ?? cell.fontSizePt,
  fontFace: run?.fontFace ?? cell.fontFace,
});

function shared<T extends object>(looks: T[]): Partial<T> {
  const [first, ...rest] = looks;
  if (!first) return {};
  const same = (Object.keys(first) as Array<keyof T>).filter((key) => rest.every((look) => look[key] === first[key]));
  return Object.fromEntries(same.map((key) => [key, first[key]])) as Partial<T>;
}

/** `words`: the runs that the user selected while typing in the cell, in place of all its text. */
export function sharedLook(table: TableElement, range: CellRange, words?: TextRun[]): SharedLook {
  const cells = placeCells(table).filter((place) => isInside(place, range)).map((place) => place.cell);
  const texts = cells.flatMap((cell) => {
    const runs = words ?? cell.runs;
    const withText = runs.filter((run) => run.text.trim());
    return (withText.length > 0 ? withText : [runs[0]]).map((run) => textLook(cell, run));
  });
  return {
    ...shared(texts),
    ...shared(cells.map(({ fill, align, valign }) => ({ fill: fill && fill.alpha > 0 ? fill.hex : null, align, valign }))),
  };
}

// ---------------------------------------------------------------- borders

export type BorderChoice = 'all' | 'outside' | 'inside' | 'top' | 'bottom' | 'none';

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
const SIDES = Object.keys(OPPOSITE) as Side[];

/** A line between two cells belongs to both. If only one had it, the browser and PowerPoint could draw different ones. */
export function setBorders(table: TableElement, range: CellRange, choice: BorderChoice, line: BorderStyle): TableElement {
  const isChosen = (side: Side, isOuter: boolean) =>
    choice === 'all' || choice === 'none' || (choice === 'outside' && isOuter) || (choice === 'inside' && !isOuter) || (choice === side && isOuter);

  return changeCells(table, wholeTable(table), (place) => {
    const borders = { ...place.cell.borders };
    const set = (side: Side) => {
      if (choice === 'none') delete borders[side];
      else borders[side] = line;
    };
    if (isInside(place, range)) {
      for (const side of SIDES) if (isChosen(side, place[side] === range[side])) set(side);
    } else {
      // A neighbor shares a side with the range. One that is longer than the range keeps its own line
      const isAbove = place.bottom === range.top - 1;
      const isBeside = place.right === range.left - 1 || place.left === range.right + 1;
      const fitsAcross = place.left >= range.left && place.right <= range.right;
      const fitsDown = place.top >= range.top && place.bottom <= range.bottom;
      const side: Side | null =
        (isAbove || place.top === range.bottom + 1) && fitsAcross
          ? isAbove ? 'bottom' : 'top'
          : isBeside && fitsDown
            ? place.right < range.left ? 'right' : 'left'
            : null;
      if (side && isChosen(OPPOSITE[side], true)) set(side);
    }
    return { ...place.cell, borders };
  });
}

// ---------------------------------------------------------------- rows and columns

/** A cell without text that looks like the one at this place. */
export function blankLike(table: TableElement, places: PlacedCell[], row: number, col: number): TableCellData {
  const model = covering(places, row, col) ?? places[0];
  const { cell } = model;
  const run = blankRun(runsToTypeIn(table, model.row, model.index)[0]);
  const { top, right, bottom, left } = cell.borders;
  const borders = {
    ...(top && model.top === row && { top }),
    ...(bottom && model.bottom === row && { bottom }),
    ...(left && model.left === col && { left }),
    ...(right && model.right === col && { right }),
  };
  return { ...cell, text: '', runs: [run], color: run.color ?? cell.color, isHeader: cell.isHeader ?? false, borders, colspan: undefined, rowspan: undefined };
}

const span = (from: number, to: number) => (to > from ? to - from + 1 : undefined);

/** Adds a row before the row `at`, with the look of the row `like`. */
export function insertRow(table: TableElement, at: number, like: number): TableElement {
  const places = placeCells(table);
  const isHeader = (row: number) => places.some((place) => place.top === row && place.cell.isHeader);
  // Next to a header, the new row is a normal one
  const body = table.rows.findIndex((_, row) => !isHeader(row));
  const model = isHeader(like) && body !== -1 ? body : like;

  const added: TableCellData[] = [];
  const crossed = new Set<PlacedCell>();
  table.colWidthsIn.forEach((_, col) => {
    const above = covering(places, at - 1, col);
    if (above && above.bottom >= at) crossed.add(above);
    else added.push(blankLike(table, places, model, col));
  });
  const rows = table.rows.map((row) => [...row]);
  for (const { row, index, cell, top, bottom } of crossed) rows[row][index] = { ...cell, rowspan: span(top, bottom + 1) };
  rows.splice(at, 0, added);

  const heights = [...fitTableToBox(table).rowHeightsIn];
  heights.splice(at, 0, heights[model]);
  return { ...table, rows, rowHeightsIn: heights, h: table.h + heights[at] };
}

const NEW_COLUMN_MIN_IN = 0.3;

/** Adds a column before the column `at`, with the look of the column `like`. */
export function insertColumn(table: TableElement, at: number, like: number, minWidthsIn: number[], maxTableWidthIn: number): TableElement {
  const places = placeCells(table);
  const rows = table.rows.map((row) => [...row]);
  const widened = new Set<PlacedCell>();
  table.rows.forEach((_, row) => {
    const before = covering(places, row, at - 1);
    if (before && before.right >= at) {
      widened.add(before);
      return;
    }
    const index = places.filter((place) => place.row === row && place.left < at).length;
    rows[row].splice(index, 0, blankLike(table, places, row, like));
  });
  for (const { row, index, cell, left, right } of widened) rows[row][index] = { ...cell, colspan: span(left, right + 1) };

  const widths = [...fitTableToBox(table).colWidthsIn];
  widths.splice(at, 0, widths[like]);
  const minima = [...minWidthsIn];
  minima.splice(at, 0, NEW_COLUMN_MIN_IN);
  const w = Math.max(table.w, Math.min(sum(minima), maxTableWidthIn));
  return { ...table, rows, colWidthsIn: shareSizes(widths, minima, w), w };
}

/** The first place that is left after the places from `from` to `to` are gone, and how many are left. */
function shrink(first: number, last: number, from: number, to: number) {
  const gone = Math.max(0, Math.min(last, to) - Math.max(first, from) + 1);
  const start = first < from ? first : Math.max(first, to + 1) - (to - from + 1);
  return { start, end: start + (last - first + 1 - gone) - 1, isGone: gone === last - first + 1 };
}

/** Deletes rows. Do not call it for all rows: the user deletes the table itself for that. */
export function deleteRows(table: TableElement, from: number, to: number): TableElement {
  const rows = table.rows.slice(to - from + 1).map((): TableCellData[] => []);
  for (const { top, bottom, cell } of placeCells(table).sort((a, b) => a.left - b.left)) {
    const { start, end, isGone } = shrink(top, bottom, from, to);
    if (!isGone) rows[start].push({ ...cell, rowspan: span(start, end) });
  }
  const rowHeightsIn = fitTableToBox(table).rowHeightsIn.filter((_, row) => row < from || row > to);
  return { ...table, rows, rowHeightsIn, h: sum(rowHeightsIn) };
}

/** Deletes columns. The table keeps its width. Do not call it for all columns. */
export function deleteColumns(table: TableElement, from: number, to: number): TableElement {
  const rows = table.rows.map((): TableCellData[] => []);
  for (const { row, left, right, cell } of placeCells(table)) {
    const { start, end, isGone } = shrink(left, right, from, to);
    if (!isGone) rows[row].push({ ...cell, colspan: span(start, end) });
  }
  const colWidthsIn = table.colWidthsIn.filter((_, col) => col < from || col > to);
  return joinEmptyRows({ ...table, rows, ...fitTableToBox({ ...table, colWidthsIn }) });
}

/** A row where no cell starts is only the lower part of the row above it. PowerPoint cannot read it. */
export function joinEmptyRows(table: TableElement): TableElement {
  const empty = table.rows.findIndex((row, i) => i > 0 && row.length === 0);
  if (empty === -1) return table;
  const rowHeightsIn = table.rowHeightsIn.map((height, row) => (row === empty - 1 ? height + table.rowHeightsIn[empty] : height));
  const joined = deleteRows(table, empty, empty);
  return joinEmptyRows({ ...joined, h: table.h, rowHeightsIn: rowHeightsIn.filter((_, row) => row !== empty) });
}

// ---------------------------------------------------------------- copied cells

/**
 * The cells of a range as a table of their own, with their look, at the same place on the slide. Of a merged cell that
 * starts outside of the range only the look is there: it has no `isHeader`, as a cell that the HTML did not have.
 */
export function cutOut(table: TableElement, range: CellRange): TableElement {
  const { colWidthsIn, rowHeightsIn } = fitTableToBox(table);
  const rows: TableCellData[][] = Array.from({ length: range.bottom - range.top + 1 }, () => []);
  const places = placeCells(table).filter((place) => touches(place, range));
  for (const place of places.sort((a, b) => a.left - b.left)) {
    const [top, left] = [Math.max(place.top, range.top), Math.max(place.left, range.left)];
    const isWhole = top === place.top && left === place.left;
    const look = blankRun(runsToTypeIn(table, place.row, place.index)[0]);
    const own = place.cell.isHeader === undefined ? { ...place.cell, color: look.color ?? place.cell.color, isHeader: false } : place.cell;
    rows[top - range.top].push({
      ...(isWhole ? own : { ...place.cell, text: '', runs: [look], isHeader: undefined }),
      colspan: span(left, Math.min(place.right, range.right)),
      rowspan: span(top, Math.min(place.bottom, range.bottom)),
    });
  }
  const [widths, heights] = [colWidthsIn.slice(range.left, range.right + 1), rowHeightsIn.slice(range.top, range.bottom + 1)];
  const [x, y] = [table.x + sum(colWidthsIn.slice(0, range.left)), table.y + sum(rowHeightsIn.slice(0, range.top))];
  return joinEmptyRows({ ...table, x, y, w: sum(widths), h: sum(heights), colWidthsIn: widths, rowHeightsIn: heights, rows });
}

/** From dark red to light red, but not orange or brown. */
function isRed(hex: string): boolean {
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return r >= 0x70 && r >= 2.5 * g && r >= 2.5 * b;
}

/** The words of all cells, to put them into other cells. They bring no look, but a negative that only its red color shows stays red. */
export function blockOf(table: TableElement): CellBlock {
  const cells = placeCells(table).filter(({ cell }) => cell.isHeader !== undefined);
  return {
    rows: table.rows.length,
    cols: table.colWidthsIn.length,
    cells: cells.map(({ cell, top, left, bottom, right }) => {
      const words = plainText(cell.runs);
      const isUnsigned = isFigure(words) && !/[-(\u2212\u2013]/.test(words);
      const runs = cell.runs.map(({ text, breakLine, script, strike, color = cell.color }) => ({
        text,
        ...(breakLine && { breakLine }),
        ...(script && { script }),
        ...(strike && { strike }),
        ...(isUnsigned && isRed(color) && { color }),
      }));
      return { top, left, bottom, right, align: cell.align, runs: words ? runs : [] };
    }),
  };
}

// ---------------------------------------------------------------- pasted cells

/** `range`: where the cells are now. `noPlaceFor`: words that would be lost behind a merged cell, so nothing changes. */
export type PutCells = { table: TableElement; range: CellRange; rowsAdded: number; columnsAdded: number } | { noPlaceFor: string } | 'tooMany';

/**
 * Puts copied cells into the table, from one place to the right and down. Only words change; the look of each cell
 * stays. If the table is too small it gets more rows and columns at its end, as in PowerPoint.
 */
export function putCells(table: TableElement, at: { row: number; col: number }, block: CellBlock, minWidthsIn: number[]): PutCells {
  const range = { top: at.row, left: at.col, bottom: at.row + block.rows - 1, right: at.col + block.cols - 1 };
  const whole = wholeTable(table);
  const [rowsAdded, columnsAdded] = [Math.max(0, range.bottom - whole.bottom), Math.max(0, range.right - whole.right)];
  if ((rowsAdded > 0 && range.bottom >= MAX_TABLE) || (columnsAdded > 0 && range.right >= MAX_TABLE)) return 'tooMany';

  let next = table;
  for (let col = whole.right + 1; col <= range.right; col += 1) {
    const minima = next.colWidthsIn.map((_, i) => minWidthsIn[i] ?? NEW_COLUMN_MIN_IN);
    // Wider than the slide, if it must be: the user sees that, but not a number that is squeezed
    next = insertColumn(next, col, col - 1, minima, Infinity);
  }
  for (let row = whole.bottom + 1; row <= range.bottom; row += 1) next = insertRow(next, row, row - 1);

  const places = placeCells(next);
  const wordsAt = new Map<PlacedCell, TextRun[]>();
  for (const copied of block.cells) {
    const { top, left, bottom, right } = { top: at.row + copied.top, left: at.col + copied.left, bottom: at.row + copied.bottom, right: at.col + copied.right };
    // The other places of a merged cell are empty
    for (const place of places) if (place.top >= top && place.top <= bottom && place.left >= left && place.left <= right) wordsAt.set(place, []);
    const start = covering(places, top, left);
    if (start?.top === top && start.left === left) wordsAt.set(start, copied.runs);
    else if (copied.runs.length > 0) return { noPlaceFor: plainText(copied.runs) };
  }
  const rows = next.rows.map((row) => [...row]);
  for (const [{ row, index, cell }, words] of wordsAt) {
    // A strike says something about the old number, not about the cell
    const look = blankRun(runsToTypeIn(next, row, index)[0]);
    delete look.strike;
    const filled = withRuns(cell, words.length > 0 ? words.map((run) => ({ ...look, ...run })) : [look]);
    // A cell that the HTML did not have has the color of the slide
    rows[row][index] = cell.isHeader === undefined ? { ...filled, isHeader: false, color: look.color ?? cell.color } : filled;
  }
  return { table: { ...next, rows }, range, rowsAdded, columnsAdded };
}

/** Makes the columns `from` to `to` as wide as their longest word. The others give the width, and only then the table grows, also past the slide. */
export function widenToWords(table: TableElement, { from, to }: { from: number; to: number }, wordsIn: number[]): TableElement {
  const widths = fitTableToBox(table).colWidthsIn;
  const minima = widths.map((width, col) => (col >= from && col <= to ? wordsIn[col] : Math.min(width, wordsIn[col])));
  if (widths.every((width, col) => width >= minima[col] - 0.005)) return table;
  const w = Math.max(table.w, sum(minima));
  return { ...table, colWidthsIn: shareSizes(widths, minima, w), w };
}

// ---------------------------------------------------------------- sizes, in inches

const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);

/** Shares `total` in the proportion of `wanted`. What would get less than its minimum gets the minimum. */
function shareSizes(wanted: number[], minima: number[], total: number): number[] {
  const atMinimum = new Set<number>();
  for (;;) {
    const free = total - sum(minima.filter((_, i) => atMinimum.has(i)));
    const share = free / sum(wanted.filter((_, i) => !atMinimum.has(i)));
    const tight = wanted.findIndex((size, i) => !atMinimum.has(i) && size * share < minima[i] - 1e-9);
    if (tight === -1) return wanted.map((size, i) => (atMinimum.has(i) ? minima[i] : size * share));
    atMinimum.add(tight);
    // Not enough room for all of them: share it in the proportion of what they need
    if (atMinimum.size === wanted.length) return minima.map((size) => (size * total) / sum(minima));
  }
}

/** Gives width to the column `to` and takes it from the column `from`. */
function moveWidth(table: TableElement, to: number, from: number, byIn: number, minWidthsIn: number[]): TableElement {
  const widths = [...fitTableToBox(table).colWidthsIn];
  // A column that already is too narrow does not jump to its minimum
  const least = (col: number) => Math.min(widths[col], minWidthsIn[col]);
  const by = Math.max(least(to) - widths[to], Math.min(widths[from] - least(from), byIn));
  widths[to] += by;
  widths[from] -= by;
  return { ...table, colWidthsIn: widths };
}

/** Moves the line before the column `col`. The table keeps its width. */
export function moveColumnLine(table: TableElement, col: number, byIn: number, minWidthsIn: number[]): TableElement {
  return moveWidth(table, col - 1, col, byIn, minWidthsIn);
}

/** Moves the line under a row. The rows below it move, and the table gets taller or shorter. */
export function moveRowLine(table: TableElement, row: number, byIn: number, minHeightsIn: number[]): TableElement {
  const heights = [...fitTableToBox(table).rowHeightsIn];
  heights[row] = Math.max(Math.min(heights[row], minHeightsIn[row]), heights[row] + byIn);
  return { ...table, rowHeightsIn: heights, h: sum(heights) };
}

/** Gives a column the width its text needs. The next column gives or takes the difference. */
export function fitColumn(table: TableElement, col: number, neededIn: number, minWidthsIn: number[]): TableElement {
  const neighbor = col + 1 < table.colWidthsIn.length ? col + 1 : col - 1;
  if (neighbor < 0) return table;
  return moveWidth(table, col, neighbor, neededIn - fitTableToBox(table).colWidthsIn[col], minWidthsIn);
}

function distribute(sizes: number[], from: number, to: number, minima: number[]): number[] {
  // One row or column alone has nothing to share with, so the user means all of them
  const [first, last] = from === to ? [0, sizes.length - 1] : [from, to];
  const chosen = sizes.slice(first, last + 1);
  const equal = shareSizes(chosen.map(() => 1), minima.slice(first, last + 1), sum(chosen));
  return sizes.map((size, i) => (i >= first && i <= last ? equal[i - first] : size));
}

export function distributeColumns(table: TableElement, from: number, to: number, minWidthsIn: number[]): TableElement {
  return { ...table, colWidthsIn: distribute(fitTableToBox(table).colWidthsIn, from, to, minWidthsIn) };
}

export function distributeRows(table: TableElement, from: number, to: number, minHeightsIn: number[]): TableElement {
  return { ...table, rowHeightsIn: distribute(fitTableToBox(table).rowHeightsIn, from, to, minHeightsIn) };
}

/** The table with the row heights that the browser needs to show its text. PowerPoint then starts from the same heights. */
export function growRows(table: TableElement, drawnHeightsIn: number[]): TableElement {
  const { rowHeightsIn } = fitTableToBox(table);
  if (rowHeightsIn.every((height, row) => (drawnHeightsIn[row] ?? 0) - height < 0.005)) return table;
  const heights = rowHeightsIn.map((height, row) => Math.max(height, drawnHeightsIn[row] ?? 0));
  return { ...table, rowHeightsIn: heights, h: sum(heights) };
}
