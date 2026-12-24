import assert from "node:assert/strict";
import test from "node:test";
import {
  at, boxOf, canvas, deck, dragBy, find, isInView, level, middle, near, onSlide, open, page, placeAt, press, scrollTo, selected, settled, shape, slide, slideBox, slides, stage, text,
  undoButton, wheelAt, zoomButton, zoomTo,
} from "./zoomed-app.ts";

/** Working on a slide that is zoomed: everything follows the mouse, keeps its size on the screen, and can be seen. */

const centerOf = (box: { left: number; right: number; top: number; bottom: number }): [number, number] => [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
const square = (handle: string) => boxOf(page.locator(`[data-handle=${handle}]`));
const width = async (id: string) => (await find(id)).w;

// ---------------------------------------------------------------- dragging

for (const percent of [25, 100, 400]) {
  test(`at ${percent}%, an object and a resize square follow the mouse`, async () => {
    await onSlide("Card").click();
    await zoomTo(percent);
    const inches = (px: number) => px / (0.96 * percent);
    await page.keyboard.down("Alt");
    await dragBy(centerOf(await boxOf(onSlide("Card"))), 50, 30);
    const moved = await find("Card");
    near(moved.x, 1 + inches(50), 0.02, "x");
    near(moved.y, 1 + inches(30), 0.02, "y");
    // At 400% the corner of the card is out of view
    await stage().evaluate((el, [x, y]) => {
      const view = el.getBoundingClientRect();
      el.scrollBy(x - (view.left + view.right) / 2, y - (view.top + view.bottom) / 2);
    }, centerOf(await square("se")));
    await settled();
    await dragBy(centerOf(await square("se")), 40, 20);
    await page.keyboard.up("Alt");
    const resized = await find("Card");
    near(resized.w, 2 + inches(40), 0.02, "width");
    near(resized.h, 1 + inches(20), 0.02, "height");
  });
}

test("the wheel scrolls in the middle of a drag, and the object stays under the mouse", async () => {
  await onSlide("Card").click();
  await zoomTo(200);
  await page.keyboard.down("Alt");
  const start = centerOf(await boxOf(onSlide("Card")));
  await dragBy(start, 30, 20, {
    during: async () => {
      await page.mouse.wheel(0, 150);
      await page.waitForTimeout(300);
      await settled();
      near(centerOf(await boxOf(onSlide("Card")))[1], start[1] + 20, 2, "under the mouse while it is dragged");
    },
  });
  await page.keyboard.up("Alt");
  near((await find("Card")).y, 1 + (20 + 150) / 192, 0.02, "y");
  near(centerOf(await boxOf(onSlide("Card")))[1], start[1] + 20, 2, "under the mouse at the end");
});

test("dragged to the edge, the slide scrolls and the object stays under the mouse. It is one step for Undo", async () => {
  await onSlide("Card").click();
  await zoomTo(300);
  const view = await boxOf(stage());
  const start = centerOf(await boxOf(onSlide("Card")));
  const before = await slideBox();
  await page.keyboard.down("Alt");
  await dragBy(start, view.right - 5 - start[0], 0, { during: () => page.waitForTimeout(400) });
  await page.keyboard.up("Alt");
  await settled();
  const scrolled = before.left - (await slideBox()).left;
  assert.ok(scrolled > 100, `scrolled ${scrolled}`);
  near(centerOf(await boxOf(onSlide("Card")))[0], view.right - 5, 2, "under the mouse");
  near((await find("Card")).x, 1 + (view.right - 5 - start[0] + scrolled) / 288, 0.02, "x");
  await undoButton().click();
  assert.equal((await find("Card")).x, 1);
  assert.ok(await undoButton().isDisabled());
});

test("what starts at the edge and goes away from it does not scroll", async () => {
  await onSlide("Card").click();
  await zoomTo(300);
  // The right half of the card is out of view
  const [card, view] = [await boxOf(onSlide("Card")), await boxOf(stage())];
  await stage().evaluate((el, by) => el.scrollBy(by, 0), centerOf(card)[0] - (view.right - 12));
  await settled();
  const before = await slideBox();
  await dragBy([view.right - 14, centerOf(await boxOf(onSlide("Card")))[1]], -8, 0, { during: () => page.waitForTimeout(250) });
  assert.equal((await slideBox()).left, before.left);
});

test("a selection box at the edge scrolls on, and takes what it passed", async () => {
  await zoomTo(200);
  await scrollTo(0, 0);
  const view = await boxOf(stage());
  assert.ok(!(await isInView("Far")));
  const from = await at(0.3, 0.3);
  await dragBy(from, view.right - 4 - from[0], view.bottom - 4 - from[1], {
    during: async () => {
      for (let i = 0; i < 40 && !(await isInView("Far")); i++) await page.waitForTimeout(100);
      const box = await boxOf(page.getByTestId("selection-box"));
      assert.ok(box.left >= view.left - 1 && box.top >= view.top - 1, "the box is drawn on the slide only, not over the rest of the page");
    },
  });
  assert.deepEqual(await selected(), ["Card", "Far", "Footnote", "Table", "Title"]);
});

test("a table line stays under the mouse while the slide scrolls", async () => {
  await onSlide("Table").click();
  await zoomTo(200);
  const inMiddle = centerOf(await boxOf(page.locator("[data-line=col-1]")))[0] - (await middle())[0];
  await stage().evaluate((el, by) => el.scrollBy(by, 0), inMiddle);
  await settled();
  const line = centerOf(await boxOf(page.locator("[data-line=col-1]")));
  await page.keyboard.down("Alt");
  // Not in its middle: the line between the rows is there
  await dragBy([line[0], line[1] + 25], -40, 0, {
    during: async () => {
      await page.mouse.wheel(60, 0);
      await page.waitForTimeout(300);
      await settled();
    },
  });
  await page.keyboard.up("Alt");
  const now = await find("Table");
  near(now.kind === "table" ? now.colWidthsIn![0] : 0, 5 + 20 / 192, 0.02, "the first column");
});

test("zoom does nothing while something is dragged", async () => {
  await onSlide("Card").click();
  await zoomTo(100);
  await dragBy(centerOf(await boxOf(onSlide("Card"))), 40, 0, {
    during: async () => {
      await press("Control+=");
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -200);
      await page.keyboard.up("Control");
    },
  });
  assert.equal(await level(), 100);
});

