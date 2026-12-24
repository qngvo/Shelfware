import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { paragraphsOf } from "../../lib/converter/paragraphs.ts";
import type { ParagraphLook, TextElement, TextRun } from "../../lib/converter/types.ts";
import { boxOf, canvas, find, near, onSlide, open, page, press as pressKeys, selected, settled, shape, slide, stage, text, undoButton, zoomTo } from "./zoomed-app.ts";

/** The type of a bullet, and the space of a level that the user sets by dragging a bullet. In the full app with its real look. */

const dot = (level: number, leftPt: number): ParagraphLook => ({ bullet: { sign: "•", hangPt: 22.5 }, ...(level ? { level } : {}), leftPt });
type Line = [string, ParagraphLook?];
const box = (id: string, y: number, all: Line[], change: Partial<TextElement> = {}) =>
  text(id, 4, y, 5, 1.6, {
    runs: all.flatMap(([words, look], i): TextRun[] => [...(i > 0 ? [{ text: "", breakLine: true, ...(look ? { paragraph: look } : {}) }] : []), { text: words }]),
    ...(all[0][1] ? { paragraph: all[0][1] } : {}), label: id, fontSizePt: 18, ...change,
  });
const LINES: Line[] = [["Revenue grew 24%", dot(0, 22.5)], ["Top ten: 100%", dot(1, 58.5)], ["Others: 91%", dot(1, 58.5)], ["Debt fell", dot(0, 22.5)]];
const openList = (change: Partial<TextElement> = {}, all = LINES) => open([slide("Results", [box("List", 1.5, all, change), box("Other", 4.5, LINES), shape("Card", 1, 1.5, 2, 1)])]);
beforeEach(() => openList());

const editor = () => page.getByRole("textbox", { name: "Slide text" });
const tool = (name: string) => page.getByRole("toolbar", { name: "Text tools" }).getByRole("button", { name, exact: true });
const pick = (name: string) => page.getByRole("menuitem", { name, exact: true }).click();
async function saved(id = "List"): Promise<TextElement> {
  const found = await find(id);
  assert.ok(found.kind === "text");
  return found;
}
const signs = async (id?: string) => paragraphsOf(await saved(id)).map(({ sign }) => sign);
const lefts = async (id?: string) => paragraphsOf(await saved(id)).map(({ look }) => Math.round(look.leftPt ?? 0));
async function press(...keys: string[]) {
  for (const key of keys) {
    await pressKeys(key);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))));
  }
}
const paragraph = (n: number, id = "List") => canvas().locator(`[data-text="${id}"] [data-paragraph="${n}"]`);
/** Where the sign of a paragraph is on the screen, and how many pixels one point has. */
async function signOf(n: number, id = "List") {
  const { width } = await boxOf(canvas().locator(`[data-text="${id}"]`));
  const perPt = width / (5 * 72);
  const words = await paragraph(n, id).locator("[data-run]").first().evaluate((el) => {
    const { left, top, height } = el.getClientRects()[0];
    return { left, middle: top + height / 2 };
  });
  return { x: words.left - 22.5 * perPt + 4 * perPt, y: words.middle, perPt, wordsAt: words.left };
}
async function drag(n: number, byPt: number, { during = async () => {}, id = "List", up = true } = {}) {
  const { x, y, perPt } = await signOf(n, id);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (byPt * perPt) / 2, y, { steps: 4 });
  await page.mouse.move(x + byPt * perPt, y, { steps: 4 });
  await during();
  if (up) await page.mouse.up();
}
/** Alt switches snapping off, so that the numbers of a test are exact. */
async function dragFreely(n: number, byPt: number, options: Parameters<typeof drag>[2] = {}) {
  await drag(n, byPt, {
    ...options,
    during: async () => {
      await page.keyboard.down("Alt");
      await options.during?.();
    },
  });
  await page.keyboard.up("Alt");
}
const typeIn = async (n: number) => {
  const { wordsAt, y } = await signOf(n);
  await page.mouse.dblclick(wordsAt + 20, y);
  await editor().waitFor();
};

// ---------------------------------------------------------------- the type

