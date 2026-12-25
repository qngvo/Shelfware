import { blankLike, joinEmptyRows, placeCells, setBorders } from './editTable.ts';
import { plainText } from './editText.ts';
import { readableOn } from './pieChart.ts';
import { parsePrintedNumber } from './printedNumbers.ts';
import type { CellBlock, CopiedCell } from './readCells.ts';
import { colorAt, newObjectId, newTextBox, type SlideSize } from './slideObjects.ts';
import type { BorderStyle, SlideData, TableCellData, TableElement } from './types.ts';

/**
 * A new table from copied cells. Font, colors, shading and lines come from a table in the deck, so that it fits in.
 * Bold and italic rows, total lines, merged cells, alignment and indents come from Excel, so that totals stand out.
 */

/** Only the browser knows these: the width of each column at its longest word, and with its text on one line. */
export interface TableNeed {
  wordsIn: number[];
  textIn: number[];
  /** The height of each row at the width that the columns have now. */
  rowsIn: number[];
}

/** The table that the next one should look like: on this slide, else on the closest one before, else after. */
export function nearestTable(slides: SlideData[], slideIndex: number): TableElement | undefined {
  const inOrder = [...slides.slice(0, slideIndex + 1).reverse(), ...slides.slice(slideIndex + 1)];
  for (const { elements } of inOrder) {
    const tables = elements.filter((el): el is TableElement => el.kind === 'table' && !el.hidden && el.rows.length > 1 && el.colWidthsIn.length > 1);
    if (tables.length > 0) return tables.reduce((largest, table) => (table.rows.flat().length > largest.rows.flat().length ? table : largest));
  }
  return undefined;
}

const isYear = (words: string) => /^(19|20)\d\d$/.test(words);

/** How many rows at the top are a header. Excel does not say it. Two, if the first is only a title such as "US$ in millions". */
export function headerRowsOf(block: CellBlock): number {
  const wordsIn = (row: number) => block.cells.filter((cell) => cell.top === row).map((cell) => plainText(cell.runs)).filter(Boolean);
  const hasFigure = (row: number) => wordsIn(row).some((words) => parsePrintedNumber(words) !== null && !isYear(words));
  if (hasFigure(0)) return 0;
  const isTitle = wordsIn(0).length === 1 && !hasFigure(1);
  return Math.min(isTitle ? 2 : 1, block.rows - 1);
}

// ---------------------------------------------------------------- the look

/** How a cell without words looks at each place. */
type LookAt = (place: { row: number; col: number; isHeader: boolean }) => TableCellData;

