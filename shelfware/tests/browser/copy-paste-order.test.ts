import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import type { ChartElement, ImageElement, ShapeElement, SlideData, SlideElement, TableCellData, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Copy, paste, duplicate, layer order, new objects and the right-click menu, in the full app. 96 pixels are one inch on this page. */

const text = (id: string, x: number, y: number, w: number, h: number): TextElement => ({
  id, kind: "text", x, y, w, h, zIndex: 1.05, runs: [{ text: id }], label: id,
  align: "left", valign: "top", fontFace: "Georgia", fontSizePt: 12, color: "111111",
});
const shape = (id: string, x: number, y: number, w: number, h: number, change: Partial<ShapeElement> = {}): ShapeElement => ({
  id, kind: "shape", shapeType: "rect", x, y, w, h, zIndex: 1, label: id, fill: { hex: "DBEAFE", alpha: 1 }, ...change,
});
const picture: ImageElement = {
  id: "Logo", kind: "image", x: 8, y: 2, w: 2, h: 1, zIndex: 2, alt: "Logo", label: "Logo", objectFit: "fill",
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v5QBAARLAaU/Dnq2AAAAAElFTkSuQmCC",
};
const cell = (value: string): TableCellData => ({
  text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Arial", align: "left", valign: "middle", isHeader: false,
  borders: {}, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 },
});
const table: TableElement = {
  id: "Table", kind: "table", x: 1, y: 5, w: 4, h: 1.2, zIndex: 3, label: "Table", colWidthsIn: [2, 2], rowHeightsIn: [0.6, 0.6],
  rows: [["Metric", "FY25"], ["Revenue", "57.9"]].map((row) => row.map(cell)),
};
const chart: ChartElement = {
  id: "Chart", kind: "chart", x: 6, y: 4, w: 4, h: 2.5, zIndex: 4, label: "Chart", chartType: "col", categories: ["FY24", "FY25"],
  series: [{ name: "Revenue", values: [48.6, 57.9], color: "1D4ED8" }], showLegend: false, showDataLabels: true,
};
const CARD = ["Card", "ARR"];
const slide = (id: string, elements: SlideElement[], color = "FFFFFF"): SlideData => ({ id, index: 0, title: id, background: { color }, elements });
const deck = [
  slide("Results", [shape("Card", 2, 2, 3, 1.5), text("ARR", 2.2, 2.2, 2.5, 0.25), picture, table, chart]),
  slide("Team", [text("People", 1, 1, 3, 0.3)], "0F172A"),
  slide("Empty", []),
];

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
beforeEach(() => open(page));
async function open(on: Page) {
  await on.evaluate((slides) => window.shelfware.openApp(slides), deck);
  await onSlide("Card", on).waitFor();
  await showSlide(on);
}
/** The side panel is below the slide on this page. */
const showSlide = (on = page) => on.getByTestId("pptx-slide-canvas").evaluate((el) => el.scrollIntoView({ block: "center" }));

