import { clamp, mapFontFamily, parseCssColor, pxToPt, round2, round3 } from './convertUtils.ts';
import { blendOver, readBackground, readCellText, readOpacity } from './tableCellText.ts';
import { isFontBold, parseDash } from './textRuns.ts';
import type { BorderStyle, RgbaColor, TableCellBorders, TableCellData, TableElement } from './types.ts';

export interface TableExtractContext {
  win: Window;
  /** A real <table>, or the block that holds a table made of layout blocks. */
  table: HTMLElement;
  /** Set when the table is made of layout blocks. */
  divLayout?: TableLayout;
  id: string;
  zIndex: number;
  /** Slide background, used to turn see-through border colors into solid ones. */
  slideBgHex: string;
  coords: {
    toInX: (px: number) => number;
    toInY: (px: number) => number;
    toInW: (px: number) => number;
    toInH: (px: number) => number;
    viewportW: number;
    widthIn: number;
    heightIn: number;
    fitScale: number;
  };
  scaleText: number;
  isVisible: (el: Element) => boolean;
}

interface CellSpan {
  colspan?: number;
  rowspan?: number;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
type Side = (typeof SIDES)[number];

export interface ExtractedTable {
  element: TableElement;
  /** Icons, images, bars and inner tables to place on top of the table. */
  graphics: Element[];
}

/** Finds the real column of each cell, counting cells merged down from the rows above. */
export function computeColumnStarts(rows: CellSpan[][]): number[][] {
  const taken: boolean[][] = rows.map(() => []);
  return rows.map((row, r) => {
    let col = 0;
    return row.map((cell) => {
      while (taken[r][col]) col += 1;
      const start = col;
      const colspan = cell.colspan ?? 1;
      const lastRow = Math.min(rows.length, r + (cell.rowspan ?? 1));
      for (let rr = r; rr < lastRow; rr++) {
        for (let cc = start; cc < start + colspan; cc++) taken[rr][cc] = true;
      }
      col = start + colspan;
      return start;
    });
  });
}

function readBorder(cs: CSSStyleDeclaration, side: Side, scale: number, bgHex: string): BorderStyle | undefined {
  const style = cs.getPropertyValue(`border-${side}-style`);
  const widthPx = parseFloat(cs.getPropertyValue(`border-${side}-width`)) || 0;
  const color = parseCssColor(cs.getPropertyValue(`border-${side}-color`));
  if (!color || widthPx <= 0 || !style || style === 'none' || style === 'hidden') return undefined;
  return {
    color: blendOver(color, bgHex),
    alpha: 1,
    widthPt: round2(clamp(widthPx * scale, 0.25, 6)),
    dash: parseDash(style),
  };
}

function drawLine({ color, widthPx }: DrawnLine, scale: number, bgHex: string): BorderStyle {
  return { color: blendOver(color, bgHex), alpha: 1, widthPt: round2(clamp(widthPx * scale, 0.25, 6)), dash: 'solid' };
}

function wider(a: BorderStyle | undefined, b: BorderStyle | undefined): BorderStyle | undefined {
  if (!a || !b) return a ?? b;
  return b.widthPt > a.widthPt ? b : a;
}

/** Two cells that touch share one line in PowerPoint, so give both cells the same line. */
function syncSharedBorders(rows: TableCellData[][], starts: number[][]): void {
  const grid: TableCellData[][] = rows.map(() => []);
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      for (let rr = r; rr < Math.min(rows.length, r + (cell.rowspan ?? 1)); rr++) {
        for (let cc = 0; cc < (cell.colspan ?? 1); cc++) grid[rr][starts[r][c] + cc] = cell;
      }
    })
  );
  const share = (a: TableCellData, sideA: Side, neighbours: TableCellData[], sideB: Side) => {
    // A merged cell has one line per side. Only use a neighbour's line if every neighbour has one.
    const own = a.borders[sideA];
    const all = neighbours.length > 0 && neighbours.every((n) => n.borders[sideB]);
    const line = all ? wider(own, neighbours[0].borders[sideB]) : own;
    if (line) a.borders[sideA] = line;
    if (line) neighbours.forEach((n) => (n.borders[sideB] = wider(line, n.borders[sideB])));
  };
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      const col = starts[r][c];
      const below = grid[r + (cell.rowspan ?? 1)] ?? [];
      const belowCells = Array.from({ length: cell.colspan ?? 1 }, (_, i) => below[col + i]).filter(Boolean);
      share(cell, 'bottom', [...new Set(belowCells)], 'top');
      const rightCol = col + (cell.colspan ?? 1);
      const rightCells = Array.from({ length: cell.rowspan ?? 1 }, (_, i) => grid[r + i]?.[rightCol]).filter(Boolean);
      share(cell, 'right', [...new Set(rightCells)], 'left');
    })
  );
}

