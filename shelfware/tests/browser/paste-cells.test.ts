import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { SlideData, SlideElement, TableCellData, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Cells from Excel on the slide, in the full app. 96 pixels are one inch on this page. All numbers are invented. */

type Copied = { text: string; html: string };
const samples = JSON.parse(readFileSync(`${import.meta.dirname}/fixtures/excel-samples.json`, "utf8")) as Record<
  "formats" | "narrow" | "column" | "one-cell" | "empty" | "look" | "grid", Copied
>;
/** A block as Excel writes it. */
const excel = (rows: string[][]): Copied => ({
  text: rows.map((row) => `${row.join("\t")}\r\n`).join(""),
  html: `<html><body><table>${rows.map((row) => `<tr>${row.map((word) => `<td>${word}</td>`).join("")}</tr>`).join("")}</table></body></html>`,
});

const LINE = { color: "94A3B8", alpha: 1, widthPt: 0.75, dash: "solid" as const };
const cell = (value: string, change: Partial<TableCellData> = {}): TableCellData => ({
  text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Georgia", align: "left", valign: "middle", isHeader: false,
  borders: { bottom: LINE }, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 }, ...change,
});
const head = (value: string) => cell(value, { isHeader: true, bold: true, color: "FFFFFF", fill: { hex: "1E3A5F", alpha: 1 }, runs: [{ text: value, bold: true }] });
const table: TableElement = {
  id: "Table", kind: "table", x: 1, y: 1, w: 6, h: 1.6, zIndex: 2, label: "Table", colWidthsIn: [3, 1.5, 1.5], rowHeightsIn: [0.4, 0.4, 0.4, 0.4],
  rows: [["US$m", "FY24", "FY25"].map(head), ...[["Revenue", "42.1", "57.9"], ["EBITDA", "10.2", "13.9"], ["Net debt", "8.1", "7.4"]].map((row) => row.map((word) => cell(word)))],
};
const label: TextElement = {
  id: "Note", kind: "text", x: 1, y: 6, w: 3, h: 0.3, zIndex: 1, runs: [{ text: "Source: company" }], label: "Note",
  align: "left", valign: "top", fontFace: "Georgia", fontSizePt: 12, color: "111111",
};
const slide = (id: string, elements: SlideElement[], color = "FFFFFF"): SlideData => ({ id, index: 0, title: id, background: { color }, elements });
const deck = [slide("Results", [label, table]), slide("Empty", [])];

let page: Page;
let close: () => Promise<void>;
const problems: string[] = [];
before(async () => {
  ({ page, close } = await openLab());
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  page.setDefaultTimeout(4000);
  page.on("pageerror", (error) => problems.push(error.message));
});
after(async () => {
  await close();
  assert.deepEqual(problems, []);
});
const open = async (slides: SlideData[]) => {
  await page.evaluate((all) => window.shelfware.openApp(all), slides);
  await page.locator("[data-testid=pptx-slide-canvas]").first().waitFor();
};
beforeEach(() => open(deck));

const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
/** Ctrl+V with what Excel put in the clipboard. The clipboard of a test page would change the HTML, so the event is made here. */
const paste = ({ text, html }: Copied, withPicture = false) =>
  page.evaluate(
    ({ text, html, withPicture }) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      data.setData("text/html", html);
      if (withPicture) data.items.add(new File([new Uint8Array([1])], "image.png", { type: "image/png" }));
      (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { text, html, withPicture }
  );
const elements = async (at = 0) => (await page.evaluate(() => window.shelfware.slidesNow()))[at].elements;
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
/** The message above the slide, without its button. */
const alertText = async () => (await page.getByRole("alert").locator("span").textContent({ timeout: 2000 })) ?? "";
const nothingChanged = async () => {
  assert.deepEqual((await elements()).map((el) => el.id), ["Note", "Table"]);
  assert.equal(await undoButton().isDisabled(), true);
};

// ---------------------------------------------------------------- what is not pasted

test("cells that cannot be trusted change nothing, and the user reads why", async () => {
  await paste({ ...samples.look, text: samples.look.text.replace("57.9", "57.8") }, true);
  assert.match(await alertText(), /could not be read with certainty/);
  await paste(excel(Array.from({ length: 76 }, () => ["7", "8"])));
  assert.match(await alertText(), /at most 75 rows and 75 columns/);
  await nothingChanged();
});

test("empty cells do not land as a white picture", async () => {
  await paste(samples.empty, true);
  assert.match(await alertText(), /The copied cells are empty/);
  await nothingChanged();
});

// ---------------------------------------------------------------- one cell

test("one cell alone becomes a text box, and a lost minus sign is still named", async () => {
  await paste(samples["one-cell"]);
  await page.getByRole("alert").waitFor();
  const box = (await elements()).at(-1);
  assert.ok(box?.kind === "text");
  assert.equal(box.runs.map((run) => run.text).join(""), "12.5");
  assert.match(await alertText(), /12\.5 is negative in Excel, but has no minus sign/);
  // It stays until the user closes it. A message without a risk goes away after 7 seconds
  await page.waitForTimeout(7600);
  assert.match(await alertText(), /no minus sign/);
  await page.getByRole("button", { name: "Dismiss" }).click();
  assert.equal(await page.getByRole("alert").count(), 0);
});

test("a note about a number goes away with the number", async () => {
  await paste(samples["one-cell"]);
  await page.getByRole("alert").waitFor();
  await press("Control+z");
  assert.equal(await page.getByRole("alert").count(), 0);
  await nothingChanged();
});

// ---------------------------------------------------------------- a new table

const tableAt = async (index: number, at = 0): Promise<TableElement> => {
  const found = (await elements(at)).filter((el): el is TableElement => el.kind === "table")[index];
  assert.ok(found, "no table");
  return found;
};
const wordsOf = (table: TableElement) => table.rows.map((row) => row.map((c) => c.text));
const isInside = ({ x, y, w, h }: TableElement) => x >= 0 && y >= 0 && x + w <= 13.334 && y + h <= 7.501;
const statusText = async () => (await page.getByRole("status").locator("span", { hasText: "pasted" }).textContent({ timeout: 2000 })) ?? "";
/** How many lines the text of each cell has on the screen. */
const linesOf = (id: string) =>
  page.locator(`[data-testid=pptx-slide-canvas] [data-id="${id}"] td`).evaluateAll((cells) =>
    cells.map((td) => {
      const range = document.createRange();
      range.selectNodeContents(td);
      return { text: td.textContent ?? "", lines: new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 4))).size };
    })
  );