const onSlide = (label: string, on = page) => on.getByTestId("pptx-slide-canvas").locator(`[role=button][aria-label$=": ${label}"]`);
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
const slides = (on = page) => on.evaluate(() => window.shelfware.slidesNow());
const elements = async (at = 0, on = page) => (await slides(on))[at].elements;
const names = async (at = 0) => (await elements(at)).map((el) => el.label);
const round = (n: number) => Math.round(n * 100) / 100;
const boxOf = ({ x, y, w, h }: SlideElement) => [x, y, w, h].map(round);
/** The newest object lies on top, so it is the last one. */
async function newest(at = 0, on = page): Promise<SlideElement> {
  const last = (await elements(at, on)).at(-1);
  assert.ok(last);
  return last;
}
async function find(id: string, at = 0): Promise<SlideElement> {
  const found = (await elements(at)).find((el) => el.id === id);
  assert.ok(found, `${id} is gone`);
  return found;
}
const selected = async () =>
  (await page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")!.split(": ")[1]))).sort();
const shownSlide = async () => (await page.locator('[aria-label^="Select slide "][aria-current=true]').getAttribute("aria-label"))!.split(": ")[1];
const words = (el: SlideElement) => (el.kind === "text" ? el.runs.map((run) => (run.breakLine ? "\n" : run.text)).join("") : "");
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
/** The card is hit at its corner: its middle lies under a text. */
const click = (label: string, modifiers: Array<"Shift" | "Control"> = [], button: "left" | "right" = "left") =>
  onSlide(label).click({ modifiers, button, position: label === "Card" ? { x: 5, y: 5 } : undefined });
const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
const pickCard = async () => {
  await click("Card");
  await click("ARR", ["Shift"]);
};
const menu = () => page.getByRole("menu");
const choose = (name: string) => menu().getByRole("menuitem", { name, exact: true }).click();
const menuNames = () => menu().getByRole("menuitem").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label") ?? el.textContent));
const message = () => page.getByRole("alert").textContent();

/** What another program puts in the clipboard. */
async function copyOutside(content: { plain?: string; html?: string; png?: { width: number; height: number } }) {
  await page.evaluate(async ({ plain, html, png }) => {
    const parts: Record<string, Blob> = {};
    if (plain) parts["text/plain"] = new Blob([plain], { type: "text/plain" });
    if (html) parts["text/html"] = new Blob([html], { type: "text/html" });
    if (png) {
      const canvas = new OffscreenCanvas(png.width, png.height);
      canvas.getContext("2d")!.fillRect(0, 0, png.width, png.height);
      parts["image/png"] = await canvas.convertToBlob({ type: "image/png" });
    }
    await navigator.clipboard.write([new ClipboardItem(parts)]);
  }, content);
}
interface FakeFile {
  name: string;
  type: string;
  width?: number;
  height?: number;
  /** In place of a drawn picture. */
  content?: string;
  /** Stored on its side, as a phone does. */
  turned?: boolean;
}
/** Lets files fall on the slide, as from a folder. */
async function drop(files: FakeFile[], place: [number, number], thenPress?: string) {
  const [clientX, clientY] = await at(...place);
  await page.evaluate(
    async ({ files, clientX, clientY, thenPress }) => {
      const dataTransfer = new DataTransfer();
      for (const { name, type, width = 1, height = 1, content, turned } of files) {
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d")!.fillRect(0, 0, width, height);
        let bytes: Blob = content === undefined ? await canvas.convertToBlob({ type }) : new Blob([content]);
        if (turned) {
          // "Turn right to look at it": the smallest note with only that in it, right after the start of the file
          const note = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
          bytes = new Blob([bytes.slice(0, 2), new Uint8Array(note), bytes.slice(2)]);
        }
        dataTransfer.items.add(new File([bytes], name, { type }));
      }
      const target = document.elementFromPoint(clientX, clientY)!;
      for (const type of ["dragover", "drop"]) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
        if (type === "dragover") {
          await new Promise((resolve) => setTimeout(resolve, 30));
          document.title = document.body.textContent!.includes("Drop your .html file to convert") ? "asks for html" : "does not ask for html";
        }
      }
      if (thenPress) window.dispatchEvent(new KeyboardEvent("keydown", { key: thenPress, cancelable: true }));
    },
    { files, clientX, clientY, thenPress },
  );
}
const objectCount = async (count: number, at = 0) => {
  for (let i = 0; i < 40; i++) {
    if ((await elements(at)).length === count) return;
    await page.waitForTimeout(50);
  }
  assert.equal((await elements(at)).length, count);
};

// ---------------------------------------------------------------- copy, cut, paste

test("Ctrl+C and Ctrl+V put a copy a little aside, on top and selected, and one Undo takes it back", async () => {
  await click("Card");
  await press("Control+c", "Control+v");
  await objectCount(6);
  const copy = await newest();
  assert.deepEqual([copy.label, ...boxOf(copy)], ["Card", 2.2, 2.2, 3, 1.5]);
  assert.deepEqual(boxOf(await find("Card")), [2, 2, 3, 1.5]);
  assert.deepEqual(await selected(), ["Card"]);
  await press("Control+v");
  await objectCount(7);
  assert.deepEqual(boxOf(await newest()).slice(0, 2), [2.4, 2.4]);
  await press("Control+z", "Control+z");
  assert.equal(await undoButton().isDisabled(), true);
  assert.equal((await elements()).length, 5);
});

test("a copied card lands in the same place on another slide", async () => {
  await pickCard();
  await press("Control+c", "PageDown", "Control+v");
  await objectCount(3, 1);
  const [, card, arr] = await elements(1);
  assert.deepEqual([card.label, ...boxOf(card)], ["Card", 2, 2, 3, 1.5]);
  assert.deepEqual([arr.label, ...boxOf(arr)], ["ARR", 2.2, 2.2, 2.5, 0.25]);
  assert.deepEqual(await selected(), [...CARD].sort());
  assert.equal((await elements()).length, 5);
});

test("Ctrl+X takes objects away in one step, and Ctrl+V brings them to another slide", async () => {
  await pickCard();
  await press("Control+x");
  await objectCount(3);
  await press("PageDown", "Control+v");
  await objectCount(3, 1);
  await press("Control+z", "Control+z");
  assert.equal(await shownSlide(), "Results");
  assert.deepEqual((await names()).slice(0, 2), CARD);
  assert.deepEqual(await selected(), [...CARD].sort());
  assert.equal(await undoButton().isDisabled(), true);
});

test("tables, charts and pictures are copied with everything in them", async () => {
  await press("Control+a", "Control+c", "PageDown", "PageDown", "Control+v");
  await objectCount(5, 2);
  const content = (el: SlideElement) => ({ ...el, id: "", zIndex: 0 });
  const [originals, copies] = [await elements(), await elements(2)];
  assert.deepEqual(copies.map(content), originals.map(content));
  assert.equal(new Set([...copies, ...originals].map((el) => el.id)).size, 10);
});

