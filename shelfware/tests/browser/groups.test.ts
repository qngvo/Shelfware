import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { ChartElement, ImageElement, ShapeElement, SlideData, SlideElement, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Groups, in the full app with a real mouse and keyboard. 96 pixels are one inch on this page. */

const text = (id: string, x: number, y: number, w: number, h: number): TextElement => ({
  id, kind: "text", x, y, w, h, zIndex: 1.05, runs: [{ text: id }], label: id,
  align: "left", valign: "top", fontFace: "Georgia", fontSizePt: 12, color: "111111",
});
const shape = (id: string, x: number, y: number, w: number, h: number, change: Partial<ShapeElement> = {}): ShapeElement => ({
  id, kind: "shape", shapeType: "rect", x, y, w, h, zIndex: 1, label: id, fill: { hex: "DBEAFE", alpha: 1 }, ...change,
});
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v5QBAARLAaU/Dnq2AAAAAElFTkSuQmCC";
const picture: ImageElement = { id: "Logo", kind: "image", x: 8, y: 1, w: 2, h: 1, zIndex: 2, alt: "Logo", label: "Logo", objectFit: "fill", dataUrl: PIXEL };
const table: TableElement = {
  id: "Table", kind: "table", x: 1, y: 5, w: 4, h: 0.6, zIndex: 3, label: "Table", colWidthsIn: [2, 2], rowHeightsIn: [0.6],
  rows: [["Revenue", "57.9"].map((value) => ({
    text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left", valign: "middle", isHeader: false,
    borders: {}, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 },
  }))],
};
const chart: ChartElement = {
  id: "Chart", kind: "chart", x: 6, y: 4, w: 4, h: 2.5, zIndex: 4, label: "Chart", chartType: "col", categories: ["FY24", "FY25"],
  series: [{ name: "Revenue", values: [48.6, 57.9], color: "1D4ED8" }], showLegend: false, showDataLabels: true, fallbackPngDataUrl: PIXEL,
};
const CARD = ["ARR", "Card", "Growth"];
const slide = (id: string, elements: SlideElement[]): SlideData => ({ id, index: 0, title: id, background: { color: "FFFFFF" }, elements });
const loose = () => [shape("Card", 2, 2, 3, 1.5), text("ARR", 2.2, 2.2, 2.5, 0.25), text("Growth", 2.2, 2.8, 2.5, 0.25), picture, table, chart];
const deck = [slide("Results", loose()), slide("Team", [text("People", 1, 1, 3, 0.3)])];
/** The same deck, with the card as a group. */
const isCard = (el: SlideElement) => CARD.includes(el.id);
const grouped = (change: (el: SlideElement) => SlideElement = (el) => el) =>
  [slide("Results", loose().map((el) => (isCard(el) ? { ...el, groups: ["card"] } : el)).map(change)), deck[1]];

let page: Page;
let close: () => Promise<void>;
const problems: string[] = [];
before(async () => {
  ({ page, close } = await openLab());
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  page.setDefaultTimeout(3000);
  page.on("pageerror", (error) => problems.push(error.message));
});
after(async () => {
  await close();
  assert.deepEqual(problems, []);
});
beforeEach(() => open(deck));
async function open(slides: SlideData[]) {
  await page.evaluate((s) => window.shelfware.openApp(s), slides);
  await onSlide("Card").waitFor();
  await page.getByTestId("pptx-slide-canvas").evaluate((el) => el.scrollIntoView({ block: "center" }));
}

