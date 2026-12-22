import { formatNumber } from "@/lib/deck/numbers";
import type { ChartData, ChartSeries } from "@/lib/deck/types";
import { shadesOf } from "@/lib/deck/look";

const TEXT = "#5B6660";
const INK = "#1B2A27";

/** Draws a chart close to how PowerPoint will show it. `w` and `h` are in inches. */
export function ChartView({ chart, w, h }: { chart: ChartData; w: number; h: number }) {
  const width = Math.max(1, w * 72);
  const height = Math.max(1, h * 72);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height="100%"
      fontSize={11}
      fontFamily={`"${chart.font}", Arial, sans-serif`}
      aria-hidden="true"
    >
      {chart.type === "pie" || chart.type === "doughnut" ? (
        <Pie chart={chart} width={width} height={height} />
      ) : chart.type === "bar" ? (
        <Bars chart={chart} width={width} height={height} />
      ) : (
        <Columns chart={chart} width={width} height={height} />
      )}
    </svg>
  );
}

interface Props {
  chart: ChartData;
  width: number;
  height: number;
}

function Legend({ items, width, y }: { items: { name: string; color: string }[]; width: number; y: number }) {
  const sizes = items.map((item) => item.name.length * 5.6 + 24);
  const start = (width - sizes.reduce((a, b) => a + b, 0)) / 2;
  return items.map((item, i) => (
    <g key={i} transform={`translate(${start + sizes.slice(0, i).reduce((a, b) => a + b, 0)} ${y})`}>
      <rect y={-7} width={8} height={8} fill={`#${item.color}`} />
      <text x={12} fill={TEXT}>
        {item.name}
      </text>
    </g>
  ));
}

function Columns({ chart, width, height }: Props) {
  const stacked = chart.type === "stackedColumn";
  const allLines = chart.type === "line" || chart.type === "area";
  const lines = allLines ? chart.series : chart.series.filter((s) => s.asLine);
  const columns = chart.series.filter((s) => !lines.includes(s));
  const count = Math.max(1, chart.categories.length);
  const hasLegend = chart.series.length > 1;
  const top = 16;
  const bottom = height - (hasLegend ? 34 : 18);
  const slot = width / count;

  const values = columns.flatMap((s) => s.values.map((v) => v ?? 0));
  const totals = chart.categories.map((_, i) => columns.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0));
  const high = Math.max(0.0001, ...(stacked ? totals : values)) * (lines.length > 0 && !allLines ? 1.6 : 1.05);
  // Room under negative bars for their labels.
  const low = Math.min(0, ...values) * 1.35;
  const y = (v: number) => top + ((high - v) / (high - low)) * (bottom - top);

  const lineValues = lines.flatMap((s) => s.values.filter((v) => v !== null));
  const lineMax = Math.max(...lineValues, 0.0001);
  const lineMin = Math.min(...lineValues, lineMax);
  const span = lineMax - lineMin || Math.abs(lineMax);
  const [from, to] = allLines ? [Math.min(0, lineMin), lineMax * 1.1] : [lineMin - span * 4, lineMax + span * 0.8];
  const lineY = (v: number) => top + ((to - v) / (to - from || 1)) * (bottom - top);

  const barWidth = (slot / 1.6) / (stacked ? 1 : Math.max(1, columns.length));
  return (
    <>
      {columns.map((series, s) =>
        series.values.map((value, i) => {
          if (value === null) return null;
          const base = stacked ? columns.slice(0, s).reduce((sum, c) => sum + Math.max(0, c.values[i] ?? 0), 0) : 0;
          const x = slot * i + (slot - slot / 1.6) / 2 + (stacked ? 0 : s * barWidth);
          const y1 = y(Math.max(base, base + value));
          const y2 = y(Math.min(base, base + value));
          return (
            <g key={`${s}-${i}`}>
              <rect
                x={x}
                y={y1}
                width={barWidth}
                height={Math.max(0.5, y2 - y1)}
                fill={`#${series.pointColors?.[i] ?? series.color}`}
              />
              <text
                x={x + barWidth / 2}
                y={stacked ? (y1 + y2) / 2 + 4 : value < 0 ? y2 + 11 : y1 - 4}
                textAnchor="middle"
                fill={stacked ? "#fff" : INK}
              >
                {formatNumber(value, series.format)}
              </text>
            </g>
          );
        }),
      )}
      <line x1={0} x2={width} y1={allLines ? bottom : y(0)} y2={allLines ? bottom : y(0)} stroke="#9AA5A0" strokeWidth={0.75} />
      {lines.map((series, s) => {
        const points = series.values.flatMap((v, i) => (v === null ? [] : [{ x: slot * (i + 0.5), y: lineY(v), v }]));
        const path = points.map((p) => `${p.x},${p.y}`).join(" ");
        return (
          <g key={`line-${s}`}>
            {chart.type === "area" && points.length > 1 && (
              <polygon
                points={`${points[0].x},${bottom} ${path} ${points[points.length - 1].x},${bottom}`}
                fill={`#${series.color}`}
              />
            )}
            <polyline points={path} fill="none" stroke={`#${series.color}`} strokeWidth={2.25} />
            {points.map((p, i) => (
              <g key={i}>
                <circle cx={p.x} cy={p.y} r={3.5} fill={`#${series.color}`} />
                <text x={p.x} y={p.y - 7} textAnchor="middle" fill={INK}>
                  {formatNumber(p.v, series.format)}
                </text>
              </g>
            ))}
          </g>
        );
      })}
      {chart.categories.map((category, i) => (
        <text key={i} x={slot * (i + 0.5)} y={bottom + 13} textAnchor="middle" fill={TEXT}>
          {category}
        </text>
      ))}
      {hasLegend && <Legend items={chart.series} width={width} y={height - 5} />}
    </>
  );
}