/** One cell of the browser's table, at its real place in the grid. */
export interface GridCell {
  node: Element;
  rect: DOMRect;
  row: number;
  col: number;
  rowspan: number;
  colspan: number;
  /** Where a cell that is narrower than its column sits. Used for tables made of layout blocks. */
  align?: 'left' | 'right' | 'center';
}

export interface DrawnLine {
  color: RgbaColor;
  widthPx: number;
}

/** The browser's table, measured: what sits where, and where the grid lines run. */
export interface TableLayout {
  kind: 'table' | 'div';
  cells: GridCell[];
  rowNodes: Array<Element | null>;
  sections: Array<Element | null>;
  colLines: number[];
  rowLines: number[];
  /** True if lines set on a row or section are drawn on screen. */
  linesFromRows: boolean;
  /** Lines that separate blocks draw below each row. */
  dividers?: Array<DrawnLine | undefined>;
}

/** Places every cell in the grid the way a browser does, for each head, body and foot section. */
function readGrid(win: Window, table: HTMLTableElement): { cells: GridCell[]; rowNodes: HTMLTableRowElement[] } {
  const isShown = (el: Element) => win.getComputedStyle(el).display !== 'none';
  // table.rows gives head, body, then foot, which is the order on screen even if the HTML order differs.
  const rowNodes = Array.from(table.rows).filter((tr) => isShown(tr) && (!tr.parentElement || isShown(tr.parentElement)));
  const nodes = rowNodes.map((tr) => Array.from(tr.cells).filter(isShown));
  const spans = nodes.map((cells, r) => {
    let sectionRows = 1;
    while (rowNodes[r + sectionRows]?.parentElement === rowNodes[r].parentElement) sectionRows += 1;
    return cells.map((cell) => {
      // rowspan="0" means "to the end of this section".
      const rowspan = parseInt(cell.getAttribute('rowspan') || '1', 10);
      return {
        colspan: clamp(parseInt(cell.getAttribute('colspan') || '1', 10) || 1, 1, 1000),
        rowspan: rowspan === 0 ? sectionRows : clamp(rowspan || 1, 1, sectionRows),
      };
    });
  });
  const starts = computeColumnStarts(spans);
  const cells = nodes.flatMap((row, r) =>
    row.map((node, c) => ({
      node,
      rect: node.getBoundingClientRect(),
      row: r,
      col: starts[r][c],
      ...spans[r][c],
    }))
  );
  if (win.getComputedStyle(table).direction === 'rtl') {
    const colCount = Math.max(0, ...cells.map((c) => c.col + c.colspan));
    cells.forEach((c) => (c.col = colCount - c.col - c.colspan));
  }
  return { cells, rowNodes };
}

/**
 * Turns measured cell edges into grid lines. PowerPoint has no gap between cells, so a CSS gap is split
 * between the two cells that touch it.
 */