const onSlide = (label: string) => page.getByTestId("pptx-slide-canvas").locator(`[role=button][aria-label$=": ${label}"]`);
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
const slides = () => page.evaluate(() => window.shelfware.slidesNow());
const elements = async (at = 0) => (await slides())[at].elements;
const round = (n: number) => Math.round(n * 100) / 100;
const boxOf = ({ x, y, w, h }: SlideElement) => [x, y, w, h].map(round);
async function find(id: string, at = 0): Promise<SlideElement> {
  const found = (await elements(at)).find((el) => el.id === id);
  assert.ok(found, `${id} is gone`);
  return found;
}
/** "Card ARR (Logo Chart)": what lies in which group, from back to front. */
async function drawing(at = 0): Promise<string> {
  const list = await elements(at);
  const groups = (i: number) => list[i]?.groups ?? [];
  return list
    .map((el, i) => "(".repeat(groups(i).filter((g) => !groups(i - 1).includes(g)).length) + el.label + ")".repeat(groups(i).filter((g) => !groups(i + 1).includes(g)).length))
    .join(" ");
}
const selected = async () =>
  (await page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")!.split(": ")[1]))).sort();
async function at(x: number, y: number): Promise<[number, number]> {
  const rect = await page.locator("[data-testid=pptx-slide-canvas] > div").boundingBox();
  assert.ok(rect);
  return [rect.x + x * 96, rect.y + y * 96];
}
async function drag(from: [number, number], to: [number, number], keys: string[] = []) {
  const [start, end] = [await at(...from), await at(...to)];
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, { steps: 3 });
  await page.mouse.move(...end, { steps: 3 });
  await page.mouse.up();
  for (const key of keys) await page.keyboard.up(key);
}
async function dragSquare(handle: string, dx: number, dy: number) {
  const rect = await page.locator(`[data-handle=${handle}]`).boundingBox();
  assert.ok(rect);
  const [left, top] = await at(0, 0);
  const from: [number, number] = [(rect.x + rect.width / 2 - left) / 96, (rect.y + rect.height / 2 - top) / 96];
  await drag(from, [from[0] + dx, from[1] + dy], ["Alt"]);
}
/** The card is hit at its corner: its middle lies under a text. */
const click = (label: string, modifiers: Array<"Shift" | "Control"> = [], button: "left" | "right" = "left") =>
  onSlide(label).click({ modifiers, button, position: label === "Card" ? { x: 5, y: 5 } : undefined });
const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
const pickCard = async () => {
  await click("Card");
  await click("ARR", ["Shift"]);
  await click("Growth", ["Shift"]);
};
const menu = () => page.getByRole("menu");
const choose = (name: string) => menu().getByRole("menuitem", { name, exact: true }).click();
const menuNames = () => menu().getByRole("menuitem").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")));
const message = () => page.getByRole("alert").textContent();
const panelButton = (name: string) => page.getByTestId("layers-sidebar").getByRole("button", { name, exact: true });
const objectCount = async (count: number, on = 0) => {
  for (let i = 0; i < 40 && (await elements(on)).length !== count; i++) await page.waitForTimeout(50);
  assert.equal((await elements(on)).length, count);
};
/** Frames around groups, as places on the slide in inches. */
const frames = async (kind: "group-frame" | "entered-group-frame") => {
  const boxes = await page.getByTestId(kind).evaluateAll((all) => all.map(({ style }) => [style.left, style.top, style.width, style.height].map(parseFloat)));
  return boxes.map((box) => box.map((n) => Math.round((n / 96) * 10) / 10));
};

// ---------------------------------------------------------------- group and ungroup

test("Ctrl+G makes one group, Ctrl+Shift+G opens it, and each is one step for Undo", async () => {
  await pickCard();
  await press("Control+g");
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
  assert.deepEqual(await selected(), CARD);
  await press("Control+Shift+G");
  assert.equal(await drawing(), "Card ARR Growth Logo Table Chart");
  assert.deepEqual(await selected(), CARD);

  await press("Escape", "Control+z");
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
  assert.deepEqual(await selected(), CARD);
  await press("Escape", "Control+z");
  assert.equal(await drawing(), "Card ARR Growth Logo Table Chart");
  assert.deepEqual(await selected(), CARD);
  assert.equal(await undoButton().isDisabled(), true);
  await press("Control+y");
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
});

test("a group of objects that lie apart comes together where the topmost was", async () => {
  await click("Card");
  await click("Logo", ["Shift"]);
  await press("Control+g");
  assert.equal(await drawing(), "ARR Growth (Card Logo) Table Chart");
});

test("a group can be put in a group, and Ungroup opens only the outer one", async () => {
  await open(grouped());
  await click("Card");
  await click("Logo", ["Shift"]);
  await press("Control+g");
  assert.equal(await drawing(), "((Card ARR Growth) Logo) Table Chart");
  // The second click goes straight to the object
  await press("Escape");
  await click("ARR");
  assert.deepEqual(await selected(), ["ARR", "Card", "Growth", "Logo"]);
  await click("ARR");
  assert.deepEqual(await selected(), ["ARR"]);
  await press("Escape", "Control+Shift+G");
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
});

