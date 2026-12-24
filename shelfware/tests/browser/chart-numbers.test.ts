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
  await page.locator("body > div:first-child svg").first().waitFor();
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
  const sheetName = Object.keys(file.files).find((n) => n.endsWith(".xlsx"));
  const sheet = await JSZip.loadAsync((await file.file(sheetName ?? "")?.async("uint8array")) ?? "");
  const behindChart = (await Promise.all(["xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"].map((n) => sheet.file(n)?.async("string")))).join("");
  return { xml, series, behindChart, slide: (await file.file("ppt/slides/slide1.xml")?.async("string")) ?? "" };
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

const mix: ChartSeries = { name: "FY24", values: [60, 30, 10], color: "0F766E", format: percent };
const pieWith = (change: Partial<ChartElement> = {}) =>
  slideWith([mix], { chartType: "pie", categories: ["Software", "Services", "Hardware"], showLegend: true, ...change });

/** The text of a chart without the names in its legend. */
const numbersOnSlide = () => page.locator("svg text:not(g[transform] > text)").allTextContents();

/** The slices on the slide. */
const slicesOnSlide = () =>
  page.locator("body > div:first-child svg").locator("path").evaluateAll((slices) =>
    slices.map((slice) => ({ color: slice.getAttribute("fill")?.slice(1), width: slice.getBoundingClientRect().width })),
  );
const slicesInFile = (xml: string) => [...xml.matchAll(/<c:dPt>[\s\S]*?<a:srgbClr val="([^"]*)"/g)].map((m) => m[1]);

/** How well text can be read on a color, from 1 (not at all) to 21. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  return Math.max(light(a), light(b)) / Math.min(light(a), light(b));
}

test("the slices of a pie have the same colors on the slide and in PowerPoint, each one different", async () => {
  const categories = ["US", "UK", "Germany", "France", "Japan", "Brazil", "India", "Other"];
  for (const chartType of ["pie", "doughnut"] as const) {
    await open(pieWith({ chartType, categories, series: [{ ...mix, values: [30, 20, 14, 11, 9, 7, 5, 4] }] }));
    const onSlide = (await slicesOnSlide()).map((s) => s.color);
    assert.equal(new Set(onSlide).size, 8, `${chartType}: ${onSlide}`);
    assert.equal(onSlide[0], "0F766E", "the color that the user picks is the color of the first slice");
    const { xml } = await chartInFile();
    assert.deepEqual(slicesInFile(xml), onSlide);
    const whiteLines = xml.match(/<c:dPt>(?:(?!<\/c:dPt>)[\s\S])*<a:ln [^>]*><a:solidFill><a:srgbClr val="FFFFFF"/g) ?? [];
    assert.equal(whiteLines.length, 8, "white lines between the slices, as on the slide");
  }
});

test("the number of every slice can be read, on the slide and in PowerPoint", async () => {
  await open(pieWith());
  assert.deepEqual(await numbersOnSlide(), ["60%", "30%", "10%"]);
  // Outside the pie, dark text is on the white of the slide
  assert.equal([...(await chartInFile()).xml.matchAll(/<c:dLbl>[\s\S]*?<c:dLblPos val="outEnd"\/>[\s\S]*?<\/c:dLbl>/g)].length, 3);

  // PowerPoint puts the numbers of a doughnut on its slices
  await open(pieWith({ chartType: "doughnut", series: [{ ...mix, color: "FDE68A" }] }));
  const slices = (await slicesOnSlide()).map((s) => s.color ?? "");
  const onSlide = await page.locator("svg text:not(g[transform] > text)").evaluateAll((texts) => texts.map((t) => t.getAttribute("fill")?.slice(1) ?? ""));
  const inFile = [...(await chartInFile()).xml.matchAll(/<c:dLbl>[\s\S]*?<a:srgbClr val="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(inFile, onSlide);
  slices.forEach((color, i) => assert.ok(contrast(color, inFile[i]) > 3, `${inFile[i]} on ${color}`));
});

test("a pie of several series says which ones it leaves out, and their numbers are not hidden in the file", async () => {
  await open(pieWith({ series: [mix, { ...mix, name: "FY25", values: [51, 32, 17] }] }), "chart");
  await page.getByText("A pie shows one series: FY24. Left out, also in PowerPoint: FY25.").waitFor({ timeout: 3000 });
  const { behindChart } = await chartInFile();
  assert.match(behindChart, /FY24/);
  assert.doesNotMatch(behindChart, /FY25|>51<|>32<|>17</);
});

test("a loss in a pie has a slice, as in PowerPoint, and the panel warns about it", async () => {
  await open(pieWith({ series: [{ ...mix, values: [8, 5, -3], format: dollars }] }), "chart");
  assert.equal((await slicesOnSlide()).length, 3);
  assert.deepEqual(await numbersOnSlide(), ["$8.0M", "$5.0M", "($3.0M)"]);
  await page.getByText("A pie cannot show a loss").waitFor({ timeout: 3000 });
});

test("one slice of 100% fills the pie, and 0% draws nothing", async () => {
  await open(pieWith({ categories: ["Software", "Services"], series: [{ ...mix, values: [100, 0] }] }));
  const slices = await slicesOnSlide();
  assert.equal(slices.length, 1);
  assert.ok(slices[0].width > 100);
});

test("choosing a pie shows the names of the slices, and the Legend box works for a pie", async () => {
  await open(pieWith({ chartType: "col", showLegend: false }), "chart");
  const slide = page.locator("body > div:first-child");
  const hasNames = async () => (await slide.textContent())?.includes("SoftwareServicesHardware");
  await page.getByLabel("Chart type").selectOption("pie");
  assert.ok(await hasNames());
  assert.match((await chartInFile()).xml, /<c:legend>/);

  await page.getByLabel("Legend").uncheck();
  assert.ok(!(await hasNames()));
  assert.doesNotMatch((await chartInFile()).xml, /<c:legend>/);
});

// ---------------------------------------------------------------- the same size and place as in PowerPoint

const quarters = ["Q1 2026", "Q2 2026", "Q3 2026", "Q4 2026"];
const revenue: ChartSeries = { name: "Revenue", values: [11.2, 13.7, 15.9, 18.4], color: "1D4ED8", format: dollars };
const ebitda: ChartSeries = { name: "EBITDA", values: [2.1, 3.4, 4.6, 6.2], color: "F59E0B", format: dollars };
const wide = { w: 9.6, h: 2 };
const tall = { w: 3, h: 5 };
/** In points from the top left corner of the chart: x, y, width, height. On this page 96 pixels are 72 points. */
const placesOf = (marks: string) =>
  page.locator("[data-object=chart]").evaluate((chart, selector) => {
    const corner = chart.getBoundingClientRect();
    return [...chart.querySelectorAll(selector)].map((mark) => {
      const { left, top, width, height } = mark.getBoundingClientRect();
      return [left - corner.left, top - corner.top, width, height].map((px) => px * 0.75);
    });
  }, marks);
