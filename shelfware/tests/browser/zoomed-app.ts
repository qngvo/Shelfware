import assert from "node:assert/strict";
import { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { ShapeElement, SlideData, SlideElement, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab, realStyles } from "./open-browser.ts";

/** The full app with its real look, for the tests of zoom. The window sets the room for the slide. */

export const text = (id: string, x: number, y: number, w: number, h: number, change: Partial<TextElement> = {}): TextElement => ({
  id, kind: "text", x, y, w, h, zIndex: 2, runs: [{ text: id }], label: id,
  align: "left", valign: "top", fontFace: "Georgia", fontSizePt: 12, color: "111111", ...change,
});
export const shape = (id: string, x: number, y: number, w: number, h: number, change: Partial<ShapeElement> = {}): ShapeElement => ({
  id, kind: "shape", shapeType: "rect", x, y, w, h, zIndex: 1, label: id, fill: { hex: "DBEAFE", alpha: 1 }, ...change,
});
const cell = (value: string) => ({
  text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left" as const, valign: "middle" as const, isHeader: false,
  borders: {}, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 },
});
const table: TableElement = {
  id: "Table", kind: "table", x: 1, y: 4.5, w: 11, h: 1, zIndex: 3, label: "Table", colWidthsIn: [5, 3, 3], rowHeightsIn: [0.5, 0.5],
  rows: [["Revenue", "57.9", "61.0"].map(cell), ["Costs", "33.1", "34.7"].map(cell)],
};
export const slide = (id: string, elements: SlideElement[]): SlideData => ({ id, index: 0, title: id, background: { color: "FFFFFF" }, elements });
export const deck = [
  slide("Results", [
    shape("Card", 1, 1, 2, 1), text("Title", 4, 1, 4, 0.4), shape("Far", 11, 6, 1.5, 1), text("Footnote", 1, 7, 6, 0.3, { fontSizePt: 8 }), table,
  ]),
  slide("Team", [shape("Photo", 1, 1, 2, 2)]),
];

export let page: Page;
let close: () => Promise<void>;
const problems: string[] = [];
before(async () => {
  ({ page, close } = await openLab());
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  page.setDefaultTimeout(3000);
  page.on("pageerror", (error) => problems.push(error.message));
  await page.addStyleTag({ content: await realStyles() });
});
after(async () => {
  await close();
  assert.deepEqual(problems, []);
});
beforeEach(() => open(deck));
export async function open(slides: SlideData[], first = "Card") {
  // A test that failed in the middle of a drag must not fail the next one too
  for (const button of ["left", "middle"] as const) await page.mouse.up({ button });
  for (const key of ["Alt", "Control", "Shift", "Space"]) await page.keyboard.up(key);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.evaluate((s) => window.shelfware.openApp(s), slides);
  await onSlide(first).waitFor();
  await settled();
}

export const stage = () => page.getByTestId("slide-stage");
export const canvas = () => page.getByTestId("pptx-slide-canvas");
export const onSlide = (label: string) => canvas().locator(`[role=button][aria-label$=": ${label}"]`);
export const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
export const zoomButton = (name: string) => page.getByRole("group", { name: "Zoom" }).getByRole("button", { name, exact: true });
export const level = async () => Number((await page.getByTestId("zoom-level").textContent())!.replace("%", ""));
export const slides = () => page.evaluate(() => window.shelfware.slidesNow());
export async function find(id: string, at = 0): Promise<SlideElement> {
  const found = (await slides())[at].elements.find((el) => el.id === id);
  assert.ok(found, `${id} is gone`);
  return found;
}
export const boxOf = async (target: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
  const box = await target.boundingBox();
  assert.ok(box);
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, width: box.width, height: box.height };
};
export const slideBox = () => boxOf(page.locator("[data-testid=pptx-slide-canvas] > div, [title='Original HTML slide preview']").first());
/** Where a place on the slide is on the screen. */
export async function at(x: number, y: number): Promise<[number, number]> {
  const { left, top, width } = await slideBox();
  return [left + (x * width) / 13.333, top + (y * width) / 13.333];
}
/** Which place on the slide is there. */
export async function placeAt(x: number, y: number): Promise<[number, number]> {
  const { left, top, width } = await slideBox();
  return [((x - left) * 13.333) / width, ((y - top) * 13.333) / width];
}
export const near = (now: number, wanted: number, by: number, what: string) => assert.ok(Math.abs(now - wanted) <= by, `${what}: ${now}, not ${wanted}`);
export const selected = async () =>
  (await page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")!.split(": ")[1]))).sort();
export const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
/** Turns the wheel with Ctrl held, at a place on the slide. Gives back where the mouse is. */
export async function wheelAt(x: number, y: number, notches: number): Promise<[number, number]> {
  const mouse = await at(x, y);
  await page.mouse.move(...mouse);
  await page.keyboard.down("Control");
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, Math.sign(notches) * -100);
  await page.keyboard.up("Control");
  await settled();
  return mouse;
}
/** The browser sends the wheel and draws in its own time. */
export const settled = async () => {
  let before = "";
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const now = JSON.stringify([await slideBox(), await stage().evaluate((el) => [el.scrollLeft, el.scrollTop])]);
    if (now === before) return;
    before = now;
  }
};
/** Sets the zoom with the keys, in steps. */
export async function zoomTo(percent: number) {
  for (let i = 0; i < 20 && (await level()) !== percent; i++) await press((await level()) < percent ? "Control+=" : "Control+-");
  assert.equal(await level(), percent);
  await settled();
}
export const isInView = async (label: string) => {
  const [box, view] = [await boxOf(onSlide(label)), await boxOf(stage())];
  return box.left >= view.left - 1 && box.top >= view.top - 1 && box.right <= view.right + 1 && box.bottom <= view.bottom + 1;
};
export const scrollTo = async (left: number, top: number) => {
  await stage().evaluate((el, to) => el.scrollTo(...to), [left, top] as [number, number]);
  await settled();
};
/** Tells if the browser would have done something itself, such as zoom the full page. */
export const wasLeftToBrowser = async (event: "wheel" | "keydown", act: () => Promise<unknown>) => {
  await page.evaluate((name) => {
    const seen = window as unknown as { seen: boolean[] };
    seen.seen = [];
    const listen = (e: Event) => void setTimeout(() => seen.seen.push(e.defaultPrevented), 0);
    window.addEventListener(name, listen, { capture: true });
    window.setTimeout(() => window.removeEventListener(name, listen, { capture: true }), 400);
  }, event);
  await act();
  await page.waitForTimeout(450);
  const seen = await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen);
  assert.ok(seen.length > 0, "nothing arrived");
  return seen.at(-1) === false;
};

/** Drags the mouse over the screen. `during` runs before the button goes up. */
export async function dragBy([x, y]: [number, number], dx: number, dy: number, { button = "left" as "left" | "middle", during = async () => {} } = {}) {
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
  await page.mouse.move(x + dx, y + dy, { steps: 3 });
  await during();
  await page.mouse.up({ button });
}
export const middle = async (): Promise<[number, number]> => {
  const { left, right, top, bottom } = await boxOf(stage());
  return [(left + right) / 2, (top + bottom) / 2];
};
