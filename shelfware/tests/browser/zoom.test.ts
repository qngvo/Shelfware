import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { ShapeElement, SlideData, SlideElement, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab, realStyles } from "./open-browser.ts";

/** Zoom and moving around, in the full app with a real mouse and keyboard, and with its real look: the window sets the room for the slide. */

const text = (id: string, x: number, y: number, w: number, h: number, change: Partial<TextElement> = {}): TextElement => ({
  id, kind: "text", x, y, w, h, zIndex: 2, runs: [{ text: id }], label: id,
  align: "left", valign: "top", fontFace: "Georgia", fontSizePt: 12, color: "111111", ...change,
});
const shape = (id: string, x: number, y: number, w: number, h: number, change: Partial<ShapeElement> = {}): ShapeElement => ({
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
const slide = (id: string, elements: SlideElement[]): SlideData => ({ id, index: 0, title: id, background: { color: "FFFFFF" }, elements });
const deck = [
  slide("Results", [
    shape("Card", 1, 1, 2, 1), text("Title", 4, 1, 4, 0.4), shape("Far", 11, 6, 1.5, 1), text("Footnote", 1, 7, 6, 0.3, { fontSizePt: 8 }), table,
  ]),
  slide("Team", [shape("Photo", 1, 1, 2, 2)]),
];

let page: Page;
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
async function open(slides: SlideData[], first = "Card") {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.evaluate((s) => window.shelfware.openApp(s), slides);
  await onSlide(first).waitFor();
  await settled();
}

const stage = () => page.getByTestId("slide-stage");
const canvas = () => page.getByTestId("pptx-slide-canvas");
const onSlide = (label: string) => canvas().locator(`[role=button][aria-label$=": ${label}"]`);
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
const zoomButton = (name: string) => page.getByRole("group", { name: "Zoom" }).getByRole("button", { name, exact: true });
const level = async () => Number((await page.getByTestId("zoom-level").textContent())!.replace("%", ""));
const slides = () => page.evaluate(() => window.shelfware.slidesNow());
async function find(id: string, at = 0): Promise<SlideElement> {
  const found = (await slides())[at].elements.find((el) => el.id === id);
  assert.ok(found, `${id} is gone`);
  return found;
}
const boxOf = async (target: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
  const box = await target.boundingBox();
  assert.ok(box);
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, width: box.width, height: box.height };
};
const slideBox = () => boxOf(page.locator("[data-testid=pptx-slide-canvas] > div, [title='Original HTML slide preview']").first());
/** Where a place on the slide is on the screen. */
async function at(x: number, y: number): Promise<[number, number]> {
  const { left, top, width } = await slideBox();
  return [left + (x * width) / 13.333, top + (y * width) / 13.333];
}
/** Which place on the slide is there. */
async function placeAt(x: number, y: number): Promise<[number, number]> {
  const { left, top, width } = await slideBox();
  return [((x - left) * 13.333) / width, ((y - top) * 13.333) / width];
}
const near = (now: number, wanted: number, by: number, what: string) => assert.ok(Math.abs(now - wanted) <= by, `${what}: ${now}, not ${wanted}`);
const selected = async () =>
  (await page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")!.split(": ")[1]))).sort();
const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
/** Turns the wheel with Ctrl held, at a place on the slide. Gives back where the mouse is. */
async function wheelAt(x: number, y: number, notches: number): Promise<[number, number]> {
  const mouse = await at(x, y);
  await page.mouse.move(...mouse);
  await page.keyboard.down("Control");
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, Math.sign(notches) * -100);
  await page.keyboard.up("Control");
  await settled();
  return mouse;
}
/** The browser sends the wheel and draws in its own time. */
const settled = async () => {
  let before = "";
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const now = JSON.stringify([await slideBox(), await stage().evaluate((el) => [el.scrollLeft, el.scrollTop])]);
    if (now === before) return;
    before = now;
  }
};
/** Sets the zoom with the keys, in steps. */
async function zoomTo(percent: number) {
  for (let i = 0; i < 20 && (await level()) !== percent; i++) await press((await level()) < percent ? "Control+=" : "Control+-");
  assert.equal(await level(), percent);
  await settled();
}
const isInView = async (label: string) => {
  const [box, view] = [await boxOf(onSlide(label)), await boxOf(stage())];
  return box.left >= view.left - 1 && box.top >= view.top - 1 && box.right <= view.right + 1 && box.bottom <= view.bottom + 1;
};
const scrollTo = async (left: number, top: number) => {
  await stage().evaluate((el, to) => el.scrollTo(...to), [left, top] as [number, number]);
  await settled();
};
/** Tells if the browser would have done something itself, such as zoom the full page. */
const wasLeftToBrowser = async (event: "wheel" | "keydown", act: () => Promise<unknown>) => {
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

// ---------------------------------------------------------------- fit

test("starts at Fit: the full slide is in view, above the zoom control, and nothing scrolls", async () => {
  const [box, view, control] = [await boxOf(canvas()), await boxOf(stage()), await boxOf(page.getByRole("group", { name: "Zoom" }))];
  assert.ok(box.top >= view.top && box.bottom <= control.top, `${box.bottom} ends above ${control.top}`);
  assert.ok(box.left - view.left < 30, "uses the width that is there");
  near((box.left + box.right) / 2, (view.left + view.right) / 2, 1, "in the middle");
  assert.deepEqual(await stage().evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]), [0, 0]);
  near(await level(), (box.width / 1280) * 100, 1, "the control says how large it is");
});

