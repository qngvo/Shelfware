import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import type { SlideElement, TextElement, TextRun } from "../../lib/converter/types.ts";
import { at, boxOf, canvas, deck, dragBy, find, onSlide, open, page, press as pressKeys, selected, settled, shape, slide, slides, stage, text, undoButton, wasLeftToBrowser, zoomTo } from "./zoomed-app.ts";

/** How words in a text box look: the keys, the toolbar above the text, and the side panel. In the full app with its real look. */

const SENTENCE = "Revenue grew 24% in 2026";
const table = deck[0].elements.find((el) => el.kind === "table")!;
beforeEach(() =>
  open([
    slide("Results", [
      text("Sentence", 4, 1.5, 5, 0.4, { runs: [{ text: SENTENCE }], label: SENTENCE, fontSizePt: 18 }),
      text("Lines", 4, 3, 2.2, 0.6, { runs: [{ text: "Net debt fell because the company paid back its loan" }], label: "Lines", fontSizePt: 12, lineSpacingPt: 16 }),
      text("Bullet", 9, 3, 3, 0.3, { runs: [{ text: "First " }, { text: "point", hyperlink: "https://example.com" }], label: "Bullet", paragraph: { bullet: { sign: "•", hangPt: 14 }, leftPt: 14 } }),
      shape("Card", 1, 1.5, 2, 1),
      table,
    ]),
    slide("Team", [shape("Photo", 1, 1, 2, 2)]),
  ]),
);

const tools = () => page.getByRole("toolbar", { name: "Text tools" });
const tool = (name: string) => tools().getByRole("button", { name, exact: true });
const sizeField = () => tools().getByRole("textbox", { name: "Font size" });
const editor = () => page.getByRole("textbox", { name: "Slide text" });
const isPressed = async (name: string) => (await tool(name).getAttribute("aria-pressed")) === "true";
const undo = () => undoButton().click();

async function box(id = "Sentence"): Promise<TextElement> {
  const found = await find(id);
  assert.ok(found.kind === "text");
  return found;
}
/** The text with marks: *bold*, /italic/, _underline_, ~strike~. */
const marked = (runs: TextRun[]) =>
  runs
    .map((r) => {
      if (r.breakLine && !r.text) return "⏎";
      const marks = [r.bold && "*", r.italic && "/", r.underline && "_", r.strike && "~"].filter(Boolean) as string[];
      return marks.join("") + r.text + marks.reverse().join("");
    })
    .join("");
const words = async (id?: string) => marked((await box(id)).runs);
const chosen = () => page.evaluate(() => String(getSelection()));

/** The browser tells about another selection a moment after the key. */
async function press(...keys: string[]) {
  await pressKeys(...keys);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))));
}

/** Double-clicks a word on the slide. */
async function pickWord(word: string) {
  const place = await canvas()
    .getByText(word)
    .first()
    .evaluate((el, w) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const at = (walker.currentNode.textContent ?? "").indexOf(w);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(walker.currentNode, at);
        range.setEnd(walker.currentNode, at + w.length);
        const { left, top, width, height } = range.getBoundingClientRect();
        return [left + width / 2, top + height / 2] as [number, number];
      }
      return null;
    }, word);
  assert.ok(place, `${word} is not there`);
  await page.mouse.dblclick(...place);
  await editor().waitFor();
}

// ---------------------------------------------------------------- the keys

test("Ctrl+B makes only the selected figure bold, and the next key works on the same figure", async () => {
  await pickWord("24%");
  assert.equal(await chosen(), "24%");
  await press("Control+b");
  assert.equal(await words(), "Revenue grew *24%* in 2026");
  assert.equal(await chosen(), "24%");
  await press("Control+i", "Control+u");
  assert.equal(await words(), "Revenue grew */_24%_/* in 2026");
  await press("Control+b");
  assert.equal(await words(), "Revenue grew /_24%_/ in 2026");
});

test("a second double-click in the same text takes the full figure too, without the space after it", async () => {
  await open([slide("Results", [text("Deal", 4, 1.5, 6, 0.4, { runs: [{ text: "EBITDA of $18.4M from self-serve sales" }], label: "Deal", fontSizePt: 18 }), shape("Card", 1, 1.5, 2, 1)])]);
  await pickWord("EBITDA");
  await pickWord("$18.4M");
  assert.equal(await chosen(), "$18.4M");
  await pickWord("self-serve");
  await press("Control+b");
  assert.equal(await words("Deal"), "EBITDA of $18.4M from *self-serve* sales");
});