test("Ctrl+G with one object or nothing does nothing, and the browser does not get the key", async () => {
  await page.evaluate(() => window.addEventListener("keydown", (e) => void (document.title = `${e.key} ${e.defaultPrevented}`)));
  await press("Control+g");
  assert.equal(await page.title(), "g true");
  await press("Control+Shift+G");
  assert.equal(await page.title(), "G true");
  await click("Card");
  await press("Control+g", "Control+Shift+G");
  assert.equal(await undoButton().isDisabled(), true);
});

test("a table cannot be in a group, and the app says so from the keys, the menu and the button", async () => {
  await pickCard();
  await onSlide("Table").locator("td").first().click({ modifiers: ["Shift"] });
  const nothingGrouped = async () => {
    assert.match((await message()) ?? "", /table cannot be in a group/i);
    assert.equal(await undoButton().isDisabled(), true);
    assert.deepEqual(await selected(), [...CARD, "Table"].sort());
  };
  await press("Control+g");
  await nothingGrouped();
  await click("Card", [], "right");
  await choose("Group");
  await nothingGrouped();
  await panelButton("Group").click();
  await nothingGrouped();
});

test("while the original HTML is shown, neither Ctrl+G nor the button changes anything behind it", async () => {
  await pickCard();
  await page.getByText("Original", { exact: true }).click();
  await press("Control+g");
  await panelButton("Group").click();
  assert.equal(await undoButton().isDisabled(), true);
});

// ---------------------------------------------------------------- select

test("a click takes the group, a second click one object in it, and Esc goes back step by step", async () => {
  await open(grouped());
  await click("ARR");
  assert.deepEqual(await selected(), CARD);
  await click("ARR");
  assert.deepEqual(await selected(), ["ARR"]);
  // Inside, another object needs one click only
  await click("Growth");
  assert.deepEqual(await selected(), ["Growth"]);
  await click("ARR", ["Shift"]);
  assert.deepEqual(await selected(), ["ARR", "Growth"]);
  await press("Escape");
  assert.deepEqual(await selected(), CARD);
  await press("Escape");
  assert.deepEqual(await selected(), []);
  assert.equal(await undoButton().isDisabled(), true);
});

test("Shift+click adds and removes the group as one", async () => {
  await open(grouped());
  await click("Logo");
  await click("ARR", ["Shift"]);
  assert.deepEqual(await selected(), [...CARD, "Logo"].sort());
  await click("Growth", ["Shift"]);
  assert.deepEqual(await selected(), ["Logo"]);
  await click("Growth", ["Control"]);
  await click("Growth");
  assert.deepEqual(await selected(), CARD);
});

test("a selection box, Ctrl+A and Tab treat a group as one", async () => {
  await open(grouped());
  await drag([1.5, 1.5], [2.1, 2.1]);
  assert.deepEqual(await selected(), CARD);
  await press("Tab");
  assert.deepEqual(await selected(), ["Logo"]);
  await press("Shift+Tab");
  assert.deepEqual(await selected(), CARD);
  await press("Control+a");
  assert.deepEqual(await selected(), [...CARD, "Chart", "Logo", "Table"].sort());
  // Inside the group, Tab goes through its objects
  await press("Escape");
  await click("ARR");
  await click("ARR");
  await press("Tab");
  assert.deepEqual(await selected(), ["Growth"]);
  await press("Tab");
  assert.deepEqual(await selected(), ["Card"]);
});

test("Enter goes into the group with the keyboard, and then into the text", async () => {
  await open(grouped());
  await click("ARR");
  await press("Enter");
  assert.deepEqual(await selected(), ["ARR"]);
  await press("Enter", "End");
  await page.keyboard.type(" 58");
  await press("Escape");
  const arr = await find("ARR");
  assert.equal(arr.kind === "text" && arr.runs.map((run) => run.text).join(""), "ARR 58");
});