test("Fit follows the room that is there, a zoom does not", async () => {
  const before = await slideBox();
  const height = async (px: number) => {
    await page.setViewportSize({ width: 1400, height: px });
    await settled();
  };
  await height(500);
  const smaller = await slideBox();
  assert.ok(smaller.width < before.width - 100);
  await height(900);
  near((await slideBox()).width, before.width, 1, "as before");

  await zoomTo(150);
  await height(500);
  near((await slideBox()).width, 1920, 3, "150%");
  await zoomButton("Fit").click();
  await settled();
  near((await slideBox()).width, smaller.width, 1, "Fit again");
});

// ---------------------------------------------------------------- the wheel

test("Ctrl and the wheel zoom to the place under the mouse, and the browser does not zoom the page", async () => {
  const before = await level();
  const mouse = await wheelAt(3, 7.1, 6);
  assert.ok((await level()) > before * 2, String(await level()));
  const [x, y] = await placeAt(...mouse);
  near(x, 3, 0.03, "x under the mouse");
  near(y, 7.1, 0.03, "y under the mouse");
  assert.equal(await wasLeftToBrowser("wheel", () => wheelAt(3, 7.1, 1)), false);
});

test("the place under the mouse stays also at each corner of the slide", async () => {
  for (const [x, y] of [[0.02, 0.02], [13.3, 0.02], [0.02, 7.48], [13.3, 7.48]]) {
    await zoomButton("Fit").click();
    await settled();
    const mouse = await wheelAt(x, y, 8);
    const now = await placeAt(...mouse);
    near(now[0], x, 0.03, `x at ${x}, ${y}`);
    near(now[1], y, 0.03, `y at ${x}, ${y}`);
  }
});

test("zooming out ends with the slide in the middle, and stops at 25%. Zooming in stops at 400%", async () => {
  await wheelAt(12, 7, 30);
  assert.equal(await level(), 400);
  await wheelAt(12, 7, -60);
  assert.equal(await level(), 25);
  const [box, view] = [await boxOf(canvas()), await boxOf(stage())];
  near((box.left + box.right) / 2, (view.left + view.right) / 2, 1, "in the middle");
  assert.ok(box.top >= view.top && box.bottom <= view.bottom);
});

test("a pinch on the trackpad zooms with the fingers", async () => {
  const mouse = await at(6, 3);
  const before = (await slideBox()).width;
  // The browser sends a pinch as a wheel with ctrlKey set, but nobody pressed the key
  await stage().evaluate((el, [clientX, clientY]) => {
    for (let i = 0; i < 10; i++) {
      el.dispatchEvent(new WheelEvent("wheel", { clientX, clientY, deltaY: -10 * Math.log(1.5), ctrlKey: true, bubbles: true, cancelable: true }));
    }
  }, mouse);
  await settled();
  near((await slideBox()).width / before, 1.5, 0.01, "the fingers went 1.5 times as far apart");
  near((await placeAt(...mouse))[0], 6, 0.03, "x under the fingers");
});