test("a copy is on its own: a change to it leaves the original alone", async () => {
  await onSlide("Chart").click();
  await press("Control+c", "PageDown", "PageDown", "Control+v");
  await objectCount(1, 2);
  await page.getByLabel("Value for FY25").fill("99");
  const values = async (at: number) => (await elements(at)).flatMap((el) => (el.kind === "chart" ? el.series[0].values : []));
  assert.deepEqual([await values(2), await values(0)], [[48.6, 99], [48.6, 57.9]]);
});

test("words that are selected in a field are copied as words, also when an object is selected", async () => {
  await click("Card");
  await page.locator("#deck-title-input").click();
  await press("Control+a", "Control+c");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Test deck");
  await press("Control+x");
  assert.equal(await page.locator("#deck-title-input").inputValue(), "");
  assert.equal((await elements()).length, 5);
});

test("while the user types on the slide, copy and paste are about words", async () => {
  await onSlide("ARR").dblclick();
  await press("Control+a", "Control+c", "End", "Control+v");
  assert.equal(words(await find("ARR")), "ARRARR");
  assert.equal((await elements()).length, 5);
});

test("a line break from PowerPoint, pasted while typing, is a line break here and does not break the file", async () => {
  await copyOutside({ plain: "Net\u000bdebt\u0002" });
  await onSlide("ARR").dblclick();
  await press("Control+a", "Control+v");
  assert.equal(words(await find("ARR")), "Net\ndebt");
  const base64 = await page.evaluate(async () => window.shelfware.exportDeck(await window.shelfware.slidesNow(), "16:9"));
  const xml = await (await JSZip.loadAsync(base64, { base64: true })).file("ppt/slides/slide1.xml")!.async("string");
  assert.equal(await page.evaluate((x) => new DOMParser().parseFromString(x, "text/xml").querySelector("parsererror") === null, xml), true);
});

test("the clipboard of the computer gets the words and a ticket, not the objects", async () => {
  await press("Control+a", "Control+c");
  await page.evaluate(() =>
    document.addEventListener("paste", (e) => void (document.title = JSON.stringify([...e.clipboardData!.types].map((t) => e.clipboardData!.getData(t)))), { once: true, capture: true }),
  );
  await press("Control+v");
  const content = await page.title();
  assert.ok(content.includes("ARR") && !content.includes("57.9") && content.length < 120, content);
});

test("objects can be pasted in a second tab", async () => {
  await pickCard();
  await press("Control+c");
  const second = await page.context().newPage();
  await second.goto(page.url());
  await second.waitForFunction(() => "shelfware" in window);
  await open(second);
  await second.keyboard.press("PageDown");
  await second.keyboard.press("Control+v");
  for (let i = 0; i < 40 && (await elements(1, second)).length < 3; i++) await second.waitForTimeout(50);
  assert.deepEqual((await elements(1, second)).map((el) => el.label), ["People", ...CARD]);
  await second.close();
  await page.bringToFront();
});

test("a ticket that is not ours brings nothing", async () => {
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("application/x-shelfware", "false-ticket");
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  assert.match((await message()) ?? "", /Copy the objects again/);
  assert.equal((await elements()).length, 5);
});

test("with cells of a table selected, Ctrl+C is about the cells, and Escape first is about the table", async () => {
  await click("Card");
  await press("Control+c");
  await onSlide("Table").locator('td[data-cell="1,1"]').click();
  await press("Control+c", "PageDown", "Control+v");
  await objectCount(2, 1);
  const cells = await newest(1);
  assert.deepEqual(cells.kind === "table" && cells.rows.map((row) => row.map((c) => c.text)), [["57.9"]], "not the card that was copied before");
  await press("PageUp");
  await onSlide("Table").locator('td[data-cell="1,1"]').click();
  await press("Escape", "Control+c", "Control+v");
  await objectCount(6);
  const whole = await newest();
  assert.equal(whole.kind === "table" && whole.rows.length, 2);
});

test("with cells selected, text from outside does not land on top of the table", async () => {
  await copyOutside({ plain: "61.2" });
  await onSlide("Table").locator('td[data-cell="1,1"]').click();
  await press("Control+v");
  assert.match((await message()) ?? "", /Double-click the cell/);
  assert.equal((await elements()).length, 5);
});

test("while the original HTML is shown, nothing can be pasted or duplicated behind it", async () => {
  await click("Card");
  await press("Control+c");
  await page.getByText("Original", { exact: true }).click();
  await press("Control+v", "Control+d", "Control+x");
  await page.waitForTimeout(100);
  assert.equal((await elements()).length, 5);
  assert.equal(await undoButton().isDisabled(), true);
});

// ---------------------------------------------------------------- duplicate

test("Ctrl+D makes a copy, and after the copy was moved the next one keeps that distance", async () => {
  await click("Card");
  await press("Control+d");
  assert.deepEqual(boxOf(await newest()).slice(0, 2), [2.2, 2.2]);
  await press("Control+d");
  assert.deepEqual(boxOf(await newest()).slice(0, 2), [2.4, 2.4]);
  await press("Control+z");
  assert.deepEqual(await selected(), []);
  await press("Control+z");

  await click("Card");
  await press("Control+d");
  await drag([5, 3.5], [8.8, 3.3], ["Alt"]);
  assert.deepEqual(boxOf(await newest()).slice(0, 2), [6, 2]);
  await press("Control+d");
  assert.deepEqual(boxOf(await newest()).slice(0, 2), [10, 2]);
});

