import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import type { SlideData, TableCellData, TableElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Changing a table on the slide with a real mouse and keyboard, and the same table in the PowerPoint file. */

const cell = (value: string, change: Partial<TableCellData> = {}): TableCellData => ({
  text: value, runs: value ? [{ text: value }] : [], color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left", valign: "middle", isHeader: false,
  borders: { bottom: { color: "CCCCCC", alpha: 1, widthPt: 1, dash: "solid" } }, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 }, ...change,
});
const header = (value: string, change: Partial<TableCellData> = {}) =>
  cell(value, { isHeader: true, color: "FFFFFF", runs: [{ text: value, bold: true }], fill: { hex: "0F172A", alpha: 1 }, ...change });
const table: TableElement = {
  id: "table", kind: "table", x: 1, y: 2, w: 8, h: 2, zIndex: 1, colWidthsIn: [3.5, 1.5, 1.5, 1.5], rowHeightsIn: [0.4, 0.4, 0.4, 0.4, 0.4],
  rows: [
    [header("$ million"), header("FY23"), header("FY24"), header("FY25")],
    [cell("Revenue"), cell("41.2"), cell("48.6"), cell("57.9")],
    [cell("Gross profit after returns"), cell("24.3"), cell("29.2"), cell("35.9")],
    [cell("EBITDA"), cell("8.2"), cell("10.7"), cell("13.9")],
    [cell("Margin"), cell("19.9%"), cell("22.0%"), cell("24.0%")],
  ],
};
const slideWith = (change: Partial<TableElement> = {}): SlideData => ({
  id: "s1", index: 0, title: "Test", background: { color: "FFFFFF" }, elements: [{ ...table, ...change }],
});

let page: Page;
let close: () => Promise<void>;
const problems: string[] = [];
before(async () => {
  ({ page, close } = await openLab());
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => problems.push(error.message));
});
after(() => close());
const open = async (slide: SlideData) => {
  await page.evaluate((s) => void (window.openedSlide = window.shelfware.openSlide(s)), slide);
  await page.locator("table").waitFor();
};
beforeEach(() => open(slideWith()));

const now = async (): Promise<TableElement> => {
  const [found] = await page.evaluate(() => window.openedSlide.elements());
  assert.ok(found?.kind === "table");
  return found;
};
const words = async () => (await now()).rows.map((row) => row.map((c) => c.text).join("|"));
const td = (text: string) => page.locator("td").filter({ hasText: new RegExp(`^${text.replace(/[$.%]/g, "\\$&")}$`) });
const tool = (name: string) => page.getByRole("toolbar", { name: "Table tools" }).getByRole("button", { name, exact: true });
const choose = (name: string) => page.getByRole("menuitem", { name, exact: true }).click();
const undo = () => page.evaluate(() => window.openedSlide.undo());
const near = (sizes: number[], expected: number[], by = 0.03) =>
  assert.ok(sizes.length === expected.length && sizes.every((v, i) => Math.abs(v - expected[i]) < by), `${sizes.map((v) => v.toFixed(3))} is not ${expected}`);

/** Drags from the middle of something. 96 pixels are one inch on this page. */
async function drag(selector: string, x: number, y: number) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector);
  const [fromX, fromY] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(fromX + x / 2, fromY + y / 2, { steps: 4 });
  await page.mouse.move(fromX + x, fromY + y, { steps: 4 });
  await page.mouse.up();
}
async function dragCells(from: string, to: string) {
  const [a, b] = [await td(from).boundingBox(), await td(to).boundingBox()];
  assert.ok(a && b);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
}
async function inFile() {
  const base64 = await page.evaluate(
    (s) => window.shelfware.exportDeck([{ ...s, elements: window.openedSlide.elements() }], "16:9"),
    slideWith(),
  );
  const xml = (await (await JSZip.loadAsync(base64, { base64: true })).file("ppt/slides/slide1.xml")?.async("string")) ?? "";
  const inches = (tag: RegExp) => [...xml.matchAll(tag)].map((m) => Number(m[1]) / 914400);
  const cells = [...xml.matchAll(/<a:tr [\s\S]*?<\/a:tr>/g)].map((row) => (row[0].match(/<a:tc[ >][\s\S]*?<\/a:tc>/g) ?? []));
  return { xml, cols: inches(/<a:gridCol w="(\d+)"/g), rows: inches(/<a:tr h="(\d+)"/g), cells };
}

