import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { ImageElement, LineElement, ShapeElement, SlideData, SlideElement, TableCellData, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Selecting, moving and resizing several objects as one, in the full app. 96 pixels are one inch on this page. */

const text = (id: string, x: number, y: number, w: number, h: number): TextElement => ({
  id, kind: "text", x, y, w, h, zIndex: 2, runs: [{ text: id }], label: id,
  align: "left", valign: "top", fontFace: "Arial", fontSizePt: 12, color: "111111",
});
const shape = (id: string, x: number, y: number, w: number, h: number, change: Partial<ShapeElement> = {}): ShapeElement => ({
  id, kind: "shape", shapeType: "rect", x, y, w, h, zIndex: 1, label: id, fill: { hex: "DBEAFE", alpha: 1 }, ...change,
});
const line = (id: string, x: number, y: number, w: number, h: number, orientation: LineElement["orientation"]): LineElement => ({
  id, kind: "line", x, y, w, h, zIndex: 1, label: id, color: "111111", alpha: 1, widthPt: 1, orientation, dash: "solid",
});
const picture: ImageElement = {
  id: "Logo", kind: "image", x: 8, y: 2, w: 2, h: 1, zIndex: 1, alt: "Logo", label: "Logo", objectFit: "fill",
  dataUrl: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='100'><rect width='200' height='100' fill='orange'/></svg>",
};
const cell = (value: string): TableCellData => ({
  text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left", valign: "middle", isHeader: false,
  borders: {}, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 },
});
const table: TableElement = {
  id: "Table", kind: "table", x: 1, y: 5, w: 4, h: 1.2, zIndex: 1, label: "Table", colWidthsIn: [2, 2], rowHeightsIn: [0.6, 0.6],
  rows: [["Metric", "FY25"], ["Revenue", "57.9"]].map((row) => row.map(cell)),
};
const CARD = ["Card", "ARR", "18.4M", "Growth"];
const slide = (id: string, elements: SlideElement[]): SlideData => ({ id, index: 0, title: id, background: { color: "FFFFFF" }, elements });
const deck = [
  slide("Results", [
    // The box of the title runs to the edge of the slide. Its letters end much earlier
    text("Title", 1, 0.6, 11.9, 0.3),
    shape("Card", 2, 2, 3, 1.5), text("ARR", 2.2, 2.2, 2.5, 0.25), text("18.4M", 2.2, 2.6, 2.5, 0.25), text("Growth", 2.2, 3, 2.5, 0.25),
    shape("Hidden", 2.5, 2.5, 0.5, 0.5, { hidden: true }),
    picture,
    shape("Edge", 11, 6, 2, 1),
    line("Divider", 6, 4.5, 5, 0, "horizontal"),
    line("Slope", 6, 5, 2, 1.5, "diagonal"),
    table,
  ]),
  slide("Team", [text("People", 1, 1, 3, 0.3)]),
];

let page: Page;
let close: () => Promise<void>;
before(async () => {
  ({ page, close } = await openLab());
  page.setDefaultTimeout(5000);
});
after(() => close());
beforeEach(async () => {
  await page.evaluate((slides) => window.shelfware.openApp(slides), deck);
  await onSlide("Card").waitFor();
  await showSlide();
});
/** The side panel is below the slide on this page. */
const showSlide = () => page.getByTestId("pptx-slide-canvas").evaluate((el) => el.scrollIntoView({ block: "center" }));

