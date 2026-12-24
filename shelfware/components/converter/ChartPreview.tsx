import type { ReactNode } from 'react';
import {
  AREA_OPACITY,
  axisNumbers,
  chartLayout,
  FONT_PT,
  isOverlay,
  LEGEND_LINE,
  LEGEND_SQUARE,
  legendTextAt,
  overlayScale,
  textWidth,
  type Box,
  type ChartLayout,
} from '@/lib/converter/chartLayout';
import { previewFontStack } from '@/lib/converter/fonts';
import { isPie, sliceColors, textColorOn } from '@/lib/converter/pieChart';
import { formatNumber } from '@/lib/converter/printedNumbers';
import type { ChartElement, ChartSeries } from '@/lib/converter/types';

interface ChartPreviewProps {
  chart: ChartElement;
}

/** The colors in the file, set in `pptxExporter.ts`. */
const INK = { axis: '#888888', grid: '#E2E8F0', numbers: '#64748B', names: '#475569', labels: '#1E293B' };
/** Space between columns: 1.5 times the width of one, as in the file. */
const GAP = 1.5;
const TICK = 4;

const valueOf = (series: ChartSeries, i: number) => (Number.isFinite(series.values[i]) ? series.values[i] : 0);

/** Without a stored format, a number is printed as it is. It is never rounded. */
function formatValue(value: number, { valuePrefix = '', valueSuffix = '' }: ChartElement, format?: ChartSeries['format']): string {
  if (format) return formatNumber(value, format);
  return `${value < 0 ? '-' : ''}${valuePrefix}${Math.abs(value)}${valueSuffix}`;
}

interface LabelProps {
  x: number;
  /** The middle of the letters. */
  y: number;
  size: number;
  fill: string;
  anchor?: 'start' | 'middle' | 'end';
  /** Degrees to the left, around the end of the text. */
  turn?: number;
  font?: string;
  isAxis?: boolean;
  children: ReactNode;
}

function Label({ x, y, size, fill, anchor = 'middle', turn, font = 'Arial', isAxis, children }: LabelProps) {
  return (
    <text
      x={x}
      y={y}
      dy={size * 0.36}
      textAnchor={anchor}
      fontSize={size}
      fill={fill}
      transform={turn ? `rotate(${-turn} ${x} ${y})` : undefined}
      data-axis={isAxis || undefined}
      style={{ fontFamily: previewFontStack(font), fontWeight: 400 }}
    >
      {children}
    </text>
  );
}

/**
 * A chart as PowerPoint draws it: `chartLayout` says where everything is, in points.
 * Has no color behind it: the chart in the file has none either, so what lies under it shines through.
 */
export function ChartPreview({ chart }: ChartPreviewProps) {
  if (chart.series.length === 0 || chart.categories.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
        Empty chart data
      </div>
    );
  }

  const layout = chartLayout(chart);
  const { w, h, title, legend } = layout;
  const drawing = isPie(chart.chartType) ? <Pie chart={chart} plot={layout.plot} /> : chart.chartType === 'bar' ? <Bars chart={chart} layout={layout} /> : <Columns chart={chart} layout={layout} />;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', width: '100%', height: '100%' }}>
      {title.map((line, i) => (
        <Label key={i} x={w / 2} y={18 + i * 20.7} size={FONT_PT.title} fill="#000000">
          {line}
        </Label>
      ))}
      {drawing}
      {legend?.entries.map((entry, i) => {
        const mark = legendTextAt(legend.entries) > LEGEND_LINE ? LEGEND_LINE : LEGEND_SQUARE;
        return (
          <g key={i} transform={`translate(${entry.x} ${entry.y})`}>
            {entry.isLine ? (
              <>
                <line x1={0} y1={0} x2={mark} y2={0} stroke={`#${entry.color}`} strokeWidth={2.5} />
                <circle cx={mark / 2} cy={0} r={3} fill={`#${entry.color}`} />
              </>
            ) : (
              <rect x={0} y={-LEGEND_SQUARE / 2} width={mark} height={LEGEND_SQUARE} fill={`#${entry.color}`} fillOpacity={chart.chartType === 'area' ? AREA_OPACITY : undefined} />
            )}
            <Label x={legendTextAt(legend.entries)} y={0} size={FONT_PT.legend} fill="#000000" anchor="start" font="Calibri">
              {entry.name}
            </Label>
          </g>
        );
      })}
    </svg>
  );
}