export function computeGridLines(
  count: number,
  cells: Array<{ start: number; span: number; from: number; to: number }>,
  outer: { from: number; to: number; tolerance: number }
): number[] {
  const starts: Array<number | undefined> = new Array(count + 1).fill(undefined);
  const ends: Array<number | undefined> = new Array(count + 1).fill(undefined);
  for (const cell of cells) {
    starts[cell.start] = Math.min(starts[cell.start] ?? Infinity, cell.from);
    ends[cell.start + cell.span] = Math.max(ends[cell.start + cell.span] ?? -Infinity, cell.to);
  }
  const lines = starts.map((from, i) => {
    const to = ends[i];
    return from !== undefined && to !== undefined ? (from + to) / 2 : (from ?? to);
  });
  const snap = (value: number | undefined, edge: number) =>
    value === undefined || Math.abs(value - edge) <= outer.tolerance ? edge : value;
  lines[0] = snap(lines[0], outer.from);
  lines[count] = snap(lines[count], outer.to);

  // No cell begins or ends on some lines. Spread those evenly between the known ones.
  for (let i = 1; i < count; i++) {
    if (lines[i] !== undefined) continue;
    let next = i + 1;
    while (lines[next] === undefined) next += 1;
    lines[i] = lines[i - 1]! + (lines[next]! - lines[i - 1]!) / (next - i + 1);
  }
  for (let i = 1; i <= count; i++) lines[i] = Math.max(lines[i]!, lines[i - 1]!);
  return lines as number[];
}

/** Removes grid tracks that the browser shows with no size, such as collapsed rows. */
function dropEmptyTracks(lines: number[]): { sizes: number[]; toNew: (line: number) => number } {
  const keep = lines.slice(1).map((line, i) => line - lines[i] >= 1.5);
  return {
    sizes: lines.slice(1).flatMap((line, i) => (keep[i] ? [line - lines[i]] : [])),
    toNew: (line) => keep.slice(0, line).filter(Boolean).length,
  };
}

function readAlign(textAlign: string, isRtl: boolean): TableCellData['align'] {
  if (/center$/.test(textAlign)) return 'center';
  if (/right$/.test(textAlign)) return 'right';
  if (/left$/.test(textAlign)) return 'left';
  return (textAlign === 'end') !== isRtl ? 'right' : 'left';
}

/** Text that runs up or down the page, set on the cell or on the one element inside it. */
function readTextDirection(win: Window, cell: Element): TableCellData['textDirection'] {
  const nodes = cell.children.length === 1 ? [cell, cell.children[0]] : [cell];
  let vertical = false;
  let turn = 0;
  for (const node of nodes) {
    const cs = win.getComputedStyle(node);
    if (/^(vertical|sideways)/.test(cs.writingMode || '')) vertical = true;
    if (cs.writingMode === 'sideways-lr') turn += 180;
    const matrix = /^matrix\(([^)]+)\)/.exec(cs.transform || '')?.[1].split(',').map(Number);
    if (matrix) turn += Math.round((Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI);
  }
  const angle = (((vertical ? 90 : 0) + turn) % 360 + 360) % 360;
  if (Math.abs(angle - 90) <= 10) return 'vert';
  return Math.abs(angle - 270) <= 10 ? 'vert270' : undefined;
}

function measureTable(win: Window, table: HTMLTableElement, cssScale: number): TableLayout | null {
  const tableCs = win.getComputedStyle(table);
  const tableRect = table.getBoundingClientRect();
  const { cells, rowNodes } = readGrid(win, table);
  if (cells.length === 0) return null;

  // CSS draws row, section and column lines only when borders are collapsed.
  const collapsed = tableCs.borderCollapse === 'collapse';
  const gapPx = collapsed ? 0 : Math.max(0, ...(tableCs.borderSpacing || '').split(' ').map((v) => parseFloat(v) || 0));
  const tolerance = (gapPx + 4) * cssScale;
  return {
    kind: 'table',
    cells,
    rowNodes,
    sections: rowNodes.map((tr) => (tr.parentElement !== table ? tr.parentElement : null)),
    colLines: computeGridLines(
      Math.max(...cells.map((c) => c.col + c.colspan)),
      cells.map((c) => ({ start: c.col, span: c.colspan, from: c.rect.left, to: c.rect.right })),
      { from: tableRect.left, to: tableRect.right, tolerance }
    ),
    rowLines: computeGridLines(
      rowNodes.length,
      rowNodes
        .map((tr) => tr.getBoundingClientRect())
        .map((rect, r) => ({ start: r, span: 1, from: rect.top, to: rect.bottom })),
      { from: tableRect.top, to: tableRect.bottom, tolerance }
    ),
    linesFromRows: collapsed,
  };
}