test("Ctrl+drag leaves the original and puts a copy where the mouse lets go", async () => {
  await click("Card");
  await drag([4.8, 3.4], [6.8, 4.4], ["Control", "Alt"], async () => {
    // Both can be seen on the way
    assert.equal(await page.getByTestId("pptx-slide-canvas").locator('[data-copy]').count(), 1);
  });
  await objectCount(6);
  assert.deepEqual(boxOf(await find("Card")), [2, 2, 3, 1.5]);
  const copy = await newest();
  assert.deepEqual([copy.label, ...boxOf(copy)], ["Card", 4, 3, 3, 1.5]);
  assert.deepEqual(await selected(), ["Card"]);
  await press("Control+z");
  assert.equal((await elements()).length, 5);
  assert.equal(await undoButton().isDisabled(), true);
});

test("Ctrl+drag copies all that is selected, a table too, and with Shift in a straight line", async () => {
  await pickCard();
  await onSlide("Table").locator('td[data-cell="0,0"]').click({ modifiers: ["Shift"] });
  await drag([4.8, 3.4], [8.8, 3.6], ["Control", "Shift", "Alt"]);
  await objectCount(8);
  const copies = (await elements()).slice(-3);
  assert.deepEqual(copies.map((el) => [el.label, ...boxOf(el).slice(0, 2)]), [["Card", 6, 2], ["ARR", 6.2, 2.2], ["Table", 5, 5]]);
});

test("Ctrl+drag of an object that is not selected copies it, together with what is selected", async () => {
  await drag([8.5, 2.5], [10.5, 1.5], ["Control", "Alt"]);
  await objectCount(6);
  assert.deepEqual([(await newest()).label, ...boxOf(await newest())], ["Logo", 10, 1, 2, 1]);
  await press("Control+z");
  await click("Card");
  await drag([8.5, 2.5], [10.5, 1.5], ["Control", "Alt"]);
  await objectCount(7);
  assert.deepEqual((await names()).slice(-2), ["Card", "Logo"]);
  assert.deepEqual(boxOf(await find("Logo")), [8, 2, 2, 1]);
});

test("what counts is Ctrl at the moment of letting go", async () => {
  await click("Card");
  await drag([4.8, 3.4], [5.8, 3.4], ["Alt", "Control"], () => page.keyboard.up("Control"));
  assert.equal((await elements()).length, 5);
  assert.deepEqual(boxOf(await find("Card")), [3, 2, 3, 1.5]);
  await drag([5.8, 3.4], [6.8, 3.4], ["Alt"], () => page.keyboard.down("Control"));
  await page.keyboard.up("Control");
  await objectCount(6);
  assert.deepEqual([boxOf(await find("Card"))[0], boxOf(await newest())[0]], [3, 4]);
});

test("Ctrl+click still adds and removes, also with a shaky hand", async () => {
  await click("Card");
  await click("Logo", ["Control"]);
  assert.deepEqual(await selected(), ["Card", "Logo"]);
  await drag([8.5, 2.5], [8.55, 2.5], ["Control"]);
  assert.deepEqual(await selected(), ["Card"]);
  assert.equal((await elements()).length, 5);
});

test("Esc cancels a Ctrl+drag, and a copy never lies exactly on its original", async () => {
  await click("Card");
  await drag([4.8, 3.4], [6.8, 4.4], ["Control"], () => page.keyboard.press("Escape"));
  assert.equal((await elements()).length, 5);
  // Comes back to the start, where it snaps to the original
  await drag([4.8, 3.4], [4.83, 3.43], ["Control"], async () => {
    await page.mouse.move(...(await at(6, 4)));
    await page.mouse.move(...(await at(4.82, 3.42)));
  });
  assert.equal((await elements()).length, 5);
  assert.equal(await undoButton().isDisabled(), true);
});

// ---------------------------------------------------------------- pictures and text from outside

test("a pasted screenshot becomes a picture in its real size", async () => {
  await copyOutside({ png: { width: 192, height: 96 }, html: "<img src='https://example.com/logo.png'>" });
  await press("Control+v");
  await objectCount(6);
  const logo = await newest();
  assert.ok(logo.kind === "image");
  assert.deepEqual(boxOf(logo), [5.67, 3.25, 2, 1]);
  assert.match(logo.dataUrl, /^data:image\/png;base64,/);
  await press("Control+z");
  assert.equal((await elements()).length, 5);
});