test("the wheel without Ctrl scrolls the slide, and the zoom control stays where it is", async () => {
  await zoomTo(200);
  const control = await boxOf(page.getByRole("group", { name: "Zoom" }));
  const before = await slideBox();
  await page.mouse.move(...(await at(6, 3)));
  await page.mouse.wheel(0, 120);
  await page.mouse.wheel(90, 0);
  await page.waitForTimeout(300);
  await settled();
  const now = await slideBox();
  near(before.top - now.top, 120, 1, "down");
  near(before.left - now.left, 90, 1, "to the right");
  assert.deepEqual(await boxOf(page.getByRole("group", { name: "Zoom" })), control);
});

test("the last corner of the slide can be scrolled out from under the zoom control", async () => {
  await zoomTo(300);
  await scrollTo(99999, 99999);
  const [box, control] = [await boxOf(canvas()), await boxOf(page.getByRole("group", { name: "Zoom" }))];
  assert.ok(box.bottom <= control.top, `${box.bottom} ends above ${control.top}`);
});

// ---------------------------------------------------------------- keys and buttons

test("Ctrl +, Ctrl − and Ctrl+Alt+O do the same as the buttons", async () => {
  const fit = await level();
  await zoomTo(100);
  near((await slideBox()).width, 1280, 2, "100% is 96 pixels for one inch");
  await press("Control+=");
  assert.equal(await level(), 110);
  await zoomButton("Zoom in").click();
  assert.equal(await level(), 125);
  await zoomButton("Zoom out").click();
  await press("Control+Shift++");
  assert.equal(await level(), 125);
  await press("Control+-", "Control+NumpadSubtract", "Control+NumpadAdd");
  assert.equal(await level(), 110);
  await press("Control+Alt+o");
  assert.equal(await level(), fit);
  assert.equal(await zoomButton("Fit").getAttribute("aria-pressed"), "true");
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+=")), false);
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+0")), true);
});

test("with the keys, what is selected stays in view. Else the middle does", async () => {
  await zoomTo(100);
  const view = await boxOf(stage());
  const middle: [number, number] = [(view.left + view.right) / 2, (view.top + view.bottom) / 2];
  const before = await placeAt(...middle);
  await press("Control+=", "Control+=");
  await settled();
  const now = await placeAt(...middle);
  near(now[0], before[0], 0.05, "x in the middle");
  near(now[1], before[1], 0.05, "y in the middle");

  await zoomButton("Fit").click();
  await onSlide("Far").click();
  await zoomTo(400);
  assert.ok(await isInView("Far"));
});

test("zoom changes nothing in the deck and is no step for Undo", async () => {
  const before = await slides();
  await wheelAt(5, 5, 5);
  await zoomTo(25);
  assert.deepEqual(await slides(), before);
  assert.ok(await undoButton().isDisabled());
});

test("zoom works while the user types, and the typing goes on", async () => {
  await onSlide("Title").dblclick();
  await page.keyboard.type("Plan ");
  await press("Control+=", "Control+Shift++", "Control+-");
  await zoomButton("Zoom in").click();
  await wheelAt(5, 1.2, 1);
  await page.keyboard.type("A");
  await press("Escape");
  const title = await find("Title");
  assert.equal(title.kind === "text" && title.runs.map((run) => run.text).join(""), "Plan A");
});

test("in a field of the page too, the keys zoom the slide and write nothing", async () => {
  const before = await level();
  const field = page.locator("#deck-title-input");
  await field.click();
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+=")), false);
  assert.ok((await level()) > before);
  assert.equal(await field.inputValue(), "Test deck");
});

// ---------------------------------------------------------------- slides and views

test("another slide keeps the zoom and the place", async () => {
  await wheelAt(2, 2, 6);
  const [zoom, before] = [await level(), await slideBox()];
  await press("PageDown");
  await onSlide("Photo").waitFor();
  assert.equal(await level(), zoom);
  assert.deepEqual(await slideBox(), before);
});

test("the original shows the same place at the same zoom. Compare shows both in full, and keeps the zoom for later", async () => {
  await wheelAt(2, 6, 6);
  const [zoom, before] = [await level(), await slideBox()];
  const show = (name: string) => page.getByRole("tab", { name, exact: true }).click();
  await show("Original");
  await settled();
  const original = await slideBox();
  near(original.left, before.left, 2, "left");
  near(original.top, before.top, 2, "top");
  near(original.width, before.width, 3, "width");
  assert.equal(await wasLeftToBrowser("wheel", () => wheelAt(2, 6, 1)), false);
  await wheelAt(2, 6, -1);

  await show("Compare");
  assert.equal(await page.getByRole("group", { name: "Zoom" }).count(), 0);
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+=")), false);
  await show("PPTX Preview");
  await settled();
  assert.equal(await level(), zoom);
  const now = await slideBox();
  near(now.left, before.left, 3, "left again");
  near(now.top, before.top, 3, "top again");
});