/** The color that shows behind an element, from its parents and the slide. */
function readBackdrop(win: Window, el: Element | null, slideBgHex: string): string {
  if (!el || el === el.ownerDocument.body || el.matches('.slide, [data-slide], section')) return slideBgHex;
  const behind = readBackdrop(win, el.parentElement, slideBgHex);
  const own = readBackground(win.getComputedStyle(el));
  return own ? blendOver(own, behind) : behind;
}

/** Turns a table that a browser has laid out into an editable table element. */
export function extractTableElement(ctx: TableExtractContext): ExtractedTable | null {
  const { win, table, coords, isVisible } = ctx;
  const tableCs = win.getComputedStyle(table);
  const tableRect = table.getBoundingClientRect();
  const isDiv = Boolean(ctx.divLayout);
  const isRtl = !isDiv && tableCs.direction === 'rtl';

  // CSS transform: scale() changes the size on screen but not the font size that CSS reports.
  const cssScale = table.offsetWidth > 0 && tableRect.width > 0 ? tableRect.width / table.offsetWidth : 1;
  const textScale = ctx.scaleText * coords.fitScale * cssScale;
  const ptPerPx = ((coords.widthIn * 72) / coords.viewportW) * coords.fitScale * cssScale;

  const layout = ctx.divLayout ?? measureTable(win, table as HTMLTableElement, cssScale);
  if (!layout) return null;
  const { cells: gridCells, rowNodes, sections, colLines, rowLines, linesFromRows, dividers = [] } = layout;
  const rowCount = rowNodes.length;
  const colCount = colLines.length - 1;
  const cols = dropEmptyTracks(colLines);
  const rowTracks = dropEmptyTracks(rowLines);
  if (cols.sizes.length === 0 || rowTracks.sizes.length === 0) return null;
  const backdropHex = readBackdrop(win, isDiv ? table : table.parentElement, ctx.slideBgHex);

  // <col> and <colgroup> can carry a background or side lines.
  const colStyles: CSSStyleDeclaration[][] = [];
  for (const node of Array.from(table.querySelectorAll('colgroup, col')).filter((n) => n.closest('table') === table)) {
    if (node.tagName === 'COLGROUP' && node.querySelector('col')) continue;
    const group = node.tagName === 'COL' && node.parentElement?.tagName === 'COLGROUP' ? [node.parentElement] : [];
    const styles = [node, ...group].map((n) => win.getComputedStyle(n));
    const span = clamp(parseInt(node.getAttribute('span') || '1', 10) || 1, 1, 1000);
    for (let i = 0; i < span; i++) colStyles.push(styles);
  }

  const graphics: Element[] = [];
  const rows: TableCellData[][] = rowTracks.sizes.map(() => []);
  const starts: number[][] = rowTracks.sizes.map(() => []);

  for (const gridCell of [...gridCells].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const { node, rect, row, col, rowspan, colspan } = gridCell;
    const rowNode = rowNodes[row];
    const section = sections[row];
    const r = rowTracks.toNew(row);
    const c = cols.toNew(col);
    const newRowspan = rowTracks.toNew(row + rowspan) - r;
    const newColspan = cols.toNew(col + colspan) - c;
    if (newRowspan < 1 || newColspan < 1) continue;

    const cs = win.getComputedStyle(node);
    const rowCs = rowNode && win.getComputedStyle(rowNode);
    const sectionCs = section ? win.getComputedStyle(section) : null;
    const isShown = isVisible(node) && (!rowNode || isVisible(rowNode));
    // A label, dot or bar that is smaller than its cell keeps its own color. It must not color the whole cell.
    const isInset = isDiv && node !== rowNode && isSmallerThanCell(cs, rect, colLines, rowLines, gridCell);
    const colCs = colStyles[isRtl ? colCount - col - 1 : col] ?? [];
    const lastColCs = colStyles[isRtl ? colCount - col - 1 : col + colspan - 1] ?? [];

    // Take the color at the middle of the cell, so a gradient across a row still changes from cell to cell.
    const spot = (box: DOMRect): [number, number] => [
      box.width > 0 ? clamp(((rect.left + rect.right) / 2 - box.left) / box.width, 0, 1) : 0.5,
      box.height > 0 ? clamp(((rect.top + rect.bottom) / 2 - box.top) / box.height, 0, 1) : 0.5,
    ];
    let fill =
      (isShown && !isInset && readBackground(cs)) ||
      (rowCs && rowNode && readBackground(rowCs, ...spot(rowNode.getBoundingClientRect()))) ||
      (sectionCs && section && readBackground(sectionCs, ...spot(section.getBoundingClientRect()))) ||
      colCs.map((style) => readBackground(style)).find(Boolean) ||
      (!isDiv && readBackground(tableCs, ...spot(tableRect))) ||
      undefined;
    const opacity = (isInset ? 1 : readOpacity(cs)) * (rowCs && rowNode !== node ? readOpacity(rowCs) : 1);
    if (fill && opacity < 1) fill = { hex: fill.hex, alpha: fill.alpha * opacity };
    const cellBg = fill ? blendOver(fill, backdropHex) : backdropHex;

    const inSection = (i: number) => Boolean(section) && sections[i] === section;
    const first = col === 0;
    const last = col + colspan === colCount;
    const tableEdges: Record<Side, boolean> = {
      top: row === 0,
      bottom: row + rowspan === rowCount,
      left: first,
      right: last,
    };
    // A thin gap between two filled cells looks like a line in the color behind the cells.
    const ownFill = readBackground(cs);
    const behindHex = [sectionCs, rowCs].reduce((hex, style) => {
      const color = style && readBackground(style);
      return color ? blendOver(color, hex) : hex;
    }, backdropHex);
    const gapPx: Record<Side, number> = {
      top: rect.top - rowLines[row],
      bottom: rowLines[row + rowspan] - rect.bottom,
      left: rect.left - colLines[col],
      right: colLines[col + colspan] - rect.right,
    };
    const readGapLine = (side: Side): BorderStyle | undefined => {
      const widthPx = gapPx[side] * 2;
      if (!ownFill || widthPx < 0.5 || widthPx > 4 || behindHex === cellBg) return undefined;
      return drawLine({ color: { hex: behindHex, alpha: 1 }, widthPx }, ptPerPx / cssScale, behindHex);
    };
    const borders: TableCellBorders = {};
    for (const side of SIDES) {
      const isSide = side === 'left' || side === 'right';
      let border = (isShown || linesFromRows) && !isInset ? readBorder(cs, side, ptPerPx, cellBg) : undefined;
      const add = (style: CSSStyleDeclaration | null) => {
        if (style) border = wider(border, readBorder(style, side, ptPerPx, cellBg));
      };
      if (linesFromRows) {
        if (!isSide || tableEdges[side]) add(rowCs);
        if (isSide ? tableEdges[side] : side === 'top' ? !inSection(row - 1) : !inSection(row + rowspan)) add(sectionCs);
        if (isSide || tableEdges[side]) (side === 'right' ? lastColCs : colCs).forEach(add);
      }
      if (tableEdges[side] && !isDiv) add(tableCs);
      const line = side === 'top' ? dividers[row - 1] : side === 'bottom' ? dividers[row + rowspan - 1] : undefined;
      if (line) border = wider(border, drawLine(line, ptPerPx / cssScale, backdropHex));
      if (isDiv && !isInset && !tableEdges[side]) border ??= readGapLine(side);
      if (border) borders[side] = border;
    }

    const pad = (value: string) => round2(clamp((parseFloat(value) || 0) * ptPerPx, 0, 72));
    const paddingPt = {
      top: pad(cs.paddingTop),
      right: pad(cs.paddingRight),
      bottom: pad(cs.paddingBottom),
      left: round2(pad(cs.paddingLeft) + pad(cs.textIndent)),
    };

    const content = isShown
      ? readCellText(
          { win, viewportW: coords.viewportW, slideWidthIn: coords.widthIn, textScale, isVisible },
          node,
          cellBg,
          isInset
        )
      : { runs: [], graphics: [] };
    graphics.push(...content.graphics);
    const { runs } = content;

    let fontSizePt = pxToPt(parseFloat(cs.fontSize) || 14, coords.viewportW, coords.widthIn, textScale);
    if (runs.length === 0) {
      // PowerPoint keeps room for a line of text even in an empty cell, so shrink it to fit thin spacer rows.
      paddingPt.top = 0;
      paddingPt.bottom = 0;
      fontSizePt = fitFontToRow(coords.toInH(rowTracks.sizes[r]), fontSizePt);
    }
    const lineHeightPx = parseFloat(cs.lineHeight);
    const textDirection = readTextDirection(win, node);
    const align = textDirection
      ? 'center'
      : isDiv
        ? readBlockAlign(cs, gridCell, colLines)
        : readAlign(cs.textAlign, cs.direction === 'rtl');
    const valign = textDirection
      ? 'middle'
      : isDiv
        ? readBlockValign(cs, rect, rowLines[row], rowLines[row + rowspan])
        : readCellValign(cs.verticalAlign);
    // PowerPoint text can be a hair wider than browser text. Free up padding on the open side so that it
    // does not push the last word onto a new line. The text itself does not move.
    if (align !== 'right') paddingPt.right = round2(paddingPt.right * 0.35);
    if (align !== 'left') paddingPt.left = round2(paddingPt.left * 0.35);
    if (isDiv) {
      // Layout blocks have gaps around them. Add those gaps to the padding so that the text stays in place.
      const gap = (px: number) => round2(Math.max(0, px) * ptPerPx) / cssScale;
      const leftGap = gap(rect.left - colLines[col]);
      const rightGap = gap(colLines[col + colspan] - rect.right);
      // Text that wraps needs the space on both sides, or it would wrap at a different word.
      const lineHeightPx = (parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.2) * cssScale;
      const contentPx = rect.height - ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) * cssScale;
      if (align !== 'center' && contentPx > lineHeightPx * 1.6) {
        paddingPt.left += leftGap;
        paddingPt.right += rightGap;
      } else if (align === 'left') paddingPt.left += leftGap;
      else if (align === 'right') paddingPt.right += rightGap;
      else if (leftGap > rightGap) paddingPt.left += leftGap - rightGap;
      else paddingPt.right += rightGap - leftGap;
      if (runs.length > 0) {
        const topGap = gap(rect.top - rowLines[row]);
        const bottomGap = gap(rowLines[row + rowspan] - rect.bottom);
        if (valign === 'top') paddingPt.top += topGap;
        else if (valign === 'bottom') paddingPt.bottom += bottomGap;
      }
    }

    starts[r].push(c);
    rows[r].push({
      text: runs.map((run) => run.text + (run.breakLine ? '\n' : '')).join(''),
      runs,
      bold: isFontBold(cs.fontWeight),
      italic: cs.fontStyle === 'italic',
      color: blendOver(parseCssColor(cs.color) ?? { hex: '0F172A', alpha: 1 }, cellBg),
      fontSizePt,
      fontFace: mapFontFamily(cs.fontFamily),
      fill,
      align,
      valign,
      textDirection,
      colspan: newColspan > 1 ? newColspan : undefined,
      rowspan: newRowspan > 1 ? newRowspan : undefined,
      borders,
      paddingPt,
      lineSpacingPt:
        runs.length > 0 && Number.isFinite(lineHeightPx)
          ? pxToPt(lineHeightPx, coords.viewportW, coords.widthIn, textScale)
          : undefined,
      isHeader: node.tagName.toLowerCase() === 'th',
    });
  }

  const colWidthsIn = cols.sizes.map((px) => round3(coords.toInW(px)));
  const rowHeightsIn = rowTracks.sizes.map((px) => round3(coords.toInH(px)));
  fillHoles(rows, starts, colWidthsIn.length, rowHeightsIn, backdropHex);
  syncSharedBorders(rows, starts);

  return {
    element: {
      id: ctx.id,
      kind: 'table',
      x: round3(clamp(coords.toInX(colLines[0]), 0, coords.widthIn)),
      y: round3(clamp(coords.toInY(rowLines[0]), 0, coords.heightIn)),
      w: round3(colWidthsIn.reduce((a, b) => a + b, 0)),
      h: round3(rowHeightsIn.reduce((a, b) => a + b, 0)),
      zIndex: ctx.zIndex,
      rows,
      colWidthsIn,
      rowHeightsIn,
      label: `Table (${rows.length}×${colWidthsIn.length})`,
      sourceTag: isDiv ? 'div' : 'table',
    },
    graphics,
  };
}