function near(actual: number[][], expected: number[][], name: string) {
  const isNear = actual.length === expected.length && actual.every((box, i) => box.every((n, k) => Math.abs(n - expected[i][k]) <= 1.3));
  assert.ok(isNear, `${name}: ${JSON.stringify(actual.map((box) => box.map((n) => Math.round(n * 10) / 10)))} is not ${JSON.stringify(expected)}`);
}

test("columns and bars are where desktop PowerPoint draws them, in a wide and in a tall box", async () => {
  // Measured in pictures of the exported file, made by PowerPoint
  const cases: Array<[string, Partial<ChartElement>, ChartSeries[], number[][]]> = [
    ["columns, wide", { chartType: "col", ...wide }, [revenue], [[73.5, 59.2, 65.2, 60.8], [237.8, 45.8, 65.2, 74.2], [401.2, 33.8, 66, 86.2], [565.5, 19.5, 65.2, 100.5]]],
    ["a loss, wide", { chartType: "col", ...wide }, [{ ...revenue, values: [-4.2, 1.5, 6.3, 9.8] }], [[73.5, 84, 65.2, 25.5], [237.8, 75, 65.2, 8.6], [401.2, 45.8, 66, 38], [565.5, 24, 65.2, 59.2]]],
    ["bars, tall", { chartType: "bar", ...tall }, [revenue], [[54, 46.5, 81.8, 33], [54, 128.2, 99.8, 33], [54, 210, 116.2, 33], [54, 291.8, 134.2, 33]]],
    ["bars with a loss, tall", { chartType: "bar", ...tall }, [{ ...revenue, values: [-4.2, 1.5, 6.3, 9.8] }], [[59.2, 46.5, 30.8, 33], [90.8, 128.2, 10.5, 33], [90.8, 210, 45.8, 33], [90.8, 291.8, 71.2, 33]]],
  ];
  for (const [name, change, series, expected] of cases) {
    await open(slideWith(series, { categories: quarters, ...change }));
    near(await placesOf("rect[data-mark]"), expected, name);
  }
  await open(slideWith([revenue, ebitda], { chartType: "col", categories: quarters, title: "Revenue and EBITDA", ...tall }));
  near((await placesOf("rect[data-mark]")).slice(0, 4), [[33.8, 171.8, 12.8, 140.2], [78.8, 140.2, 13.5, 171.8], [124.5, 112.5, 12.8, 199.5], [169.5, 81.8, 12.8, 230.2]], "two series, a title and a legend");
});