test("on the other pages and behind the export window, the browser keeps its own zoom", async () => {
  await page.getByRole("button", { name: "Export PPTX" }).click();
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+=")), true);
  await open(deck);
  await page.getByRole("button", { name: "Decks", exact: true }).click();
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+=")), true);
});

// ---------------------------------------------------------------- moving around

/** Drags the mouse over the screen. `during` runs before the button goes up. */
async function dragBy([x, y]: [number, number], dx: number, dy: number, { button = "left" as "left" | "middle", during = async () => {} } = {}) {
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
  await page.mouse.move(x + dx, y + dy, { steps: 3 });
  await during();
  await page.mouse.up({ button });
}
const middle = async (): Promise<[number, number]> => {
  const { left, right, top, bottom } = await boxOf(stage());
  return [(left + right) / 2, (top + bottom) / 2];
};
const cursor = () => stage().evaluate((el) => getComputedStyle(el.querySelector("[data-object]") ?? el).cursor);

test("Space and the mouse move the slide in the view, and no object", async () => {
  await onSlide("Card").click();
  await zoomTo(300);
  const [deckBefore, before, from] = [await slides(), await slideBox(), await at(2, 1.5)];
  await page.keyboard.down("Space");
  assert.equal(await cursor(), "grab");
  await dragBy(from, -120, 80, { during: async () => assert.equal(await cursor(), "grabbing") });
  await page.keyboard.up("Space");
  await settled();
  const now = await slideBox();
  near(now.left - before.left, -120, 1, "left");
  near(now.top - before.top, 80, 1, "top");
  assert.deepEqual(await slides(), deckBefore);
  assert.deepEqual(await selected(), ["Card"]);
  assert.equal(await cursor(), "move");
});

test("a press with Space held selects nothing, also when the mouse does not move", async () => {
  await zoomTo(200);
  await page.mouse.move(...(await at(1.5, 1.5)));
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up("Space");
  assert.deepEqual(await selected(), []);
});

test("Space alone still selects the object that has the focus, and presses the button that has it", async () => {
  await onSlide("Card").focus();
  await press("Space");
  assert.deepEqual(await selected(), ["Card"]);
  const button = page.getByRole("button", { name: "Wireframe" });
  await button.focus();
  await press("Space");
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  // Space moved the slide this time, so letting go must not press the button again
  await zoomTo(200);
  await button.focus();
  await page.keyboard.down("Space");
  await dragBy(await middle(), -50, -50);
  await page.keyboard.up("Space");
  assert.equal(await button.getAttribute("aria-pressed"), "true");
});

test("Space on a selected group does not go into it while the slide is moved", async () => {
  await open([slide("Results", [shape("Card", 1, 1, 2, 1, { groups: ["g"] }), shape("Badge", 2, 1.2, 0.5, 0.5, { groups: ["g"] })])]);
  await onSlide("Card").click({ position: { x: 5, y: 5 } });
  await zoomTo(200);
  await page.keyboard.down("Space");
  await dragBy(await middle(), 40, 20);
  await page.keyboard.up("Space");
  assert.deepEqual(await selected(), ["Badge", "Card"]);
  await press("Space");
  assert.deepEqual(await selected(), ["Card"], "alone, it is the second click");
});

test("in a text, Space writes a space", async () => {
  await onSlide("Title").dblclick();
  await press("End");
  await page.keyboard.type(" and plan");
  await press("Escape");
  const title = await find("Title");
  assert.equal(title.kind === "text" && title.runs.map((run) => run.text).join(""), "Title and plan");
});

test("the middle mouse button moves the slide, and the typing goes on", async () => {
  await zoomTo(200);
  await scrollTo(0, 0);
  await onSlide("Title").dblclick();
  await press("End");
  const before = await slideBox();
  await dragBy(await middle(), -90, -60, { button: "middle" });
  await settled();
  const now = await slideBox();
  near(now.left - before.left, -90, 1, "left");
  near(now.top - before.top, -60, 1, "top");
  await page.keyboard.type("s");
  await press("Escape");
  const title = await find("Title");
  assert.equal(title.kind === "text" && title.runs.map((run) => run.text).join(""), "Titles");
});
