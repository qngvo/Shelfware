import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import type { Deck, SlideElement } from "../../lib/deck/types.ts";
import { openLab } from "./open-browser.ts";

/** The whole path in a real browser: HTML file in, deck, PowerPoint file out, read back. */

let page: Page;
let close: () => Promise<void>;

before(async () => {
  ({ page, close } = await openLab());
});
after(() => close());

const fixture = (name: string) => readFileSync(`${import.meta.dirname}/fixtures/${name}.html`, "utf8");
const sample = (name: string) => readFileSync(`${import.meta.dirname}/../../public/samples/${name}.html`, "utf8");

const importDeck = (html: string, name = "test.html"): Promise<Deck> =>
  page.evaluate(([h, n]) => window.shelfware.importHtml(h, n), [html, name] as const);

async function exportDeck(deck: Deck): Promise<JSZip> {
  // As one text, because a list of millions of numbers takes many seconds to leave the browser.
  const base64 = await page.evaluate(async (d) => {
    const bytes = await window.shelfware.buildPptx(d, { speakerNotes: true });
    const reader = new FileReader();
    reader.readAsDataURL(new Blob([bytes]));
    await new Promise((resolve) => reader.addEventListener("load", resolve));
    return String(reader.result).split(",")[1];
  }, deck);
  return JSZip.loadAsync(base64, { base64: true });
}

const slideXml = async (file: JSZip, n: number) => (await file.file(`ppt/slides/slide${n}.xml`)?.async("string")) ?? "";
const words = (element: SlideElement) =>
  element.kind === "box" ? element.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n") : "";
const find = (deck: Deck, slide: number, text: string) => {
  const found = deck.slides[slide].elements.find((el) => words(el).includes(text));
  assert.ok(found?.kind === "box", `"${text}" is on slide ${slide + 1}`);
  return found;
};