test("the arrow beside the bullet button gives the selected lines another sign", async () => {
  await typeIn(1);
  await press("Home", "Shift+ArrowDown", "Shift+End");
  await tool("Bullet types").click();
  await pick("Check mark");
  assert.deepEqual(await signs(), ["•", "✓", "✓", "•"]);
  assert.equal(await page.getByRole("menuitem").count(), 0, "the menu closes");
  await tool("Bullet types").click();
  assert.equal(await page.getByRole("menuitem", { name: "Check mark" }).getAttribute("aria-current"), "true");
  await pick("Arrow");
  await page.keyboard.type("New");
  assert.deepEqual(paragraphsOf(await saved()).map(({ runs }) => runs.map(({ run }) => run.text).join("")), ["Revenue grew 24%", "New", "Debt fell"], "the same words are still selected");
  assert.deepEqual(await signs(), ["•", "→", "•"]);
  await press("Enter");
  await page.keyboard.type("Next");
  assert.deepEqual(await signs(), ["•", "→", "→", "•"], "Enter keeps the type");
});

test("a type can be chosen for plain text and for numbers, each in one Undo step", async () => {
  await openList({}, [["One"], ["Two"]]);
  await typeIn(0);
  await press("Control+a");
  await tool("Number types").click();
  await pick("a. b. c.");
  assert.deepEqual(await signs(), ["a.", "b."]);
  await tool("Bullet types").click();
  await pick("Dash");
  assert.deepEqual(await signs(), ["–", "–"]);
  await press("Control+z");
  assert.deepEqual(await signs(), ["a.", "b."]);
  await press("Control+z");
  assert.deepEqual(await signs(), [null, null]);
});

test("the side panel gives the full list another type, and a click elsewhere closes its menu", async () => {
  await onSlide("List").click();
  await page.getByRole("button", { name: "Choose bullet type" }).click();
  await pick("Triangle");
  assert.deepEqual(await signs(), ["▸", "▸", "▸", "▸"]);
  await page.getByRole("button", { name: "Choose number type" }).click();
  await onSlide("Card").click();
  assert.equal(await page.getByRole("menuitem").count(), 0);
  assert.deepEqual([await signs(), await selected()], [["▸", "▸", "▸", "▸"], ["Card"]]);
});

// ---------------------------------------------------------------- dragging

test("dragging one bullet moves its full level, in one Undo step, and the box stays where it is", async () => {
  await onSlide("List").click();
  const before = await saved();
  await dragFreely(1, 30);
  assert.deepEqual(await lefts(), [23, 89, 89, 23]);
  const { x, y, w } = await saved();
  assert.deepEqual([x, y, w], [before.x, before.y, before.w]);
  assert.deepEqual(await lefts("Other"), [23, 59, 59, 23], "another list does not change");
  assert.deepEqual(await selected(), ["List"]);
  await undoButton().click();
  assert.deepEqual(await saved(), before);
  assert.equal(await undoButton().isDisabled(), true);
});

test("the bullets and their words follow the mouse while it is down", async () => {
  await onSlide("List").click();
  const [first, second, third] = [await signOf(0), await signOf(1), await signOf(2)];
  await dragFreely(1, 40, {
    during: async () => {
      near((await signOf(1)).wordsAt - second.wordsAt, 40 * second.perPt, 1.5, "the dragged one");
      near((await signOf(2)).wordsAt - third.wordsAt, 40 * second.perPt, 1.5, "the other one of this level");
      near((await signOf(0)).wordsAt, first.wordsAt, 0.5, "the level above");
    },
  });
});

test("deeper levels go along with the first one", async () => {
  await onSlide("List").click();
  await dragFreely(3, 20);
  assert.deepEqual(await lefts(), [43, 79, 79, 43]);
});

test("the next Tab uses the space that was set", async () => {
  await onSlide("List").click();
  await dragFreely(1, 24);
  await typeIn(3);
  await press("End", "Enter", "Tab");
  await page.keyboard.type("New");
  assert.deepEqual(await lefts(), [23, 83, 83, 23, 83]);
  await press("Enter", "Tab");
  assert.deepEqual((await lefts()).at(-1), 143, "and one level deeper");
});

test("while the user types, a bullet can be dragged too, and the typing goes on", async () => {
  await typeIn(1);
  await press("End");
  await page.keyboard.type("!");
  await dragFreely(2, 18);
  assert.deepEqual(await lefts(), [23, 77, 77, 23]);
  assert.equal(await editor().count(), 1);
  await page.keyboard.type("?");
  assert.equal((await saved()).runs[2].text, "Top ten: 100%!?");
  await press("Control+z", "Control+z");
  assert.deepEqual(await lefts(), [23, 59, 59, 23]);
  assert.equal((await saved()).runs[2].text, "Top ten: 100%!");
});