// ---------------------------------------------------------------- arrow keys

test("the arrow keys move and resize in smaller steps when zoomed in, and look the same on the screen", async () => {
  const steps: Record<number, number[]> = { 25: [0.05, 0.01, 0.1, 0.02], 100: [0.05, 0.01, 0.1, 0.02], 200: [0.025, 0.005, 0.05, 0.01], 400: [0.013, 0.003, 0.026, 0.006] };
  for (const [percent, [move, fine, resize, fineResize]] of Object.entries(steps)) {
    await open(deck);
    await onSlide("Card").click();
    await zoomTo(Number(percent));
    const { x: left } = await find("Card");
    await press("ArrowRight");
    near((await find("Card")).x - left, move, 0.0001, `arrow at ${percent}%`);
    await press("Control+ArrowRight");
    near((await find("Card")).x - left, move + fine, 0.0001, `Ctrl and arrow at ${percent}%`);
    await press("Shift+ArrowRight");
    near(await width("Card"), 2 + resize, 0.0001, `Shift and arrow at ${percent}%`);
    await press("Control+Shift+ArrowRight");
    near(await width("Card"), 2 + resize + fineResize, 0.0001, `Ctrl, Shift and arrow at ${percent}%`);
  }
});

test("at 400%, several objects keep the space between them, and a held key is one step for Undo", async () => {
  await onSlide("Card").click();
  await onSlide("Title").click({ modifiers: ["Shift"] });
  const places = async () => [await find("Card"), await find("Title")].map(({ x, y }) => [x, y]);
  const before = await places();
  await zoomTo(400);
  for (let i = 0; i < 15; i++) await press("ArrowRight");
  const now = await places();
  near(now[0][0] - before[0][0], 15 * 0.013, 0.0001, "the way");
  near(now[1][0] - now[0][0], before[1][0] - before[0][0], 0.0001, "the space between");
  await undoButton().click();
  assert.deepEqual(await places(), before);
});

// ---------------------------------------------------------------- snapping

/** Scrolls so that the middle of an object is in the middle of the view. */
const center = async (label: string) => {
  const [[x, y], [toX, toY]] = [centerOf(await boxOf(onSlide(label))), await middle()];
  await stage().evaluate((el, by) => el.scrollBy(...by), [x - toX, y - toY] as [number, number]);
  await settled();
};