test("a selected group has one frame, and inside it the frame is dashed", async () => {
  await open(grouped());
  await click("ARR");
  assert.deepEqual(await frames("group-frame"), [[2, 2, 3, 1.5]]);
  assert.equal(await page.getByTestId("multi-selection-outline").count(), 0);
  assert.equal(await page.locator("[data-frame-of=ARR]").count(), 0);
  assert.equal(await page.getByRole("button", { name: /^Resize the group/ }).count(), 8);
  await click("ARR");
  assert.deepEqual(await frames("group-frame"), []);
  // A little outside the group, as the dashed frame of several objects
  assert.deepEqual(await frames("entered-group-frame"), [[2, 2, 3.1, 1.6]]);
  assert.equal(await page.locator("[data-frame-of=ARR]").count(), 1);
});

test("the layers panel selects single objects, also in a group", async () => {
  await open(grouped());
  const panel = page.getByTestId("layers-sidebar");
  await panel.getByRole("button", { name: "Growth", exact: false }).first().click();
  assert.deepEqual(await selected(), ["Growth"]);
  await press("Escape");
  assert.deepEqual(await selected(), CARD);
  await panel.getByRole("button", { name: "Remove Growth from selection" }).click();
  assert.deepEqual(await selected(), ["ARR", "Card"]);
});

// ---------------------------------------------------------------- move and resize

test("a drag on any object moves the whole group, also when it is selected already", async () => {
  await open(grouped());
  await drag([2.4, 2.3], [3.4, 2.8], ["Alt"]);
  assert.deepEqual(await Promise.all(["Card", "ARR", "Growth"].map(async (id) => boxOf(await find(id)).slice(0, 2))), [[3, 2.5], [3.2, 2.7], [3.2, 3.3]]);
  assert.deepEqual(await selected(), CARD);
  await drag([3.4, 2.8], [4.4, 2.8], ["Alt"]);
  assert.deepEqual(boxOf(await find("Card")).slice(0, 2), [4, 2.5]);
  assert.deepEqual(await selected(), CARD);
  await press("Control+z", "Control+z");
  assert.deepEqual(boxOf(await find("Card")).slice(0, 2), [2, 2]);
  assert.equal(await undoButton().isDisabled(), true);
});

test("inside the group, one object moves and gets its own look, and the group stays", async () => {
  await open(grouped());
  await click("ARR");
  await click("ARR");
  await drag([2.4, 2.3], [2.9, 2.3], ["Alt"]);
  await press("ArrowDown");
  await page.getByLabel("Size (pt)").fill("16");
  await press("Enter");
  const arr = await find("ARR");
  assert.deepEqual([...boxOf(arr).slice(0, 2), arr.kind === "text" && arr.fontSizePt], [2.7, 2.25, 16]);
  assert.deepEqual(boxOf(await find("Growth")), [2.2, 2.8, 2.5, 0.25]);
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
  await page.getByTestId("pptx-slide-canvas").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await undoButton().click();
  assert.deepEqual(await selected(), ["ARR"]);
});

test("arrow keys and resizing work on the group as one", async () => {
  await open(grouped());
  await click("ARR");
  await press("ArrowRight", "ArrowRight");
  assert.deepEqual([boxOf(await find("Card"))[0], boxOf(await find("ARR"))[0]], [2.1, 2.3]);
  await press("Control+z");
  await dragSquare("se", 3, 1.5);
  assert.deepEqual(boxOf(await find("Card")), [2, 2, 6, 3]);
  assert.deepEqual(boxOf(await find("Growth")), [2.4, 3.6, 5, 0.5]);
  await press("Control+z", "Shift+ArrowRight");
  assert.deepEqual(boxOf(await find("Card")), [1.95, 2, 3.1, 1.5]);
});

test("a hidden object in the group goes along everywhere, and does not stop the group", async () => {
  await open(grouped((el) => (el.id === "Growth" ? { ...el, x: 12.8, hidden: true } : el)));
  await click("ARR");
  assert.deepEqual(await frames("group-frame"), [[2, 2, 3, 1.5]]);
  await drag([2.4, 2.3], [4.4, 2.3], ["Alt"]);
  assert.deepEqual([boxOf(await find("Card"))[0], boxOf(await find("Growth"))[0]], [4, 14.8]);
  await press("Control+c", "PageDown", "Control+v");
  await objectCount(4, 1);
  assert.equal(await drawing(1), "People (Card ARR Growth)");
  await press("PageUp");
  await click("ARR");
  await press("Delete");
  assert.equal(await drawing(), "Logo Table Chart");
});