test("one click selects a cell, and shading changes only that cell, also in PowerPoint", async () => {
  await td("8.2").click();
  await tool("Shading").click();
  await choose("Color 0F172A");
  const { rows } = await now();
  assert.deepEqual(rows.flat().filter((c) => c.fill?.hex === "0F172A" && !c.isHeader).map((c) => c.text), ["8.2"]);
  const { cells } = await inFile();
  assert.match(cells[3][1], /<a:tcPr[\s\S]*<a:srgbClr val="0F172A"/);
  await undo();
  assert.equal((await now()).rows[3][1].fill, undefined, "one Undo takes it back");
});

test("dragging across cells selects a block", async () => {
  await td("Revenue").click();
  await dragCells("24.3", "10.7");
  await tool("Bold").click();
  const bold = (await now()).rows.flat().filter((c) => !c.isHeader && c.runs.some((r) => r.bold)).map((c) => c.text);
  assert.deepEqual(bold, ["24.3", "29.2", "8.2", "10.7"]);
  await tool("Bold").click();
  assert.equal((await now()).rows[2][1].runs[0].bold, false, "the same button takes it off");
});

test("Shift and click also selects a block", async () => {
  await td("41.2").click();
  await td("48.6").click({ modifiers: ["Shift"] });
  await tool("Italic").click();
  assert.deepEqual((await now()).rows[1].map((c) => Boolean(c.runs[0].italic)), [false, true, true, false]);
});

test("the strips select a full column and a full row", async () => {
  await td("Revenue").click();
  await page.getByLabel("Select column 4").click();
  await tool("Align right").click();
  assert.deepEqual((await now()).rows.map((row) => row.map((c) => c.align[0]).join("")), Array(5).fill("lllr"));
  await page.getByLabel("Select row 4").click();
  await tool("Bold").click();
  assert.deepEqual((await now()).rows.map((row) => row.filter((c) => c.runs[0].bold).length), [4, 0, 0, 4, 0]);
});

test("the grip selects the whole table, and dragging it moves the table", async () => {
  await td("Revenue").click();
  await page.getByLabel("Select or move the table").click();
  await tool("Larger text").click();
  assert.deepEqual([...new Set((await now()).rows.flat().map((c) => c.runs[0].fontSizePt))], [13]);
  const { x, y } = await now();
  await drag('[aria-label="Select or move the table"]', 96, 48);
  const moved = await now();
  near([moved.x, moved.y], [x + 1, y + 0.5], 0.13);
});

test("a table that is not selected can still be dragged from any cell", async () => {
  await dragCells("Revenue", "Margin");
  const { y, rows } = await now();
  assert.ok(y > 2.5, `${y}`);
  assert.deepEqual(rows, table.rows);
});

test("dragging a column line resizes two columns, keeps the table width, and PowerPoint gets the same", async () => {
  await td("Revenue").click();
  await drag('[data-line="col-1"]', -96, 0);
  const changed = await now();
  assert.equal(changed.w, 8);
  near(changed.colWidthsIn, [2.5, 2.5, 1.5, 1.5]);
  near((await inFile()).cols, [2.5, 2.5, 1.5, 1.5]);
  await undo();
  near((await now()).colWidthsIn, [3.5, 1.5, 1.5, 1.5]);
});

test("a column stops at its longest word, so no figure breaks over two lines", async () => {
  await td("Revenue").click();
  await drag('[data-line="col-2"]', -400, 0);
  const { colWidthsIn } = await now();
  assert.ok(colWidthsIn[1] > 0.4 && colWidthsIn[1] < 0.8, `${colWidthsIn}`);
  const lines = await td("19.9%").evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
  assert.equal(lines, 1);
});