test("snapping counts on the screen: 5 pixels snap at 100% and at 400%, 12 do not", async () => {
  for (const percent of [100, 400]) {
    await open([slide("Results", [shape("Card", 1.5, 2, 2, 1), shape("Title", 4, 1, 4, 0.4)])]);
    await onSlide("Card").click();
    await zoomTo(percent);
    const perIn = 0.96 * percent;
    /** Lets go when the right edge of the card is this far before the left edge of the title. */
    const dropBefore = async (px: number) => {
      await center("Card");
      await dragBy(centerOf(await boxOf(onSlide("Card"))), 0.5 * perIn - px, 0);
      return (await find("Card")).x;
    };
    assert.equal(await dropBefore(5), 2, `5 pixels at ${percent}%`);
    await undoButton().click();
    near(await dropBefore(12), 2 - 12 / perIn, 1.5 / perIn, `12 pixels at ${percent}%`);
  }
});

// ---------------------------------------------------------------- size on the screen

test("squares, frames and table strips keep their size on the screen at every zoom", async () => {
  /** The square, the distance from the object to its frame, and the thinnest part of the line around a table cell. */
  const sizes = async (percent: number) => {
    await zoomTo(percent);
    const [card, frame] = [await boxOf(onSlide("Card")), await boxOf(page.locator("[data-frame-of=Card]"))];
    return [(await square("se")).width, card.left - frame.left, frame.bottom - card.bottom];
  };
  await onSlide("Card").click();
  for (const percent of [25, 75, 100, 400]) {
    const [size, left, bottom] = await sizes(percent);
    near(size, 9, 0.1, `square at ${percent}%`);
    near(left, 1.5, 0.1, `frame on the left at ${percent}%`);
    near(bottom, 1.5, 0.1, `frame below at ${percent}%`);
  }
  await zoomButton("Fit").click();
  await onSlide("Table").click();
  for (const percent of [25, 75, 400]) {
    await zoomTo(percent);
    near((await boxOf(page.locator("[data-strip=column]").first())).height, 7, 0.1, `strip of the table at ${percent}%`);
    near((await boxOf(page.getByRole("button", { name: "Select or move the table" }))).width, 18, 0.3, `grip of the table at ${percent}%`);
  }
});

test("the place and size at a drag can be read at every zoom", async () => {
  await onSlide("Card").click();
  for (const percent of [25, 400]) {
    await zoomTo(percent);
    await dragBy(centerOf(await boxOf(onSlide("Card"))), 20, 0, {
      during: async () => near((await boxOf(page.getByTestId("live-bounds-readout"))).height, 20, 5, `height at ${percent}%`),
    });
  }
  // The table is much wider than the view
  await onSlide("Table").click();
  await zoomTo(400);
  await scrollTo(0, await stage().evaluate((el) => el.scrollTop));
  await dragBy(centerOf(await boxOf(page.getByRole("button", { name: "Select or move the table" }))), 20, 0, {
    during: async () => {
      const [label, view] = [await boxOf(page.getByTestId("live-bounds-readout")), await boxOf(stage())];
      assert.ok(label.left >= view.left && label.right <= view.right && label.bottom <= view.bottom, JSON.stringify([label, view]));
    },
  });
});

test("the right-click menu opens at the mouse, and is about the place on the slide", async () => {
  const mouse = await wheelAt(9, 3, 8);
  await page.mouse.click(...mouse, { button: "right" });
  const menu = await boxOf(page.getByRole("menu"));
  near(menu.left, mouse[0], 1, "left");
  near(menu.top, mouse[1], 1, "top");
  await page.getByRole("menuitem", { name: "Add text box" }).click();
  await page.keyboard.type("Here");
  await press("Escape");
  const box = (await slides())[0].elements.find((el) => el.label === "Here");
  assert.ok(box);
  near(box.x, 9, 0.05, "x");
  near(box.y, 3, 0.2, "y");
});

// ---------------------------------------------------------------- what must come into view

/** Zoomed in at the top left corner. */
const atCorner = async () => {
  await zoomTo(300);
  await scrollTo(0, 0);
};

test("Undo shows the object that it changes", async () => {
  await onSlide("Far").click();
  await press("ArrowUp", "Escape");
  await atCorner();
  assert.ok(!(await isInView("Far")));
  await press("Control+z");
  await settled();
  assert.deepEqual(await selected(), ["Far"]);
  assert.ok(await isInView("Far"));
});

test("Tab shows the next object, and the slide does not move inside its frame", async () => {
  await open([slide("Results", [shape("Card", 1, 1, 2, 1), shape("Over", 12.5, 6.5, 2, 2)])]);
  await onSlide("Card").click();
  await atCorner();
  await press("Tab");
  await settled();
  assert.deepEqual(await selected(), ["Over"]);
  const [over, view] = [await boxOf(onSlide("Over")), await boxOf(stage())];
  assert.ok(over.left < view.right - 20 && over.top < view.bottom - 20, "in view");
  const inside = await canvas().evaluate((el) => [el, ...el.querySelectorAll("*")].map((each) => each.scrollLeft + each.scrollTop).filter(Boolean));
  assert.deepEqual(inside, []);
});

