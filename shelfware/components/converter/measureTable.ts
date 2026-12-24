/**
 * Sizes that only the browser knows, because they depend on how it draws text.
 * `pxPerIn`: screen pixels for one inch of the slide.
 */

export function drawnRowHeights(table: HTMLTableElement, pxPerIn: number): number[] {
  return [...table.rows].map((row) => row.getBoundingClientRect().height / pxPerIn);
}

/** The lowest that each row can get before it cuts its text. */
export function neededRowHeights(table: HTMLTableElement, pxPerIn: number): number[] {
  const rows = [...table.rows];
  const heights = rows.map((row) => row.style.height);
  rows.forEach((row) => (row.style.height = '0'));
  const needed = drawnRowHeights(table, pxPerIn);
  rows.forEach((row, i) => (row.style.height = heights[i]));
  return needed;
}

/** The browser rounds the width of text. This is one pixel of the slide, and not of the screen, so that zoom changes nothing. */
const SPARE_IN = 1 / 96;

/** The width of each column at its longest word, or with all of its text on the lines the user made. */
export function neededColumnWidths(table: HTMLTableElement, pxPerIn: number, fit: 'word' | 'text'): number[] {
  const copy = table.cloneNode(true) as HTMLTableElement;
  Object.assign(copy.style, { position: 'absolute', visibility: 'hidden', tableLayout: 'auto', width: fit === 'word' ? '1px' : 'max-content' });
  const columns = [...copy.querySelectorAll('col')];
  columns.forEach((col) => (col.style.width = ''));
  if (fit === 'text') copy.querySelectorAll('td').forEach((cell) => (cell.style.whiteSpace = 'pre'));
  // Merged cells hide the width of the columns under them. A last row with one empty cell for each column shows it
  const probe = copy.insertRow();
  columns.forEach(() => (probe.insertCell().style.padding = '0'));
  table.parentElement?.append(copy);
  const widths = [...probe.cells].map((cell) => cell.getBoundingClientRect().width / pxPerIn + SPARE_IN);
  copy.remove();
  return widths;
}