const onSlide = (label: string) => page.getByTestId("pptx-slide-canvas").locator(`[role=button][aria-label$=": ${label}"]`);
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
const elements = async () => (await page.evaluate(() => window.shelfware.slidesNow()))[0].elements;
async function box(id: string) {
  const found = (await elements()).find((el) => el.id === id);
  assert.ok(found, `${id} is gone`);
  return [found.x, found.y, found.w, found.h].map((n) => Math.round(n * 100) / 100);
}
const boxes = async (ids: string[]) => Promise.all(ids.map(box));
const selected = async () =>
  (await page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")!.split(": ")[1]))).sort();
/** A place on the screen, from inches on the slide. */
async function at(x: number, y: number): Promise<[number, number]> {
  const rect = await page.locator("[data-testid=pptx-slide-canvas] > div").boundingBox();
  assert.ok(rect);
  return [rect.x + x * 96, rect.y + y * 96];
}
async function drag(from: [number, number], to: [number, number], keys: string[] = [], beforeRelease?: () => Promise<void>) {
  const [start, end] = [await at(...from), await at(...to)];
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, { steps: 3 });
  await page.mouse.move(...end, { steps: 3 });
  await beforeRelease?.();
  await page.mouse.up();
  for (const key of keys) await page.keyboard.up(key);
}
async function dragSquare(handle: string, dx: number, dy: number, keys: string[] = ["Alt"]) {
  const rect = await page.locator(`[data-handle=${handle}]`).boundingBox();
  assert.ok(rect);
  const [x, y] = [rect.x + rect.width / 2, rect.y + rect.height / 2];
  const [left, top] = await at(0, 0);
  const from: [number, number] = [(x - left) / 96, (y - top) / 96];
  await drag(from, [from[0] + dx, from[1] + dy], keys);
}
const selectCard = () => drag([1.8, 1.8], [5.2, 3.7]);
/** The card is hit at its corner: its middle lies under a text. */
const click = (label: string, modifiers: "Shift"[] = []) =>
  onSlide(label).click({ modifiers, position: label === "Card" ? { x: 5, y: 5 } : undefined });
async function pick(...labels: string[]) {
  await click(labels[0]);
  for (const label of labels.slice(1)) await click(label, ["Shift"]);
}

// ---------------------------------------------------------------- selecting

test("a box around a card selects the card and all that is in it, but nothing hidden", async () => {
  await selectCard();
  assert.deepEqual(await selected(), [...CARD].sort());
});

test("a box takes every object it touches, also only in part", async () => {
  await drag([1.8, 1.8], [2.4, 2.4]);
  assert.deepEqual(await selected(), ["ARR", "Card"]);
  await drag([7.5, 2.5], [8.2, 3.4]);
  assert.deepEqual(await selected(), ["Logo"]);
});

test("a text counts by its letters, not by its invisible box", async () => {
  await drag([0.8, 0.4], [1.2, 1.2]);
  assert.deepEqual(await selected(), ["Title"]);
  await drag([7, 0.4], [9, 1.2]);
  assert.deepEqual(await selected(), []);
});

test("a diagonal line is taken only where it is drawn", async () => {
  await drag([5.8, 6.2], [6.3, 6.6]);
  assert.deepEqual(await selected(), []);
  await drag([6.6, 6.3], [7.2, 5.5]);
  assert.deepEqual(await selected(), ["Slope"]);
});

test("a box can start above the slide, and go to the left and up", async () => {
  await drag([5.2, 3.7], [1.8, 1.8]);
  assert.equal((await selected()).length, 4);
  await drag([0.5, -0.1], [5.2, 3.7]);
  assert.deepEqual(await selected(), [...CARD, "Title"].sort());
});

test("with Shift, a box adds to the selection", async () => {
  await onSlide("Logo").click();
  await drag([1.8, 1.8], [5.2, 3.7], ["Shift"]);
  assert.deepEqual(await selected(), [...CARD, "Logo"].sort());
});

test("a click on the empty slide or beside it clears the selection, also when a number is half typed", async () => {
  await click("Card");
  await page.mouse.click(...(await at(10, 0.2)));
  assert.deepEqual(await selected(), []);
  await onSlide("Logo").click();
  await page.locator("#inspector-w").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("3");
  await showSlide();
  await page.mouse.click(...(await at(8, -0.1)));
  assert.deepEqual(await selected(), []);
  assert.equal((await box("Logo"))[2], 3);
});

test("Ctrl+A selects all objects that can be seen", async () => {
  await page.keyboard.press("Control+a");
  assert.deepEqual(await selected(), ["Title", ...CARD, "Logo", "Edge", "Divider", "Slope", "Table"].sort());
  assert.equal(await page.evaluate(() => String(getSelection())), "");
});

