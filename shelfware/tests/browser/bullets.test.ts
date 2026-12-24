import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { paragraphsOf } from "../../lib/converter/paragraphs.ts";
import type { ParagraphLook, TextElement, TextRun } from "../../lib/converter/types.ts";
import { boxOf, canvas, deck, find, near, onSlide, open, page, press as pressKeys, selected, shape, slide, slides, text, undoButton, wasLeftToBrowser } from "./zoomed-app.ts";

/** Bullets in a text box, in the full app with its real look: typing, keys, the buttons, Undo. */

const DOT: ParagraphLook = { bullet: { sign: "•", hangPt: 22.5 }, leftPt: 22.5 };
const NUMBER: ParagraphLook = { bullet: { numbers: "1", hangPt: 27 }, leftPt: 27 };
const lines = (all: string[], look: ParagraphLook | null): Partial<TextElement> => ({
  runs: all.flatMap((line, i): TextRun[] => [...(i > 0 ? [{ text: "", breakLine: true, ...(look ? { paragraph: look } : {}) }] : []), { text: line }]),
  ...(look ? { paragraph: look } : {}),
  label: "List", fontSizePt: 18,
});
const POINTS = ["Revenue grew 24%", "Margin is 18.4%", "Debt fell"];
const openList = (look: ParagraphLook | null = DOT, all = POINTS, change: Partial<TextElement> = {}) =>
  open([slide("Results", [text("List", 4, 1.5, 5, 1.2, { ...lines(all, look), ...change }), shape("Card", 1, 1.5, 2, 1), deck[0].elements.find((el) => el.kind === "table")!])]);
beforeEach(() => openList());

const editor = () => page.getByRole("textbox", { name: "Slide text" });
const tools = () => page.getByRole("toolbar", { name: "Text tools" });
const tool = (name: string) => tools().getByRole("button", { name, exact: true });
async function box(id = "List"): Promise<TextElement> {
  const found = await find(id);
  assert.ok(found.kind === "text");
  return found;
}
/** The saved text: deeper levels further in, ⏎ for a new line in the same paragraph, *bold*. */
const saved = async (id?: string) =>
  paragraphsOf(await box(id)).map(
    ({ look, sign, runs }) =>
      "  ".repeat(look.level ?? 0) + (sign ? `${sign} ` : "") + runs.map(({ run }) => (run.breakLine ? "⏎" : run.bold ? `*${run.text}*` : run.text)).join(""),
  );
/** What can be seen on the slide: the signs and the words. */
const shown = () =>
  canvas()
    .locator("[data-text=List] [data-paragraph]")
    .evaluateAll((all) => all.map((el) => [getComputedStyle(el, "::before").content.replace(/^"|"$/g, "").replace("none", ""), el.textContent].filter(Boolean).join(" ")));

/** The browser tells about another selection a moment after the key. */
async function press(...keys: string[]) {
  for (const key of keys) {
    await pressKeys(key);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))));
  }
}
/** Opens the text and puts the cursor at the start or the end of a paragraph. */
async function cursorAt(paragraph: number, end: "Home" | "End") {
  await onSlide("List").click();
  await press("Enter", "Control+Home");
  for (let i = 0; i < paragraph; i++) await press("ArrowDown");
  await press(end);
}
const type = (letters: string) => page.keyboard.type(letters);
const copyText = (value: string) => page.evaluate((v) => navigator.clipboard.writeText(v), value);

// ---------------------------------------------------------------- Enter, Backspace, Delete

test("Enter makes the next bullet, in the middle of a text too", async () => {
  await cursorAt(0, "End");
  await press("Enter");
  await type("New point");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• New point", "• Margin is 18.4%", "• Debt fell"]);
  await press("Home", "ArrowRight", "ArrowRight", "ArrowRight", "Enter");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• New", "•  point", "• Margin is 18.4%", "• Debt fell"]);
  assert.deepEqual(await shown(), await saved());
});

test("Shift+Enter makes a new line in the same bullet, and Backspace takes it back", async () => {
  await cursorAt(0, "End");
  await press("Shift+Enter");
  await type("against 2025");
  assert.deepEqual((await saved())[0], "• Revenue grew 24%⏎against 2025");
  await press("Home", "Backspace");
  assert.deepEqual((await saved())[0], "• Revenue grew 24%against 2025");
});

test("Backspace at the start takes the bullet away, once more joins the two lines", async () => {
  await cursorAt(1, "Home");
  await press("Backspace");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "Margin is 18.4%", "• Debt fell"]);
  await press("Backspace");
  await type(", ");
  assert.deepEqual(await saved(), ["• Revenue grew 24%, Margin is 18.4%", "• Debt fell"]);
  await press("Control+Home", "Backspace", "Backspace", "Backspace");
  assert.deepEqual((await saved())[0], "Revenue grew 24%, Margin is 18.4%", "nothing is above the first line");
});

