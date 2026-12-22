import assert from "node:assert/strict";
import test from "node:test";
import * as edit from "./edit.ts";
import { align, distribute, moveBy, resizeBy, snap } from "./geometry.ts";
import { record, redo, startHistory, undo } from "./history.ts";
import { figuresIn, formatNumber, missingFigures, numberFormatCode, parsePrintedNumber } from "./numbers.ts";
import { NO_FOOTER, NO_INSETS, type BoxElement, type Deck, type Paragraph, type TextRun } from "./types.ts";

const slideArea = { w: 13.333, h: 7.5 };
const run = (text: string, style: Partial<TextRun> = {}): TextRun => ({ text, ...edit.DEFAULT_STYLE, ...style });
const para = (...runs: TextRun[]): Paragraph => ({
  runs, align: "left", bullet: "none", level: 0, lineSpacingPt: null, spaceAfterPt: 0,
});
const box = (id: string, ...paragraphs: Paragraph[]): BoxElement => ({
  id, name: id, hidden: false, kind: "box", x: 1, y: 1, w: 2, h: 1, shape: "rect", radiusIn: 0, fill: null,
  fillPicture: null, border: null, shadow: null, paragraphs, valign: "top", wrap: true, insetPt: NO_INSETS, turn: "none",
});
const deck = (...elements: Deck["slides"][number]["elements"]): Deck => ({
  id: "d", title: "Deck", size: "16:9", notes: [], footer: NO_FOOTER, source: { fileName: "", html: "" },
  createdAt: "", updatedAt: "",
  slides: [{
    id: "s1", title: "One", background: { color: "FFFFFF", picture: null }, elements, speakerNotes: "",
    included: true, sourceIndex: 0,
  }],
});

test("reads figures the way bankers print them", () => {
  const value = (text: string) => parsePrintedNumber(text)?.value ?? null;
  assert.equal(value("$18.4M"), 18.4);
  assert.equal(value("1,250"), 1250);
  assert.equal(value("11.2x"), 11.2);
  assert.equal(value("(3.0)"), -3);
  assert.equal(value("($3.0M)"), -3);
  assert.equal(value("$(3.0)M"), -3);
  assert.equal(value("-$4.2M"), -4.2);
  assert.equal(value("\u22122%"), -2);
  assert.equal(value("+58"), 58);
  assert.equal(value("25 bps"), 25);
  assert.equal(value(".5%"), 0.5);
});

test("refuses text that is not exactly one figure", () => {
  for (const text of ["n.a.", "Q4 2026", "10-12", "FY25", "", "$", "3.0)", "1.2.3", "12,34", "~20%"]) {
    assert.equal(parsePrintedNumber(text), null, text);
  }
});

test("prints a figure back exactly as it was read", () => {
  for (const text of ["$70.0M", "1,250", "18%", "11.2x", "($3.0M)", "-$4.2M", "0.05%"]) {
    const read = parsePrintedNumber(text);
    assert.ok(read, text);
    assert.equal(formatNumber(read.value, read), text);
  }
});

test("writes a PowerPoint number code that keeps decimals and brackets", () => {
  assert.equal(
    numberFormatCode({ prefix: "$", suffix: "M", decimals: 1, parentheses: true }),
    '"$"#,##0.0"M";("$"#,##0.0"M")',
  );
  assert.equal(numberFormatCode({ prefix: "", suffix: "", decimals: 0, parentheses: false }), "#,##0;-#,##0");
});

test("finds figures that went missing, counting repeats", () => {
  assert.deepEqual(figuresIn("Revenue of $1,250.0M, up 18%"), ["1250", "18"]);
  assert.deepEqual(missingFigures(["18", "21", "21"], ["21", "18"]), ["21"]);
});

test("a group stops at the slide edge without changing its spacing", () => {
  const moved = moveBy([{ id: "a", x: 1, y: 1, w: 1, h: 1 }, { id: "b", x: 3, y: 1, w: 1, h: 1 }], -5, 0, slideArea);
  assert.equal(moved.get("a")?.x, 0);
  assert.equal(moved.get("b")?.x, 2);
});

test("resizing keeps the opposite corner, and can keep proportions", () => {
  assert.deepEqual(resizeBy({ x: 2, y: 2, w: 2, h: 1 }, "nw", 1, 0.5, slideArea), { x: 3, y: 2.5, w: 1, h: 0.5 });
  assert.deepEqual(
    resizeBy({ x: 0, y: 0, w: 2, h: 1 }, "se", 2, 5, slideArea, { keepRatio: true }),
    { x: 0, y: 0, w: 4, h: 2 },
  );
});

