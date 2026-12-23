import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { SlideData, TableCellData, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Edges of a table click into line with what the user sees around it. 96 pixels are one inch on this page. */

const text = (id: string, value: string, change: Partial<TextElement>): TextElement => ({
  id, kind: "text", x: 1, y: 1, w: 11.9, h: 0.5, zIndex: 1, runs: [{ text: value }], label: value,
  align: "left", valign: "top", fontFace: "Arial", fontSizePt: 18, color: "111111", ...change,
});
const cell = (value: string): TableCellData => ({
  text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left", valign: "middle", isHeader: false,
  borders: { bottom: { color: "CCCCCC", alpha: 1, widthPt: 1, dash: "solid" } }, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 },
});
const table: TableElement = {
  id: "table", kind: "table", x: 1, y: 2.5, w: 5, h: 1.5, zIndex: 2, colWidthsIn: [2, 1.5, 1.5], rowHeightsIn: [0.5, 0.5, 0.5],
  rows: [["Metric", "FY24", "FY25"], ["Revenue", "48.6", "57.9"], ["EBITDA", "10.7", "13.9"]].map((row) => row.map(cell)),
};
/** The box of the title runs almost to the edge of the slide. Its text ends much earlier. */
const slide: SlideData = {
  id: "s1", index: 0, title: "Test", background: { color: "FFFFFF" },
  elements: [
    text("title", "Revenue and margin by year, in millions of US dollars", {}),
    text("page", "Slide 03", { x: 9, y: 6.8, w: 2, align: "right", fontSizePt: 10 }),
    { id: "box", kind: "shape", shapeType: "rect", x: 3.4, y: 5, w: 2, h: 0.8, zIndex: 1, fill: { hex: "DBEAFE", alpha: 1 } },
    table,
  ],
};

let page: Page;
let close: () => Promise<void>;
before(async () => {
  ({ page, close } = await openLab());
  page.setDefaultTimeout(5000);
});
after(() => close());
beforeEach(async () => {
  await page.evaluate((s) => void (window.openedSlide = window.shelfware.openSlide(s)), slide);
  await page.getByText("Revenue", { exact: true }).click();
});

const now = async (): Promise<TableElement> => {
  const found = (await page.evaluate(() => window.openedSlide.elements())).find((el) => el.id === "table");
  assert.ok(found?.kind === "table");
  return found;
};
/** Where the letters end, in inches on the slide. */
const endOfText = (value: string) =>
  page.getByText(value).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return (range.getBoundingClientRect().right - document.body.firstElementChild!.getBoundingClientRect().left) / 96;
  });
const guides = () => page.locator("[data-snap-axis] line:first-child").evaluateAll((lines) => lines.map((l) => Number(l.getAttribute("x1")) / 96));

/** Drags something until its middle would be `byIn` further, looks at the guides, and lets go. */
async function dragBy(selector: string, x: number, y: number, key?: string) {
  const from = await page.locator(selector).first().boundingBox();
  assert.ok(from, selector);
  const [startX, startY] = [from.x + from.width / 2, from.y + from.height / 2];
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  if (key) await page.keyboard.down(key);
  await page.mouse.move(startX + x * 48, startY + y * 48, { steps: 3 });
  await page.mouse.move(startX + x * 96, startY + y * 96, { steps: 3 });
  const seen = await guides();
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
  return seen;
}
const near = (value: number, expected: number, by = 0.012) => assert.ok(Math.abs(value - expected) <= by, `${value} is not ${expected}`);

test("the right edge snaps to where the text of a title ends, not to its invisible box", async () => {
  const end = await endOfText("Revenue and margin by year");
  assert.ok(end < 9, "the text ends long before its box");
  const seen = await dragBy("[data-handle=e]", end + 0.07 - 6, 0);
  const { x, w } = await now();
  near(x + w, end);
  assert.ok(seen.some((at) => Math.abs(at - end) < 0.012), `a guide at ${end}: ${seen}`);
  assert.deepEqual(await guides(), [], "the guide goes away");
});