test("a group is aligned to the slide as one object", async () => {
  await open(grouped());
  await click("ARR");
  await panelButton("Align left edges").click();
  assert.deepEqual(await Promise.all(["Card", "ARR", "Growth"].map(async (id) => boxOf(await find(id))[0])), [0, 0.2, 0.2]);
  await click("Logo", ["Shift"]);
  await panelButton("Align top edges").click();
  assert.deepEqual(await Promise.all(["Card", "ARR", "Growth", "Logo"].map(async (id) => boxOf(await find(id))[1])), [1, 1.2, 1.8, 1]);
});

// ---------------------------------------------------------------- type

test("a double-click on a text in a group opens it, and the group grows with the text", async () => {
  await open(grouped());
  await onSlide("Growth").dblclick();
  await press("End");
  await page.keyboard.type("\none\ntwo\nthree\nfour\nfive");
  await press("Escape");
  assert.equal((await selected()).length, 1);
  const growth = await find("Growth");
  assert.equal(growth.kind === "text" && growth.runs.filter((run) => !run.breakLine).map((run) => run.text).join(" "), "Growth one two three four five");
  assert.ok(growth.y + growth.h > 3.6, `${growth.h}`);
  await press("Escape");
  assert.equal((await selected()).length, 3);
  const [[, , , height]] = await frames("group-frame");
  assert.ok(Math.abs(height - (growth.y + growth.h - 2)) < 0.1, `${height}`);
  assert.equal((await elements()).filter((el) => el.groups).length, 3);
  // As in PowerPoint, typing goes back in pieces: the five words, and the five times that Enter was pressed
  await press("Escape", ...Array.from({ length: 10 }, () => "Control+z"));
  assert.equal(await undoButton().isDisabled(), true);
});

// ---------------------------------------------------------------- copy, delete, order

test("a copied group is a group on the other slide, and pasted twice it is two groups", async () => {
  await open(grouped());
  await click("ARR");
  await press("Control+c", "PageDown", "Control+v");
  await objectCount(4, 1);
  assert.equal(await drawing(1), "People (Card ARR Growth)");
  assert.deepEqual(await selected(), CARD);
  await press("Control+v");
  await objectCount(7, 1);
  assert.equal(await drawing(1), "People (Card ARR Growth) (Card ARR Growth)");
  await press("ArrowRight");
  const cards = (await elements(1)).filter((el) => el.label === "Card").map((el) => boxOf(el)[0]);
  assert.deepEqual(cards, [2, 2.25]);
});

test("one object of a group, copied and pasted, is on its own", async () => {
  await open(grouped());
  await click("ARR");
  await click("ARR");
  await press("Control+c", "Control+v");
  await objectCount(7);
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart ARR");
});

test("Ctrl+D and Ctrl+drag copy the group, and inside it the object stays in the group", async () => {
  await open(grouped());
  await click("ARR");
  await press("Control+d");
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart (Card ARR Growth)");
  await press("Control+z", "Escape");
  await click("ARR");
  await drag([2.4, 2.3], [2.4, 0.5], ["Control", "Alt"]);
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart (Card ARR Growth)");
  assert.deepEqual(boxOf((await elements()).at(-3)!), [2, 0.2, 3, 1.5]);
  await press("Control+z", "Escape");
  await click("ARR");
  await click("ARR");
  await press("Control+d");
  assert.equal(await drawing(), "(Card ARR Growth ARR) Logo Table Chart");
  assert.deepEqual(await selected(), ["ARR"]);
});

test("Delete takes the group away, and a group with one object left is no group any more", async () => {
  await open(grouped());
  await click("ARR");
  await press("Delete");
  assert.equal(await drawing(), "Logo Table Chart");
  await press("Control+z");
  assert.deepEqual(await selected(), CARD);
  await click("ARR");
  await press("Delete");
  assert.equal(await drawing(), "(Card Growth) Logo Table Chart");
  await click("Growth");
  await click("Growth");
  await press("Delete");
  assert.equal(await drawing(), "Card Logo Table Chart");
  assert.ok(!("groups" in (await find("Card"))));
  await press("Control+z");
  assert.equal(await drawing(), "(Card Growth) Logo Table Chart");
});