test("a dropped picture lands under the mouse, never larger than the slide, and is not read as HTML", async () => {
  await drop([{ name: "Acme logo.png", type: "image/png", width: 192, height: 96 }], [10, 1]);
  await objectCount(6);
  const logo = await newest();
  assert.deepEqual([logo.label, ...boxOf(logo)], ["Acme logo", 9, 0.5, 2, 1]);
  assert.equal(await page.title(), "does not ask for html");
  assert.equal(await page.getByRole("alert").count(), 0);
  await drop([{ name: "wide.png", type: "image/png", width: 3840, height: 1080 }], [3, 3]);
  await objectCount(7);
  assert.deepEqual(boxOf(await newest()), [0, 1.13, 13.33, 3.75]);
});

test("two dropped pictures are one step", async () => {
  await drop([{ name: "a.png", type: "image/png", width: 96, height: 96 }, { name: "b.png", type: "image/png", width: 96, height: 96 }], [10, 1]);
  await objectCount(7);
  const [a, b] = (await elements()).slice(-2);
  assert.notDeepEqual(boxOf(a), boxOf(b));
  await press("Control+z");
  assert.equal((await elements()).length, 5);
});

test("a photo that a phone stored on its side stands upright, also in the file", async () => {
  await drop([{ name: "plant.jpg", type: "image/jpeg", width: 192, height: 96, turned: true }], [6, 3]);
  await objectCount(6);
  const photo = await newest();
  assert.ok(photo.kind === "image");
  assert.deepEqual(boxOf(photo).slice(2), [1, 2]);
  assert.match(photo.dataUrl, /^data:image\/jpeg/);
  const stored = await page.evaluate(async (url) => {
    const { width, height } = await createImageBitmap(await (await fetch(url)).blob(), { imageOrientation: "none" });
    return [width, height];
  }, photo.dataUrl);
  assert.deepEqual(stored, [96, 192]);
});

test("a format that PowerPoint may not know becomes a PNG", async () => {
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='96' height='48'><rect width='96' height='48' fill='red'/></svg>";
  await drop([{ name: "logo.svg", type: "image/svg+xml", content: svg }], [6, 3]);
  await objectCount(6);
  const logo = await newest();
  assert.ok(logo.kind === "image");
  assert.deepEqual(boxOf(logo).slice(2), [1, 0.5]);
  assert.match(logo.dataUrl, /^data:image\/png/);
});

test("a picture stays on the slide where it was dropped, also when the user goes on at once", async () => {
  await drop([{ name: "a.png", type: "image/png", width: 96, height: 96 }], [10, 1], "PageDown");
  await objectCount(6);
  assert.equal(await shownSlide(), "Team");
  assert.equal((await elements(1)).length, 1);
});

test("a broken picture adds nothing and says so", async () => {
  await drop([{ name: "broken.png", type: "image/png", content: "not a picture" }], [6, 3]);
  await page.getByRole("alert").waitFor();
  assert.match((await message()) ?? "", /broken\.png/);
  assert.equal((await elements()).length, 5);
});

test("a dropped HTML file is still converted", async () => {
  await drop([{ name: "other-deck.html", type: "text/html", content: "<section><h1>Other company</h1></section>" }], [6, 3]);
  await page.locator('#deck-title-input[value="other deck"]').waitFor();
  assert.equal(await page.title(), "asks for html");
});

test("the button above the slide adds a picture from a file", async () => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add picture", exact: true }).click();
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(96, 96);
    canvas.getContext("2d")!.fillRect(0, 0, 96, 96);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())];
  });
  await (await chooser).setFiles({ name: "seal.png", mimeType: "image/png", buffer: Buffer.from(png) });
  await objectCount(6);
  assert.deepEqual([(await newest()).label, await selected()], ["seal", ["seal"]]);
});

test("text from outside becomes a text box with only the words in it, and the box fits", async () => {
  await copyOutside({ plain: "Net debt\r\n2.4x EBITDA\r\n", html: "<b style='color:red'>Net debt</b><script>1</script>" });
  await press("PageDown", "Control+v");
  await objectCount(2, 1);
  const box = await newest(1);
  assert.ok(box.kind === "text");
  assert.equal(words(box), "Net debt\n2.4x EBITDA");
  // The slide is dark
  assert.deepEqual([box.color, box.fontFace, box.runs.some((run) => run.bold)], ["FFFFFF", "Georgia", false]);
  assert.ok(box.w > 1 && box.w < 2.5 && box.h > 0.55 && box.h < 0.75, `${box.w} x ${box.h}`);
  assert.deepEqual(await selected(), ["Net debt 2.4x EBITDA"]);
  await press("Control+z");
  assert.equal(await undoButton().isDisabled(), true);
});

test("a long text wraps and stays on the slide", async () => {
  await copyOutside({ plain: "The company sells to hospitals and clinics in nine states. ".repeat(8).trim() });
  await press("Control+v");
  await objectCount(6);
  const { x, y, w, h } = await newest();
  assert.ok(x >= 0 && y >= 0 && x + w <= 13.34 && y + h <= 7.5 && w > 5 && h > 0.9, `${[x, y, w, h]}`);
});