function Pie({ chart, plot }: { chart: ChartElement; plot: Box }) {
  const [series] = chart.series;
  // PowerPoint draws a loss as a slice too. The side panel warns about it
  const sizes = chart.categories.map((_, i) => Math.abs(valueOf(series, i)));
  const total = Math.max(0.0001, sizes.reduce((sum, size) => sum + size, 0));
  const colors = sliceColors(chart);
  const r = plot.w / 2;
  const [cx, cy] = [plot.x + r, plot.y + r];
  const isRing = chart.chartType === 'doughnut';
  const hole = isRing ? r / 2 : 0;
  const at = (radius: number, angle: number) => `${cx + radius * Math.cos(angle)} ${cy + radius * Math.sin(angle)}`;
  const circle = (radius: number) => `M ${at(radius, 0)} A ${radius} ${radius} 0 1 1 ${at(radius, Math.PI)} A ${radius} ${radius} 0 1 1 ${at(radius, 0)} Z`;

  const slices = sizes.map((size, i) => {
    const from = (sizes.slice(0, i).reduce((sum, each) => sum + each, 0) / total) * Math.PI * 2 - Math.PI / 2;
    return { from, turn: (size / total) * Math.PI * 2 };
  });
  return (
    <g>
      {slices.map(({ from, turn }, i) => {
        if (turn === 0) return null;
        // An arc that ends where it starts draws nothing
        if (turn > Math.PI * 2 - 0.001) return <path key={i} data-mark="slice" d={`${circle(r)}${hole ? circle(hole) : ''}`} fill={`#${colors[i]}`} fillRule="evenodd" />;
        const isLarge = turn > Math.PI ? 1 : 0;
        // Along the outside, and back along the hole
        const back = hole ? ` A ${hole} ${hole} 0 ${isLarge} 0 ${at(hole, from)}` : '';
        const d = `M ${at(hole, from)} L ${at(r, from)} A ${r} ${r} 0 ${isLarge} 1 ${at(r, from + turn)} L ${at(hole, from + turn)}${back} Z`;
        return <path key={i} data-mark="slice" d={d} fill={`#${colors[i]}`} stroke="#ffffff" strokeWidth={1.5} />;
      })}
      {chart.showDataLabels &&
        slices.map(({ from, turn }, i) => {
          const text = formatValue(valueOf(series, i), chart, series.format);
          const [x, y] = [Math.cos(from + turn / 2), Math.sin(from + turn / 2)];
          // As in PowerPoint: on the slices of a doughnut, just outside a pie
          const middle = (r + hole) / 2;
          const aside = (part: number) => Math.sign(part) * Math.abs(part) ** 0.3;
          const place = isRing
            ? { x: cx + middle * x, y: cy + middle * y }
            : { x: cx + r * x + aside(x) * (textWidth(text, FONT_PT.labels) / 2 + 8.6), y: cy + r * y + aside(y) * 8 };
          return (
            <Label key={i} {...place} size={FONT_PT.labels} fill={isRing ? `#${textColorOn(colors[i])}` : INK.labels}>
              {text}
            </Label>
          );
        })}
    </g>
  );
}

interface PlotProps {
  chart: ChartElement;
  layout: ChartLayout;
}

