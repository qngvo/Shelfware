import { formatNumber } from '@/lib/converter/printedNumbers';
import type { ChartElement, ChartSeries } from '@/lib/converter/types';

interface ChartPreviewProps {
  chart: ChartElement;
}

function formatValue(value: number, prefix = '', suffix = '', format?: ChartSeries['format']): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (format) return formatNumber(safe, format);
  const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(1).replace(/\.0$/, '');
  return `${prefix}${formatted}${suffix}`;
}

export function ChartPreview({ chart }: ChartPreviewProps) {
  const primary = chart.series[0];
  if (!primary || chart.categories.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
        Empty chart data
      </div>
    );
  }

  const isOverlay = (s: ChartSeries) => chart.chartType === 'col' && Boolean(s.asLine);
  const overlays = chart.series.filter(isOverlay);
  const allValues = chart.series
    .filter((s) => !isOverlay(s))
    .flatMap((s) => s.values)
    .map((v) => (Number.isFinite(v) ? v : 0));
  const rawMax = Math.max(...allValues, 1);
  // A line over the columns needs free space above them
  const niceMax = rawMax <= 0 ? 1 : rawMax * (overlays.length > 0 ? 1.6 : 1.16);
  // Losses: room below the zero line for the bars and their labels
  const niceMin = Math.min(...allValues, 0) * 1.35;

  // Pie / Doughnut chart preview
  if (chart.chartType === 'pie' || chart.chartType === 'doughnut') {
    const total = Math.max(
      0.0001,
      primary.values.reduce((sum, v) => sum + Math.max(0, Number.isFinite(v) ? v : 0), 0)
    );
    const palette = ['1D4ED8', '3B82F6', '60A5FA', '0F766E', 'F59E0B', '64748B'];
    const cx = 200;
    const cy = 110;
    const r = 74;
    const sliceOf = (val: number) =>
      (Math.max(0, Number.isFinite(val) ? val : 0) / total) * Math.PI * 2;

    return (
      <div className="flex h-full w-full flex-col bg-white p-2">
        {chart.title && (
          <div className="mb-1 text-center text-[13px] font-semibold text-slate-800 truncate">
            {chart.title}
          </div>
        )}
        <svg viewBox="0 0 400 220" className="h-full w-full">
          {primary.values.map((val, idx) => {
            const angle = primary.values.slice(0, idx).reduce((sum, v) => sum + sliceOf(v), -Math.PI / 2);
            const sliceAngle = sliceOf(val);
            const endAngle = angle + sliceAngle;
            const x1 = cx + r * Math.cos(angle);
            const y1 = cy + r * Math.sin(angle);
            const x2 = cx + r * Math.cos(endAngle);
            const y2 = cy + r * Math.sin(endAngle);
            const largeArc = sliceAngle > Math.PI ? 1 : 0;
            const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
            return (
              <path
                key={idx}
                d={d}
                fill={`#${palette[idx % palette.length]}`}
                stroke="#ffffff"
                strokeWidth="2"
              />
            );
          })}
          {chart.chartType === 'doughnut' && <circle cx={cx} cy={cy} r={38} fill="#ffffff" />}
        </svg>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-600">
          {chart.categories.map((cat, idx) => (
            <span key={idx} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2 w-2 rounded-xs"
                style={{ backgroundColor: `#${palette[idx % palette.length]}` }}
              />
              <span>{cat}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  // Horizontal Bar chart preview
  if (chart.chartType === 'bar') {
    const plotL = 96;
    const plotR = 540;
    const plotT = chart.title ? 34 : 16;
    const plotB = 200;
    const plotW = plotR - plotL;
    const count = chart.categories.length;
    const slotH = (plotB - plotT) / Math.max(1, count);
    const barH = Math.max(10, slotH * 0.56);

    return (
      <div className="h-full w-full bg-white">
        <svg viewBox="0 0 600 220" className="h-full w-full">
          {chart.title && (
            <text x="300" y="20" textAnchor="middle" fontSize="14" fontWeight="600" fill="#0f172a">
              {chart.title}
            </text>
          )}
          <line x1={plotL} y1={plotT} x2={plotL} y2={plotB} stroke="#cbd5e1" strokeWidth="1" />
          {chart.categories.map((cat, idx) => {
            const val = Number.isFinite(primary.values[idx]) ? primary.values[idx] : 0;
            const w = Math.max(2, (Math.max(0, val) / niceMax) * plotW);
            const y = plotT + idx * slotH + (slotH - barH) / 2;
            return (
              <g key={idx}>
                <text x={plotL - 8} y={y + barH / 2 + 4} textAnchor="end" fontSize="12" fill="#475569">
                  {cat}
                </text>
                <rect x={plotL} y={y} width={w} height={barH} rx="3" fill={`#${primary.color || '1D4ED8'}`} />
                {chart.showDataLabels && (
                  <text x={plotL + w + 6} y={y + barH / 2 + 4} fontSize="12" fontWeight="600" fill="#0f172a">
                    {formatValue(val, chart.valuePrefix, chart.valueSuffix, primary.format)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  // Column / Line / Area chart preview
  const svgW = 640;
  const svgH = 220;
  const padL = 48;
  const padR = 24;
  const padT = chart.title ? 40 : 24;
  const padB = chart.showLegend ? 46 : 32;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const count = chart.categories.length;
  const xForIdx = (idx: number) =>
    chart.chartType === 'col'
      ? padL + (idx + 0.5) * (plotW / Math.max(1, count))
      : padL + (count === 1 ? plotW / 2 : (idx / (count - 1)) * plotW);
  const yForVal = (val: number) => padT + plotH - ((val - niceMin) / (niceMax - niceMin)) * plotH;
  const zeroY = yForVal(0);
  const overlayValues = overlays.flatMap((s) => s.values);
  const overlayMin = Math.min(...overlayValues);
  const overlayMax = Math.max(...overlayValues);
  const overlaySpan = overlayMax - overlayMin || Math.abs(overlayMax) || 1;
  const overlayFrom = overlayMin - overlaySpan * 4;
  const overlayTo = overlayMax + overlaySpan * 0.8;
  const yForOverlay = (val: number) => padT + plotH - ((val - overlayFrom) / (overlayTo - overlayFrom)) * plotH;
  const columns = chart.series.filter((s) => !isOverlay(s));

  return (
    <div className="h-full w-full bg-white">
      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-full w-full">
        {chart.title && (
          <text x={svgW / 2} y="20" textAnchor="middle" fontSize="14" fontWeight="600" fill="#0f172a">
            {chart.title}
          </text>
        )}

        {[0, 0.33, 0.66, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <line
              key={t}
              x1={padL}
              y1={y}
              x2={svgW - padR}
              y2={y}
              stroke={t === 0 ? '#cbd5e1' : '#e2e8f0'}
              strokeWidth="1"
            />
          );
        })}

        {chart.chartType === 'col' &&
          columns.map((series, sIdx) => {
            const slotW = plotW / Math.max(1, count);
            const groupW = slotW * 0.62;
            const barW = Math.max(8, groupW / Math.max(1, columns.length));
            return (
              <g key={sIdx}>
                {chart.categories.map((_, idx) => {
                  const val = Number.isFinite(series.values[idx]) ? series.values[idx] : 0;
                  const bx = padL + idx * slotW + (slotW - groupW) / 2 + sIdx * barW;
                  const by = Math.min(zeroY, yForVal(val));
                  const bh = Math.max(1, Math.abs(yForVal(val) - zeroY));
                  return (
                    <g key={idx}>
                      <rect
                        x={bx}
                        y={by}
                        width={Math.max(4, barW - 2)}
                        height={bh}
                        rx="2"
                        fill={`#${series.color || '1D4ED8'}`}
                      />
                      {chart.showDataLabels && (
                        <text
                          x={bx + (barW - 2) / 2}
                          y={val < 0 ? by + bh + 14 : Math.max(14, by - 6)}
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="600"
                          fill="#1e293b"
                        >
                          {formatValue(val, chart.valuePrefix, chart.valueSuffix, series.format)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}

        {(chart.chartType === 'col' ? overlays : chart.series).map((series, sIdx) => {
            const yOf = chart.chartType === 'col' ? yForOverlay : yForVal;
            const pts = chart.categories.map((_, idx) => ({
              x: xForIdx(idx),
              y: yOf(Number.isFinite(series.values[idx]) ? series.values[idx] : 0),
              val: Number.isFinite(series.values[idx]) ? series.values[idx] : 0,
            }));
            const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
            const areaD = `${lineD} L ${pts[pts.length - 1].x} ${padT + plotH} L ${pts[0].x} ${padT + plotH} Z`;
            const color = `#${series.color || '1D4ED8'}`;

            return (
              <g key={sIdx}>
                {chart.chartType === 'area' && <path d={areaD} fill={color} fillOpacity="0.16" />}
                {chart.chartType !== 'scatter' && (
                  <path d={lineD} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
                )}
                {pts.map((p, idx) => (
                  <g key={idx}>
                    <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke={color} strokeWidth="2" />
                    {chart.showDataLabels && (
                      <text x={p.x} y={Math.max(14, p.y - 9)} textAnchor="middle" fontSize="11" fontWeight="600" fill="#1e293b">
                        {formatValue(p.val, chart.valuePrefix, chart.valueSuffix, series.format)}
                      </text>
                    )}
                  </g>
                ))}
              </g>
            );
          })}

        {chart.categories.map((cat, idx) => (
          <text
            key={idx}
            x={xForIdx(idx)}
            y={padT + plotH + 18}
            textAnchor="middle"
            fontSize="12"
            fill="#475569"
          >
            {cat}
          </text>
        ))}

        {chart.showLegend && (
          <g>
            {chart.series.map((s, idx) => (
              <g key={idx} transform={`translate(${padL + idx * 120}, ${svgH - 12})`}>
                <rect x="0" y="-9" width="10" height="10" rx="2" fill={`#${s.color || '1D4ED8'}`} />
                <text x="14" y="0" fontSize="11" fill="#475569">
                  {s.name}
                </text>
              </g>
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}