test("the right edge snaps to right-aligned text", async () => {
  await dragBy("[data-handle=se]", 4.93, 0.3);
  const { x, w } = await now();
  near(x + w, 11);
});

test("nothing snaps where the user sees nothing: the end of the invisible title box", async () => {
  const seen = await dragBy("[data-handle=e]", 6.82, 0);
  const { x, w } = await now();
  near(x + w, 12.82, 0.03);
  assert.deepEqual(seen, []);
});

test("Alt switches snapping off", async () => {
  await dragBy("[data-handle=e]", 4.93, 0, "Alt");
  const { x, w } = await now();
  near(x + w, 10.93, 0.03);
});

test("a column line snaps to the edge of an object below, and the table keeps its size", async () => {
  const seen = await dragBy('[data-line="col-1"]', 0.33, 0);
  const { colWidthsIn, w, x } = await now();
  near(x + colWidthsIn[0], 3.4);
  assert.equal(w, 5);
  assert.ok(seen.some((at) => Math.abs(at - 3.4) < 0.012), `${seen}`);
});

test("a row line snaps to the top of an object, and the drawn table ends there", async () => {
  await dragBy('[data-line="row-2"]', 0, 0.93);
  const { y, h } = await now();
  near(y + h, 5);
  const drawn = await page.locator("table").boundingBox();
  const top = await page.evaluate(() => document.body.firstElementChild!.getBoundingClientRect().top);
  near(((drawn?.y ?? 0) + (drawn?.height ?? 0) - top) / 96, 5, 0.03);
});

test("moving the table also lines up with text that can be seen", async () => {
  const end = await endOfText("Revenue and margin by year");
  await dragBy('[aria-label="Select or move the table"]', end + 0.06 - 6, 0);
  const { x, w } = await now();
  near(x + w, end);
  assert.equal(w, 5);
});

test("the table stays selected when the mouse button is released next to it", async () => {
  const isSelected = async () => (await page.getByRole("toolbar", { name: "Table tools" }).count()) === 1;
  await dragBy("[data-handle=e]", (await endOfText("Revenue and margin by year")) + 0.09 - 6, 0);
  assert.ok(await isSelected(), "after a snap of the right edge");
  await dragBy('[data-line="row-2"]', 0, 0.91);
  assert.ok(await isSelected(), "after a snap of the last row");

  await page.getByText("48.6").hover();
  await page.mouse.down();
  await page.mouse.move(700, 250, { steps: 4 });
  await page.mouse.move(700, 160, { steps: 4 });
  await page.mouse.up();
  assert.ok(await isSelected(), "after dragging over cells and out of the table");
});

test("a table made lower than its text ends where the text ends, and one Undo takes it back", async () => {
  await dragBy("[data-handle=s]", 0, -1.2);
  const { h } = await now();
  const drawn = await page.locator("table").boundingBox();
  near(h, (drawn?.height ?? 0) / 96, 0.02);
  assert.ok(h < 1.4, `${h}`);
  await page.evaluate(() => window.openedSlide.undo());
  assert.deepEqual(await now(), table);
});

test("a table made narrower gets the height its wrapped text needs", async () => {
  await dragBy("[data-handle=e]", -4.3, 0);
  const { h } = await now();
  const drawn = await page.locator("table").boundingBox();
  near(h, (drawn?.height ?? 0) / 96, 0.02);
});

test("the toolbar steps aside while the table is resized or moved, so the text above it can be seen", async () => {
  const toolbar = page.getByRole("toolbar", { name: "Table tools" });
  for (const part of ["[data-handle=e]", '[aria-label="Select or move the table"]']) {
    const box = await page.locator(part).boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 5, { steps: 4 });
    assert.equal(await toolbar.count(), 0, part);
    await page.mouse.up();
    await toolbar.waitFor();
  }
});
