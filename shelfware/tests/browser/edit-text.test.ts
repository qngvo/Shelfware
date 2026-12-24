import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import type { SlideData, SlideElement, TableCellData, TableElement, TextElement, TextRun } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Editing text on the slide with a real mouse and keyboard, as a user does. */

const text = (id: string, y: number, change: Partial<TextElement>): TextElement => ({
  id, kind: "text", x: 1, y, w: 6, h: 0.5, zIndex: 1, runs: [],
  align: "left", valign: "top", fontFace: "Arial", fontSizePt: 18, color: "111111", ...change,
});
const cell = (value: string, runs: TextRun[] = value ? [{ text: value }] : []): TableCellData => ({
  text: value, runs, color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left", valign: "middle", isHeader: false,
  borders: { bottom: { color: "CCCCCC", alpha: 1, widthPt: 1, dash: "solid" } }, paddingPt: { top: 4, right: 4, bottom: 4, left: 4 },
});
/** What the reader adds where the HTML has no cell: its color is the color of the slide. */
const filler: TableCellData = { ...cell(""), color: "FFFFFF", isHeader: undefined };
const net = cell("Net debt¹\n(audited)", [{ text: "Net " , bold: true }, { text: "debt" }, { text: "1", script: "super", breakLine: true }, { text: "(audited)", color: "64748B" }]);
const table: TableElement = {
  id: "table", kind: "table", x: 1, y: 4.5, w: 6, h: 1.3, zIndex: 1, colWidthsIn: [4.5, 1.5], rowHeightsIn: [0.4, 0.4, 0.5],
  rows: [[cell("Metric"), cell("FY25")], [cell("Revenue"), cell("$18.4M")], [net, filler]],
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
async function exportedSlide(): Promise<string> {
  const base64 = await page.evaluate(
    (s) => window.shelfware.exportDeck([{ ...s, elements: window.openedSlide.elements() }], "16:9"),
    slide,
  );
  return (await (await JSZip.loadAsync(base64, { base64: true })).file("ppt/slides/slide1.xml")?.async("string")) ?? "";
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
  assert.equal(await page.getByRole("textbox", { name: "Slide text" }).count(), 0, "Escape ends the editing");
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

  const xml = await exportedSlide();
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
  assert.deepEqual(rows.map((row) => row.map((c) => c.text)), [["Metric", "FY25"], ["Revenue", "$19.1M"], ["Net debt¹\n(audited)", ""]]);
  assert.deepEqual(rows[1][1].runs, [{ text: "$19.1M" }], "the styled text, which is what gets exported");
});

test("typing in a table cell keeps bold words, the footnote mark, lines and colors", async () => {
  await page.getByText("(audited)").dblclick();
  await page.keyboard.type("unaudited");
  const { rows } = await find("table", "table");
  assert.equal(rows[2][0].text, "Net debt¹\nunaudited");
  assert.deepEqual(rows[2][0].runs, [
    { text: "Net ", bold: true }, { text: "debt" }, { text: "1", script: "super" }, { text: "", breakLine: true }, { text: "unaudited", color: "64748B" },
  ]);
});

test("a table resized on the slide has that size in PowerPoint, with its columns and rows in proportion", async () => {
  const inches = (xml: string, tag: RegExp) => [...xml.matchAll(tag)].map((m) => Math.round((Number(m[1]) / 914400) * 100) / 100);
  await page.getByText("Metric").click();
  const corner = await page.locator("[data-handle=se]").boundingBox();
  assert.ok(corner);
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x - 192 + corner.width / 2, corner.y + 96 + corner.height / 2, { steps: 6 }); // 2 inches narrower, 1 inch taller
  await page.mouse.up();

  const { w, h } = await find("table", "table");
  assert.ok(Math.abs(w - 4) < 0.05 && Math.abs(h - 2.3) < 0.05, `resized to ${w} x ${h}`);
  const xml = await exportedSlide();
  const [cols, rows] = [inches(xml, /<a:gridCol w="(\d+)"/g), inches(xml, /<a:tr h="(\d+)"/g)];
  const near = (sizes: number[], expected: number[]) => sizes.length === expected.length && sizes.every((v, i) => Math.abs(v - expected[i]) < 0.03);
  assert.ok(near(cols, [w * 0.75, w * 0.25]), `columns ${cols}`);
  assert.ok(near(rows, [(h * 4) / 13, (h * 4) / 13, (h * 5) / 13]), `rows ${rows}`);

  const onScreen = await page.locator("table").boundingBox();
  assert.ok(onScreen && Math.abs(onScreen.width / 96 - w) < 0.03 && Math.abs(onScreen.height / 96 - h) < 0.05, "the same on the slide");
});

test("text typed where the HTML had no cell can be seen", async () => {
  await page.locator("td").last().dblclick();
  await page.keyboard.type("4.0");
  const { rows } = await find("table", "table");
  const [run] = rows[2][1].runs;
  assert.deepEqual([rows[2][1].text, run.text, run.color ?? "111111"], ["4.0", "4.0", "111111"]);
});

test("the keyboard alone can edit: Enter selects, Enter again edits", async () => {
  await page.getByRole("button", { name: /mixed/ }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  assert.deepEqual(await runsOf("mixed"), ["Revenue grew ", "*24%*", " in 2026!"]);
});
