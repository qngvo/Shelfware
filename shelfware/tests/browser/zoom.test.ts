import assert from "node:assert/strict";
import test from "node:test";
import {
  at, boxOf, canvas, deck, dragBy, find, isInView, level, middle, near, onSlide, open, page, placeAt, press, scrollTo, selected, settled, shape, slide, slideBox, slides, stage, text, undoButton, wasLeftToBrowser, wheelAt, zoomButton, zoomTo,
} from "./zoomed-app.ts";

/** Zoom and moving around, in the full app with a real mouse and keyboard. */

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

test("a text counts by its letters: zoomed in, they are in view and not the empty part of its box", async () => {
  await open([slide("Results", [text("Card", 0.5, 3, 12, 0.4)])]);
  await onSlide("Card").click();
  await zoomTo(400);
  const letters = await boxOf(onSlide("Card").locator("[data-run]"));
  const view = await boxOf(stage());
  assert.ok(letters.left >= view.left && letters.right <= view.right && letters.top >= view.top && letters.bottom <= view.bottom, JSON.stringify([letters, view]));
});

test("a fast wheel: the slide and what is on it are drawn in one size, in every frame", async () => {
  const mouse = await at(6, 3);
  const broken = await page.evaluate(async ([clientX, clientY]) => {
    const problems: string[] = [];
    const onError = (e: ErrorEvent) => void problems.push(e.message);
    window.addEventListener("error", onError);
    for (let i = 0; i < 20; i++) {
      window.dispatchEvent(new WheelEvent("wheel", { clientX, clientY, deltaY: i < 10 ? -8 : 8, ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise((done) => requestAnimationFrame(done));
    }
    window.removeEventListener("error", onError);
    return problems;
  }, mouse);
  assert.deepEqual(broken, []);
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

test("another file starts at Fit", async () => {
  const fit = await level();
  await zoomTo(300);
  await page.locator("input[type=file][accept*=html]").setInputFiles({ name: "new.html", mimeType: "text/html", buffer: Buffer.from('<section class="slide"><h1>New deck</h1></section>') });
  await onSlide("New deck").waitFor();
  await settled();
  assert.equal(await level(), fit);
});