test("Ctrl+A in a table takes all cells, and Delete then clears them but keeps the other objects", async () => {
  const first = page.getByTestId("pptx-slide-canvas").locator('td[data-cell="0,0"]');
  await first.click();
  await first.click();
  await page.keyboard.press("Control+a");
  assert.deepEqual(await selected(), ["Table"]);
  await page.keyboard.press("Delete");
  const all = await elements();
  assert.equal(all.length, deck[0].elements.length);
  const now = all.find((el) => el.id === "Table");
  assert.deepEqual(now?.kind === "table" && now.rows.flat().map((c) => c.text), ["", "", "", ""]);
});

test("while the original HTML is shown, no key changes the slide behind it", async () => {
  await click("Card");
  await page.getByText("Original", { exact: true }).click();
  for (const key of ["Control+a", "Delete", "ArrowDown"]) await page.keyboard.press(key);
  assert.equal((await elements()).length, deck[0].elements.length);
  assert.deepEqual(await box("Card"), [2, 2, 3, 1.5]);
});

// ---------------------------------------------------------------- moving

test("dragging one of several moves all of them, and one Undo brings all back", async () => {
  const before = await boxes(CARD);
  await selectCard();
  await drag([4.8, 3.4], [6.8, 4.4], ["Alt"]);
  assert.deepEqual(await boxes(CARD), before.map(([x, y, w, h]) => [x + 2, y + 1, w, h].map((n) => Math.round(n * 100) / 100)));
  assert.deepEqual(await selected(), [...CARD].sort());
  await page.keyboard.press("Control+z");
  assert.deepEqual(await boxes(CARD), before);
  assert.equal(await undoButton().isDisabled(), true);
});

test("several objects snap by what the user sees", async () => {
  await selectCard();
  // The left edge of the card comes near the left edge of the title at 1
  await drag([4.8, 3.4], [3.85, 3.4]);
  assert.deepEqual([(await box("Card"))[0], (await box("ARR"))[0]], [1, 1.2]);
});

test("arrow keys keep the space between objects, also at the edge of the slide", async () => {
  await pick("Card", "Edge");
  for (let i = 0; i < 60; i++) await page.keyboard.press("ArrowRight");
  const [card, edge] = await boxes(["Card", "Edge"]);
  assert.equal(Math.round((edge[0] - card[0]) * 100) / 100, 9);
  assert.ok(edge[0] > 12 && edge[0] < 13.1);
});

test("Shift moves in a straight line, also when it is pressed in the middle of a drag", async () => {
  await click("Card");
  await drag([4.8, 3.4], [6.8, 3.6], ["Shift", "Alt"]);
  assert.deepEqual(await box("Card"), [4, 2, 3, 1.5]);
  await drag([6.8, 3.4], [7, 5.4], ["Alt"], () => page.keyboard.down("Shift"));
  await page.keyboard.up("Shift");
  assert.deepEqual(await box("Card"), [4, 4, 3, 1.5]);
});

test("Shift+click still adds and removes", async () => {
  await pick("Card", "Logo");
  assert.deepEqual(await selected(), ["Card", "Logo"]);
  await onSlide("Logo").click({ modifiers: ["Shift"] });
  assert.deepEqual(await selected(), ["Card"]);
});

test("Esc in the middle of a drag puts everything back and keeps the selection", async () => {
  const before = await boxes(CARD);
  await selectCard();
  await drag([4.8, 3.4], [7, 5], ["Alt"], () => page.keyboard.press("Escape"));
  assert.deepEqual(await boxes(CARD), before);
  assert.deepEqual(await selected(), [...CARD].sort());
  assert.equal(await undoButton().isDisabled(), true);
});

