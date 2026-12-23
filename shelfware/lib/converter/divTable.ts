/**
 * Finds tables that are built from layout blocks (<div>) instead of <table>.
 *
 * A card layout can also have rows and columns, so a block counts as a table only if:
 * 1. its cells line up in the same columns on every row,
 * 2. its cells hold short, plain content and do not look like cards, and
 * 3. something marks it as a table: row lines, striped rows, a header band, or columns of numbers.
 * When in doubt the answer is "not a table", and the blocks export as separate boxes as before.
 */
import { parseBoxShadow, parseCssColor } from './convertUtils.ts';
import { readBackground } from './tableCellText.ts';
import { SKIP_TAGS } from './textRuns.ts';
import type { DrawnLine, GridCell, TableLayout } from './tableExtractor.ts';

export interface FoundDivTable {
  layout: TableLayout;
  /** Children of the container that the table replaces. */
  consumed: Element[];
}

interface Row {
  node: Element | null;
  section: Element | null;
  cells: Element[];
  /** The child of the container that holds this row. */
  owner: Element | null;
  top: number;
  bottom: number;
  /** A thin block or <hr> below the row that draws a line. */
  divider?: Divider;
}

interface Divider {
  node: Element;
  line: DrawnLine;
}

interface DivTableContext {
  win: Window;
  /** Pixel sizes below are written for a 1280px slide. This scales them to the real slide. */
  unit: number;
}

const COMPLEX_CONTENT = 'table, ul, ol, h1, h2, h3, canvas, video, iframe, form, textarea, pre, blockquote';
const NUMBER_LIKE = /^[\s(+\-−–~<>]*(US)?[$€£¥₫]?\s?\d[\d.,]*\s?(%|x|k|m|mm|bn|b|bps|pts?|days?)?\s?\)?$|^(nm|na|n\/a|-|–|—)$/i;
const TABLE_NAME = /(^|[\s_-])(table|tbl)([\s_-]|$)/i;

export function findDivTables(ctx: DivTableContext, container: Element): FoundDivTable[] {
  const children = shownChildren(ctx, container);
  if (children.length < 2) return [];
  const hinted = isNamedTable(ctx.win, container);

  const found: FoundDivTable[] = [];
  for (const run of collectRowRuns(ctx, container, children)) {
    const match = longestTable(ctx, run, hinted);
    if (match) found.push(match);
  }
  if (found.length > 0) return found;

  const flat = readFlatGrid(ctx, container, children);
  const layout = flat && evaluate(ctx, flat, hinted);
  if (!layout) return [];
  const lastLine = flat[flat.length - 1].divider?.node;
  return [{ layout, consumed: children.filter((child) => child !== lastLine) }];
}

function shownChildren(ctx: DivTableContext, el: Element): Element[] {
  return Array.from(el.children).filter(
    (c) => !SKIP_TAGS.has(c.tagName.toLowerCase()) && ctx.win.getComputedStyle(c).display !== 'none'
  );
}

function hasDirectText(el: Element): boolean {
  return Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent || '').trim() !== '');
}

function textOf(el: Element): string {
  return (el.textContent || '').replace(/\s+/g, ' ').trim();
}

function isNamedTable(win: Window, el: Element): boolean {
  return (
    /^(inline-)?table$/.test(win.getComputedStyle(el).display) ||
    /^(table|grid)$/.test(el.getAttribute('role') || '') ||
    TABLE_NAME.test(el.getAttribute('class') || '')
  );
}

function isCard(ctx: DivTableContext, el: Element): boolean {
  const { isBoxed, hasShadow, radius } = readFacts(ctx, el);
  return hasShadow || (isBoxed && radius > 4 * ctx.unit);
}

/** The line that a thin, empty block or an <hr> draws, or null. */
function readDivider(ctx: DivTableContext, container: Element, el: Element): DrawnLine | null {
  const rect = el.getBoundingClientRect();
  if (textOf(el) !== '' || rect.height > 3 * ctx.unit) return null;
  if (rect.width <= container.getBoundingClientRect().width * 0.5) return null;
  const cs = ctx.win.getComputedStyle(el);
  const border = hasLine(cs, 'top') ? 'top' : hasLine(cs, 'bottom') ? 'bottom' : null;
  const color = readBackground(cs) || (border && parseCssColor(cs.getPropertyValue(`border-${border}-color`)));
  return color ? { color, widthPx: rect.height } : null;
}

