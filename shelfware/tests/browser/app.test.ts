import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { ImageElement, SlideData, SlideElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** The full app, used with a real mouse and keyboard: side panel, Undo, keys and saving. */

const text = (id: string, y: number, change: Partial<TextElement> = {}): TextElement => ({
  id, kind: "text", x: 1, y, w: 5, h: 0.5, zIndex: 1, runs: [{ text: id, fontSizePt: 18, fontFace: "Arial" }], label: id,
  align: "left", valign: "top", fontFace: "Arial", fontSizePt: 18, color: "111111", ...change,
});
const picture: ImageElement = {
  id: "logo", kind: "image", x: 8, y: 1, w: 2, h: 1, zIndex: 1, alt: "Logo", label: "Logo", objectFit: "fill",
  dataUrl: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='100'><rect width='200' height='100' fill='orange'/></svg>",
};
const slide = (id: string, elements: SlideElement[]): SlideData => ({ id, index: 0, title: id, background: { color: "FFFFFF" }, elements });
const deck: SlideData[] = [
  slide("Cover", [text("Title", 1), text("Label", 3), text("Corner", 0, { x: 0, y: 6.9, w: 0.2 }), picture]),
  slide("Growth", [
    text("Heading", 1),
    {
      id: "chart", kind: "chart", x: 1, y: 2, w: 6, h: 3, zIndex: 1, label: "Revenue chart", chartType: "col", title: "Revenue", categories: ["FY24", "FY25"],
      series: [{ name: "Revenue", values: [48.6, 57.9], color: "1D4ED8" }], showLegend: false, showDataLabels: true,
    },
  ]),
  slide("Team", [text("People", 1)]),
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
  await onSlide("Title").waitFor();
});

/** An object on the slide that the user works on, not on the small slides at the left. */
const onSlide = (label: string) => page.getByTestId("pptx-slide-canvas").locator(`[role=button][aria-label$=": ${label}"]`);
const field = (name: string) => page.locator(`#inspector-${name}`);
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
const goToSlide = (title: string) => page.getByRole("button", { name: new RegExp(`^Select slide \\d+: ${title}`) }).click();
const shownSlide = () => page.locator('[aria-label^="Select slide "][aria-current=true]').getAttribute("aria-label");
const selected = () => page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")));
const slides = () => page.evaluate(() => window.shelfware.slidesNow());
async function find(id: string): Promise<SlideElement> {
  const found = (await slides()).flatMap((s) => s.elements).find((el) => el.id === id);
  assert.ok(found, `${id} is gone`);
  return found;
}
async function textBox(id: string): Promise<TextElement> {
  const found = await find(id);
  assert.ok(found.kind === "text");
  return found;
}
async function typeIn(name: string, value: string) {
  await field(name).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type(value);
}

// ---------------------------------------------------------------- number fields

test("typing 24 as the font size gives 24", async () => {
  await onSlide("Title").click();
  await typeIn("font-size", "24");
  await page.keyboard.press("Enter");
  const { fontSizePt, runs } = await textBox("Title");
  assert.deepEqual([fontSizePt, runs[0].fontSizePt], [24, 24]);
});

test("a number that is not finished changes nothing yet, and counts when the user clicks the slide", async () => {
  await onSlide("Title").click();
  await typeIn("font-size", "2");
  assert.equal((await textBox("Title")).fontSizePt, 18);
  await page.keyboard.type("4");
  await page.getByTestId("pptx-slide-canvas").click({ position: { x: 700, y: 500 } });
  assert.equal((await textBox("Title")).fontSizePt, 24);
});

test("a number goes to the object it was typed for, also when the user clicks another object", async () => {
  await onSlide("Title").click();
  await typeIn("font-size", "30");
  await onSlide("Label").click();
  assert.deepEqual([(await textBox("Title")).fontSizePt, (await textBox("Label")).fontSizePt], [30, 18]);
  assert.equal(await field("font-size").inputValue(), "18");
});

test("an emptied field changes nothing", async () => {
  await onSlide("Title").click();
  for (const name of ["font-size", "w"]) {
    await field(name).click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Tab");
  }
  const { fontSizePt, w } = await textBox("Title");
  assert.deepEqual([fontSizePt, w], [18, 5]);
  assert.equal(await field("w").inputValue(), "5");
});

test("Esc takes back what was typed", async () => {
  await onSlide("Title").click();
  await typeIn("font-size", "44");
  await page.keyboard.press("Escape");
  assert.equal((await textBox("Title")).fontSizePt, 18);
  assert.deepEqual(await selected(), ["Select text: Title"]);
});

test("a width can be cleared and typed again", async () => {
  await onSlide("Title").click();
  await field("w").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  assert.equal((await textBox("Title")).w, 3);
});