function readCellValign(verticalAlign: string): TableCellData['valign'] {
  if (verticalAlign === 'top' || verticalAlign === 'baseline') return 'top';
  return verticalAlign === 'bottom' ? 'bottom' : 'middle';
}

function isSmallerThanCell(
  cs: CSSStyleDeclaration,
  rect: DOMRect,
  colLines: number[],
  rowLines: number[],
  { row, col, rowspan, colspan }: GridCell
): boolean {
  const width = colLines[col + colspan] - colLines[col];
  const height = rowLines[row + rowspan] - rowLines[row];
  return rect.width < width * 0.85 || rect.height < height * 0.75 || (parseFloat(cs.borderTopLeftRadius) || 0) > 4;
}

function readBlockAlign(cs: CSSStyleDeclaration, cell: GridCell, colLines: number[]): TableCellData['align'] {
  if (/flex/.test(cs.display) && !/^column/.test(cs.flexDirection)) {
    if (/center/.test(cs.justifyContent)) return 'center';
    if (/end|right/.test(cs.justifyContent)) return 'right';
  }
  const fromText = readAlign(cs.textAlign, cs.direction === 'rtl');
  const isNarrow = cell.rect.width < (colLines[cell.col + cell.colspan] - colLines[cell.col]) * 0.85;
  return isNarrow && fromText === 'left' && cell.align ? cell.align : fromText;
}