test("the points of a line are above the names, where the columns would end", async () => {
  for (const chartType of ["line", "area"] as const) {
    await open(slideWith([revenue], { chartType, categories: quarters, ...wide }));
    const points = await placesOf("[data-mark=point]");
    if (chartType === "line") near(points.map(([x, y, w, h]) => [x + w / 2, y + h / 2]), [[106.1, 59.2], [270.4, 45.8], [434.2, 33.8], [598.1, 19.5]], chartType);
    const names = await page.locator("svg text").evaluateAll((texts) => texts.filter((t) => t.textContent!.startsWith("Q")).map((t) => t.getBoundingClientRect()).map((r) => r.left + r.width / 2));
    const [corner] = await page.locator("[data-object=chart]").evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left));
    near(names.map((x) => [(x - corner) * 0.75]), [[106.1], [270.4], [434.2], [598.1]], `${chartType}: names`);
  }
});

test("the axis has the numbers that PowerPoint gives it", async () => {
  const axis = () => page.locator("svg [data-axis]").allTextContents();
  await open(slideWith([revenue], { chartType: "col", categories: quarters, ...wide }));
  assert.deepEqual(await axis(), ["0", "5", "10", "15", "20"]);
  await open(slideWith([{ ...revenue, values: [-4.2, 1.5, 6.3, 9.8] }], { chartType: "bar", categories: quarters, ...tall }));
  assert.deepEqual(await axis(), ["-5", "0", "5", "10", "15"]);
  await open(slideWith([revenue, margin], { chartType: "col", categories: quarters, ...wide }));
  assert.deepEqual(await axis(), [], "two scales, so none is shown");
});

test("a pie fills its box as in PowerPoint", async () => {
  const circle = async () => {
    const slices = await placesOf("path[data-mark]");
    const [left, top] = [Math.min(...slices.map((s) => s[0])), Math.min(...slices.map((s) => s[1]))];
    return [[left, top, Math.max(...slices.map((s) => s[0] + s[2])) - left, Math.max(...slices.map((s) => s[1] + s[3])) - top]];
  };
  await open(pieWith(tall));
  near(await circle(), [[11, 71, 194, 194]], "pie, tall");
  await open(pieWith({ chartType: "doughnut", title: "Mix", showLegend: false, ...wide }));
  near(await circle(), [[306.6, 47.8, 78, 78]], "doughnut, wide");
});

test("an area is light in PowerPoint too, so that its numbers can be read", async () => {
  await open(slideWith([revenue, margin], { chartType: "area", categories: quarters }));
  const { xml, series } = await chartInFile();
  const areas = [...xml.matchAll(/<c:ser>[\s\S]*?<c:spPr><a:solidFill><a:srgbClr val="(\w+)"><a:alpha val="(\d+)"\/>/g)].map((m) => m.slice(1));
  assert.deepEqual(areas, [["1D4ED8", "30000"], ["0F766E", "30000"]]);
  const onSlide = await page.locator("path[data-mark=area]").evaluateAll((all) => all.map((area) => [area.getAttribute("fill"), area.getAttribute("fill-opacity")]));
  assert.deepEqual(onSlide, [["#1D4ED8", "0.3"], ["#0F766E", "0.3"]]);
  assert.deepEqual(series.map((s) => s.label), ['"$"#,##0.0"M";("$"#,##0.0"M")', '#,##0"%";-#,##0"%"'], "each still has its own unit");
});

test("a number without a stored format is printed as it is: 5 is not 5. and 12.25 is not 12.3", async () => {
  const plain: ChartSeries = { name: "Sites", values: [5, 12.25], color: "1D4ED8" };
  await open(slideWith([plain], { chartType: "col" }));
  assert.deepEqual((await textOnSlide()).filter((t) => t.startsWith("5") || t.startsWith("12.")), ["5", "12.25"]);
  assert.equal((await chartInFile()).series[0].label, "General");
  await open(slideWith([plain], { chartType: "col", valuePrefix: "$", valueSuffix: "M" }));
  assert.ok((await textOnSlide()).includes("$12.25M"));
  assert.equal((await chartInFile()).series[0].label, '"$"General"M"');
});