const mostCommon = <T,>(values: T[]): T | undefined => {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** `headerRows`, `rows` and `cols` are the ones of the new table. */
function lookOfModel(model: TableElement, headerRows: number, rows: number, cols: number): LookAt {
  const places = placeCells(model);
  const [lastRow, lastCol] = [model.rows.length - 1, model.colWidthsIn.length - 1];
  const cellsIn = (row: number) => places.filter((place) => place.top === row && place.cell.isHeader !== undefined).map((place) => place.cell);
  const firstBody = Math.max(1, model.rows.findIndex((_, row) => cellsIn(row).some((cell) => !cell.isHeader)));
  const body = model.rows.map((_, row) => row).slice(firstBody);
  // A total is bold in all of its cells. The other rows show what a plain row looks like, and if two take turns
  const isTotal = (row: number) => cellsIn(row).every((cell) => cell.runs[0]?.bold ?? cell.bold);
  const plain = body.filter((row) => !isTotal(row));
  const models = (plain.length > 0 ? plain : body).slice(0, 2);
  // One red number in the deck must not make a red table
  const colorOf = (isFirst: boolean) =>
    mostCommon(models.concat(plain).flatMap((row) => places.filter((p) => p.top === row && (p.left === 0) === isFirst && p.cell.text).map((p) => p.cell.runs[0]?.color ?? p.cell.color)));
  const colors = { first: colorOf(true), other: colorOf(false) };

  return ({ row, col, isHeader }) => {
    const modelRow = isHeader ? Math.min(row, firstBody - 1) : models[(row - headerRows) % models.length];
    const look = blankLike(model, places, modelRow, col === 0 ? 0 : 1);
    const [run] = look.runs;
    const color = (isHeader ? undefined : col === 0 ? colors.first : colors.other) ?? look.color;
    // The right and the lower edge of the table
    const { right: inner, ...borders } = look.borders;
    const right = col === cols - 1 ? blankLike(model, places, modelRow, lastCol).borders.right : inner;
    const bottom = (row === rows - 1 && blankLike(model, places, lastRow, col === 0 ? 0 : 1).borders.bottom) || borders.bottom;
    const { bold, italic } = isHeader ? { bold: run.bold ?? look.bold, italic: run.italic ?? look.italic } : { bold: undefined, italic: undefined };
    return {
      ...look,
      color,
      bold,
      italic,
      fontSizePt: run.fontSizePt ?? look.fontSizePt,
      fontFace: run.fontFace ?? look.fontFace,
      isHeader,
      textDirection: undefined,
      borders: { ...borders, ...(right && { right }), ...(bottom && { bottom }) },
    };
  };
}

const PLAIN_PT = 12;

function plainLook(slides: SlideData[], slideIndex: number, slide: SlideSize, headerRows: number): LookAt {
  const { fontFace, color } = newTextBox(slides, slideIndex, { x: slide.w / 2, y: slide.h / 2 }, slide);
  const line: BorderStyle = { color, alpha: 1, widthPt: 1, dash: 'solid' };
  return ({ row, isHeader }) => ({
    text: '',
    runs: [],
    color,
    fontFace,
    fontSizePt: PLAIN_PT,
    bold: isHeader || undefined,
    align: 'left',
    valign: 'middle',
    isHeader,
    borders: {
      ...(isHeader && row === headerRows - 1 && { bottom: line }),
      ...(headerRows > 0 && row === headerRows && { top: line }),
    },
    paddingPt: { top: 4, right: 6, bottom: 4, left: 6 },
  });
}

/** The import gives the side that text is not aligned to less space. So the wide side goes where the text now starts. */
function spaceFor({ paddingPt }: TableCellData, { align, indentPt = 0 }: CopiedCell): TableCellData['paddingPt'] {
  const [narrow, wide] = [Math.min(paddingPt.left, paddingPt.right), Math.max(paddingPt.left, paddingPt.right)];
  return { ...paddingPt, left: align === 'left' ? wide + indentPt : narrow, right: align === 'right' ? wide : narrow };
}

/** A look from another slide can have white text without a dark cell behind it. */
function readable(cell: TableCellData, slideColor: string): TableCellData {
  const background = cell.fill && cell.fill.alpha > 0.5 ? cell.fill.hex : slideColor;
  return {
    ...cell,
    color: readableOn(cell.color, background),
    runs: cell.runs.map((run) => ({ ...run, color: readableOn(run.color ?? cell.color, background) })),
  };
}

/** The words of a copied cell in the look of the table. */
function fillCell(look: TableCellData, copied: CopiedCell): TableCellData {
  const emphasis = look.isHeader ? {} : { bold: copied.bold, italic: copied.italic };
  const { bold, italic, color, fontSizePt, fontFace } = { ...look, ...emphasis };
  const base = { bold, italic, color, fontSizePt, fontFace };
  const words = copied.runs.length > 0 ? copied.runs : [{ text: '' }];
  return {
    ...look,
    ...emphasis,
    runs: words.map((run) => ({ ...base, ...run })),
    text: plainText(copied.runs),
    align: copied.align,
    colspan: copied.right > copied.left ? copied.right - copied.left + 1 : undefined,
    rowspan: copied.bottom > copied.top ? copied.bottom - copied.top + 1 : undefined,
    paddingPt: spaceFor(look, copied),
  };
}

// ---------------------------------------------------------------- the table

const MOST_LINE_PT = 1.5;

/** The lines above and below totals. Lines on most rows are a grid, and there the deck decides. */
function withTotalLines(table: TableElement, block: CellBlock, headerRows: number): TableElement {
  const lined = block.cells.filter((cell) => cell.top >= headerRows && (cell.lineAbovePt || cell.lineBelowPt));
  if (new Set(lined.map((cell) => cell.top)).size > (block.rows - headerRows) / 2) return table;
  let next = table;
  for (const cell of lined) {
    const { color } = table.rows[cell.top][0] ?? table.rows[0][0];
    const line = (widthPt: number): BorderStyle => ({ color, alpha: 1, widthPt: Math.min(MOST_LINE_PT, widthPt), dash: 'solid' });
    if (cell.lineAbovePt) next = setBorders(next, cell, 'top', line(cell.lineAbovePt));
    if (cell.lineBelowPt) next = setBorders(next, cell, 'bottom', line(cell.lineBelowPt));
  }
  return next;
}

/** The sizes are only a start: `columnWidths` gives the real ones when the browser has drawn the table. */
export function tableFromCells(block: CellBlock, slides: SlideData[], slideIndex: number, slide: SlideSize): TableElement {
  const headerRows = headerRowsOf(block);
  const model = nearestTable(slides, slideIndex);
  const lookAt = model ? lookOfModel(model, headerRows, block.rows, block.cols) : plainLook(slides, slideIndex, slide, headerRows);
  const slideColor = colorAt(slides[slideIndex], { x: slide.w / 2, y: slide.h / 2 });
  const rows: TableCellData[][] = Array.from({ length: block.rows }, () => []);
  for (const cell of [...block.cells].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const look = lookAt({ row: cell.top, col: cell.left, isHeader: cell.top < headerRows });
    rows[cell.top].push(readable(fillCell(look, cell), slideColor));
  }
  const table: TableElement = {
    id: newObjectId(),
    kind: 'table',
    label: 'Table',
    x: 0,
    y: 0,
    w: block.cols,
    h: block.rows * 0.3,
    zIndex: 1,
    rows,
    colWidthsIn: Array.from({ length: block.cols }, () => 1),
    rowHeightsIn: Array.from({ length: block.rows }, () => 0.3),
  };
  // A title over two full rows leaves a row in which no cell starts
  return joinEmptyRows(withTotalLines(table, block, headerRows));
}

// ---------------------------------------------------------------- sizes

/** The size of most of its text. */
export const textSizeOf = (table: TableElement): number => mostCommon(table.rows.flat().map((cell) => cell.fontSizePt)) ?? PLAIN_PT;

const changeEach = (table: TableElement, change: (cell: TableCellData) => TableCellData): TableElement => ({ ...table, rows: table.rows.map((row) => row.map(change)) });

/** The table with most of its text in this size, and the rest in proportion, also the space in the cells. */
export function withTextSize(table: TableElement, sizePt: number): TableElement {
  const by = sizePt / textSizeOf(table);
  const scale = (size: number) => Math.round(size * by * 100) / 100;
  if (by === 1) return table;
  return changeEach(table, (cell) => {
    const { top, right, bottom, left } = cell.paddingPt;
    return {
      ...cell,
      fontSizePt: scale(cell.fontSizePt),
      lineSpacingPt: cell.lineSpacingPt && scale(cell.lineSpacingPt),
      runs: cell.runs.map((run) => ({ ...run, fontSizePt: scale(run.fontSizePt ?? cell.fontSizePt) })),
      paddingPt: { top: scale(top), right: scale(right), bottom: scale(bottom), left: scale(left) },
    };
  });
}

const LEAST_SPACE_PT = 1.5;

/** Takes this much space above and below the text of each row, but always leaves a little. */
const withLowerRows = (table: TableElement, byPt: number): TableElement =>
  changeEach(table, (cell) => {
    const less = (space: number) => Math.min(space, Math.max(LEAST_SPACE_PT, space - byPt / 2));
    return { ...cell, paddingPt: { ...cell.paddingPt, top: less(cell.paddingPt.top), bottom: less(cell.paddingPt.bottom) } };
  });

const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);

