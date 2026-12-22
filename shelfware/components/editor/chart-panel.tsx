"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { formatNumber, parsePrintedNumber } from "@/lib/deck/numbers";
import type { ChartData, ChartElement, ChartSeries, ChartType, NumberFormat, UnreadChartElement } from "@/lib/deck/types";
import { Field, Section, inputClass } from "./controls";
import type { InspectorActions } from "./inspector";

const TYPES: Record<ChartType, string> = {
  column: "Columns", stackedColumn: "Stacked columns", bar: "Horizontal bars", line: "Line", area: "Area", pie: "Pie", doughnut: "Ring",
};
const NEW_COLORS = ["0E5A47", "8FB3A6", "C8321F", "D9A441", "3F6C8F", "5B6660"];
const PLAIN: NumberFormat = { prefix: "", suffix: "", decimals: 1, parentheses: true };

function newSeries(index: number, count: number, format: NumberFormat): ChartSeries {
  return {
    name: `Series ${index + 1}`, values: Array.from({ length: count }, () => null),
    color: NEW_COLORS[index % NEW_COLORS.length], pointColors: null, format, asLine: false,
  };
}

/** Holds what the user types and applies it when they leave the cell. */
function Cell({ label, value, onApply, className }: { label: string; value: string; onApply: (text: string) => void; className?: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const apply = () => {
    if (typed !== null && typed !== value) onApply(typed);
    setTyped(null);
  };
  return (
    <input
      aria-label={label}
      value={typed ?? value}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={apply}
      onKeyDown={(event) => event.key === "Enter" && apply()}
      className={`h-7 w-full min-w-0 bg-transparent px-1.5 text-sm focus:bg-paper focus:outline-2 focus:-outline-offset-2 focus:outline-ledger ${className ?? ""}`}
    />
  );
}

export function ChartPanel({ element, actions }: { element: ChartElement; actions: InspectorActions }) {
  const { chart } = element;
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (change: (chart: ChartData) => ChartData, key?: string) =>
    actions.change([element.id], (el) => (el.kind === "chart" ? { ...el, chart: change(el.chart) } : el), key);
  const editSeries = (index: number, change: (series: ChartSeries) => ChartSeries, key?: string) =>
    edit((c) => ({ ...c, series: c.series.map((s, i) => (i === index ? change(s) : s)) }), key);

  const setValue = (s: number, row: number, text: string) => {
    const number = text.trim() === "" ? null : parsePrintedNumber(text);
    if (text.trim() !== "" && !number) {
      setProblem(`"${text}" is not a number, so the old value was kept.`);
      return;
    }
    setProblem(null);
    editSeries(s, (series) => {
      const first = series.values.every((v) => v === null);
      const values = series.values.map((v, i) => (i === row ? (number?.value ?? null) : v));
      if (!number) return { ...series, values };
      const { prefix, suffix, decimals, parentheses } = number;
      // The first number typed sets how all of them print. Later ones can only add decimals or brackets.
      const format = first
        ? { prefix, suffix, decimals, parentheses: parentheses || series.format.parentheses }
        : {
            ...series.format,
            decimals: Math.max(series.format.decimals, decimals),
            parentheses: series.format.parentheses || parentheses,
          };
      return { ...series, values, format };
    });
  };

  const isColumn = chart.type === "column" || chart.type === "stackedColumn";
  const usesFirstOnly = (chart.type === "pie" || chart.type === "doughnut") && chart.series.length > 1;
  const addClass = "inline-flex items-center gap-1 text-sm font-semibold text-ledger hover:underline";
  return (
    <Section title="Chart data">
      <Field label="Type">
        {(id) => (
          <select id={id} value={chart.type} onChange={(event) => edit((c) => ({ ...c, type: event.target.value as ChartType }))} className={inputClass}>
            {Object.entries(TYPES).map(([type, name]) => <option key={type} value={type}>{name}</option>)}
          </select>
        )}
      </Field>
      {usesFirstOnly && <p className="mt-2 text-sm text-redline">This type shows the first series only.</p>}

      <div className="mt-3 overflow-x-auto border border-rule">
        <table className="w-full border-collapse text-sm [&_td]:border [&_td]:border-rule [&_th]:border [&_th]:border-rule">
          <thead>
            <tr className="bg-bench">
              <th className="min-w-20" />
              {chart.series.map((series, s) => (
                <th key={s} className="min-w-20 align-top font-normal">
                  <Cell label={`Name of series ${s + 1}`} value={series.name} className="font-semibold" onApply={(name) => editSeries(s, (item) => ({ ...item, name }))} />
                  <div className="flex items-center justify-between px-1 pb-1">
                    <input
                      type="color"
                      aria-label={`Color of ${series.name}`}
                      value={`#${series.color}`}
                      onChange={(event) => editSeries(s, (item) => ({ ...item, color: event.target.value.slice(1).toUpperCase(), pointColors: null }), `series-color-${s}`)}
                      className="size-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                    {chart.series.length > 1 && (
                      <button type="button" aria-label={`Remove ${series.name}`} title="Remove series" onClick={() => edit((c) => ({ ...c, series: c.series.filter((_, i) => i !== s) }))} className="text-muted hover:text-redline">
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="w-6" />
            </tr>
          </thead>
          <tbody>
            {chart.categories.map((category, row) => (
              <tr key={row}>
                <td>
                  <Cell label={`Label ${row + 1}`} value={category} onApply={(name) => edit((c) => ({ ...c, categories: c.categories.map((item, i) => (i === row ? name : item)) }))} />
                </td>
                {chart.series.map((series, s) => {
                  const value = series.values[row] ?? null;
                  return (
                    <td key={s}>
                      <Cell
                        label={`${series.name}, ${category || `row ${row + 1}`}`}
                        value={value === null ? "" : formatNumber(value, series.format)}
                        className="text-right tabular-nums"
                        onApply={(text) => setValue(s, row, text)}
                      />
                    </td>
                  );
                })}
                <td className="text-center">
                  {chart.categories.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove row ${category || row + 1}`}
                      title="Remove row"
                      className="text-muted hover:text-redline"
                      onClick={() =>
                        edit((c) => ({
                          ...c,
                          categories: c.categories.filter((_, i) => i !== row),
                          series: c.series.map((s) => ({
                            ...s,
                            values: s.values.filter((_, i) => i !== row),
                            pointColors: s.pointColors?.filter((_, i) => i !== row) ?? null,
                          })),
                        }))
                      }
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problem && <p role="alert" className="mt-2 text-sm text-redline">{problem}</p>}

      <div className="mt-2.5 flex gap-4">
        <button
          type="button"
          className={addClass}
          onClick={() =>
            edit((c) => ({
              ...c,
              categories: [...c.categories, ""],
              series: c.series.map((s) => ({ ...s, values: [...s.values, null], pointColors: s.pointColors ? [...s.pointColors, s.color] : null })),
            }))
          }
        >
          <Plus className="size-3.5" aria-hidden="true" /> Row
        </button>
        <button type="button" className={addClass} onClick={() => edit((c) => ({ ...c, series: [...c.series, newSeries(c.series.length, c.categories.length, c.series[0]?.format ?? PLAIN)] }))}>
          <Plus className="size-3.5" aria-hidden="true" /> Series
        </button>
      </div>

      {isColumn && chart.series.length > 1 && (
        <fieldset className="mt-3">
          <legend className="mb-1 text-xs text-muted">Show as a line above the columns</legend>
          {chart.series.map((series, s) => (
            <label key={s} className="flex items-center gap-2 py-0.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-ledger"
                checked={series.asLine}
                disabled={!series.asLine && chart.series.filter((item) => !item.asLine).length === 1}
                onChange={(event) => {
                  const asLine = event.target.checked;
                  editSeries(s, (item) => ({ ...item, asLine }));
                }}
              />
              {series.name}
            </label>
          ))}
        </fieldset>
      )}
    </Section>
  );
}

export function UnreadChartPanel({ element, actions }: { element: UnreadChartElement; actions: InspectorActions }) {
  const button = "w-full rounded-sm border border-ledger px-3 py-1.5 text-sm font-semibold text-ledger hover:bg-ledger hover:text-white";
  return (
    <Section title="This chart was not read">
      <p className="text-sm leading-snug">
        {element.reason} Shelfware does not guess numbers, so this space is {element.usePicture ? "a picture" : "blank"} in PowerPoint.
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element -- the picture is stored inside the deck */}
      <img src={element.picture} alt={`Original: ${element.name}`} className="my-3 w-full border border-rule bg-white" />
      <div className="space-y-2">
        <button
          type="button"
          className={button}
          onClick={() => actions.resolveChart(element.id, (el) => ({ ...el, usePicture: !el.usePicture }))}
        >
          {element.usePicture ? "Leave it blank instead" : "Use this exact picture"}
        </button>
        <button
          type="button"
          className={button}
          onClick={() =>
            actions.resolveChart(element.id, (el): ChartElement => ({
              id: el.id, name: el.name, hidden: el.hidden, x: el.x, y: el.y, w: el.w, h: el.h, kind: "chart",
              chart: { type: "column", font: "Arial", categories: ["", "", ""], series: [newSeries(0, 3, PLAIN)] },
            }))
          }
        >
          Type the numbers yourself
        </button>
      </div>
    </Section>
  );
}