/** Cells of a block whose children sit side by side in one line, or null. */
function readRowCells(ctx: DivTableContext, el: Element): Element[] | null {
  const cs = ctx.win.getComputedStyle(el);
  if (!/flex|grid|^table-row$/.test(cs.display) || hasDirectText(el)) return null;
  const cells = shownChildren(ctx, el);
  if (cells.length < 2) return null;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  for (const cell of cells) {
    if (/absolute|fixed/.test(ctx.win.getComputedStyle(cell).position)) return null;
    const rect = cell.getBoundingClientRect();
    if (rect.left < right - 1) return null;
    right = rect.right;
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  // Every cell must share some height with the others, or the line has wrapped.
  return bottom - top > -2 ? cells : null;
}

function collectRowRuns(
  ctx: DivTableContext,
  container: Element,
  children: Element[]
): Row[][] {
  const runs: Row[][] = [];
  let run: Row[] = [];
  const endRun = () => {
    // If one block holds all the rows, that block is the table. It gets its own turn later.
    if (new Set(run.map((row) => row.owner)).size >= 2) runs.push(run);
    run = [];
  };
  const addRow = (node: Element, cells: Element[], section: Element | null, owner: Element) => {
    const rect = node.getBoundingClientRect();
    run.push({ node, section, cells, owner, top: rect.top, bottom: rect.bottom });
  };

  for (const child of children) {
    const cells = readRowCells(ctx, child);
    if (cells) {
      addRow(child, cells, null, child);
      continue;
    }
    const rect = child.getBoundingClientRect();
    const line = readDivider(ctx, container, child);
    if (line) {
      if (run.length > 0) run[run.length - 1].divider = { node: child, line };
      continue;
    }
    const inner = hasDirectText(child) ? [] : shownChildren(ctx, child);
    const innerCells = inner.map((el) => readRowCells(ctx, el));
    if (inner.length > 0 && innerCells.every(Boolean) && !isCard(ctx, child)) {
      // Space between two groups of rows means two tables.
      if (run.length > 0 && rect.top - run[run.length - 1].bottom > 4 * ctx.unit) endRun();
      inner.forEach((el, i) => addRow(el, innerCells[i]!, child, child));
      continue;
    }
    // A line of plain text between rows is a section title such as "Revenue".
    if (child.children.length === 0 && textOf(child) !== '' && !/^h[1-6]$/i.test(child.tagName)) {
      addRow(child, [child], null, child);
      continue;
    }
    endRun();
  }
  endRun();
  return runs;
}

function consumedBy(rows: Row[]): Element[] {
  return [...new Set(rows.flatMap((row, i) => {
    // The line below the last row stays a separate line.
    const divider = i < rows.length - 1 && row.divider ? [row.divider.node] : [];
    return row.owner ? [row.owner, ...divider] : divider;
  }))];
}

/** A title bar or a note can touch the table, so try again without the first or last lines. */
function longestTable(ctx: DivTableContext, rows: Row[], hinted: boolean): FoundDivTable | null {
  for (let dropped = 0; dropped <= 3; dropped++) {
    for (let start = 0; start <= dropped; start++) {
      const part = rows.slice(start, rows.length - (dropped - start));
      if (part.length < 2 || part[0].cells.length < 2 || part[part.length - 1].cells.length < 2) continue;
      // Never cut a block of rows in half.
      const outside = rows.filter((row) => !part.includes(row));
      if (outside.some((row) => part.some((p) => p.owner === row.owner))) continue;
      const layout = evaluate(ctx, part, hinted);
      if (layout) return { layout, consumed: consumedBy(part) };
    }
  }
  return null;
}

/** Reads one CSS grid that holds all cells directly, with no element for each row. */
function readFlatGrid(ctx: DivTableContext, container: Element, children: Element[]): Row[] | null {
  const { win } = ctx;
  if (!/grid$/.test(win.getComputedStyle(container).display) || hasDirectText(container)) return null;
  const cells = children.flatMap((c) => (win.getComputedStyle(c).display === 'contents' ? shownChildren(ctx, c) : [c]));
  const rows: Row[] = [];
  let right = Infinity;
  let startRow = true;
  for (const cell of cells) {
    const line = readDivider(ctx, container, cell);
    if (line) {
      if (rows.length === 0) return null;
      rows[rows.length - 1].divider = { node: cell, line };
      right = Infinity;
      startRow = true;
      continue;
    }
    if (/absolute|fixed/.test(win.getComputedStyle(cell).position)) return null;
    const rect = cell.getBoundingClientRect();
    if (startRow || rect.left < right - 1) rows.push({ node: null, section: null, cells: [], owner: null, top: rect.top, bottom: Infinity });
    const row = rows[rows.length - 1];
    row.cells.push(cell);
    row.top = Math.min(row.top, rect.top);
    right = rect.right;
    startRow = false;
  }
  // A cell that spans rows is taller than its row, so the row ends where most of its cells end.
  rows.forEach((row, i) => {
    const nextTop = rows[i + 1]?.top ?? Infinity;
    const ends = row.cells.map((c) => c.getBoundingClientRect().bottom);
    const own = ends.filter((end) => end <= nextTop + 1);
    row.bottom = own.length > 0 ? Math.max(...own) : Math.min(nextTop, ...ends);
  });
  return rows;
}

interface CellFacts {
  text: string;
  rect: DOMRect;
  height: number;
  radius: number;
  hasBg: boolean;
  isBoxed: boolean;
  hasShadow: boolean;
  isLabel: boolean;
}

function readFacts(ctx: DivTableContext, el: Element): CellFacts {
  const cs = ctx.win.getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const text = textOf(el);
  const hasBg = Boolean(readBackground(cs));
  const framed = (['top', 'right', 'bottom', 'left'] as const).every((side) => hasLine(cs, side));
  return {
    text,
    rect,
    height: rect.height,
    radius: parseFloat(cs.borderTopLeftRadius) || 0,
    hasBg,
    isBoxed: hasBg || framed,
    hasShadow: Boolean(parseBoxShadow(cs.boxShadow)),
    isLabel: rect.height <= 34 * ctx.unit && text.length <= 24,
  };
}

function hasLine(cs: CSSStyleDeclaration, side: 'top' | 'right' | 'bottom' | 'left'): boolean {
  return (
    !/^(none|hidden|)$/.test(cs.getPropertyValue(`border-${side}-style`)) &&
    parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0 &&
    Boolean(parseCssColor(cs.getPropertyValue(`border-${side}-color`)))
  );
}

/** A table cell holds a word, a number, or a short note. Big figures with captions are cards. */
function hasPlainContent(ctx: DivTableContext, cell: Element): boolean {
  const { win, unit } = ctx;
  if (cell.matches(COMPLEX_CONTENT) || cell.querySelector(COMPLEX_CONTENT)) return false;
  if (textOf(cell).length > 260) return false;
  const graphics = [cell, ...Array.from(cell.querySelectorAll('svg, img'))].filter((el) => /^(svg|img)$/i.test(el.tagName));
  if (graphics.some((el) => el.getBoundingClientRect().height > 60 * unit)) return false;

  const sizes: number[] = [];
  let blocks = 0;
  for (const el of [cell, ...Array.from(cell.querySelectorAll('*'))]) {
    if (!hasDirectText(el) || el.closest('svg')) continue;
    const cs = win.getComputedStyle(el);
    if (!/^inline/.test(cs.display)) blocks += 1;
    if (!/^(super|sub)$/.test(cs.verticalAlign)) sizes.push(parseFloat(cs.fontSize) || 14);
  }
  if (sizes.length === 0) return true;
  const largest = Math.max(...sizes);
  return blocks <= 3 && largest <= 26 * unit && largest / Math.min(...sizes) <= 1.7;
}

function evaluate(ctx: DivTableContext, rows: Row[], hinted: boolean): TableLayout | null {
  const { win, unit } = ctx;
  const colCount = Math.max(...rows.map((row) => row.cells.length));
  const fullRows = rows.filter((row) => row.cells.length === colCount);
  if (colCount < 2 || rows.length < 2 || fullRows.length < 2) return null;

  // Rows must follow each other closely, from top to bottom.
  const gaps = rows.slice(1).map((row, i) => row.top - rows[i].bottom);
  if (gaps.some((gap) => gap < -2 || gap > 16 * unit)) return null;

  const facts = rows.map((row) => row.cells.map((cell) => readFacts(ctx, cell)));
  const fullFacts = facts.filter((row) => row.length === colCount);

  // One straight line must fit between each pair of columns.
  const rowRects = rows.map((row) => row.node?.getBoundingClientRect());
  const allFacts = facts.flat();
  const colLines = [Math.min(...allFacts.map((f) => f.rect.left), ...rowRects.map((r) => r?.left ?? Infinity))];
  for (let c = 1; c < colCount; c++) {
    const leftSide = Math.max(...fullFacts.map((row) => row[c - 1].rect.right));
    const rightSide = Math.min(...fullFacts.map((row) => row[c].rect.left));
    if (leftSide > rightSide + 2) return null;
    colLines.push((leftSide + rightSide) / 2);
  }
  colLines.push(Math.max(...allFacts.map((f) => f.rect.right), ...rowRects.map((r) => r?.right ?? -Infinity)));

  // The cells of a column must share a left edge, a right edge or a center.
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  const colAlign: Array<'left' | 'right' | 'center'> = [];
  for (let c = 0; c < colCount; c++) {
    const rects = fullFacts.map((row) => row[c].rect);
    const limit = 3 * unit;
    if (spread(rects.map((r) => r.left)) <= limit) colAlign.push('left');
    else if (spread(rects.map((r) => r.right)) <= limit) colAlign.push('right');
    else if (spread(rects.map((r) => (r.left + r.right) / 2)) <= limit) colAlign.push('center');
    else return null;
  }

  if (!rows.every((row) => row.cells.every((cell) => hasPlainContent(ctx, cell)))) return null;
  const textCols = colAlign.filter((_, c) => fullFacts.filter((row) => row[c].text !== '').length >= fullFacts.length / 2);
  if (textCols.length < 2) return null;

  // Cards: boxes with round corners, a shadow, or space around them.
  const colGap = Math.max(...fullFacts.flatMap((row) => row.slice(1).map((f, i) => f.rect.left - row[i].rect.right)));
  const isSpaced = colGap > 4 * unit || Math.max(...gaps) > 4 * unit;
  const cards = allFacts.filter((f) => f.hasShadow || (f.isBoxed && !f.isLabel && (isSpaced || f.radius > 4 * unit)));
  if (cards.length > allFacts.length * 0.3) return null;
  const rowFacts = rows.flatMap((row) => (row.node && row.cells.length > 1 ? [readFacts(ctx, row.node)] : []));
  const rowCards = rowFacts.filter((f) => f.hasShadow || (f.isBoxed && Math.max(...gaps) > 2 * unit && f.radius >= 4 * unit));
  if (rowCards.length > rowFacts.length / 2) return null;

  // Numbered steps: a round badge followed by text.
  const badges = fullFacts.filter(
    ([f]) => f.isBoxed && f.text !== '' && f.radius >= f.height * 0.4 && Math.abs(f.rect.width - f.height) <= f.height * 0.2
  );
  if (badges.length >= fullFacts.length / 2) return null;
  const firstNumber = parseInt(fullFacts[0][0].text, 10);
  const isCounted = fullFacts.every(([f], i) => /^\d{1,2}[.)]?$/.test(f.text) && parseInt(f.text, 10) === firstNumber + i);
  if (colCount === 2 && isCounted) return null;

  if (!hinted && !looksTabular(win, rows, facts, colCount, textCols.length, colGap <= 8 * unit)) return null;

  const cells = placeCells(rows, facts, colLines, colAlign, colCount);
  if (!cells) return null;
  const rowLines = [rows[0].top, ...rows.slice(1).map((row, i) => (rows[i].bottom + row.top) / 2), rows[rows.length - 1].bottom];
  return {
    kind: 'div',
    cells,
    rowNodes: rows.map((row) => row.node),
    sections: rows.map((row) => row.section),
    colLines,
    rowLines,
    // With separate borders, CSS does not draw lines that are set on a table row.
    linesFromRows: !rows.some((row) => {
      const cs = row.node && win.getComputedStyle(row.node);
      return cs !== null && cs.display === 'table-row' && cs.borderCollapse !== 'collapse';
    }),
    dividers: rows.slice(0, -1).map((row) => row.divider?.line),
  };
}