/** Columns as wide as their text. Without room for that, only the widest give way. null: a word would have to break. */
export function columnWidths({ wordsIn, textIn }: Omit<TableNeed, 'rowsIn'>, freeIn: number): number[] | null {
  if (sum(textIn) <= freeIn) return textIn;
  if (sum(wordsIn) > freeIn) return null;
  const capped = (cap: number) => textIn.map((width, col) => Math.max(wordsIn[col], Math.min(width, cap)));
  let [low, high] = [0, freeIn];
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (sum(capped(middle)) <= freeIn) low = middle;
    else high = middle;
  }
  return capped(low);
}

const SMALLEST_PT = 8;
/** What stays free on each side of the slide. */
const MARGIN_IN = 0.5;

/**
 * The table in the middle of the slide. If it is too high, first the space between the rows gives way, and then the
 * text gets smaller. At 8 pt it stops: smaller text cannot be read, so the table then runs over the edge.
 * `measure` draws a table and measures it.
 */
export function fitOnSlide(start: TableElement, slide: SlideSize, measure: (table: TableElement) => TableNeed): TableElement {
  const [freeWidth, freeHeight] = [slide.w - 2 * MARGIN_IN, slide.h - 2 * MARGIN_IN];
  const withHeights = (table: TableElement): TableElement => {
    const { rowsIn } = measure(table);
    return { ...table, rowHeightsIn: rowsIn, h: sum(rowsIn) };
  };
  let table = start;
  for (let sizePt = textSizeOf(start); ; sizePt = Math.max(SMALLEST_PT, Math.ceil(sizePt) - 1)) {
    const isLast = sizePt <= SMALLEST_PT;
    const sized = withTextSize(start, sizePt);
    const need = measure(sized);
    const widths = columnWidths(need, freeWidth);
    if (widths || isLast) {
      const colWidthsIn = widths ?? need.wordsIn;
      table = withHeights({ ...sized, colWidthsIn, w: sum(colWidthsIn) });
      const tooHighPt = ((table.h - freeHeight) * 72) / table.rows.length;
      if (tooHighPt > 0) table = withHeights(withLowerRows(table, tooHighPt));
    }
    if (isLast || (widths && table.h <= freeHeight + 0.01)) break;
  }
  return { ...table, x: Math.max(0, (slide.w - table.w) / 2), y: Math.max(0, (slide.h - table.h) / 2) };
}