test("typing goes on after a change, in the new look", async () => {
  await pickWord("24%");
  await press("Control+b");
  await page.keyboard.type("31%");
  assert.equal(await words(), "Revenue grew *31%* in 2026");
  await press("Escape");
  assert.deepEqual(await selected(), ["Revenue grew 31% in 2026"]);
});

test("with the cursor inside a word, the word changes", async () => {
  await pickWord("grew");
  await press("ArrowLeft", "ArrowRight", "ArrowRight", "Control+b");
  assert.equal(await words(), "Revenue *grew* 24% in 2026");
  // The cursor is still there
  await page.keyboard.type("X");
  assert.equal(await words(), "Revenue *grXew* 24% in 2026");
});

test("with the cursor at the end, only what is typed next gets the look", async () => {
  await pickWord("2026");
  await press("End", "Control+b");
  assert.equal(await words(), SENTENCE);
  assert.equal(await isPressed("Bold"), true);
  await page.keyboard.type(" and 2027");
  assert.equal(await words(), `${SENTENCE}* and 2027*`);
  await press("Control+b");
  await page.keyboard.type(" too");
  assert.equal(await words(), `${SENTENCE}* and 2027* too`);
});

test("a look for the next letter is forgotten when the cursor goes somewhere else", async () => {
  await pickWord("2026");
  await press("End", "Control+b", "Home");
  assert.equal(await isPressed("Bold"), false);
  await page.keyboard.type("Net ");
  assert.equal(await words(), `Net ${SENTENCE}`);
});

test("letters that are built from several keys get the look too, as in Vietnamese", async () => {
  await pickWord("2026");
  await press("End", "Control+b");
  const typing = await page.context().newCDPSession(page);
  for (const part of ["d", "do", "đô"]) await typing.send("Input.imeSetComposition", { text: part, selectionStart: part.length, selectionEnd: part.length });
  await typing.send("Input.insertText", { text: "đô" });
  assert.equal(await words(), `${SENTENCE}*đô*`);
  await page.keyboard.type("la");
  assert.equal(await words(), `${SENTENCE}*đôla*`);
});

test("Undo right after a change keeps the same words selected, and so does Redo", async () => {
  await pickWord("24%");
  await press("Control+b", "Control+z");
  assert.equal(await words(), SENTENCE);
  assert.equal(await chosen(), "24%");
  await press("Control+y");
  assert.equal(await words(), "Revenue grew *24%* in 2026");
  await press("Control+z", "Control+i");
  assert.equal(await words(), "Revenue grew /24%/ in 2026");
});

test("Undo while typing still takes back letters first", async () => {
  await pickWord("24%");
  await page.keyboard.type("9");
  await press("Control+z");
  assert.equal(await words(), SENTENCE);
  assert.equal(await editor().count(), 1);
});

test("bullets, links and line breaks stay when a part of the text changes", async () => {
  await pickWord("point");
  await press("Control+a", "Control+b");
  const { runs, paragraph } = await box("Bullet");
  assert.deepEqual([marked(runs), paragraph, runs.at(-1)?.hyperlink], ["*First **point*", { bullet: { sign: "•", hangPt: 14 }, leftPt: 14 }, "https://example.com"]);
  await press("End", "Enter");
  await page.keyboard.type("next");
  await press("Control+a", "Control+i");
  assert.equal((await words("Bullet")).replaceAll(/[*/]/g, ""), "First point⏎next");
});

// ---------------------------------------------------------------- the toolbar

test("the toolbar changes the selected words, and the words stay selected", async () => {
  await pickWord("24%");
  await tool("Bold").click();
  await tool("Strikethrough").click();
  assert.equal(await words(), "Revenue grew *~24%~* in 2026");
  assert.equal(await chosen(), "24%");
  await sizeField().fill("28");
  await press("Enter");
  await tool("Larger text").click();
  await tool("Font").click();
  await page.getByRole("menuitem", { name: "Verdana", exact: true }).click();
  await tool("Text color").click();
  await page.getByRole("menuitem", { name: "Color DBEAFE" }).click();
  const { runs, fontSizePt, fontFace, color } = await box();
  assert.deepEqual([runs[1].text, runs[1].fontSizePt, runs[1].fontFace, runs[1].color], ["24%", 29, "Verdana", "DBEAFE"]);
  assert.deepEqual([runs[0].fontSizePt ?? fontSizePt, runs[0].fontFace ?? fontFace, runs[0].color ?? color], [18, "Georgia", "111111"]);
  await page.keyboard.type("31%");
  assert.equal((await box()).runs[1].text, "31%");
});

