import { paragraphsOf } from './paragraphs.ts';
import type { SlideData, SlideElement } from './types.ts';

function colorsOf(el: SlideElement): Array<string | undefined> {
  switch (el.kind) {
    case 'text':
      return [el.fill?.hex, ...el.runs.map((run) => run.color ?? el.color), ...paragraphsOf(el).map(({ look }) => look.bullet?.color)];
    case 'shape':
      return [el.fill?.hex, el.border?.color];
    case 'line':
      return [el.color];
    case 'table':
      return el.rows.flat().flatMap((cell) => [cell.fill?.hex, ...cell.runs.map((run) => run.color ?? cell.color)]);
    case 'chart':
      return el.series.map((series) => series.color);
    default:
      return [];
  }
}

/** The colors of a deck, the most used first, so that a user can stay with them. */
export function deckColors(slides: SlideData[], limit = 16): string[] {
  const uses = new Map<string, number>();
  for (const slide of slides) {
    for (const color of [...slide.elements.flatMap(colorsOf), slide.background.color]) {
      if (color) uses.set(color.toUpperCase(), (uses.get(color.toUpperCase()) ?? 0) + 1);
    }
  }
  return [...uses].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([color]) => color);
}