test("aligns one item to the slide and several to each other", () => {
  assert.equal(align([{ id: "a", x: 1, y: 1, w: 3.333, h: 1 }], "center", slideArea).get("a")?.x, 5);
  const two = align([{ id: "a", x: 1, y: 1, w: 1, h: 1 }, { id: "b", x: 4, y: 3, w: 1, h: 1 }], "left", slideArea);
  assert.equal(two.get("b")?.x, 1);
});

test("distributes with equal gaps between unequal items", () => {
  const out = distribute(
    [{ id: "a", x: 0, y: 0, w: 1, h: 1 }, { id: "b", x: 1.2, y: 0, w: 2, h: 1 }, { id: "c", x: 9, y: 0, w: 1, h: 1 }],
    "horizontal",
  );
  assert.deepEqual([out.get("a")?.x, out.get("b")?.x, out.get("c")?.x], [0, 4, 9]);
});

test("snaps to a nearby edge and leaves far ones alone", () => {
  const near = snap({ x: 2.05, y: 5, w: 1, h: 1 }, [{ x: 2, y: 1, w: 1, h: 1 }], slideArea);
  assert.equal(Math.round(near.dx * 100) / 100, -0.05);
  assert.deepEqual(near.guides.map((g) => g.axis), ["x"]);
});

test("undo and redo, with typing as one step", () => {
  let h = startHistory("a");
  h = record(h, "b", "typing");
  h = record(h, "c", "typing");
  assert.equal(undo(h).present, "a");
  assert.equal(redo(undo(h)).present, "c");
  assert.equal(undo(record(h, "d", "other")).present, "c");
});

test("retyping keeps the look of the parts not touched", () => {
  const runs = [run("Revenue grew "), run("18%", { bold: true }), run(" in FY25")];
  const next = edit.retypeRuns(runs, "Revenue grew 21% in FY25");
  assert.equal(next.map((r) => r.text).join(""), "Revenue grew 21% in FY25");
  assert.deepEqual(next.filter((r) => r.bold).map((r) => r.text), ["21%"]);
  assert.equal(edit.retypeRuns(runs, "").map((r) => r.text).join(""), "");
});

test("adding a line copies the style of the line above; other lines stay as they were", () => {
  const lines = [para(run("One", { bold: true })), para(run("Two"))];
  const next = edit.retype(lines, "One\nOne and a half\nTwo");
  assert.equal(edit.textOf(next), "One\nOne and a half\nTwo");
  assert.equal(next[1].runs[0].bold, true);
  assert.equal(next[2], lines[1]);
  assert.equal(edit.textOf(edit.retype(lines, "Two")), "Two");
  assert.equal(edit.textOf(edit.retype([], "New")), "New");
});

test("copying a slide gives new ids and leaves the first slide alone", () => {
  const start = deck(box("a", para(run("x"))));
  const next = edit.duplicateSlide(start, "s1");
  assert.equal(next.slides.length, 2);
  assert.notEqual(next.slides[1].elements[0].id, "a");
  assert.equal(next.slides[0], start.slides[0]);
});

test("replacing a font changes every use of it", () => {
  const next = edit.replaceFont(deck(box("a", para(run("x"), run("y", { font: "Georgia" })))), "Arial", "Tahoma");
  assert.deepEqual(edit.fontsIn(next), ["Georgia", "Tahoma"]);
});

test("answering an unread chart closes its note, and going back to blank reopens it", () => {
  const start: Deck = {
    ...deck({
      id: "c", name: "Chart", hidden: false, kind: "unreadChart", x: 0, y: 0, w: 1, h: 1, picture: "", reason: "", usePicture: false,
    }),
    notes: [{ id: "n", slideId: "s1", elementId: "c", message: "", done: false }],
  };
  const answered = edit.resolveChart(start, "s1", "c", (el) => ({ ...el, usePicture: true }));
  assert.equal(edit.blankCharts(start).length, 1);
  assert.equal(edit.blankCharts(answered).length, 0);
  assert.equal(answered.notes[0].done, true);
  assert.equal(edit.resolveChart(answered, "s1", "c", (el) => ({ ...el, usePicture: false })).notes[0].done, false);
});

test("bringing to front changes order only", () => {
  const next = edit.restack(deck(box("a"), box("b"), box("c")), "s1", ["a"], "front");
  assert.deepEqual(next.slides[0].elements.map((e) => e.id), ["b", "c", "a"]);
});