test("Delete at the end takes the next bullet up", async () => {
  await cursorAt(1, "End");
  await press("Delete");
  await type("; ");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• Margin is 18.4%; Debt fell"]);
  await press("End", "Delete");
  assert.deepEqual((await saved()).length, 2, "nothing is below the last line");
});

test("deleting and typing over several bullets joins what is left", async () => {
  await cursorAt(0, "Home");
  await press("Control+ArrowRight", "Shift+End", "Shift+ArrowRight", "Control+Shift+ArrowRight", "Delete");
  assert.deepEqual(await saved(), ["• Revenue is 18.4%", "• Debt fell"]);
  await press("Control+z");
  assert.deepEqual(await saved(), POINTS.map((line) => `• ${line}`));
  await type("was ");
  assert.deepEqual(await saved(), ["• Revenue was is 18.4%", "• Debt fell"], "the same letters were selected again");
});

test("all of it deleted, then typed again, is one bullet in the same look", async () => {
  await cursorAt(0, "Home");
  await press("Control+a", "Delete");
  await type("Fresh");
  assert.deepEqual(await saved(), ["• Fresh"]);
});

test("bullets typed without a pause: no letter is lost", async () => {
  await openList(DOT, [""]);
  await onSlide("List").click();
  await press("F2");
  const all = Array.from({ length: 12 }, (_, i) => `Point ${i}: 1${i}.5% growth`);
  for (const [i, line] of all.entries()) {
    if (i > 0) await page.keyboard.press("Enter");
    await type(line);
  }
  assert.deepEqual(await saved(), all.map((line) => `• ${line}`));
});

test("letters that are built from several keys, in a new bullet and over two bullets", async () => {
  const typing = await page.context().newCDPSession(page);
  const build = async (...parts: string[]) => {
    for (const part of parts) await typing.send("Input.imeSetComposition", { text: part, selectionStart: part.length, selectionEnd: part.length });
    await typing.send("Input.insertText", { text: parts.at(-1)! });
  };
  await cursorAt(0, "End");
  await press("Enter");
  await build("d", "do", "đô");
  await type("la");
  assert.deepEqual((await saved()).slice(0, 3), ["• Revenue grew 24%", "• đôla", "• Margin is 18.4%"]);
  await press("Home", "Shift+ArrowDown", "Shift+End");
  await build("n", "ng", "người");
  await press("Enter");
  await type("Next");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• người", "• Next", "• Debt fell"]);
});

test("cut takes the words of several bullets along", async () => {
  await cursorAt(1, "Home");
  await press("Shift+ArrowDown", "Shift+End", "Control+x");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• "]);
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\s+/g, " ").trim(), "Margin is 18.4% Debt fell");
});

// ---------------------------------------------------------------- levels

test("Tab goes one level in, Shift+Tab goes back, and the cursor stays in its place", async () => {
  await cursorAt(1, "Home");
  await press("ArrowRight", "Tab");
  await type("x");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "  • Mxargin is 18.4%", "• Debt fell"]);
  await press("Shift+Tab", "Shift+Tab");
  assert.deepEqual((await saved())[1], "• Mxargin is 18.4%");
  assert.equal(await editor().count(), 1, "Shift+Tab on the first level does not leave the text");
  await press("Control+a", "Tab");
  assert.deepEqual(await saved(), ["  • Revenue grew 24%", "  • Mxargin is 18.4%", "  • Debt fell"]);
});

test("in text without a bullet, Tab is not taken", async () => {
  await openList(null);
  await cursorAt(0, "Home");
  assert.equal(await wasLeftToBrowser("keydown", () => pressKeys("Tab")), true);
  assert.deepEqual(await saved(), POINTS);
});

test("a deeper bullet is further in on the slide, and long text wraps under itself", async () => {
  await openList(DOT, ["Revenue grew 24%", "The company paid back its loan and has no other debt than the one for the new plant in the north"]);
  await cursorAt(0, "End");
  const leftOf = (n: number) =>
    canvas().locator("[data-text=List] [data-paragraph]").nth(n).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector("[data-run]")!);
      const lines = new Map<number, number>();
      for (const { top, left } of range.getClientRects()) lines.set(Math.round(top), Math.min(Math.round(left), lines.get(Math.round(top)) ?? Infinity));
      return [...lines.values()];
    });
  const long = await leftOf(1);
  assert.ok(long.length > 1 && long.every((left) => left === long[0]), `every line starts at the same place: ${long}`);
  const [before] = await leftOf(0);
  await press("Tab");
  const [after] = await leftOf(0);
  const inch = (await boxOf(canvas().locator("[data-text=List]"))).width / 5;
  near(after - before, inch / 2, 2, "36 pt further in");
});