test("a group changes its layer order as one, and an object in it only inside the group", async () => {
  await open(grouped());
  await click("ARR");
  await press("Control+Shift+BracketRight");
  assert.equal(await drawing(), "Logo (Card ARR Growth) Table Chart");
  await click("Card");
  await panelButton("Bring to front").click();
  assert.equal(await drawing(), "Logo (ARR Growth Card) Table Chart");
});

test("a copied slide has groups of its own", async () => {
  await open(grouped());
  await page.getByRole("button", { name: /^Select slide 1/ }).click({ button: "right" });
  await choose("Duplicate slide");
  assert.equal(await drawing(1), "(Card ARR Growth) Logo Table Chart");
  const [first, second] = await Promise.all([0, 1].map(async (i) => (await elements(i)).flatMap((el) => el.groups ?? [])));
  assert.notEqual(first[0], second[0]);
});

test("a chart that becomes a picture or a blank stays in its group", async () => {
  await click("Logo");
  await click("Chart", ["Shift"]);
  await press("Control+g", "Escape");
  await onSlide("Chart").click();
  await onSlide("Chart").click();
  await page.getByRole("button", { name: "Leave blank" }).click();
  assert.equal(await drawing(), "Card ARR Growth Table (Logo Chart (left blank))");
  await page.getByRole("button", { name: "Embed 2× PNG reference instead" }).click();
  assert.equal(await drawing(), "Card ARR Growth Table (Logo Chart)");
  await undoButton().click();
  await undoButton().click();
  await page.getByRole("button", { name: "Switch to 2× PNG" }).click();
  assert.equal(await drawing(), "Card ARR Growth Table (Logo Chart (PNG))");
});

// ---------------------------------------------------------------- menu and buttons

test("the right-click menu offers Group and Ungroup only where they do something", async () => {
  await open(grouped());
  const groupItems = async () => (await menuNames()).filter((name) => /group/i.test(name ?? ""));
  await click("Logo", [], "right");
  assert.deepEqual(await groupItems(), []);
  await press("Escape");
  await click("ARR", [], "right");
  assert.deepEqual(await selected(), CARD);
  assert.deepEqual(await groupItems(), ["Ungroup"]);
  assert.match((await menu().getByRole("menuitem", { name: "Ungroup" }).textContent()) ?? "", /Ctrl\+Shift\+G/);
  await choose("Ungroup");
  assert.equal(await drawing(), "Card ARR Growth Logo Table Chart");
  await click("ARR", [], "right");
  assert.deepEqual(await groupItems(), ["Group"]);
  await choose("Group");
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
  // Inside the group
  await click("ARR");
  await click("Growth", [], "right");
  assert.deepEqual(await selected(), ["Growth"]);
  assert.deepEqual(await groupItems(), ["Ungroup"]);
  await choose("Ungroup");
  assert.deepEqual(await selected(), CARD);
});

test("the buttons in the side panel group and ungroup, and are not there for one loose object", async () => {
  await click("Logo");
  await panelButton("Bring to front").waitFor();
  assert.equal(await panelButton("Group").count(), 0);
  await pickCard();
  assert.equal(await panelButton("Ungroup").isDisabled(), true);
  await panelButton("Group").click();
  assert.equal(await drawing(), "(Card ARR Growth) Logo Table Chart");
  assert.equal(await panelButton("Group").isDisabled(), true);
  await panelButton("Ungroup").click();
  assert.equal(await drawing(), "Card ARR Growth Logo Table Chart");
});

// ---------------------------------------------------------------- saved decks

test("a deck saved before groups opens without a change, and groups are there again after a reload", async () => {
  const content = (list: SlideData[]) => list.map((s) => s.elements);
  assert.deepEqual(content(await slides()), content(deck));
  await pickCard();
  await press("Control+g");
  const now = await slides();
  await open(now);
  assert.deepEqual(content(await slides()), content(now));
  await click("ARR");
  assert.deepEqual(await selected(), CARD);
});