test("a click in the layers list shows the object", async () => {
  await atCorner();
  await page.getByTestId("layers-sidebar").getByRole("button", { name: /Far/ }).first().click();
  await settled();
  assert.deepEqual(await selected(), ["Far"]);
  assert.ok(await isInView("Far"));
});

test("an object that goes out of view with the arrow keys is followed", async () => {
  await onSlide("Card").click();
  await zoomTo(300);
  for (let i = 0; i < 60; i++) await press("ArrowRight");
  await settled();
  assert.ok(await isInView("Card"));
});

test("a key that changes nothing does not pull the view back later", async () => {
  await onSlide("Card").click();
  // Until the card is as narrow as it can be
  for (let i = 0; i < 25; i++) await press("Shift+ArrowLeft");
  await zoomTo(300);
  await press("Shift+ArrowLeft");
  await scrollTo(99999, 99999);
  const before = await slideBox();
  await page.getByRole("button", { name: "Wireframe" }).click();
  await settled();
  assert.deepEqual(await slideBox(), before);
});

test("a click opens the side panel, and the object stays in view beside it", async () => {
  await page.getByRole("button", { name: "Collapse layers panel" }).click();
  await wheelAt(12.9, 6.5, 8);
  await scrollTo(99999, 99999);
  assert.ok(await isInView("Far"));
  await onSlide("Far").click();
  await page.getByTestId("layers-sidebar").waitFor();
  await settled();
  assert.ok(await isInView("Far"));
});

test("a new text box, a pasted object and a copy are shown", async () => {
  await onSlide("Far").click();
  await press("Control+c", "Escape");
  await atCorner();
  await press("Control+v");
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=pptx-slide-canvas] [aria-label$=": Far"]').length === 2);
  await settled();
  const pasted = await boxOf(page.locator("[data-testid=pptx-slide-canvas] [aria-pressed=true]"));
  const view = await boxOf(stage());
  assert.ok(pasted.left >= view.left && pasted.right <= view.right && pasted.top >= view.top && pasted.bottom <= view.bottom, "the pasted object");

  await atCorner();
  await page.getByRole("button", { name: "Add text box" }).click();
  await page.keyboard.type("New");
  await settled();
  const typed = await boxOf(page.getByRole("textbox", { name: "Slide text" }));
  assert.ok(typed.left >= view.left && typed.top >= view.top && typed.top < view.bottom - 10, "the text box");
});

test("the cursor stays in view while the user types", async () => {
  await open([slide("Results", [shape("Card", 1, 1, 2, 1), text("Note", 0.5, 3, 12, 0.4, { runs: [{ text: "The long note ".repeat(12) }] })])]);
  await onSlide("Note").click();
  await atCorner();
  const caret = () =>
    page.evaluate(() => {
      const range = window.getSelection()!.getRangeAt(0).cloneRange();
      const { left, top, bottom } = range.getBoundingClientRect();
      return { left, top, bottom };
    });
  const isCaretInView = async () => {
    await settled();
    const [now, view] = [await caret(), await boxOf(stage())];
    assert.ok(now.left > view.left && now.left < view.right && now.top > view.top && now.bottom < view.bottom, JSON.stringify([now, view]));
  };
  await press("Enter"); // The cursor goes to the end of the text
  await page.keyboard.type("x");
  await isCaretInView();
  await press("Control+Home");
  await page.keyboard.type("y");
  await isCaretInView();
});

test("F2 on a text that is out of view shows its cursor before the first letter", async () => {
  await onSlide("Footnote").click();
  await atCorner();
  await press("F2");
  await settled();
  const [box, view] = [await boxOf(page.getByRole("textbox", { name: "Slide text" })), await boxOf(stage())];
  assert.ok(box.top > view.top && box.bottom < view.bottom, JSON.stringify([box, view]));
});

test("a table at 400%: the arrow keys show the next cell, and a double-click edits the cell under the mouse", async () => {
  await onSlide("Table").click();
  await zoomTo(400);
  await press("Enter", "ArrowRight", "ArrowRight", "ArrowDown");
  await settled();
  const last = canvas().locator("td[data-cell='1,2']");
  const [box, view] = [await boxOf(last), await boxOf(stage())];
  assert.ok(box.right > view.left + 100 && box.left < view.right - 100 && box.top >= view.top && box.bottom <= view.bottom, JSON.stringify([box, view]));
  const words = await boxOf(last.locator("span").first());
  await page.mouse.dblclick(...centerOf(words));
  await page.keyboard.type("35.0");
  await press("Escape");
  const table = await find("Table");
  assert.equal(table.kind === "table" && table.rows[1][2].text, "35.0");
});