/** Bars from left to right. The first name is at the top. */
function Bars({ chart, layout: { w, plot, scale, names } }: PlotProps) {
  if (!scale) return null;
  const xOf = (value: number) => plot.x + ((value - scale.min) / (scale.max - scale.min)) * plot.w;
  const zero = xOf(Math.max(scale.min, Math.min(0, scale.max)));
  const slot = plot.h / chart.categories.length;
  const thick = slot / (chart.series.length + GAP);
  const bottom = plot.y + plot.h;
  return (
    <g>
      {axisNumbers(scale).map((n) => (
        <g key={n}>
          <line x1={xOf(n)} y1={plot.y} x2={xOf(n)} y2={bottom} stroke={INK.grid} strokeWidth={0.75} />
          <line x1={xOf(n)} y1={plot.y - TICK} x2={xOf(n)} y2={plot.y} stroke={INK.axis} />
          <Label x={xOf(n)} y={plot.y - 10.5} size={FONT_PT.numbers} fill={INK.numbers} isAxis>
            {n}
          </Label>
        </g>
      ))}
      {chart.series.map((series, s) =>
        chart.categories.map((_, i) => {
          const value = valueOf(series, i);
          const end = xOf(value);
          const y = plot.y + i * slot + thick * (GAP / 2 + s);
          return <rect key={`${s}-${i}`} data-mark="bar" x={Math.min(zero, end)} y={y} width={Math.abs(end - zero)} height={thick} fill={`#${series.color || '1D4ED8'}`} />;
        })
      )}
      <line x1={plot.x} y1={plot.y} x2={plot.x + plot.w} y2={plot.y} stroke={INK.axis} />
      <line x1={zero} y1={plot.y} x2={zero} y2={bottom} stroke={INK.axis} />
      {chart.categories.map((_, i) => (
        <line key={i} x1={zero - TICK} y1={plot.y + (i + 1) * slot} x2={zero} y2={plot.y + (i + 1) * slot} stroke={INK.axis} />
      ))}
      {names.lines.map((lines, i) =>
        i % names.every > 0
          ? null
          : lines.map((line, l) => (
              <Label key={`${i}-${l}`} x={plot.x - 8.25} y={plot.y + (i + 0.5) * slot + (l - (lines.length - 1) / 2) * 11.5} size={FONT_PT.names} fill={INK.names} anchor="end">
                {line}
              </Label>
            ))
      )}
      {chart.showDataLabels &&
        chart.series.map((series, s) =>
          chart.categories.map((_, i) => {
            const value = valueOf(series, i);
            const text = formatValue(value, chart, series.format);
            const width = textWidth(text, FONT_PT.labels);
            // PowerPoint keeps the number inside the chart, also when it then lies on its bar
            const x = value < 0 ? Math.max(6 + width, xOf(value) - 6.75) : Math.min(w - 6 - width, xOf(value) + 6);
            return (
              <Label key={`${s}-${i}`} x={x} y={plot.y + i * slot + thick * (GAP / 2 + s + 0.5)} size={FONT_PT.labels} fill={INK.labels} anchor={value < 0 ? 'end' : 'start'}>
                {text}
              </Label>
            );
          })
        )}
    </g>
  );
}