function looksTabular(
  win: Window,
  rows: Row[],
  facts: CellFacts[][],
  colCount: number,
  textColCount: number,
  /** False if there is clear space between columns. Lines on single cells then belong to separate blocks. */
  cellsTouch: boolean
): boolean {
  const lineAt = (row: Row, side: 'top' | 'bottom') =>
    (row.node !== null && hasLine(win.getComputedStyle(row.node), side)) ||
    (cellsTouch && row.cells.filter((cell) => hasLine(win.getComputedStyle(cell), side)).length >= row.cells.length * 0.6);
  const lined = rows.slice(1).filter((row, i) => rows[i].divider || lineAt(rows[i], 'bottom') || lineAt(row, 'top')).length;
  if (lined >= (rows.length - 1) * 0.6) return true;

  const bands = rows.map((row, r) => {
    const style = row.node ?? row.cells[0];
    if (!row.node && !facts[r].every((f) => f.hasBg)) return '';
    return readBackground(win.getComputedStyle(style))?.hex ?? '';
  });
  const changes = bands.slice(1).filter((band, i) => band !== bands[i]).length;
  if (rows.length >= 3 && (changes >= (rows.length - 1) * 0.6 || (bands[0] !== '' && bands[1] !== bands[0]))) return true;

  // Three or more rows with columns of numbers.
  const body = facts.slice(1).filter((row) => row.length === colCount).flatMap((row) => row.slice(1));
  const numbers = body.filter((f) => NUMBER_LIKE.test(f.text)).length;
  return rows.length >= 3 && textColCount === colCount && numbers >= body.length * 0.5 && numbers >= 3;
}