test("the toolbar shows the look of the words, and nothing where they differ", async () => {
  await pickWord("24%");
  await press("Control+b");
  await sizeField().fill("28");
  await press("Enter");
  assert.deepEqual([await isPressed("Bold"), await sizeField().inputValue()], [true, "28"]);
  await press("Control+a");
  assert.deepEqual([await isPressed("Bold"), await sizeField().inputValue()], [false, ""]);
  await press("Home", "ArrowRight");
  assert.equal(await sizeField().inputValue(), "18");
});

test("Esc in the size field goes back to the text, so Delete deletes a word and not the text box", async () => {
  await pickWord("24%");
  await sizeField().click();
  await page.keyboard.type("44");
  await press("Escape", "Delete");
  assert.equal(await words(), "Revenue grew  in 2026");
});

test("a click beside the text ends the typing, also from a field of the toolbar", async () => {
  await pickWord("24%");
  await sizeField().click();
  await page.mouse.click(...(await at(12.8, 6.9)));
  await settled(); // The typing ends with the next drawing, some milliseconds later
  assert.equal(await editor().count(), 0);
  assert.equal(await tools().count(), 0);
  assert.deepEqual(await selected(), []);
  await onSlide("Card").click();
  await press("Delete");
  assert.equal((await slides())[0].elements.length, 4);
});

test("the toolbar is above the text while the user types, and its tools for the full box change the full box", async () => {
  await pickWord("24%");
  const [bar, sentence] = [await boxOf(tools()), await boxOf(canvas().locator("[data-text=Sentence]"))];
  assert.ok(bar.bottom < sentence.top && sentence.top - bar.bottom < 30, `${bar.bottom} ${sentence.top}`);
  await tool("Align center").click();
  await tool("Vertical alignment").click();
  await page.getByRole("menuitem", { name: "Middle" }).click();
  await tool("Line spacing").click();
  await page.getByRole("menuitem", { name: "1.5" }).click();
  const { runs, align, valign, lineSpacingPt } = await box();
  assert.deepEqual([marked(runs), align, valign, lineSpacingPt], [SENTENCE, "center", "middle", 32.4]);
  assert.equal(await chosen(), "24%");
});

const spacingButton = () => tools().getByRole("button", { name: "Line spacing" });
const spacingField = () => page.getByRole("menu", { name: "Line spacing" }).getByRole("textbox", { name: "Line spacing" });

test("the toolbar shows the line spacing that the text has, before anything is changed", async () => {
  // 16 points for letters of 12: 1.11 times single spacing
  await pickWord("debt");
  assert.equal(await spacingButton().innerText(), "1.11");
  await spacingButton().click();
  assert.equal(await spacingField().inputValue(), "1.11");
  assert.equal(await page.getByText("16 pt in PowerPoint").count(), 1);
  assert.equal((await box("Lines")).lineSpacingPt, 16);
});

test("any line spacing can be typed, with a point or a comma, and the words stay selected", async () => {
  await pickWord("debt");
  await spacingButton().click();
  await spacingField().fill("1.35");
  await press("Enter");
  assert.equal((await box("Lines")).lineSpacingPt, 19.44);
  assert.equal(await spacingButton().innerText(), "1.35");
  assert.equal(await chosen(), "debt");
  await spacingButton().click();
  await spacingField().fill("1,2");
  await press("Enter");
  assert.equal((await box("Lines")).lineSpacingPt, 17.28);
  await undo();
  assert.equal((await box("Lines")).lineSpacingPt, 19.44);
});

test("after a spacing is chosen from the list, the keys belong to the words again", async () => {
  await pickWord("debt");
  await spacingButton().click();
  await page.getByRole("menuitem", { name: "2.0" }).click();
  await page.keyboard.type("loan");
  assert.match(await words("Lines"), /^Net loan fell/);
  assert.equal((await box("Lines")).lineSpacingPt, 28.8);
});

test("typing no number, or the number that is there, changes nothing", async () => {
  for (const typed of ["", "abc", "1.11"]) {
    await pickWord("debt");
    await spacingButton().click();
    await spacingField().fill(typed);
    await press("Enter", "Escape", "Escape");
  }
  assert.equal((await box("Lines")).lineSpacingPt, 16);
  assert.equal(await undoButton().isDisabled(), true);
});