test("chart numbers survive from the HTML file to the PowerPoint file", async () => {
  const deck = await importDeck(fixture("hard-charts"));
  const file = await exportDeck(deck);
  const names = Object.keys(file.files).filter((name) => /charts\/chart\d+\.xml$/.test(name)).sort();
  const charts = await Promise.all(
    names.map(async (name) => {
      const xml = (await file.file(name)?.async("string")) ?? "";
      return [...xml.matchAll(/<c:val>[\s\S]*?<\/c:val>/g)].map((m) => [...m[0].matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((v) => Number(v[1])));
    }),
  );
  assert.deepEqual(charts, [
    [[70, 90, 120], [18, 21, 24]],
    [[10, 16], [15, 20]],
    [[-3, 3, 7]],
  ]);
});

test("a chart with one unreadable number is left blank and reported, never estimated", async () => {
  const deck = await importDeck(fixture("hard-charts"));
  const [slide] = deck.slides.filter((s) => s.title === "Bars with one unreadable label");
  const chart = slide.elements.find((el) => el.kind === "unreadChart");
  assert.ok(chart);
  assert.match(chart.picture, /^data:image\/png/);
  assert.ok(deck.notes.some((note) => note.elementId === chart.id && /left blank/.test(note.message)));

  const xml = await slideXml(await exportDeck(deck), 4);
  assert.doesNotMatch(xml, /<p:pic>|graphicFrame|not read/);

  const slides = deck.slides.map((s) => ({
    ...s,
    elements: s.elements.map((el) => (el.id === chart.id ? { ...chart, usePicture: true } : el)),
  }));
  assert.match(await slideXml(await exportDeck({ ...deck, slides }), 4), /<p:pic>/);
});

test("design details that decks rely on are kept", async () => {
  const deck = await importDeck(fixture("design-details"));
  const [first] = deck.slides;

  const boxes = first.elements.filter((el) => el.kind === "box");
  assert.ok(boxes.some((el) => el.name === "Accent bar" && el.fill?.color === "0E5A47"), "accent bar beside the card");
  assert.ok(boxes.some((el) => el.shape === "ellipse" && el.fill?.color === "C8321F"), "dot drawn with ::before");
  assert.ok(boxes.some((el) => el.fillPicture), "color blend");
  assert.match(words(find(deck, 0, "Audited accounts")), /^\u2713/, "check mark drawn with ::before");

  const badge = find(deck, 0, "On track");
  assert.equal(badge.shape, "roundRect");
  assert.ok(badge.fill, "badge text and fill are one object");

  const footnote = find(deck, 0, "EBITDA").paragraphs[0].runs.find((run) => run.text === "1");
  assert.equal(footnote?.script, "super");

  const list = find(deck, 0, "Contracts run");
  assert.deepEqual(list.paragraphs.map((p) => [p.bullet, p.level]), [["bullet", 0], ["bullet", 0], ["bullet", 1]]);
  assert.equal(first.speakerNotes, "Lead with recurring revenue.");
});

test("merged table cells keep their columns", async () => {
  const deck = await importDeck(fixture("design-details"));
  const table = deck.slides[0].elements.find((el) => el.kind === "table");
  assert.ok(table);
  const text = table.rows.map((row) => row.map((cell) => cell.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ")));
  assert.deepEqual(text, [["$M", "FY24A", "FY25E", "Status"], ["Segments", "50.0", "70.0", ""], ["40.0", "50.0", ""], ["Revenue", "90.0", "120.0", ""]]);
  assert.equal(table.rows[1][0].rowspan, 2);
  assert.equal(table.colWidthsIn.length, 4);
  assert.ok(table.rows[3][1].borders.top, "line above the total");
});

test("slides that a script would show later are read; scripts never run", async () => {
  const deck = await importDeck(fixture("design-details"));
  assert.equal(deck.slides.length, 2);
  assert.match(deck.slides[1].title, /^A second slide/);
  assert.ok(deck.notes.some((note) => /with a script/.test(note.message)));
  assert.ok(deck.notes.some((note) => /hidden text/.test(note.message)));

  await importDeck('<section class="slide"><h1>Hi</h1><img src="x" onerror="parent.ran = true"><script>parent.ran = true</script></section>');
  assert.equal(await page.evaluate(() => "ran" in window), false);
});

test("a number that does not reach the slide is reported", async () => {
  const deck = await importDeck('<section class="slide"><h1>Growth of 12%</h1><canvas>Backlog 55.5</canvas></section>');
  assert.ok(deck.notes.some((note) => /not found on this slide: 55\.5\./.test(note.message)));
});

test("text, shape and corner sizes are written correctly", async () => {
  const deck = await importDeck(
    '<style>.slide{width:1280px;height:720px;position:relative}.b{position:absolute;left:96px;top:96px;width:192px;height:96px;background:#0e5a47;border-radius:24px}</style><section class="slide"><div class="b"></div><p style="font:32px Arial">Size</p></section>',
  );
  const xml = await slideXml(await exportDeck(deck), 1);
  assert.match(xml, /<a:off x="914\d{3}" y="914\d{3}"\/><a:ext cx="1828\d{3}" cy="914\d{3}"\/>/);
  assert.match(xml, /name="adj" fmla="val (?:249|250)\d\d"/, "a 24px corner on a 96px side is a quarter");
  assert.match(xml, /sz="2400"/);
});

test("text turned by a quarter stays turned", async () => {
  const deck = await importDeck(
    '<section class="slide" style="width:1280px;height:720px;position:relative">' +
      '<p style="position:absolute;left:1200px;top:60px;writing-mode:vertical-rl">Source: accounts</p>' +
      '<p style="position:absolute;left:0;top:300px;width:200px;transform:rotate(-90deg)">EBITDA, $M</p></section>',
  );
  assert.equal(find(deck, 0, "Source").turn, "right");
  assert.equal(find(deck, 0, "EBITDA").turn, "left");
  assert.ok(find(deck, 0, "Source").h > find(deck, 0, "Source").w);
  const xml = await slideXml(await exportDeck(deck), 1);
  assert.match(xml, /vert="vert"/);
  assert.match(xml, /vert="vert270"/);
});

test("a color tint over a photo background is kept", async () => {
  const photo = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'><rect width='40' height='40' fill='white'/></svg>";
  const deck = await importDeck(
    `<style>.slide{width:1280px;height:720px;background-image:linear-gradient(rgba(255,0,0,.5),rgba(255,0,0,.5)),url("${photo}");background-size:cover}</style><section class="slide"><h1>Cover</h1></section>`,
  );
  const { picture } = deck.slides[0].background;
  assert.ok(picture);
  const color = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    context?.drawImage(image, 0, 0);
    return Array.from(context?.getImageData(50, 50, 1, 1).data ?? []);
  }, picture);
  assert.ok(color[0] > 245 && Math.abs(color[1] - 127) < 8, `red over white, got ${color}`);
});

test("the line under a merged heading runs across all its columns", async () => {
  const deck = await importDeck(
    "<style>td{border-bottom:2px solid #000}</style><table class='slide'><tr><td colspan='2'>Actual</td></tr><tr><td>FY24</td><td>FY25</td></tr></table>",
  );
  const table = deck.slides[0].elements.find((el) => el.kind === "table");
  assert.ok(table?.rows[1].every((cell) => cell.borders.top));
});

const SAMPLES = [
  ["quarterly-review", 4, "16:9"],
  ["startup-pitch", 4, "16:9"],
  ["research-brief", 3, "16:10"],
  ["single-slide-brief", 1, "4:3"],
  ["system-flow-diagram", 1, "16:9"],
] as const;
for (const [name, slides, size] of SAMPLES) {
  test(`sample ${name}: every slide converts with nothing to check`, async () => {
    const deck = await importDeck(sample(name));
    assert.equal(deck.slides.length, slides);
    assert.equal(deck.size, size);
    assert.deepEqual(deck.notes.map((note) => note.message), []);
    const file = await exportDeck(deck);
    assert.equal(Object.keys(file.files).filter((n) => /slides\/slide\d+\.xml$/.test(n)).length, slides);
  });
}

test("saving keeps edits, and never overwrites a newer version of the same deck", async () => {
  const deck = await importDeck(sample("single-slide-brief"));
  const result = await page.evaluate(async (d) => {
    const { saveDeck, openDeck, listDecks, removeDeck } = window.shelfware;
    const first = await saveDeck(d, 0);
    await saveDeck({ ...d, title: "Edited" }, first);
    const refused = await saveDeck({ ...d, title: "Old tab" }, first).then(() => "saved", (error: Error) => error.message);
    const kept = (await openDeck(d.id))?.deck.title;
    const listed = (await listDecks()).map((item) => item.title);
    await removeDeck(d.id);
    return { refused, kept, listed, afterDelete: await openDeck(d.id) };
  }, deck);
  assert.match(result.refused, /another tab/);
  assert.equal(result.kept, "Edited");
  assert.deepEqual(result.listed, ["Edited"]);
  assert.equal(result.afterDelete, null);
});