/** Gives each cell its columns and rows. A row with fewer cells must still fit the same columns. */
function placeCells(
  rows: Row[],
  facts: CellFacts[][],
  colLines: number[],
  colAlign: Array<'left' | 'right' | 'center'>,
  colCount: number
): GridCell[] | null {
  const taken: boolean[][] = rows.map(() => []);
  const cells: GridCell[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let i = 0; i < row.cells.length; i++) {
      const { rect } = facts[r][i];
      let col = i;
      let colspan = 1;
      if (row.cells.length === 1 && row.node === row.cells[0]) {
        colspan = colCount;
      } else if (row.cells.length < colCount) {
        const covered = colLines
          .slice(1)
          .flatMap((line, c) => ((line + colLines[c]) / 2 >= rect.left - 1 && (line + colLines[c]) / 2 <= rect.right + 1 ? [c] : []));
        if (covered.length === 0) return null;
        col = covered[0];
        colspan = covered.length;
      }
      let rowspan = 1;
      if (!row.node) {
        while (r + rowspan < rows.length && (rows[r + rowspan].top + rows[r + rowspan].bottom) / 2 < rect.bottom) rowspan += 1;
      }
      for (let rr = r; rr < r + rowspan; rr++) {
        for (let cc = col; cc < col + colspan; cc++) {
          if (taken[rr][cc]) return null;
          taken[rr][cc] = true;
        }
      }
      cells.push({ node: row.cells[i], rect, row: r, col, rowspan, colspan, align: colspan === 1 ? colAlign[col] : 'left' });
    }
  }
  return cells;
}