test("the list marks the spacing that the text has, and several objects show it only if it is the same", async () => {
  await pickWord("debt");
  await spacingButton().click();
  await page.getByRole("menuitem", { name: "1.5" }).click();
  await spacingButton().click();
  assert.deepEqual(await page.getByRole("menu", { name: "Line spacing" }).locator("[aria-current]").allInnerTexts(), ["1.5"]);
  await press("Escape", "Escape");
  await onSlide(SENTENCE).click();
  await onSlide("Lines").click({ modifiers: ["Shift"] });
  assert.equal(await spacingButton().innerText(), "–");
  await spacingButton().click();
  await spacingField().fill("1.1");
  await press("Enter");
  assert.deepEqual([(await box()).lineSpacingPt, (await box("Lines")).lineSpacingPt], [23.76, 15.84]);
  assert.equal(await spacingButton().innerText(), "1.1");
});

test("the toolbar does not cover the neighbors of a text box that is only selected: the side panel has its tools", async () => {
  await onSlide(SENTENCE).click();
  assert.equal(await tools().count(), 0);
  await onSlide("Lines").click({ modifiers: ["Shift"] });
  assert.equal(await tools().count(), 1);
  // It steps aside while the user drags
  const { left, top } = await boxOf(onSlide(SENTENCE));
  await dragBy([left + 20, top + 8], 60, 40, { during: async () => assert.equal(await tools().count(), 0) });
  assert.equal(await tools().count(), 1);
});

test("shapes alone have no text tools, and a table has its own", async () => {
  await onSlide("Card").click();
  assert.equal(await tools().count(), 0);
  await onSlide("Table").click({ position: { x: 20, y: 10 } });
  assert.equal(await tools().count(), 0);
  assert.equal(await page.getByRole("toolbar", { name: "Table tools" }).count(), 1);
});

test("zoomed in, the toolbar stays in the slide area and does not cover the side panel", async () => {
  await zoomTo(400);
  // A short text, close to the right edge of the area
  await canvas().getByText("First").first().evaluate((el) => el.scrollIntoView({ block: "center", inline: "end" }));
  await settled();
  await pickWord("First");
  await settled();
  const [bar, area] = [await boxOf(tools()), await boxOf(stage())];
  assert.ok(bar.left >= area.left && bar.right <= area.right, `${bar.left}-${bar.right} in ${area.left}-${area.right}`);
});

// ---------------------------------------------------------------- the side panel

test("the side panel changes the selected words while the user types", async () => {
  await pickWord("24%");
  await page.getByRole("button", { name: "Toggle bold" }).click();
  assert.equal(await words(), "Revenue grew *24%* in 2026");
  assert.equal(await chosen(), "24%");
  await page.locator("#inspector-font-size").click();
  await press("Control+a");
  await page.keyboard.type("30");
  await press("Enter");
  await page.locator("#inspector-font").selectOption("Verdana");
  const { runs, fontSizePt } = await box();
  assert.deepEqual([runs[1].text, runs[1].fontSizePt, runs[1].fontFace, fontSizePt], ["24%", 30, "Verdana", 18]);
  assert.equal(await page.locator("#inspector-font-size").inputValue(), "30");
  assert.equal(await editor().count(), 1);
});

test("a size that is half typed for some words goes to those words, also when the user clicks another object", async () => {
  await pickWord("24%");
  await page.locator("#inspector-font-size").click();
  await press("Control+a");
  await page.keyboard.type("30");
  await onSlide("Lines").click();
  assert.deepEqual((await box()).runs.map((run) => run.fontSizePt), [undefined, 30, undefined]);
  assert.deepEqual([(await box()).fontSizePt, (await box("Lines")).fontSizePt], [18, 12]);
  assert.deepEqual([await editor().count(), await selected()], [0, ["Lines"]]);
});

test("the side panel shows mixed text as mixed, and one number makes it the same", async () => {
  await pickWord("24%");
  await sizeField().fill("30");
  await press("Enter", "Escape");
  assert.equal(await page.locator("#inspector-font-size").inputValue(), "");
  await page.locator("#inspector-font-size").click();
  await page.keyboard.type("20");
  await press("Enter");
  assert.deepEqual((await box()).runs.map((run) => run.fontSizePt), [20]);
});

test("in the Compare view the side panel still changes the text box", async () => {
  await onSlide(SENTENCE).click();
  await page.getByText("Compare", { exact: true }).click();
  await page.getByRole("button", { name: "Toggle bold" }).click();
  assert.equal(await words(), `*${SENTENCE}*`);
});

// ---------------------------------------------------------------- full boxes, several objects, tables