test("Esc cancels the drag, and nothing is left of it", async () => {
  await onSlide("List").click();
  const [before, at] = [await saved(), await signOf(1)];
  await drag(1, 40, { up: false });
  await press("Escape");
  await page.mouse.up();
  near((await signOf(1)).wordsAt, at.wordsAt, 0.5, "the bullet is back");
  assert.deepEqual(await saved(), before);
  assert.equal(await undoButton().isDisabled(), true);
  assert.deepEqual(await selected(), ["List"], "Esc is for the drag and not for the selection");
});

test("a bullet stays in its box and right of the level above", async () => {
  await onSlide("List").click();
  await dragFreely(1, -200);
  assert.deepEqual(await lefts(), [23, 23, 23, 23]);
  await dragFreely(0, -100);
  assert.deepEqual(await lefts(), [23, 23, 23, 23]);
  await dragFreely(1, 600);
  assert.deepEqual(await lefts(), [23, 324, 324, 23], "half an inch is left for the words");
});

test("at 200% and at 50% the bullet stays under the mouse", async () => {
  for (const percent of [200, 50]) {
    await openList();
    await zoomTo(percent);
    await onSlide("List").click();
    // Zoomed in, the bullet can lie under the slide list
    const { x } = await signOf(1);
    await stage().evaluate((el, at) => el.scrollBy(at - el.getBoundingClientRect().left - 100, 0), x);
    await settled();
    await dragFreely(1, 30);
    near((await lefts())[1], 89, 1, `${percent}%`);
  }
});

test("near the words of the level above, a bullet snaps to them and a line shows it", async () => {
  await openList({}, [["Revenue grew 24%", dot(0, 22.5)], ["Top ten: 100%", dot(1, 58.5)]]);
  await onSlide("List").click();
  await drag(1, -11, {
    during: async () => assert.ok((await page.locator("[data-snap-axis=x]").count()) > 0),
  });
  assert.deepEqual(await lefts(), [23, 45], "the sign stands right under the words");
  assert.equal(await page.locator("[data-snap-axis=x]").count(), 0);
});

// ---------------------------------------------------------------- what stays as it was

test("the words and a box that is not selected move the full box, as before", async () => {
  const before = await saved();
  await drag(1, 40);
  const moved = await saved();
  assert.ok(moved.x > before.x + 0.4, "not selected: the box moves");
  assert.deepEqual(await lefts(), [23, 59, 59, 23]);
  const { wordsAt, y, perPt } = await signOf(0);
  await page.mouse.move(wordsAt + 30, y);
  await page.mouse.down();
  await page.mouse.move(wordsAt + 30 - 40 * perPt, y, { steps: 5 });
  await page.mouse.up();
  assert.ok((await saved()).x < moved.x - 0.4, "selected, but dragged at the words");
  assert.deepEqual(await lefts(), [23, 59, 59, 23]);
});

test("the mouse shows where a bullet can be dragged", async () => {
  const cursorAt = async (n: number) => {
    const { x, y } = await signOf(n);
    return paragraph(n).evaluate((el, at) => {
      const area = getComputedStyle(el, "::after");
      const { left, width } = el.getBoundingClientRect();
      const scale = width / (el as HTMLElement).offsetWidth;
      const from = left + parseFloat(area.left) * scale;
      return area.content !== "none" && at.x >= from && at.x <= from + parseFloat(area.width) * scale ? area.cursor : "none";
    }, { x, y });
  };
  assert.equal(await cursorAt(1), "none", "not selected");
  await onSlide("List").click();
  assert.equal(await cursorAt(1), "ew-resize");
  await openList({ align: "center" });
  await onSlide("List").click();
  assert.equal(await cursorAt(1), "none", "centered text has no left edge to set");
});

test("a click on a bullet while typing selects its line, as in PowerPoint", async () => {
  await typeIn(0);
  const { x, y } = await signOf(2);
  await page.mouse.click(x, y);
  assert.equal(await page.evaluate(() => String(getSelection())), "Others: 91%");
  await press("Tab");
  assert.deepEqual(await lefts(), [23, 59, 95, 23]);
});

test("a double-click on a bullet still opens the text, and a right-click the menu", async () => {
  await onSlide("List").click();
  const { x, y } = await signOf(1);
  await page.mouse.click(x, y, { button: "right" });
  assert.equal(await page.getByRole("menuitem", { name: /Duplicate/ }).count(), 1);
  await press("Escape");
  await page.mouse.dblclick(x, y);
  assert.equal(await editor().count(), 1);
});
