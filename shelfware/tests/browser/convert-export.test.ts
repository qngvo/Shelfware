import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before } from "node:test";
import JSZip from "jszip";
import type { Page } from "playwright-core";
import type { ExtractionResult } from "../../lib/converter/domExtractor.ts";
import { paragraphsOf } from "../../lib/converter/paragraphs.ts";
import type { SlideElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** The whole path in a real browser: HTML file in, slides, PowerPoint file out, read back. */

let page: Page;
let close: () => Promise<void>;

before(async () => {
  ({ page, close } = await openLab());
});
after(() => close());

const fixture = (name: string) => readFileSync(`${import.meta.dirname}/fixtures/${name}.html`, "utf8");
const convert = (html: string): Promise<ExtractionResult> => page.evaluate((h) => window.shelfware.convert(h), html);

async function exportDeck({ slides, resolvedAspectRatio }: ExtractionResult): Promise<JSZip> {
  const base64 = await page.evaluate(
    ([s, ratio]) => window.shelfware.exportDeck(s, ratio),
    [slides, resolvedAspectRatio] as const,
  );
  return JSZip.loadAsync(base64, { base64: true });
}

const slideXml = async (file: JSZip, n: number) => (await file.file(`ppt/slides/slide${n}.xml`)?.async("string")) ?? "";
const words = (element: SlideElement) => (element.kind === "text" ? element.runs.map((r) => r.text).join("") : "");
const messages = (deck: ExtractionResult) => deck.warnings.filter((w) => w.level === "warning").map((w) => w.message);
function textOn(deck: ExtractionResult, slide: number, text: string): TextElement {
  const found = deck.slides[slide].elements.find((el) => words(el).includes(text));
  assert.ok(found?.kind === "text", `"${text}" is on slide ${slide + 1}`);
  return found;
}

test("chart numbers survive from the HTML file to the PowerPoint file", async () => {
  const file = await exportDeck(await convert(fixture("hard-charts")));
  const names = Object.keys(file.files).filter((name) => /charts\/chart\d+\.xml$/.test(name)).sort();
  const charts = await Promise.all(
    names.map(async (name) => {
      const xml = (await file.file(name)?.async("string")) ?? "";
      return [...xml.matchAll(/<c:val>[\s\S]*?<\/c:val>/g)].map((m) =>
        [...m[0].matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((v) => Number(v[1])),
      );
    }),
  );
  assert.deepEqual(charts, [
    [[70, 90, 120], [18, 21, 24]],
    [[10, 16], [15, 20]],
    [[-3, 3, 7]],
  ]);
});

test("a chart with one unreadable number is left blank and reported, never estimated", async () => {
  const deck = await convert(fixture("hard-charts"));
  const slide = deck.slides[3];
  const chart = slide.elements.find((el) => el.kind === "blank");
  assert.ok(chart, "left blank");
  assert.match(chart.reason, /1 of 3 bars have no printed number/);
  assert.match(chart.fallbackPngDataUrl ?? "", /^data:image\/png/);
  assert.ok(messages(deck).some((m) => /Slide 4: Chart "Revenue bar chart" could not be converted/.test(m)));
  assert.doesNotMatch(await slideXml(await exportDeck(deck), 4), /<p:pic>|graphicFrame/);
});

test("raised footnote marks never join the number before them", async () => {
  const deck = await convert(
    '<section class="slide"><h1>Net debt FY25<sup>1</sup></h1><table><tr><td>EBITDA<sup>2</sup></td><td>10<br>20</td></tr></table></section>',
  );
  assert.equal(words(textOn(deck, 0, "Net debt")), "Net debt FY25¹");
  const table = deck.slides[0].elements.find((el) => el.kind === "table");
  assert.deepEqual(table?.rows[0].map((cell) => cell.text), ["EBITDA²", "10\n20"]);
  assert.deepEqual(messages(deck), []);

  const xml = await slideXml(await exportDeck(deck), 1);
  const cells = (xml.match(/<a:tc>[\s\S]*?<\/a:tc>/g) ?? []).map((cell) => cell.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []);
  assert.match(cells[0][0], /<a:t>EBITDA<\/a:t>[\s\S]*baseline="\d+"[\s\S]*<a:t>2<\/a:t>/, "a raised 2 in PowerPoint");
  assert.equal(cells[1].length, 2, "10 and 20 on their own lines");
});

test("text that looks like a script attribute keeps its number", async () => {
  const deck = await convert('<section class="slide"><h1 onclick="x()">Phase one = $5M of capex</h1></section>');
  assert.equal(words(textOn(deck, 0, "Phase")), "Phase one = $5M of capex");
});

test("a table caption stays on the slide, above the table", async () => {
  const deck = await convert(
    '<section class="slide"><h1>Growth of 12%</h1><table><caption>Backlog 55.5</caption><tr><td>Orders</td></tr></table></section>',
  );
  const caption = textOn(deck, 0, "Backlog 55.5");
  const table = deck.slides[0].elements.find((el) => el.kind === "table");
  assert.ok(table && caption.y < table.y);
  assert.deepEqual(messages(deck), []);
});

test("a number that does not reach the slide is reported", async () => {
  // The browser squeezes this column to nothing, so its number cannot be seen or exported
  const deck = await convert(
    '<section class="slide"><h1>Growth of 12%</h1><table style="table-layout:fixed;width:400px;border-spacing:0"><tr><td>Orders</td><td style="width:0;padding:0;overflow:hidden">55.5</td></tr></table></section>',
  );
  assert.ok(messages(deck).some((m) => /not found on the converted slide: 55\.5\./.test(m)));
});

test("design details that decks rely on are kept", async () => {
  const deck = await convert(fixture("design-details"));
  const { elements } = deck.slides[0];
  assert.ok(elements.some((el) => el.kind === "line" && el.color === "0E5A47" && el.h > 1), "accent bar beside the card");
  assert.ok(elements.some((el) => el.kind === "shape" && el.shapeType === "oval" && el.fill?.hex === "C8321F"), "dot drawn with ::before");
  const checks = paragraphsOf(textOn(deck, 0, "Audited accounts"));
  assert.deepEqual(checks.map(({ sign, look }) => [sign, look.bullet?.color]), [["✓", "15803D"], ["✓", "15803D"]], "check mark drawn with ::before");
  assert.deepEqual(paragraphsOf(textOn(deck, 0, "Renewal rate")).map(({ sign }) => sign), ["•", "•", "◦"]);
  assert.equal(deck.slides[0].notes, "Lead with recurring revenue.");
});

test("slides that a script would show later are read; scripts never run", async () => {
  const deck = await convert(fixture("design-details"));
  assert.equal(deck.slides.length, 2);
  assert.match(deck.slides[1].title, /^A second slide/);
  assert.ok(messages(deck).some((m) => /with a script/.test(m)));

  await convert('<section class="slide"><h1>Hi</h1><img src="x" onerror="parent.ran = true"><script>parent.ran = true</script></section>');
  assert.equal(await page.evaluate(() => "ran" in window), false);
});

test("a color tint over a photo background is kept", async () => {
  const photo =
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'><rect width='40' height='40' fill='white'/></svg>";
  const deck = await convert(
    `<style>.slide{width:1280px;height:720px;background-image:linear-gradient(rgba(255,0,0,.5),rgba(255,0,0,.5)),url("${photo}");background-size:cover}</style><section class="slide"><h1>Cover</h1></section>`,
  );
  const picture = deck.slides[0].background.gradientDataUrl;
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

test("rounded corners have the right size in PowerPoint", async () => {
  const deck = await convert(
    '<style>.slide{width:1280px;height:720px;position:relative}.b{position:absolute;left:96px;top:96px;width:384px;height:192px;background:#0e5a47;border-radius:48px}</style><section class="slide"><h1>Card</h1><div class="b"></div></section>',
  );
  assert.match(await slideXml(await exportDeck(deck), 1), /name="adj" fmla="val (?:249|250)\d\d"/, "48px on a 192px side is a quarter");
});

test("every template converts with nothing to report", async () => {
  const templates = await page.evaluate(() => window.shelfware.templates);
  assert.equal(templates.length, 5);
  for (const { id, slideCount } of templates) {
    const deck = await page.evaluate((name) => window.shelfware.convertTemplate(name), id);
    assert.equal(deck.slides.length, slideCount, id);
    assert.deepEqual(messages(deck), [], id);
    const file = await exportDeck(deck);
    assert.equal(Object.keys(file.files).filter((n) => /slides\/slide\d+\.xml$/.test(n)).length, slideCount, id);
  }
});

test("objects that hang over the edge of the slide keep their place in the PowerPoint file", async () => {
  const deck = await page.evaluate(() => window.shelfware.convertTemplate(window.shelfware.templates[0].id));
  const kinds = ["text", "shape", "line", "table", "chart"] as const;
  const picture: SlideElement = {
    id: "logo", kind: "image", x: 0, y: 0, w: 1, h: 1, zIndex: 1, alt: "Logo",
    dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  };
  const all = deck.slides.flatMap((slide) => slide.elements);
  const elements = [...kinds.map((kind) => all.find((el) => el.kind === kind)!), picture].map((el, i) => ({ ...el, id: `over-${i}`, x: -0.5, y: -0.25 }));
  const file = await exportDeck({ ...deck, slides: [{ ...deck.slides[0], elements, background: { color: "FFFFFF" } }] });
  // 914,400 units are one inch
  const places = [...(await slideXml(file, 1)).matchAll(/<a:off x="([^"]*)" y="([^"]*)"\/>/g)].slice(1).map(([, x, y]) => [x, y]);
  assert.deepEqual(places, Array(6).fill(["-457200", "-228600"]));
});

test("the browser keeps saved decks and the draft with their edits", async () => {
  const kept = await page.evaluate(async () => {
    const { repository, convertTemplate } = window.shelfware;
    const { slides } = await convertTemplate("single-slide-brief");
    const edited = slides.map((slide) => ({ ...slide, title: "Edited by hand" }));
    const work = { slides: edited, warnings: [], detectedSlideSize: null };
    const options = (await repository.loadDraft())?.options;
    const base = { title: "Brief", html: "<p>x</p>", aspectRatio: "4:3" as const, slideCount: 1, createdAt: 1, updatedAt: 1 };
    // Two saves at the same moment must both arrive
    await Promise.all([
      repository.saveDeck({ ...base, id: "a", options: options!, work }),
      repository.saveDeck({ ...base, id: "b", options: options!, work }),
    ]);
    const decks = await repository.listDecks();
    await repository.deleteDeck("a");
    return { titles: decks.map((d) => d.work?.slides[0].title), left: (await repository.listDecks()).map((d) => d.id) };
  });
  assert.deepEqual(kept, { titles: ["Edited by hand", "Edited by hand"], left: ["b"] });
});
