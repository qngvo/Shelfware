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
const alertText = () => page.getByRole("alert").innerText({ timeout: 2000 });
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