/** Columns, lines and areas: the names are below, the numbers at the left. */
function Columns({ chart, layout: { plot, scale, hasNumbers, names } }: PlotProps) {
  if (!scale) return null;
  const heightOf = (value: number, { min, max }: { min: number; max: number }) => plot.y + plot.h - ((value - min) / (max - min)) * plot.h;
  const yOf = (value: number) => heightOf(value, scale);
  const zero = yOf(Math.max(scale.min, Math.min(0, scale.max)));
  const [right, bottom] = [plot.x + plot.w, plot.y + plot.h];
  const slot = plot.w / chart.categories.length;
  const middle = (i: number) => plot.x + (i + 0.5) * slot;

  const overlays = chart.series.filter((series) => isOverlay(chart, series));
  const columns = chart.chartType === 'col' ? chart.series.filter((series) => !isOverlay(chart, series)) : [];
  const areas = chart.chartType === 'area' ? chart.series : [];
  const lines = chart.chartType === 'col' ? overlays : chart.chartType === 'area' ? [] : chart.series;
  const linesScale = overlays.length > 0 ? overlayScale(overlays) : scale;
  const thick = slot / (columns.length + GAP);

  const label = (key: string, text: string, x: number, y: number) => (
    <Label key={key} x={x} y={Math.max(6, y)} size={FONT_PT.labels} fill={INK.labels}>
      {text}
    </Label>
  );
  const text = (series: ChartSeries, i: number) => formatValue(valueOf(series, i), chart, series.format);
  const pathOf = (series: ChartSeries) => chart.categories.map((_, i) => `${i === 0 ? 'M' : 'L'} ${middle(i)} ${heightOf(valueOf(series, i), linesScale)}`).join(' ');
  const last = chart.categories.length - 1;

  return (
    <g>
      {hasNumbers &&
        axisNumbers(scale).map((n) => (
          <g key={n}>
            <line x1={plot.x} y1={yOf(n)} x2={right} y2={yOf(n)} stroke={INK.grid} strokeWidth={0.75} />
            <line x1={plot.x - TICK} y1={yOf(n)} x2={plot.x} y2={yOf(n)} stroke={INK.axis} />
            <Label x={plot.x - 7.5} y={yOf(n)} size={FONT_PT.numbers} fill={INK.numbers} anchor="end" isAxis>
              {n}
            </Label>
          </g>
        ))}
      {columns.map((series, s) =>
        chart.categories.map((_, i) => {
          const end = yOf(valueOf(series, i));
          const x = plot.x + i * slot + thick * (GAP / 2 + s);
          return <rect key={`${s}-${i}`} data-mark="column" x={x} y={Math.min(zero, end)} width={thick} height={Math.abs(end - zero)} fill={`#${series.color || '1D4ED8'}`} />;
        })
      )}
      {areas.map((series, s) => (
        <path key={s} data-mark="area" d={`${pathOf(series)} L ${middle(last)} ${zero} L ${middle(0)} ${zero} Z`} fill={`#${series.color || '1D4ED8'}`} fillOpacity={AREA_OPACITY} />
      ))}
      {hasNumbers && <line x1={plot.x} y1={plot.y} x2={plot.x} y2={bottom} stroke={INK.axis} />}
      <line x1={plot.x} y1={zero} x2={right} y2={zero} stroke={INK.axis} />
      {[...chart.categories, ''].map((_, i) => (
        <line key={i} x1={plot.x + i * slot} y1={zero} x2={plot.x + i * slot} y2={zero + TICK} stroke={INK.axis} />
      ))}
      {lines.map((series, s) => (
        <g key={s}>
          {chart.chartType !== 'scatter' && <path d={pathOf(series)} fill="none" stroke={`#${series.color || '1D4ED8'}`} strokeWidth={2.5} strokeLinejoin="round" />}
          {chart.categories.map((_, i) => (
            <circle key={i} data-mark="point" cx={middle(i)} cy={heightOf(valueOf(series, i), linesScale)} r={3} fill={`#${series.color || '1D4ED8'}`} />
          ))}
        </g>
      ))}
      {names.lines.map((each, i) => {
        if (i % names.every > 0) return null;
        if (names.turn > 0) {
          const [dx, dy] = names.turn === 45 ? [4, 9] : [0, 7.5];
          return (
            <Label key={i} x={middle(i) + dx} y={bottom + dy} size={FONT_PT.names} fill={INK.names} anchor="end" turn={names.turn}>
              {each[0]}
            </Label>
          );
        }
        return each.map((line, l) => (
          <Label key={`${i}-${l}`} x={middle(i)} y={bottom + 12 + l * 11.5} size={FONT_PT.names} fill={INK.names}>
            {line}
          </Label>
        ));
      })}
      {chart.showDataLabels && (
        <g>
          {columns.map((series, s) =>
            chart.categories.map((_, i) => {
              const value = valueOf(series, i);
              return label(`c${s}-${i}`, text(series, i), plot.x + i * slot + thick * (GAP / 2 + s + 0.5), yOf(value) + (value < 0 ? 9.75 : -9.75));
            })
          )}
          {/* PowerPoint puts the number of an area in the middle of its height */}
          {areas.map((series, s) => chart.categories.map((_, i) => label(`a${s}-${i}`, text(series, i), middle(i), (yOf(valueOf(series, i)) + zero) / 2)))}
          {lines.map((series, s) => chart.categories.map((_, i) => label(`l${s}-${i}`, text(series, i), middle(i), heightOf(valueOf(series, i), linesScale) - 12)))}
        </g>
      )}
    </g>
  );
}