// ---------------------------------------------------------------- numbers and signs

test("numbers follow while the user types", async () => {
  await openList(NUMBER);
  await cursorAt(0, "End");
  await press("Enter");
  assert.deepEqual(await shown(), ["1. Revenue grew 24%", "2.", "2. Margin is 18.4%", "3. Debt fell"], "an empty one is not counted yet");
  await type("New");
  assert.deepEqual(await shown(), ["1. Revenue grew 24%", "2. New", "3. Margin is 18.4%", "4. Debt fell"]);
  await press("Escape");
  assert.deepEqual(await shown(), await saved());
});

test("an empty bullet shows its sign only while the user types", async () => {
  await cursorAt(2, "End");
  await press("Enter");
  assert.deepEqual((await shown()).at(-1), "•");
  await press("Escape");
  assert.deepEqual((await shown()).length, 4);
  assert.deepEqual((await shown()).at(-1), "");
});

test("the sign has the size, the weight and the color of the first word, and its place left of the words", async () => {
  await openList(DOT, ["Plain", "x"], { runs: [{ text: "Big", fontSizePt: 36, bold: true, color: "DC2626" }, { text: "", breakLine: true, paragraph: { ...DOT, bullet: { sign: "✓", hangPt: 22.5, color: "15803D" } } }, { text: "small" }] });
  const looks = await canvas().locator("[data-text=List] [data-paragraph]").evaluateAll((all) =>
    all.map((el) => {
      const { fontSize, fontWeight, color, left } = getComputedStyle(el, "::before");
      return [Math.round(parseFloat(fontSize)), fontWeight, color, Math.round(parseFloat(left))];
    }),
  );
  assert.deepEqual(looks, [[48, "700", "rgb(220, 38, 38)", -30], [24, "400", "rgb(21, 128, 61)", -30]]);
});

test("in a centered bullet that wraps, both lines are centered beside the room for the sign, as in PowerPoint", async () => {
  await openList(DOT, ["A longer centered bullet with so many words that it wraps to a second line of the box"], { align: "center" });
  const middles = await canvas().locator("[data-text=List] [data-run]").evaluate((el) => {
    const box = el.closest("[data-text]")!.getBoundingClientRect();
    const inch = box.width / 5;
    // The browser also counts the space where a line wraps
    return [...el.getClientRects()].filter(({ width }) => width > inch / 4).map(({ left, right }) => ((left + right) / 2 - box.left) / inch);
  });
  assert.ok(middles.length >= 2, `${middles}`);
  // The room is 22.5 pt, so the middle of what is left is 0.156 inch to the right of the middle of the box
  for (const middle of middles) near(middle, 2.5 + 22.5 / 144, 0.06, "the middle of a line");
});

// ---------------------------------------------------------------- the buttons

test("the bullet button works on the lines that are selected, and takes the bullets away again", async () => {
  await openList(null);
  await cursorAt(1, "Home");
  await tool("Bullets").click();
  assert.deepEqual(await saved(), ["Revenue grew 24%", "• Margin is 18.4%", "Debt fell"]);
  assert.equal(await tool("Bullets").getAttribute("aria-pressed"), "true");
  await type("The ");
  assert.deepEqual((await saved())[1], "• The Margin is 18.4%", "the typing goes on in the same place");
  await press("Control+a");
  await tool("Bullets").click();
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• The Margin is 18.4%", "• Debt fell"], "mixed: all get one");
  await tool("Numbers").click();
  assert.deepEqual(await saved(), ["1. Revenue grew 24%", "2. The Margin is 18.4%", "3. Debt fell"]);
  await tool("Numbers").click();
  assert.deepEqual(await saved(), ["Revenue grew 24%", "The Margin is 18.4%", "Debt fell"]);
});

test("the side panel gives a selected text box bullets, in one Undo step", async () => {
  await openList(null);
  await onSlide("List").click();
  await page.getByRole("button", { name: "Toggle numbers" }).click();
  assert.deepEqual(await saved(), ["1. Revenue grew 24%", "2. Margin is 18.4%", "3. Debt fell"]);
  await page.getByRole("button", { name: "Toggle bullets" }).click();
  assert.deepEqual((await saved())[2], "• Debt fell");
  await undoButton().click();
  await undoButton().click();
  assert.deepEqual(await saved(), POINTS);
  assert.deepEqual(await selected(), ["List"]);
});

test("bold over two bullets keeps the bullets, and the words stay selected", async () => {
  await cursorAt(0, "Home");
  await press("Shift+ArrowDown", "Shift+End", "Control+b");
  assert.deepEqual(await saved(), ["• *Revenue grew 24%*", "• *Margin is 18.4%*", "• Debt fell"]);
  await press("Control+b");
  assert.deepEqual(await saved(), POINTS.map((line) => `• ${line}`));
});