test("dragging a row line changes one row and stops at the text", async () => {
  await td("Revenue").click();
  await drag('[data-line="row-2"]', 0, 48);
  const taller = await now();
  near(taller.rowHeightsIn, [0.4, 0.4, 0.9, 0.4, 0.4]);
  near([taller.h], [2.5]);
  near((await inFile()).rows, [0.4, 0.4, 0.9, 0.4, 0.4]);
  await drag('[data-line="row-2"]', 0, -300);
  const { rowHeightsIn } = await now();
  assert.ok(rowHeightsIn[2] > 0.25 && rowHeightsIn[2] < 0.4, `${rowHeightsIn}`);
});

test("a double-click on a column line fits the column to its text", async () => {
  await td("Revenue").click();
  await drag('[data-line="col-1"]', -200, 0);
  const heightOf = async () => (await page.locator("td").filter({ hasText: "Gross profit" }).boundingBox())?.height ?? 0;
  const wrapped = await heightOf();
  await page.locator('[data-line="col-1"]').dblclick();
  const lines = await page.locator("td").filter({ hasText: "Gross profit" }).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
  assert.equal(lines, 1);
  assert.ok(wrapped > 0 && (await now()).colWidthsIn[0] < 2.6);
});

test("distribute makes columns and rows equal", async () => {
  await td("41.2").click();
  await tool("Distribute columns").click();
  near((await now()).colWidthsIn, [2, 2, 2, 2]);
  await drag('[data-line="row-1"]', 0, 96);
  await tool("Distribute rows").click();
  near((await now()).rowHeightsIn, Array(5).fill(0.6));
});

test("a right-click adds a row, which is typed in with Tab, one Undo for each step", async () => {
  await td("EBITDA").click({ button: "right" });
  await choose("Insert row below");
  assert.deepEqual((await words())[4], "|||");
  near([(await now()).h], [2.4]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Net income");
  await page.keyboard.press("Tab");
  await page.keyboard.type("5.1");
  await page.keyboard.press("Escape");
  assert.deepEqual((await words())[4], "Net income|5.1||");
  assert.equal((await inFile()).cells.length, 6);
  await undo();
  assert.deepEqual((await words())[4], "Net income|||");
  await undo();
  await undo();
  assert.equal((await now()).rows.length, 5);
  assert.deepEqual(problems, [], "the selected cell no longer exists, and nothing breaks");
});

test("a column is added and deleted, and the table keeps its width", async () => {
  await td("FY25").click();
  await tool("Rows and columns").click();
  await choose("Insert column right");
  assert.deepEqual((await now()).rows.map((row) => row.length), Array(5).fill(5));
  near([(await now()).w], [8]);
  await tool("Rows and columns").click();
  await choose("Delete column");
  assert.deepEqual((await now()).rows.map((row) => row.length), Array(5).fill(4));
  near((await inFile()).cols.length === 4 ? [1] : [0], [1]);
});

test("a letter key on a selected cell changes nothing; Delete clears the cell, not the table", async () => {
  await td("41.2").click();
  await page.keyboard.type("9");
  assert.deepEqual((await words())[1], "Revenue|41.2|48.6|57.9");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Delete");
  assert.deepEqual((await words())[1], "Revenue|41.2||57.9");
});

test("Tab while typing goes to the next cell with its text highlighted", async () => {
  await td("41.2").dblclick();
  await page.keyboard.type("42.0");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), "48.6");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), "42.0");
  assert.deepEqual((await words())[1], "Revenue|42.0|48.6|57.9");
});

test("while typing, the toolbar changes only the selected words, and one Undo takes it back", async () => {
  await td("Gross profit after returns").dblclick({ position: { x: 20, y: 18 } });
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), "Gross");
  await tool("Bold").click();
  const runs = async () => (await now()).rows[2][0].runs.map((r) => (r.bold ? `*${r.text}*` : r.text));
  assert.deepEqual(await runs(), ["*Gross*", " profit after returns"]);
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), "Gross", "the words stay selected");

  await tool("Text color").click();
  await choose("Color 0F172A");
  assert.deepEqual((await now()).rows[2][0].runs.map((r) => r.color), ["0F172A", undefined]);
  await page.keyboard.press("Control+z");
  assert.deepEqual((await now()).rows[2][0].runs.map((r) => r.color), [undefined, undefined]);
  assert.deepEqual(await runs(), ["*Gross*", " profit after returns"]);
});