test("the arrow keys and the small arrows in a number field change the number at once", async () => {
  await onSlide("Title").click();
  await field("font-size").click();
  await page.keyboard.press("ArrowUp");
  assert.equal((await textBox("Title")).fontSizePt, 18.5);
  await field("font-size").evaluate((input: HTMLInputElement) => {
    // What a click on the small arrow does: the number changes without a typed letter
    input.stepUp();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal((await textBox("Title")).fontSizePt, 19);
});

// ---------------------------------------------------------------- keys after the side panel

test("after a font is picked with the mouse, the keys belong to the slide again", async () => {
  await onSlide("Title").click();
  await field("font").click();
  await field("font").selectOption("Georgia");
  assert.equal((await textBox("Title")).fontFace, "Georgia");
  await page.keyboard.press("ArrowDown");
  const moved = await textBox("Title");
  assert.equal(moved.fontFace, "Georgia");
  assert.ok(moved.y > 1);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  assert.equal((await textBox("Title")).fontFace, "Arial");
});

test("Ctrl+Z takes back a font that was picked with the keyboard, and the list keeps the focus", async () => {
  await onSlide("Title").click();
  await field("font").focus();
  await field("font").selectOption("Georgia");
  await page.keyboard.press("Control+z");
  assert.equal((await textBox("Title")).fontFace, "Arial");
  assert.equal(await field("font").evaluate((el) => el === document.activeElement), true);
});

test("Ctrl+Z takes back a number that was just set", async () => {
  await onSlide("Title").click();
  await field("font-size").click();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+z");
  assert.equal((await textBox("Title")).fontSizePt, 18);
});

test("Delete works after a color was chosen", async () => {
  await onSlide("Title").click();
  await field("text-color").focus();
  await page.keyboard.press("Delete");
  assert.equal((await slides())[0].elements.some((el) => el.id === "Title"), false);
});

test("Delete in a text field of the side panel deletes a letter, not the object", async () => {
  await goToSlide("Growth");
  await onSlide("Revenue chart").click();
  await field("chart-title").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  const chart = await find("chart");
  assert.equal(chart.kind === "chart" && chart.title, "Revenu");
});

test("after the edge of a panel was dragged, the arrow keys move the object", async () => {
  await onSlide("Title").click();
  const edge = page.getByRole("separator", { name: "Resize layers panel" });
  await edge.focus(); // a mouse press on it does this
  await edge.dispatchEvent("pointerdown", { button: 0, clientX: 900 });
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup")));
  await page.keyboard.press("ArrowDown");
  assert.ok((await textBox("Title")).y > 1);
});

test("the arrow keys on the edge of a panel change the panel, not the object", async () => {
  await onSlide("Title").click();
  await page.getByRole("separator", { name: "Resize layers panel" }).focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal((await textBox("Title")).x, 1);
});

// ---------------------------------------------------------------- undo

test("Undo goes to the slide it changes and selects the object", async () => {
  await onSlide("Label").click();
  await page.keyboard.press("Delete");
  await goToSlide("Team");
  await page.keyboard.press("Control+z");
  assert.equal(await shownSlide(), "Select slide 1: Cover");
  assert.deepEqual(await selected(), ["Select text: Label"]);
});

test("Redo goes to the slide it changes too", async () => {
  await onSlide("Label").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Control+z");
  await goToSlide("Team");
  await page.keyboard.press("Control+y");
  assert.equal(await shownSlide(), "Select slide 1: Cover");
  assert.ok((await textBox("Label")).y > 3);
});

test("Undo of a copied slide shows the slide it was copied from", async () => {
  await page.getByRole("button", { name: "Duplicate slide 2" }).click();
  assert.match((await shownSlide()) ?? "", /^Select slide 3: Growth/);
  await undoButton().click();
  assert.equal(await shownSlide(), "Select slide 2: Growth");
});

test("Undo of a moved slide keeps showing that slide", async () => {
  await goToSlide("Growth");
  await page.getByRole("button", { name: "Move slide 2 earlier" }).click();
  assert.equal(await shownSlide(), "Select slide 1: Growth");
  await undoButton().click();
  assert.equal(await shownSlide(), "Select slide 2: Growth");
});

test("a held arrow key is one step", async () => {
  await onSlide("Title").click();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  assert.ok((await textBox("Title")).x > 1.5);
  await page.keyboard.press("Control+z");
  assert.equal((await textBox("Title")).x, 1);
});

test("arrow keys for two objects after each other are two steps", async () => {
  await onSlide("Title").click();
  await page.keyboard.press("ArrowRight");
  await onSlide("Label").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+z");
  assert.deepEqual([(await textBox("Title")).x > 1, (await textBox("Label")).x], [true, 1]);
});

test("moving through the color window is one step", async () => {
  await onSlide("Title").click();
  await field("text-color").evaluate((input: HTMLInputElement) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (const color of ["#222222", "#333333", "#444444"]) {
      setValue.call(input, color);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  assert.equal((await textBox("Title")).color, "444444");
  await undoButton().click();
  assert.equal((await textBox("Title")).color, "111111");
});

test("typing a chart title is one step", async () => {
  await goToSlide("Growth");
  await onSlide("Revenue chart").click();
  await field("chart-title").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" by year");
  await undoButton().click();
  const chart = await find("chart");
  assert.equal(chart.kind === "chart" && chart.title, "Revenue");
});

test("an arrow key that cannot move the object any further adds no step", async () => {
  await onSlide("Corner").click();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await undoButton().isDisabled(), true);
});

// ---------------------------------------------------------------- pictures

test("a picture can be dragged", async () => {
  await onSlide("Logo").scrollIntoViewIfNeeded();
  const box = await onSlide("Logo").boundingBox();
  assert.ok(box);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.keyboard.down("Alt");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - box.width / 2, y, { steps: 5 });
  await page.mouse.move(x - box.width, y + box.height, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const logo = await find("logo");
  assert.deepEqual([Math.round(logo.x * 10) / 10, Math.round(logo.y * 10) / 10], [6, 2]);
});

// ---------------------------------------------------------------- saving

const savedDecks = () => page.evaluate(() => window.shelfware.repository.listDecks());
async function pressSave(times = 1) {
  await page.evaluate(() => {
    window.addEventListener("keydown", (e) => void (document.title = e.key === "s" ? `taken: ${e.defaultPrevented}` : document.title));
  });
  for (let i = 0; i < times; i++) await page.keyboard.press("Control+s");
  await page.getByText('Saved "Test deck" locally.').waitFor();
}

test("Ctrl+S saves the deck, and the browser does not offer to save the page", async () => {
  await pressSave();
  assert.equal(await page.title(), "taken: true");
  assert.deepEqual((await savedDecks()).map((d) => [d.title, d.slideCount]), [["Test deck", 3]]);
});

test("Ctrl+S three times fast is one deck", async () => {
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true }));
  });
  await page.getByText('Saved "Test deck" locally.').waitFor();
  await pressSave();
  assert.equal((await savedDecks()).length, 1);
});