// ---------------------------------------------------------------- paste

test("lines from Word become bullets, without a second sign, and numbers stay", async () => {
  await cursorAt(0, "End");
  await press("Enter");
  await copyText("•\tOne of 5\r\n•\tTwo\r\n");
  await press("Control+v");
  await type("!");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• One of 5", "• Two!", "• Margin is 18.4%", "• Debt fell"]);
  await copyText("1.\tThree");
  await press("Enter", "Control+v");
  assert.deepEqual((await saved())[3], "• 1.\tThree");
});

test("a list from outside becomes a new text box with bullets", async () => {
  await page.mouse.click(...(await (async () => {
    const { right, bottom } = await boxOf(onSlide("List"));
    return [right + 60, bottom + 60] as [number, number];
  })()));
  await copyText("•\tOne\r\n•\tTwo");
  await press("Control+v");
  const added = (await slides())[0].elements.filter((el): el is TextElement => el.kind === "text" && el.id !== "List");
  assert.equal(added.length, 1);
  assert.deepEqual(paragraphsOf(added[0]).map(({ sign, runs }) => [sign, runs.map(({ run }) => run.text).join("")]), [["•", "One"], ["•", "Two"]]);
});

// ---------------------------------------------------------------- Undo

test("Undo goes back over Enter, step by step, and the cursor goes to the place of the change", async () => {
  await cursorAt(0, "End");
  await type(" up");
  await press("Enter");
  await type("New point");
  await press("Control+z");
  assert.deepEqual((await saved()).slice(0, 2), ["• Revenue grew 24% up", "• "]);
  await type("Other");
  assert.deepEqual((await saved()).slice(0, 3), ["• Revenue grew 24% up", "• Other", "• Margin is 18.4%"], "the cursor is in the empty bullet");
  await press("Control+z", "Control+z", "Control+z");
  assert.deepEqual(await saved(), POINTS.map((line) => `• ${line}`));
  assert.equal(await editor().count(), 1, "the user still types");
  await press("Control+y");
  assert.deepEqual((await saved())[0], "• Revenue grew 24% up");
});

test("Undo takes back what was typed at one place, not at the place before", async () => {
  await cursorAt(0, "End");
  await type("!");
  await press("ArrowDown", "End");
  await type("?");
  await press("Control+z");
  assert.deepEqual(await saved(), ["• Revenue grew 24%!", "• Margin is 18.4%", "• Debt fell"]);
});

test("a new text box that is empty in the end goes away, also after Enter and more", async () => {
  await page.getByRole("button", { name: "Add text box" }).click();
  await type("One");
  await press("Enter");
  await type("Two");
  await press("ArrowUp", "Control+a", "Delete", "Escape");
  assert.deepEqual((await slides())[0].elements.filter((el) => el.kind === "text").map((el) => el.id), ["List"]);
});

test("the box grows with its bullets", async () => {
  const before = await box();
  await cursorAt(2, "End");
  for (let i = 0; i < 4; i++) {
    await press("Enter");
    await type(`More ${i}`);
  }
  assert.ok((await box()).h > before.h + 0.5, `${(await box()).h}`);
});

// ---------------------------------------------------------------- what must not go wrong

test("words that are dragged to another bullet are never lost", async () => {
  await cursorAt(0, "Home");
  await press("Shift+ArrowDown", "Shift+End");
  const middleOf = (n: number, part: number) =>
    canvas().locator("[data-text=List] [data-run]").nth(n).evaluate((el, share) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return [left + width * share, top + height / 2] as [number, number];
    }, part);
  await page.mouse.move(...(await middleOf(0, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await middleOf(2, 0.6)), { steps: 8 });
  await page.mouse.move(...(await middleOf(2, 0.99)), { steps: 3 });
  await page.mouse.up();
  await press("Escape");
  const all = (await saved()).join(" ");
  for (const words of ["Revenue grew 24%", "Margin is 18.4%", "Debt"]) assert.ok(all.includes(words), `${words} in ${all}`);
});

test("a deck saved before bullets had levels opens with the same bullets, and can be changed", async () => {
  const old = { ...text("List", 4, 1.5, 5, 0.6, lines(["Revenue grew 24%", "against 2025"], null)), bullet: "bullet", isList: true };
  await open([slide("Results", [old as TextElement, shape("Card", 1, 1.5, 2, 1)])]);
  assert.deepEqual(await shown(), ["• Revenue grew 24%against 2025"]);
  assert.deepEqual(await saved(), ["• Revenue grew 24%⏎against 2025"]);
  assert.equal(await undoButton().isDisabled(), true);
  await cursorAt(0, "End");
  await press("Enter");
  await type("Next");
  assert.deepEqual(await saved(), ["• Revenue grew 24%", "• Next⏎against 2025"]);
});