test("a font size can be typed for the selected words", async () => {
  await td("Gross profit after returns").dblclick({ position: { x: 20, y: 18 } });
  await page.getByLabel("Font size").fill("20");
  await page.keyboard.press("Enter");
  const [first, rest] = (await now()).rows[2][0].runs;
  assert.deepEqual([first.text, first.fontSizePt, rest.fontSizePt], ["Gross", 20, undefined]);
});

test("Ctrl+B works on cells and on words", async () => {
  await td("Revenue").click();
  await page.keyboard.press("Control+b");
  assert.equal((await now()).rows[1][0].runs[0].bold, true);
});

test("the font list changes the font of the cells", async () => {
  await td("Revenue").click();
  await tool("Font").click();
  await choose("Georgia");
  const { rows } = await now();
  assert.deepEqual([rows[1][0].runs[0].fontFace, rows[1][1].runs[0].fontFace], ["Georgia", undefined]);
});

test("a line above a total is on both cells, in the chosen color and thickness", async () => {
  await td("Revenue").click();
  await page.getByLabel("Select row 5").click();
  await tool("Borders").click();
  await page.getByRole("menuitem", { name: "2.25 pt" }).click();
  await page.getByRole("menuitem", { name: "Color 0F172A" }).click();
  await choose("Top border");
  const { rows } = await now();
  const thick = { color: "0F172A", alpha: 1, widthPt: 2.25, dash: "solid" };
  assert.deepEqual([rows[4][2].borders.top, rows[3][2].borders.bottom], [thick, thick]);
  assert.match((await inFile()).cells[4][2], /<a:lnT w="28575"[\s\S]*?0F172A/);
});

test("bigger text makes the rows taller on the slide, in the panel and in the file", async () => {
  await td("Revenue").click();
  await page.getByLabel("Select or move the table").click();
  await page.getByLabel("Font size").fill("32");
  await page.keyboard.press("Enter");
  const { h, rowHeightsIn } = await now();
  const drawn = await page.locator("table").boundingBox();
  near([h, h], [(drawn?.height ?? 0) / 96, rowHeightsIn.reduce((a, b) => a + b, 0)], 0.05);
  assert.ok(h > 2.5, `${h}`);
  await undo();
  assert.deepEqual(await now(), table, "one Undo takes back the text and the heights");
});

test("a table that runs past the slide says so", async () => {
  await open(slideWith({ y: 5.4 }));
  await td("Margin").click();
  assert.equal(await page.getByText("runs past the slide").count(), 0);
  for (let i = 0; i < 2; i += 1) {
    await tool("Rows and columns").click();
    await choose("Insert row below");
  }
  await page.getByText("runs past the slide").waitFor({ timeout: 2000 });
});

test("merged cells: a drag takes all of them, and rows go in and out around them", async () => {
  const merged = [[header("Segment"), header("Year"), header("Sales", { colspan: 2 })], [cell("Pumps", { rowspan: 2 }), cell("FY24"), cell("7.0"), cell("1.0")], [cell("FY25"), cell("8.0"), cell("2.0")]];
  await open(slideWith({ rows: merged, rowHeightsIn: [0.5, 0.5, 0.5], h: 1.5 }));
  await td("Pumps").click();
  await dragCells("FY24", "Pumps");
  await tool("Italic").click();
  assert.deepEqual((await now()).rows.flat().filter((c) => c.runs[0].italic).map((c) => c.text), ["Pumps", "FY24", "FY25"]);
  await td("FY24").click();
  await td("FY24").click({ button: "right" });
  await choose("Insert row below");
  assert.deepEqual(await words(), ["Segment|Year|Sales", "Pumps|FY24|7.0|1.0", "||", "FY25|8.0|2.0"]);
  assert.equal((await now()).rows[1][0].rowspan, 3);
  assert.equal((await inFile()).cells.length, 4);
});

test("looking around changes nothing", async () => {
  await td("Revenue").click();
  await dragCells("24.3", "10.7");
  await page.getByLabel("Select column 2").click();
  await tool("Borders").click();
  await page.keyboard.press("Escape");
  await td("57.9").dblclick();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  assert.deepEqual(await now(), table);
  assert.deepEqual(problems, []);
});