test("Esc also cancels the drag of a line in a table", async () => {
  await onSlide("Table").click();
  const line = await page.locator("[data-line=col-1]").boundingBox();
  assert.ok(line);
  const [left, top] = await at(0, 0);
  const from: [number, number] = [(line.x + line.width / 2 - left) / 96, (line.y + 10 - top) / 96];
  await drag(from, [from[0] + 1, from[1]], ["Alt"], () => page.keyboard.press("Escape"));
  assert.equal(await undoButton().isDisabled(), true);
  await drag(from, [from[0] + 1, from[1]], ["Alt"]);
  assert.equal(await undoButton().isDisabled(), false);
});

test("when the browser takes over a finger, the object stays where it was", async () => {
  await drag([4.8, 3.4], [7, 5], ["Alt"], () =>
    page.evaluate(() => void window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }))),
  );
  assert.deepEqual(await box("Card"), [2, 2, 3, 1.5]);
});

test("an object can hang over the edge of the slide", async () => {
  await drag([12, 6.5], [13.2, 6.5], ["Alt"]);
  assert.deepEqual(await box("Edge"), [12.2, 6, 2, 1]);
});

test("a drag right after typing a number keeps that number", async () => {
  await click("Card");
  await page.locator("#inspector-w").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("4");
  await showSlide();
  await drag([4.8, 3.4], [5.8, 4.4], ["Alt"]);
  assert.deepEqual(await box("Card"), [3, 3, 4, 1.5]);
});

// ---------------------------------------------------------------- resizing

test("a corner of a picture keeps its proportions, a side does not", async () => {
  await onSlide("Logo").click();
  await dragSquare("se", 1, 0.1);
  assert.deepEqual(await box("Logo"), [8, 2, 3, 1.5]);
  await dragSquare("e", -1, 0);
  assert.deepEqual(await box("Logo"), [8, 2, 2, 1.5]);
});

test("the corner of a shape is free, and keeps the proportions with Shift", async () => {
  await click("Card");
  await dragSquare("se", 1, 0.1);
  assert.deepEqual(await box("Card"), [2, 2, 4, 1.6]);
  await page.keyboard.press("Control+z");
  await dragSquare("se", 1, 0.1, ["Alt", "Shift"]);
  assert.deepEqual(await box("Card"), [2, 2, 4, 2]);
});

test("Ctrl keeps the middle of the object where it is", async () => {
  await click("Card");
  await dragSquare("e", 0.5, 0, ["Control"]);
  assert.deepEqual(await box("Card"), [1.5, 2, 4, 1.5]);
});

test("a card is resized as one: places and sizes, and one Undo", async () => {
  const before = await boxes(CARD);
  await selectCard();
  await dragSquare("se", 3, 1.5);
  assert.deepEqual(await boxes(CARD), [[2, 2, 6, 3], [2.4, 2.4, 5, 0.5], [2.4, 3.2, 5, 0.5], [2.4, 4, 5, 0.5]]);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await boxes(CARD), before);
});

test("with a picture in the selection, the corner keeps all proportions", async () => {
  await pick("Card", "Logo");
  await dragSquare("se", 2, 0.1);
  assert.deepEqual(await box("Logo"), [9.5, 2, 2.5, 1.25]);
});

test("a table that is resized with other objects keeps room for its text, in the same Undo step", async () => {
  await pick("Table", "Divider");
  await dragSquare("s", 0, -1);
  const [, , , h] = await box("Table");
  assert.ok(h > 0.55, `the table is ${h} high`);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await box("Table"), [1, 5, 4, 1.2]);
  assert.equal(await undoButton().isDisabled(), true);
});

// ---------------------------------------------------------------- lines

test("a thin line can be hit a little beside it", async () => {
  await page.mouse.click(...((await at(8, 4.5)).map((n, i) => n + (i ? 3 : 0)) as [number, number]));
  assert.deepEqual(await selected(), ["Divider"]);
});

test("a diagonal line is hit on the line, not in the empty corner of its box", async () => {
  await page.mouse.click(...(await at(6.2, 6.3)));
  assert.deepEqual(await selected(), []);
  await page.mouse.click(...(await at(7, 5.77)));
  assert.deepEqual(await selected(), ["Slope"]);
});