test("the keys work on a selected text box, and each one is one step for Undo", async () => {
  await onSlide(SENTENCE).click();
  await press("Control+b", "Control+Shift+>", "Control+e");
  const now = await box();
  assert.deepEqual([now.bold, now.fontSizePt, now.align], [true, 20, "center"]);
  await undo();
  assert.equal((await box()).align, "left");
  await undo();
  assert.equal((await box()).fontSizePt, 18);
  await undo();
  assert.equal(await words(), SENTENCE);
  assert.equal(await undoButton().isDisabled(), true);
});

test("a held key for the size is one step", async () => {
  await onSlide(SENTENCE).click();
  for (let i = 0; i < 6; i++) await press("Control+Shift+>");
  assert.equal((await box()).fontSizePt, 40);
  await undo();
  assert.equal((await box()).fontSizePt, 18);
});

test("without text, the keys stay with the browser", async () => {
  await onSlide("Card").click();
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+e")), true);
  await onSlide(SENTENCE).click();
  assert.equal(await wasLeftToBrowser("keydown", () => press("Control+e")), false);
});

test("several objects change at once, the table too, and one Undo takes it back", async () => {
  await onSlide(SENTENCE).click();
  await onSlide("Card").click({ modifiers: ["Shift"] });
  await onSlide("Table").click({ modifiers: ["Shift"], position: { x: 20, y: 10 } });
  assert.equal(await sizeField().inputValue(), "");
  await sizeField().fill("14");
  await press("Enter");
  const sizes = async () => {
    const cells = (await find("Table")) as Extract<SlideElement, { kind: "table" }>;
    return [(await box()).fontSizePt, ...new Set(cells.rows.flat().map((c) => c.runs[0].fontSizePt ?? c.fontSizePt))];
  };
  assert.deepEqual(await sizes(), [14, 14]);
  assert.equal(await sizeField().inputValue(), "14");
  await undo();
  assert.deepEqual(await sizes(), [18, 12]);
  assert.equal(await undoButton().isDisabled(), true);
});

test("in table cells the new keys work too", async () => {
  const cell = canvas().locator('td[data-cell="0,1"]');
  await cell.click();
  await cell.click();
  await press("Control+Shift+>", "Control+r");
  const now = (await find("Table")) as Extract<SlideElement, { kind: "table" }>;
  const [first, second] = now.rows[0];
  assert.deepEqual([second.runs[0].fontSizePt, second.align, first.align], [14, "right", "left"]);
});

// ---------------------------------------------------------------- the box around the text

test("bigger text gets a higher box and wider lines, in the same step", async () => {
  const before = await box("Lines");
  await onSlide("Lines").click();
  await page.locator("#inspector-font-size").click();
  await press("Control+a");
  await page.keyboard.type("24");
  await press("Enter");
  const now = await box("Lines");
  assert.equal(now.lineSpacingPt, 32);
  const drawn = await boxOf(onSlide("Lines"));
  const [, top] = await at(0, now.y);
  const [, bottom] = await at(0, now.y + now.h);
  assert.ok(now.h > before.h && Math.abs(drawn.height - (bottom - top)) < 2, `${now.h} high, drawn ${drawn.height} of ${bottom - top}`);
  await undo();
  assert.deepEqual(await box("Lines"), before);
});

test("one big word in a line makes room too, and typing after it keeps the room", async () => {
  await pickWord("debt");
  await sizeField().fill("36");
  await press("Enter");
  const { h, lineSpacingPt } = await box("Lines");
  assert.equal(lineSpacingPt, 48);
  assert.ok(h > 1.5, `${h}`);
  await page.keyboard.type("loan");
  assert.ok((await box("Lines")).h >= h);
});

// ---------------------------------------------------------------- a new text box

test("a new text box takes a look before the first letter", async () => {
  await page.getByRole("button", { name: "Add text box" }).click();
  await editor().waitFor();
  await press("Control+b");
  await sizeField().fill("30");
  await press("Enter");
  await page.keyboard.type("Net debt");
  const added = (await slides())[0].elements.at(-1);
  assert.ok(added?.kind === "text");
  assert.deepEqual([marked(added.runs), added.runs[0].fontSizePt, added.bold], ["*Net debt*", 30, true]);
});

test("a new text box that stays empty still goes away, also after a look was chosen", async () => {
  await page.getByRole("button", { name: "Add text box" }).click();
  await editor().waitFor();
  await press("Control+b", "Escape");
  assert.equal((await slides())[0].elements.length, 5);
  assert.equal(await undoButton().isDisabled(), true);
});