test("Ctrl+S while typing on the slide saves the new text", async () => {
  await onSlide("Title").dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Net debt");
  await page.keyboard.press("Control+s");
  await page.getByText('Saved "Test deck" locally.').waitFor();
  const [title] = (await savedDecks())[0].work!.slides[0].elements;
  assert.equal(title.kind === "text" && title.runs[0].text, "Net debt");
  assert.equal(await page.getByRole("textbox", { name: "Slide text" }).count(), 1);
});

test("Ctrl+S while a new file is being read does not save the old slides under the new name", async () => {
  await page.locator("input[type=file][accept*=html]").evaluate(async (input: HTMLInputElement) => {
    const files = new DataTransfer();
    files.items.add(new File(["<section><h1>Other company</h1></section>"], "other.html", { type: "text/html" }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    const title = document.querySelector<HTMLInputElement>('input[placeholder="Untitled presentation"]')!;
    while (title.value !== "other") await new Promise((resolve) => setTimeout(resolve, 0));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true }));
  });
  await page.getByText('Saved "other" locally.').waitFor();
  const [deck] = await savedDecks();
  assert.equal(deck.title, "other");
  assert.equal(JSON.stringify(deck.work ?? {}).includes("Label"), false);
});

test("Ctrl+S right after an option changed keeps the edits that are on the screen", async () => {
  await onSlide("Title").click();
  await typeIn("font-size", "32");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Options" }).click();
  await page.getByRole("dialog", { name: "Conversion options" }).or(page.getByLabel("Conversion options")).first().locator("select").first().evaluate(async (list: HTMLSelectElement) => {
    list.value = [...list.options].find((option) => !option.selected)!.value;
    list.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true }));
  });
  await page.getByText('Saved "Test deck" locally.').waitFor();
  const title = (await savedDecks())[0].work?.slides[0].elements[0];
  assert.equal(title?.kind === "text" && title.fontSizePt, 32);
});

test("Ctrl+S with a number that is not finished saves that number", async () => {
  await onSlide("Title").click();
  await typeIn("font-size", "32");
  await page.keyboard.press("Control+s");
  await page.getByText('Saved "Test deck" locally.').waitFor();
  const [title] = (await savedDecks())[0].work!.slides[0].elements;
  assert.equal(title.kind === "text" && title.fontSizePt, 32);
});