test("the table toolbar stays beside the slide list, also when the table starts out of view", async () => {
  await onSlide("Table").click();
  await zoomTo(300);
  await stage().evaluate((el) => el.scrollBy(500, 0));
  await settled();
  const [bar, view] = [await boxOf(page.locator("body > [data-keeps-typing]")), await boxOf(stage())];
  assert.ok(bar.left >= view.left, `${bar.left} starts right of ${view.left}`);
});

// ---------------------------------------------------------------- the same work, the same result

test("a column fitted to its text gets the same width at every zoom", async () => {
  const widths: number[] = [];
  for (const percent of [25, 100, 400]) {
    await open(deck);
    await onSlide("Table").click();
    await zoomTo(percent);
    const line = page.locator("[data-line=col-1]");
    const [lineBox, view] = [await boxOf(line), await boxOf(stage())];
    if (lineBox.left > view.right || lineBox.left < view.left) await stage().evaluate((el, by) => el.scrollBy(by, 0), lineBox.left - (view.left + view.right) / 2);
    await settled();
    await page.mouse.dblclick(...centerOf(await boxOf(line)));
    const table = await find("Table");
    widths.push(table.kind === "table" ? table.colWidthsIn![0] : 0);
  }
  near(widths[0], widths[1], 0.003, "25%");
  near(widths[2], widths[1], 0.003, "400%");
});

test("the exported file is the same at every zoom", async () => {
  const files: string[][] = [];
  for (const percent of [null, 25, 400]) {
    if (percent) await zoomTo(percent);
    await page.getByRole("button", { name: "Export PPTX" }).first().click();
    const download = page.waitForEvent("download", { timeout: 20_000 });
    await page.getByRole("dialog").getByRole("button", { name: /Export/ }).last().click();
    const { default: JSZip } = await import("jszip");
    const { readFile } = await import("node:fs/promises");
    const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
    files.push(await Promise.all(Object.keys(zip.files).filter((name) => /slides\/slide\d+\.xml$/.test(name)).sort().map((name) => zip.file(name)!.async("string"))));
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  }
  assert.equal(files[0].length, 2);
  assert.deepEqual(files[1], files[0]);
  assert.deepEqual(files[2], files[0]);
});

// ---------------------------------------------------------------- phone

test("on a phone the slide is zoomed inside its own area, which does not get taller", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  const before = await boxOf(stage());
  assert.ok((await boxOf(canvas())).width > 340);
  await zoomButton("Zoom in").click();
  await zoomTo(200);
  const now = await boxOf(stage());
  assert.deepEqual([now.width, now.height], [before.width, before.height]);
  const control = await boxOf(page.getByRole("group", { name: "Zoom" }));
  assert.ok(control.right <= now.right && control.bottom <= now.bottom && control.left >= now.left);
  const [x] = await placeAt(...(await middle()));
  assert.ok(x > 0 && x < 13.4);
  assert.equal(await width("Card"), 2);
});

test("a swipe on an object scrolls and selects nothing. A tap selects it, and then the finger moves it", async () => {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, points: Array<{ x: number; y: number }>) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
  const swipe = async ([x, y]: [number, number], dx: number, dy: number) => {
    await touch("touchStart", [{ x, y }]);
    for (let i = 1; i <= 8; i++) {
      await touch("touchMove", [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }]);
      await page.waitForTimeout(16);
    }
    await touch("touchEnd", []);
    await page.waitForTimeout(300);
    await settled();
  };
  await onSlide("Card").click();
  await zoomTo(300);
  await press("Escape");
  const card = async () => centerOf(await boxOf(onSlide("Card")));
  const before = await slideBox();
  await swipe(await card(), -80, 0);
  assert.ok(before.left - (await slideBox()).left > 40, "the slide scrolled");
  assert.deepEqual(await selected(), []);

  const [x, y] = await card();
  await touch("touchStart", [{ x, y }]);
  await touch("touchEnd", []);
  await page.waitForTimeout(100);
  assert.deepEqual(await selected(), ["Card"]);
  await swipe(await card(), 60, 90);
  near((await find("Card")).y, 1 + 90 / 288, 0.13, "moved by the finger");
  assert.ok(await isInView("Card"));
  await cdp.detach();
});
