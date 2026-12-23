import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import type { SlideData, SlideElement, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Editing text on the slide with a real mouse and keyboard, as a user does. */

const text = (id: string, y: number, change: Partial<TextElement>): TextElement => ({
  id, kind: "text", x: 1, y, w: 6, h: 0.5, zIndex: 1, runs: [],
  align: "left", valign: "top", fontFace: "Arial", fontSizePt: 18, color: "111111", ...change,
});
const cell = (value: string) => ({
  text: value, color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left" as const, valign: "middle" as const,
});
const table: TableElement = {
  id: "table", kind: "table", x: 1, y: 5, w: 6, h: 1, zIndex: 1, colWidthsIn: [3, 3], rowHeightsIn: [0.5, 0.5],
  borderColor: "CCCCCC", borderWidthPt: 1, rows: [[cell("Metric"), cell("FY25")], [cell("Revenue"), cell("$18.4M")]],
};
const slide: SlideData = {
  id: "s1", index: 0, title: "Test", background: { color: "FFFFFF" },
  elements: [
    text("mixed", 1, {
      runs: [{ text: "Revenue grew " }, { text: "24%", bold: true, color: "FF0000" }, { text: " in 2026" }],
    }),
    text("label", 3, { runs: [{ text: "Confidential" }], noWrap: true, w: 1.5 }),
    table,
  ],
};

let page: Page;
let close: () => Promise<void>;
before(async () => {
  ({ page, close } = await openLab());
});
after(() => close());
beforeEach(() => page.evaluate((s) => void (window.openedSlide = window.shelfware.openSlide(s)), slide));

const elements = () => page.evaluate(() => window.openedSlide.elements());
async function find<K extends SlideElement["kind"]>(id: string, kind: K) {
  const found = (await elements()).find((el) => el.id === id);
  assert.ok(found?.kind === kind);
  return found as Extract<SlideElement, { kind: K }>;
}
const runsOf = async (id: string) =>
  (await find(id, "text")).runs.map((r) => (r.breakLine ? "⏎" : r.bold ? `*${r.text}*` : r.text));

test("a double-click selects the word, and typing replaces it without touching the bold figure", async () => {
  await page.getByText("Revenue grew").dblclick({ position: { x: 20, y: 10 } });
  await page.keyboard.type("EBITDA");
  assert.deepEqual(await runsOf("mixed"), ["EBITDA grew ", "*24%*", " in 2026"]);
});

test("text typed inside a bold red figure is bold and red", async () => {
  await page.getByText("24%").dblclick();
  await page.keyboard.type("31%");
  const [, figure] = (await find("mixed", "text")).runs;
  assert.deepEqual([figure.text, figure.bold, figure.color], ["31%", true, "FF0000"]);
});

test("one Undo takes back everything typed in one go", async () => {
  await page.getByText("24%").dblclick();
  await page.keyboard.type("a long new text");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("textbox").count(), 0, "Escape ends the editing");
  await page.evaluate(() => window.openedSlide.undo());
  assert.deepEqual(await elements(), slide.elements);
});

test("opening and closing the text without typing changes nothing", async () => {
  await page.getByText("24%").dblclick();
  await page.mouse.click(1200, 700);
  assert.equal(await page.getByRole("textbox").count(), 0, "a click elsewhere ends the editing");
  assert.deepEqual(await elements(), slide.elements);
});

test("Enter starts a new line, empty lines too, and PowerPoint gets the same lines", async () => {
  await page.getByText("in 2026").dblclick();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  assert.deepEqual((await runsOf("mixed")).slice(2), [" in 2026", "⏎"], "the new line is there before typing");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second");
  assert.deepEqual((await runsOf("mixed")).slice(2), [" in 2026", "⏎", "⏎", "Second"]);

  const base64 = await page.evaluate(
    (s) => window.shelfware.exportDeck([{ ...s, elements: window.openedSlide.elements() }], "16:9"),
    slide,
  );
  const xml = (await (await JSZip.loadAsync(base64, { base64: true })).file("ppt/slides/slide1.xml")?.async("string")) ?? "";
  const box = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)?.find((sp) => sp.includes("Revenue grew")) ?? "";
  const lines = (box.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []).map((p) => [...p.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join(""));
  assert.deepEqual(lines, ["Revenue grew 24% in 2026", "", "Second"]);
});

test("text typed after deleting everything keeps the look of the box", async () => {
  await page.getByText("Confidential").dblclick();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Delete");
  assert.deepEqual(await runsOf("label"), [""]);
  await page.keyboard.type("Draft");
  assert.deepEqual((await find("label", "text")).runs, [{ text: "Draft" }]);
});

test("the box grows with its text and goes back when the text is deleted", async () => {
  await page.getByText("Confidential").dblclick();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" and much longer than it was before");
  const grown = await find("label", "text");
  assert.ok(grown.w > 3 && grown.noWrap, "one line, wider box");
  await page.keyboard.insertText(" text".repeat(60));
  const wrapped = await find("label", "text");
  assert.ok(wrapped.x + wrapped.w <= 13.34 && !wrapped.noWrap && wrapped.h > 0.6, "wraps at the edge of the slide");
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText("Short");
  const { w, h, noWrap } = await find("label", "text");
  assert.deepEqual([w, h, noWrap], [1.5, 0.5, true]);
});

test("a table cell is edited on its own", async () => {
  await page.getByText("$18.4M").dblclick();
  await page.keyboard.type("$19.1M");
  await page.keyboard.press("Escape");
  const { rows } = await find("table", "table");
  assert.deepEqual(rows.map((row) => row.map((c) => c.text)), [["Metric", "FY25"], ["Revenue", "$19.1M"]]);
});

test("the keyboard alone can edit: Enter selects, Enter again edits", async () => {
  await page.getByRole("button", { name: /mixed/ }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  assert.deepEqual(await runsOf("mixed"), ["Revenue grew ", "*24%*", " in 2026!"]);
});