function readBlockValign(cs: CSSStyleDeclaration, rect: DOMRect, top: number, bottom: number): TableCellData['valign'] {
  if (/table-cell/.test(cs.display)) return readCellValign(cs.verticalAlign);
  if (/flex|grid/.test(cs.display)) {
    const setting = /^column/.test(cs.flexDirection) ? cs.justifyContent : cs.alignItems;
    if (/center/.test(setting)) return 'middle';
    if (/end/.test(setting)) return 'bottom';
  }
  const above = rect.top - top;
  const below = bottom - rect.bottom;
  if (Math.abs(above - below) <= 2) return above + below > 2 ? 'middle' : 'top';
  return above > below ? 'bottom' : 'top';
}

function fitFontToRow(rowHeightIn: number, fontSizePt: number): number {
  return round2(clamp((rowHeightIn * 72) / 1.25, 1, fontSizePt));
}

/** PowerPoint reports a damaged file if a row has too few cells, so add blank cells where the HTML has none. */
function fillHoles(
  rows: TableCellData[][],
  starts: number[][],
  colCount: number,
  rowHeightsIn: number[],
  slideBgHex: string
): void {
  const taken: boolean[][] = rows.map(() => []);
  rows.forEach((row, r) =>
    row.forEach((cell, i) => {
      for (let rr = r; rr < r + (cell.rowspan ?? 1); rr++) {
        for (let cc = 0; cc < (cell.colspan ?? 1); cc++) taken[rr][starts[r][i] + cc] = true;
      }
    })
  );
  rows.forEach((row, r) => {
    for (let c = 0; c < colCount; c++) {
      if (taken[r][c]) continue;
      const at = starts[r].filter((start) => start < c).length;
      starts[r].splice(at, 0, c);
      row.splice(at, 0, {
        text: '',
        runs: [],
        color: slideBgHex,
        fontSizePt: fitFontToRow(rowHeightsIn[r], 12),
        fontFace: 'Calibri',
        align: 'left',
        valign: 'middle',
        borders: {},
        paddingPt: { top: 0, right: 0, bottom: 0, left: 0 },
      });
    }
  });
}