function Bars({ chart, width, height }: Props) {
  const left = Math.min(width * 0.4, Math.max(...chart.categories.map((c) => c.length), 1) * 5.8 + 8);
  const slot = (height - 8) / Math.max(1, chart.categories.length);
  const high = Math.max(0.0001, ...chart.series.flatMap((s) => s.values.map((v) => v ?? 0))) * 1.18;
  const thick = slot / 1.6 / Math.max(1, chart.series.length);
  return (
    <>
      <line x1={left} x2={left} y1={4} y2={height - 4} stroke="#9AA5A0" strokeWidth={0.75} />
      {chart.categories.map((category, i) => (
        <text key={i} x={left - 6} y={4 + slot * (i + 0.5) + 4} textAnchor="end" fill={TEXT}>
          {category}
        </text>
      ))}
      {chart.series.map((series: ChartSeries, s) =>
        series.values.map((value, i) => {
          if (value === null) return null;
          const size = (Math.max(0, value) / high) * (width - left);
          const y = 4 + slot * i + (slot - slot / 1.6) / 2 + s * thick;
          return (
            <g key={`${s}-${i}`}>
              <rect x={left} y={y} width={size} height={thick} fill={`#${series.pointColors?.[i] ?? series.color}`} />
              <text x={left + size + 4} y={y + thick / 2 + 4} fill={INK}>
                {formatNumber(value, series.format)}
              </text>
            </g>
          );
        }),
      )}
    </>
  );
}

function Pie({ chart, width, height }: Props) {
  const series = chart.series[0];
  if (!series) return null;
  const values = series.values.map((v) => Math.max(0, v ?? 0));
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const colors = series.pointColors ?? shadesOf(series.color, values.length);
  const radius = Math.max(4, Math.min(width / 2, (height - 24) / 2) - 4);
  const cx = width / 2;
  const cy = (height - 20) / 2;
  const at = (share: number, r = radius) => {
    const angle = share * Math.PI * 2 - Math.PI / 2;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };
  const starts = values.map((_, i) => values.slice(0, i).reduce((a, b) => a + b, 0) / total);
  return (
    <>
      {values.map((value, i) => {
        const share = value / total;
        if (share === 0) return null;
        const [x1, y1] = at(starts[i]);
        const [x2, y2] = at(starts[i] + Math.min(share, 0.9999));
        const [tx, ty] = at(starts[i] + share / 2, radius * 0.7);
        return (
          <g key={i}>
            <path
              d={`M${cx} ${cy}L${x1} ${y1}A${radius} ${radius} 0 ${share > 0.5 ? 1 : 0} 1 ${x2} ${y2}Z`}
              fill={`#${colors[i % colors.length]}`}
              stroke="#fff"
            />
            <text x={tx} y={ty + 4} textAnchor="middle" fill={INK}>
              {formatNumber(value, series.format)}
            </text>
          </g>
        );
      })}
      {chart.type === "doughnut" && <circle cx={cx} cy={cy} r={radius * 0.5} fill="#fff" />}
      <Legend
        items={chart.categories.map((name, i) => ({ name, color: colors[i % colors.length] }))}
        width={width}
        y={height - 5}
      />
    </>
  );
}