test("cells from Excel become a table in the look of the deck, in one Undo step", async () => {
  await paste(samples.look, true);
  assert.equal(await statusText(), "21 cells pasted as Excel shows them.");
  const pasted = await tableAt(1);
  assert.deepEqual(wordsOf(pasted), [
    ["US$ in millions"], ["", "2023A", "2024A", "2025E"], ["Revenue", "42.1", "57.9", "61.1"], ["Product", "30.1", "42.1", "44.0"],
    ["Growth", "", "37.3%", "5.5%"], ["Total", "42.1", "57.9", "61.1"], ["A long label that runs over the empty cell next to it", "", "7", ""],
  ]);
  assert.ok(isInside(pasted), JSON.stringify([pasted.x, pasted.y, pasted.w, pasted.h]));
  assert.equal(pasted.rows[0][0].fill?.hex, "1E3A5F");
  assert.equal(pasted.rows[2][1].fontFace, "Georgia");
  assert.equal(await page.locator(`[data-testid=pptx-slide-canvas] [data-id="${pasted.id}"]`).getAttribute("aria-pressed"), "true");
  assert.deepEqual((await linesOf(pasted.id)).filter(({ lines }) => lines > 1), [], "each cell is on one line");
  await press("Control+z");
  await nothingChanged();
});

test("the sizes in the table are the ones on the screen", async () => {
  await paste(samples.look);
  const { id, w, h, rowHeightsIn } = await tableAt(1);
  const drawn = await page.locator(`[data-testid=pptx-slide-canvas] [data-id="${id}"] table`).evaluate((el) => {
    const slide = el.closest("[data-slide-surface]")!.getBoundingClientRect().width / 13.333;
    const rows = [...(el as HTMLTableElement).rows].map((row) => row.getBoundingClientRect().height / slide);
    return { w: el.getBoundingClientRect().width / slide, rows };
  });
  assert.ok(Math.abs(drawn.w - w) < 0.03, `${drawn.w} ${w}`);
  assert.ok(drawn.rows.every((height, i) => Math.abs(height - rowHeightsIn[i]) < 0.03), JSON.stringify([drawn.rows, rowHeightsIn]));
  assert.ok(Math.abs(h - rowHeightsIn.reduce((a, b) => a + b, 0)) < 0.001);
});

test("risky numbers are named in red, with the other notes", async () => {
  await paste(samples.formats);
  const note = (await alertText()).split("\n");
  assert.match(note[0], /^41 cells pasted as Excel shows them\.( The text is \d+ pt, so that the table fits\.)? Check 4 of them:$/);
  assert.deepEqual(note.slice(1, 5), [
    "Shortened, 1.23457E+11: Excel shortened this number.",
    "Red without minus, 12.5 is negative in Excel, but has no minus sign.",
    "Minus dropped, 7.5: Excel hides minus signs here. Check if it is negative.",
    "and 1 more.",
  ]);
});

test("pasted twice there are two tables, not exactly on top of each other, and two steps to undo", async () => {
  await paste(samples.grid);
  await paste(samples.grid);
  const [first, second] = [await tableAt(1), await tableAt(2)];
  assert.notDeepEqual([first.x, first.y], [second.x, second.y]);
  await press("Control+z");
  assert.equal((await elements()).length, 3);
  await press("Control+z");
  await nothingChanged();
});

test("a wide block gets smaller text and the note says so", async () => {
  const months = Array.from({ length: 24 }, (_, i) => `1,2${10 + i}.5`);
  await paste(excel([["Month", ...months.map((_, i) => `M${i + 1}`)], ["Revenue", ...months], ["EBITDA", ...months]]));
  const [, size] = /The text is (\d+) pt, so that the table fits/.exec(await statusText()) ?? [];
  const pasted = await tableAt(1);
  assert.equal(pasted.rows[1][1].fontSizePt, Number(size));
  assert.ok(Number(size) < 12 && isInside(pasted));
  assert.deepEqual((await linesOf(pasted.id)).filter(({ lines }) => lines > 1), []);
});

test("a block that is too large for a slide runs over the edge, whole, and the note says so", async () => {
  await paste(excel(Array.from({ length: 70 }, (_, i) => [`Item ${i + 1}`, `${i}.5`])));
  assert.match(await statusText(), /The text is 8 pt\. The table runs past the slide\./);
  const pasted = await tableAt(1);
  assert.equal(pasted.rows.length, 70);
  assert.equal(pasted.y, 0);
});

test("on a dark slide in a deck without a table, the text can be read", async () => {
  await open([slide("Dark", [], "0F172A")]);
  await paste(samples.grid);
  const pasted = await tableAt(0);
  assert.ok(parseInt(pasted.rows[1][1].color.slice(0, 2), 16) > 200);
});

test("while the original HTML is shown, no cells are pasted behind it", async () => {
  await page.getByText("Original", { exact: true }).click();
  await paste(samples.grid);
  await page.getByText("PPTX Preview", { exact: true }).click();
  await nothingChanged();
});
