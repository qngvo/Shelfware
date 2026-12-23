import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import { DEFAULT_EXPORT_SETTINGS } from "../../lib/converter/exportSettings.ts";
import type { ChartElement, ChartSeries, ExportSettings, NumberFormat, SlideData } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** The slide, the side panel and the PowerPoint file must show the same chart numbers. */

const dollars: NumberFormat = { prefix: "$", suffix: "M", decimals: 1, parentheses: true };
const percent: NumberFormat = { prefix: "", suffix: "%", decimals: 0, parentheses: false };
const companyA: ChartSeries = { name: "Company A", values: [10, 16], color: "1D4ED8", format: dollars };
const companyB: ChartSeries = { name: "Company B", values: [15, 20], color: "F59E0B", format: dollars };
const margin: ChartSeries = { name: "Margin", values: [18, 21], color: "0F766E", format: percent, asLine: true };

const slideWith = (series: ChartSeries[], change: Partial<ChartElement> = {}): SlideData => ({
  id: "s1", index: 0, title: "Test", background: { color: "FFFFFF" },
  elements: [{
    id: "chart", kind: "chart", x: 1, y: 1, w: 10, h: 5, zIndex: 1, chartType: "bar", categories: ["FY24", "FY25"],
    series, showLegend: series.length > 1, showDataLabels: true, ...change,
  }],
});

let page: Page;
let close: () => Promise<void>;
before(async () => {
  ({ page, close } = await openLab());
});
after(() => close());

const open = async (slide: SlideData, inspect?: string) => {
  await page.evaluate(([s, id]) => void (window.openedSlide = window.shelfware.openSlide(s, id)), [slide, inspect] as const);
  await page.locator("svg text").first().waitFor();
};
const valuesNow = () =>
  page.evaluate(() => window.openedSlide.elements().flatMap((el) => (el.kind === "chart" ? el.series.map((s) => s.values) : [])));

/** The bars on the slide from top to bottom, without the squares of the legend. */
const barsOnSlide = () =>
  page.locator("svg rect:not(g[transform] > rect)").evaluateAll((bars) =>
    bars
      .map((bar) => ({ color: bar.getAttribute("fill"), box: bar.getBoundingClientRect() }))
      .sort((a, b) => a.box.top - b.box.top)
      .map(({ color, box }) => ({ color, left: box.left, right: box.right, width: box.width })),
  );
const textOnSlide = () => page.locator("svg text").allTextContents();

async function chartInFile(settings?: ExportSettings) {
  const base64 = await page.evaluate(
    (s) => window.shelfware.exportDeck([{ id: "s1", index: 0, title: "Test", background: { color: "FFFFFF" }, elements: window.openedSlide.elements() }], "16:9", s),
    settings,
  );
  const file = await JSZip.loadAsync(base64, { base64: true });
  const name = Object.keys(file.files).find((n) => /charts\/chart\d+\.xml$/.test(n));
  const xml = (await file.file(name ?? "")?.async("string")) ?? "";
  const series = (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) ?? []).map((ser) => ({
    name: ser.match(/<c:tx>[\s\S]*?<c:v>([^<]*)/)?.[1],
    values: [...(ser.match(/<c:val>[\s\S]*<\/c:val>/)?.[0] ?? "").matchAll(/<c:v>([^<]*)/g)].map((v) => v[1]),
    label: ser.match(/<c:numFmt formatCode="([^"]*)"/)?.[1].replaceAll("&quot;", '"'),
  }));
  return { xml, series, slide: (await file.file("ppt/slides/slide1.xml")?.async("string")) ?? "" };
}

test("clearing a chart number does not make it zero", async () => {
  await open(slideWith([companyA], { chartType: "col" }), "chart");
  const field = page.getByRole("spinbutton", { name: "Value for FY24" });
  await field.fill("");
  assert.equal(await field.inputValue(), "", "the field is empty, ready for a new number");
  assert.deepEqual(await valuesNow(), [[10, 16]]);
  assert.deepEqual((await chartInFile()).series[0].values, ["10", "16"]);

  await field.blur();
  assert.equal(await field.inputValue(), "10", "the panel shows the number that the chart has");
});

test("a new number replaces the old one, also a loss and a real zero", async () => {
  await open(slideWith([companyA], { chartType: "col" }), "chart");
  const field = page.getByRole("spinbutton", { name: "Value for FY24" });
  for (const [typed, stored] of [["-3.5", -3.5], ["0", 0], ["12.25", 12.25]] as const) {
    await field.click();
    await field.press("Control+a");
    await field.press("Delete");
    await field.pressSequentially(typed);
    assert.equal(await field.inputValue(), typed);
    assert.deepEqual(await valuesNow(), [[stored, 16]]);
  }
});

test("a horizontal bar chart shows every series, in the order and colors of the PowerPoint file", async () => {
  await open(slideWith([companyA, companyB]));
  const bars = await barsOnSlide();
  assert.deepEqual(bars.map((b) => b.color), ["#1D4ED8", "#F59E0B", "#1D4ED8", "#F59E0B"]);
  const perUnit = bars[0].width / 10;
  assert.deepEqual(bars.map((b) => Math.round(b.width / perUnit)), [10, 15, 16, 20], "each bar is as long as its number");

  const shown = await textOnSlide();
  for (const label of ["$10.0M", "$15.0M", "$16.0M", "$20.0M", "Company A", "Company B"]) assert.ok(shown.includes(label), label);
  assert.deepEqual((await chartInFile()).series.map((s) => [s.name, s.values]), [["Company A", ["10", "16"]], ["Company B", ["15", "20"]]]);
});

test("a loss goes to the left of the zero line, and PowerPoint keeps its year readable", async () => {
  await open(slideWith([{ ...companyA, values: [-4, 8] }]));
  const [loss, profit] = await barsOnSlide();
  assert.ok(Math.abs(loss.right - profit.left) <= 1, "both bars start at the zero line");
  assert.equal(Math.round(profit.width / loss.width), 2);
  // Next to the zero line, the year would be behind the bar of the loss
  assert.match((await chartInFile()).xml, /<c:catAx>[\s\S]*?<c:tickLblPos val="low"\/>/);
});

test("each series keeps its own unit in PowerPoint: a margin of 18% never reads $18.0M", async () => {
  const transition = { type: "fade", speed: "fast", advanceAfterSec: 0 } as const;
  for (const chartType of ["bar", "line", "area"] as const) {
    await open(slideWith([companyA, margin], { chartType }));
    const { series, slide } = await chartInFile({ ...DEFAULT_EXPORT_SETTINGS, transition });
    assert.deepEqual(series.map((s) => s.label), ['"$"#,##0.0"M";("$"#,##0.0"M")', '#,##0"%";-#,##0"%"'], chartType);
    assert.match(slide, /<p:transition/);
    assert.ok((await textOnSlide()).includes("18%"), `${chartType} on the slide`);
  }
});