test("cells whose text and HTML differ are not pasted as loose numbers", async () => {
  await copyOutside({ plain: "Revenue\t57.9\r\nEBITDA\t13.9\r\n", html: "<table><tr><td>Revenue</td><td>57.9</td></tr></table>", png: { width: 100, height: 40 } });
  await press("Control+v");
  assert.match((await message()) ?? "", /could not be read with certainty/);
  assert.equal((await elements()).length, 5);
});

// ---------------------------------------------------------------- new text box

test("a new text box can be typed in at once, and one Undo takes it back", async () => {
  await page.getByRole("button", { name: "Add text box", exact: true }).click();
  await page.keyboard.type("Net debt");
  const box = await newest();
  assert.equal(words(box), "Net debt");
  assert.ok(box.kind === "text" && box.fontFace === "Georgia");
  await press("Escape");
  assert.deepEqual(await selected(), ["Net debt"]);
  await press("Control+z");
  assert.equal((await elements()).length, 5);
  assert.equal(await undoButton().isDisabled(), true);
});

test("a new text box that stays empty goes away without a trace", async () => {
  await page.getByRole("button", { name: "Add text box", exact: true }).click();
  await page.getByRole("textbox", { name: "Slide text" }).waitFor();
  await press("Escape");
  await objectCount(5);
  assert.equal(await undoButton().isDisabled(), true);
  await page.getByRole("button", { name: "Add text box", exact: true }).click();
  await page.keyboard.type("x");
  await press("Backspace");
  await page.mouse.click(...(await at(11, 7)));
  await objectCount(5);
  assert.equal(await undoButton().isDisabled(), true);
});

test("a text box from the menu starts where the user right-clicked", async () => {
  await page.mouse.click(...(await at(10.5, 0.5)), { button: "right" });
  await choose("Add text box");
  await page.keyboard.type("Note");
  assert.deepEqual(boxOf(await newest()).slice(0, 2), [10.5, 0.5]);
});

// ---------------------------------------------------------------- layer order

