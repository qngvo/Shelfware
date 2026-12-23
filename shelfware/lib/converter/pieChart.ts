import type { ChartElement, ChartKind } from './types.ts';

/** What the slide and the PowerPoint file must do the same way for a pie or doughnut. */

/** The first six are the colors the slide always used. */
const SLICE_COLORS = [
  '1D4ED8', '3B82F6', '60A5FA', '0F766E', 'F59E0B', '64748B',
  '7C3AED', 'BE185D', '65A30D', '0EA5E9', 'B45309', '334155',
];

export function isPie(chartType: ChartKind): boolean {
  return chartType === 'pie' || chartType === 'doughnut';
}

/** One color for each slice. The first is the color of the series, which the user can change. */
export function sliceColors(chart: Pick<ChartElement, 'categories' | 'series'>): string[] {
  const first = (chart.series[0]?.color || SLICE_COLORS[0]).toUpperCase();
  const colors = [first, ...SLICE_COLORS.filter((color) => color !== first)];
  return chart.categories.map((_, i) => colors[i % colors.length]);
}

/** Dark or white, whichever is easier to read on this color. */
export function textColorOn(hex: string): string {
  const dark = '1E293B';
  const luminance = (color: string) => {
    const [r, g, b] = [0, 2, 4]
      .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const onDark = (luminance(hex) + 0.05) / (luminance(dark) + 0.05);
  const onWhite = 1.05 / (luminance(hex) + 0.05);
  return onDark > onWhite ? dark : 'FFFFFF';
}

/** What a pie cannot show, in words for the user. */
export function pieWarnings({ chartType, series }: Pick<ChartElement, 'chartType' | 'series'>): string[] {
  if (!isPie(chartType) || series.length === 0) return [];
  const [shown, ...leftOut] = series;
  const warnings: string[] = [];
  if (leftOut.length > 0) {
    const names = leftOut.map((s) => s.name).join(', ');
    warnings.push(`A pie shows one series: ${shown.name}. Left out, also in PowerPoint: ${names}.`);
  }
  if (shown.values.some((value) => value < 0)) {
    warnings.push('A pie cannot show a loss: a negative number gets a slice like a positive one. Use columns or bars.');
  }
  return warnings;
}