const onScreen = () => page.locator("[data-testid=pptx-slide-canvas] [data-object]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")!.split(": ")[1]));
async function inFile() {
  const base64 = await page.evaluate(async () => window.shelfware.exportDeck(await window.shelfware.slidesNow(), "16:9"));
  const xml = (await (await JSZip.loadAsync(base64, { base64: true })).file("ppt/slides/slide1.xml")?.async("string")) ?? "";
  // Where each object starts, in inches: enough to tell them apart
  return [...xml.matchAll(/<(?:a|p):off\s+x="(\d+)"\s+y="(\d+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])].map((n) => round(n / 914400)).join()).filter((p) => p !== "0,0");
}
const START = { Card: "2,2", ARR: "2.2,2.2", Logo: "8,2", Table: "1,5", Chart: "6,4" };

test("the order is the same on the slide, in the layers panel and in the PowerPoint file", async () => {
  const check = async (expected: Array<keyof typeof START>) => {
    assert.deepEqual(await onScreen(), expected);
    assert.deepEqual(await names(), expected);
    assert.deepEqual(await inFile(), expected.map((name) => START[name]));
  };
  await check(["Card", "ARR", "Logo", "Table", "Chart"]);
  await click("Card");
  await page.getByRole("button", { name: "Bring to front" }).click();
  await check(["ARR", "Logo", "Table", "Chart", "Card"]);
  await page.getByRole("button", { name: "Send backward" }).click();
  await check(["ARR", "Logo", "Table", "Card", "Chart"]);
  await press("Control+Shift+BracketLeft");
  await check(["ARR", "Logo", "Card", "Table", "Chart"]);
  await press("Control+Shift+BracketRight");
  await check(["ARR", "Logo", "Table", "Card", "Chart"]);
  await onSlide("Card").click({ button: "right", position: { x: 5, y: 5 } });
  await choose("Send to back");
  await check(["Card", "ARR", "Logo", "Table", "Chart"]);
  await press("Control+z");
  await check(["ARR", "Logo", "Table", "Card", "Chart"]);
  assert.deepEqual(await selected(), ["Card"]);
});

test("several objects change their order together, in one step", async () => {
  await pickCard();
  await page.getByRole("button", { name: "Bring to front" }).click();
  assert.deepEqual(await onScreen(), ["Logo", "Table", "Chart", "Card", "ARR"]);
  await press("Control+z");
  assert.equal(await undoButton().isDisabled(), true);
  await page.getByRole("button", { name: "Send to back" }).click();
  assert.equal(await undoButton().isDisabled(), true, "nothing changed, so there is nothing to undo");
});

test("what lies behind a chart shines through, as in PowerPoint, also in the hole of a doughnut", async () => {
  // The look of the real app that matters here
  await page.addStyleTag({ content: ".bg-white { background-color: #fff }" });
  const behind = shape("Panel", 5, 3, 6, 4);
  for (const chartType of ["col", "bar", "doughnut"] as const) {
    const series = [{ ...chart.series[0], values: chartType === "doughnut" ? [57.9, 0] : [48.6, 57.9] }];
    await page.evaluate((s) => window.shelfware.openApp(s), [slide("Chart", [behind, { ...chart, chartType, series }])]);
    await onSlide("Chart").waitFor();
    await showSlide();
    const svg = await onSlide("Chart").locator("svg").boundingBox();
    assert.ok(svg);
    const place = chartType === "doughnut" ? { x: svg.x + svg.width / 2, y: svg.y + svg.height / 2 } : { x: svg.x + 3, y: svg.y + 3 };
    const shot = (await page.screenshot({ clip: { ...place, width: 1, height: 1 } })).toString("base64");
    const color = await page.evaluate(async (png) => {
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, shot);
    assert.deepEqual(color, [0xdb, 0xea, 0xfe], chartType);
  }
});

// ---------------------------------------------------------------- right-click menu

test("a right-click selects the object, and the menu shows the keys", async () => {
  await onSlide("Logo").click();
  await click("ARR", [], "right");
  assert.deepEqual(await selected(), ["ARR"]);
  assert.deepEqual(await menuNames(), [
    "Cut", "Copy", "Paste", "Duplicate", "Delete", "Edit text", "Bring to front", "Bring forward", "Send backward", "Send to back",
  ]);
  assert.match((await menu().getByRole("menuitem", { name: "Duplicate", exact: true }).textContent()) ?? "", /Ctrl\+D/);
  await choose("Duplicate");
  assert.equal(await menu().count(), 0);
  assert.equal((await newest()).label, "ARR");
  await press("Delete");
  assert.equal((await elements()).length, 5);
});

test("a right-click on one of several keeps all of them", async () => {
  await pickCard();
  await click("Card", [], "right");
  assert.equal((await menuNames()).includes("Edit text"), false);
  await choose("Delete");
  assert.deepEqual(await names(), ["Logo", "Table", "Chart"]);
});

test("copy and paste work from the menu too", async () => {
  await click("Card", [], "right");
  await choose("Copy");
  await press("PageDown");
  await page.mouse.click(...(await at(10, 5)), { button: "right" });
  await choose("Paste");
  await objectCount(2, 1);
  assert.deepEqual(boxOf(await newest(1)), [2, 2, 3, 1.5]);
});

test("Paste in the menu never brings something old: after another program was used, it asks for Ctrl+V", async () => {
  await click("Card");
  await press("Control+c");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.click(...(await at(12, 0.5)), { button: "right" });
  await choose("Paste");
  assert.match((await message()) ?? "", /Press Ctrl\+V/);
  assert.equal((await elements()).length, 5);
});

test("a right-click on the empty slide clears the selection and offers new objects", async () => {
  await click("Card");
  await page.mouse.click(...(await at(12, 0.5)), { button: "right" });
  assert.deepEqual(await selected(), []);
  assert.deepEqual(await menuNames(), ["Paste", "Add text box", "Add picture", "Select all"]);
  await choose("Select all");
  assert.equal((await selected()).length, 5);
});

test("the menu works with the keyboard, and Esc closes only the menu", async () => {
  await onSlide("Logo").click({ button: "right" });
  await press("ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
  await objectCount(6);
  await onSlide("Table").locator('td[data-cell="0,0"]').click({ button: "right" });
  await press("ArrowDown", "Escape");
  assert.equal(await menu().count(), 0);
  assert.deepEqual(await selected(), ["Table"]);
  await onSlide("Chart").click({ button: "right" });
  await page.mouse.click(...(await at(12, 0.5)));
  assert.equal(await menu().count(), 0);
});

test("in a table, the rows and columns are part of the same menu, and the rest is about the whole table", async () => {
  await onSlide("Table").locator('td[data-cell="1,1"]').click({ button: "right" });
  assert.equal(await menu().count(), 1);
  assert.deepEqual(await menuNames(), [
    "Insert row above", "Insert row below", "Insert column left", "Insert column right", "Delete row", "Delete column",
    "Cut cells", "Copy cells", "Cut table", "Copy table", "Paste", "Duplicate table", "Delete table", "Bring to front", "Bring forward", "Send backward", "Send to back",
  ]);
  await choose("Copy table");
  await press("PageDown", "Control+v");
  await objectCount(2, 1);
  assert.equal((await newest(1)).kind, "table");
  await press("PageUp");
  await onSlide("Table").locator('td[data-cell="1,1"]').click({ button: "right" });
  await choose("Insert row below");
  const now = await find("Table");
  assert.equal(now.kind === "table" && now.rows.length, 3);
});

test("a right-click on a resize square is about the object, not about the empty slide", async () => {
  await click("Logo");
  await page.locator("[data-handle=nw]").click({ button: "right" });
  assert.deepEqual(await selected(), ["Logo"]);
  assert.equal((await menuNames())[0], "Cut");
});

test("a right-click on the edge of a row or column is about that row or column", async () => {
  await onSlide("Table").locator('td[data-cell="0,0"]').click();
  await page.locator("[data-strip=column][data-at='1']").click({ button: "right" });
  assert.ok((await menuNames()).includes("Copy table"));
  await choose("Delete column");
  const now = await find("Table");
  assert.deepEqual(now.kind === "table" && now.rows.flat().map((c) => c.text), ["Metric", "Revenue"]);
});

test("a right-click on the table tools leaves the selection alone", async () => {
  await onSlide("Table").locator('td[data-cell="0,0"]').click();
  await page.getByRole("toolbar", { name: "Table tools" }).getByRole("button", { name: "Bold" }).click({ button: "right" });
  assert.deepEqual(await selected(), ["Table"]);
  assert.equal(await menu().count(), 0);
});

test("a right-click in the slide list goes to that slide and offers what can be done with it", async () => {
  await page.getByRole("button", { name: /^Select slide 2/ }).click({ button: "right" });
  assert.equal(await shownSlide(), "Team");
  assert.deepEqual(await menuNames(), ["Duplicate slide", "Move up", "Move down", "Exclude from export"]);
  await choose("Move up");
  assert.deepEqual((await slides()).map((s) => s.id), ["Team", "Results", "Empty"]);
  await page.getByRole("button", { name: /^Select slide 1/ }).click({ button: "right" });
  assert.equal(await menu().getByRole("menuitem", { name: "Move up" }).isDisabled(), true);
  await choose("Exclude from export");
  assert.equal((await slides())[0].excluded, true);
});

test("while the user types, a right-click belongs to the browser", async () => {
  await onSlide("ARR").dblclick();
  await page.getByRole("textbox", { name: "Slide text" }).click({ button: "right" });
  assert.equal(await menu().count(), 0);
});

// ---------------------------------------------------------------- keys

test("Page Up and Page Down go to another slide and stop at the ends, also with the original HTML open", async () => {
  await click("Card");
  await press("PageUp");
  assert.deepEqual([await shownSlide(), await selected()], ["Results", ["Card"]]);
  await press("PageDown");
  assert.deepEqual([await shownSlide(), await selected()], ["Team", []]);
  await page.getByText("Original", { exact: true }).click();
  await press("PageDown", "PageDown");
  assert.equal(await shownSlide(), "Empty");
  await press("PageUp");
  assert.equal(await shownSlide(), "Team");
  assert.equal(await undoButton().isDisabled(), true);
});

test("the slide list scrolls along, and the page stays where it is", async () => {
  await page.addStyleTag({ content: "[data-testid=slides-sidebar] .studio-scroll { height: 200px; overflow: auto; position: relative; }" });
  await showSlide();
  const top = await page.evaluate(() => scrollY);
  await press("PageDown", "PageDown");
  const isSeen = await page.locator('[aria-label^="Select slide "][aria-current=true]').evaluate((el) => {
    const [list, item] = [el.closest(".studio-scroll")!.getBoundingClientRect(), el.getBoundingClientRect()];
    return item.top >= list.top - 1 && item.top < list.bottom;
  });
  assert.equal(isSeen, true);
  assert.equal(await page.evaluate(() => scrollY), top);
});

test("Tab goes from object to object, Enter and F2 open the text", async () => {
  await click("Card");
  await press("Tab");
  assert.deepEqual(await selected(), ["ARR"]);
  await press("Enter");
  await page.keyboard.type("!");
  await press("Escape", "F2");
  await page.keyboard.type("?");
  await press("Escape");
  assert.match(words(await find("ARR")), /!.*\?|\?.*!/);
  await press("Shift+Tab", "Shift+Tab");
  assert.deepEqual(await selected(), ["Chart"]);
});

test("Tab on a button goes to the next button", async () => {
  await click("Card");
  await page.getByRole("tab", { name: "PPTX Preview" }).focus();
  await press("Tab");
  assert.deepEqual(await selected(), ["Card"]);
  assert.equal(await page.getByRole("tab", { name: "Compare" }).evaluate((el) => el === document.activeElement), true);
});

test("Shift+arrow resizes from the middle, Ctrl+arrow moves finely", async () => {
  await click("Card");
  await press("Shift+ArrowRight", "Shift+ArrowUp");
  assert.deepEqual(boxOf(await find("Card")), [1.95, 1.95, 3.1, 1.6]);
  await press("Control+z", "Control+ArrowRight");
  assert.deepEqual(boxOf(await find("Card")), [2.01, 2, 3, 1.5]);
  await onSlide("Logo").click();
  await press("Shift+ArrowRight");
  assert.deepEqual(boxOf(await find("Logo")).slice(2), [2.1, 1.05]);
});

test("a table that is made lower with the keys keeps room for its text", async () => {
  await onSlide("Table").locator('td[data-cell="0,0"]').click();
  await press("Escape");
  for (let i = 0; i < 12; i++) await press("Shift+ArrowDown");
  const [, y, , h] = boxOf(await find("Table"));
  assert.ok(h > 0.55 && h < 0.8, `the table is ${h} high`);
  assert.ok(Math.abs(y + h / 2 - 5.6) < 0.02, "its middle stays where it was");
  await press("Control+z");
  assert.deepEqual(boxOf(await find("Table")), [1, 5, 4, 1.2]);
});
