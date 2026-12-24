import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import type { Page } from "playwright-core";
import type { ExtractionResult } from "../../lib/converter/domExtractor.ts";
import { paragraphsOf } from "../../lib/converter/paragraphs.ts";
import type { TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Lists from the HTML file become one text box, each line where the HTML has it. */

let page: Page;
let close: () => Promise<void>;
before(async () => {
  ({ page, close } = await openLab());
});
after(() => close());

const convert = (body: string, css = ""): Promise<ExtractionResult> =>
  page.evaluate(
    (h) => window.shelfware.convert(h),
    `<style>.slide{position:relative;width:1280px;height:720px;font:16px/24px Arial;color:#111111}ul,ol{position:absolute;left:100px;top:100px;width:500px;margin:0;padding:0 0 0 30px}${css}</style><section class="slide">${body}</section>`,
  );
const boxes = async (body: string, css?: string) => (await convert(body, css)).slides[0].elements.filter((el): el is TextElement => el.kind === "text");
/** What the slide shows: deeper levels further in, ⏎ for a new line in the same paragraph. */
const seen = (el: TextElement) =>
  paragraphsOf(el).map(({ look, sign, runs }) => "  ".repeat(look.level ?? 0) + (sign ? `${sign} ` : "") + runs.map(({ run }) => (run.breakLine ? "⏎" : run.text)).join(""));
/** From pixels of the HTML to inches. */
const inches = (px: number) => px / 96;
const near = (now: number | undefined, wanted: number, what: string, by = 0.02) => assert.ok(Math.abs((now ?? NaN) - wanted) <= by, `${what}: ${now}, not ${wanted}`);

test("a list with a deeper level is one text box, with every line at its place", async () => {
  const all = await boxes(
    "<ul><li>Contracts run <b>three years</b></li><li>Renewal rate of 94%<ul class=deep><li>Top ten: 100%</li><li>Others: 91%</li></ul></li><li>No customer above 9%</li></ul>",
    "li{margin-bottom:8px}.deep{position:static;width:auto;padding-left:40px;margin-top:4px}",
  );
  assert.equal(all.length, 1);
  const [list] = all;
  assert.deepEqual(seen(list), ["• Contracts run three years", "• Renewal rate of 94%", "  ◦ Top ten: 100%", "  ◦ Others: 91%", "• No customer above 9%"]);
  assert.equal(list.runs.find((run) => run.text === "three years")?.bold, true);
  assert.equal(list.lineSpacingPt, 18);
  near(list.y, inches(100), "the top");
  const looks = paragraphsOf(list).map(({ look }) => look);
  near(list.x + looks[0].leftPt! / 72, inches(130), "the text of the first level");
  near(list.x + looks[2].leftPt! / 72, inches(170), "the text of the second level");
  assert.deepEqual(looks.map((look) => look.spaceBeforePt), [6, 6, 3, 6, 6]);
});

test("numbers go on where the HTML starts them, and letters stay letters", async () => {
  assert.deepEqual(seen((await boxes('<ol start="4"><li>Teaser</li><li>CIM</li></ol>'))[0]), ["4. Teaser", "5. CIM"]);
  assert.deepEqual(seen((await boxes('<ol style="list-style:lower-alpha"><li>Teaser</li><li>CIM</li></ol>'))[0]), ["a. Teaser", "b. CIM"]);
  assert.deepEqual(seen((await boxes('<ol type="I"><li>Teaser</li><li value="4">CIM</li><li>Bids</li></ol>'))[0]), ["I. Teaser", "IV. CIM", "V. Bids"]);
});

test("a sign of the deck itself becomes the bullet, with its color", async () => {
  const signOf = async (css: string, html = "<ul class=own><li>Audited accounts of the group</li><li>Second</li></ul>") => {
    const all = await boxes(html, `.own{list-style:none;padding:0}.own li{position:relative}${css}`);
    assert.equal(all.length, 1, css);
    const { bullet, leftPt } = paragraphsOf(all[0])[1].look;
    assert.ok(bullet && "sign" in bullet, css);
    return { sign: bullet.sign, color: bullet.color, hang: Math.round(bullet.hangPt / 0.75), text: all[0].x + leftPt! / 72, words: seen(all[0])[1] };
  };
  const hanging = await signOf('.own li{padding-left:24px}.own li::before{content:"\\2713";position:absolute;left:0;color:#15803d}');
  assert.deepEqual([hanging.sign, hanging.color, hanging.hang, hanging.words], ["✓", "15803D", 24, "✓ Second"]);
  near(hanging.text, inches(124), "the text");
  const inline = await signOf('.own li::before{content:"→";margin-right:8px;color:#ff0000}');
  assert.deepEqual([inline.sign, inline.color, inline.words], ["→", "FF0000", "→ Second"]);
  const flex = await signOf('.own li{display:flex;gap:10px}.own li::before{content:"–"}');
  assert.deepEqual([flex.sign, flex.color], ["–", undefined]);
  const spans = await signOf(".own i{font-style:normal;margin-right:6px}", "<ul class=own><li><i>•</i>Audited accounts</li><li><i>•</i>Second</li></ul>");
  assert.deepEqual([spans.sign, spans.words], ["•", "• Second"]);
});

test("a dot that the HTML draws becomes the bullet, and is not left behind as a shape", async () => {
  const deck = await convert(
    "<ul class=own><li>Audited accounts</li><li>No customer above 9%</li></ul>",
    '.own{list-style:none;padding:0}.own li{position:relative;padding-left:20px}.own li::before{content:"";position:absolute;left:0;top:9px;width:6px;height:6px;border-radius:50%;background:#2563eb}',
  );
  const { elements } = deck.slides[0];
  assert.deepEqual(elements.map((el) => el.kind), ["text"]);
  assert.deepEqual(seen(elements[0] as TextElement), ["• Audited accounts", "• No customer above 9%"]);
  assert.equal(paragraphsOf(elements[0] as TextElement)[0].look.bullet?.color, "2563EB");
});

test("the color of a marker is kept", async () => {
  const [list] = await boxes("<ul><li>One</li><li>Two</li></ul>", "li::marker{color:#dc2626}");
  assert.equal(list.paragraph?.bullet?.color, "DC2626");
});

test("a line break in an item starts no new bullet, and a long item wraps", async () => {
  const [list] = await boxes(`<ul><li>Net debt fell<br>to $4.1M</li><li>${"The company paid back its loan. ".repeat(4)}</li><li>Last</li></ul>`);
  assert.deepEqual(seen(list).map((line) => line.slice(0, 24)), ["• Net debt fell⏎to $4.1M", "• The company paid back ", "• Last"]);
  assert.deepEqual(paragraphsOf(list).map(({ look }) => look.spaceBeforePt ?? 0), [0, 0, 0]);
});

test("a list that is laid out as something else stays separate boxes, and each number is right", async () => {
  const words = async (html: string, css: string) => (await boxes(html, css)).map((el) => seen(el).join(" / "));
  const three = "<li>Teaser</li><li>CIM</li><li>Bids</li>";
  assert.deepEqual(await words(`<ol>${three}</ol>`, "ol{display:grid;grid-template-columns:1fr 1fr}"), ["1. Teaser", "2. CIM", "3. Bids"], "two columns");
  assert.deepEqual(await words(`<ol>${three}</ol>`, "li{background:#eef2ff;margin:6px;padding:8px}"), ["1. Teaser", "2. CIM", "3. Bids"], "cards");
  assert.equal((await words("<ul><li><span>Revenue</span><span>$57.9M</span></li><li><span>EBITDA</span><span>$12.1M</span></li></ul>", "li{display:flex;justify-content:space-between}")).length > 1, true, "text at both ends");
  assert.equal((await words('<ul><li>Status <b class=tag>Firm</b></li><li>Two</li></ul>', ".tag{background:#dcfce7;padding:2px 8px}")).length, 2, "a badge");
});

test("a minus sign or a dollar sign in front of a number is never taken for a bullet", async () => {
  for (const sign of ["-", "–", "+", "$", "<", "~"]) {
    const html = `<ul style="list-style:none">${["5% margin", "3% growth"].map((text) => `<li><b>${sign.replace("<", "&lt;")}</b> ${text}</li>`).join("")}</ul>`;
    const text = (await boxes(html)).flatMap((el) => el.runs.map((run) => run.text)).join("");
    assert.ok(text.includes(`${sign} 5% margin`) || text.includes(`${sign}5% margin`), `${sign} in ${text}`);
  }
});

test("a bold first item does not make the others bold", async () => {
  const [list] = await boxes("<ul><li style='font-weight:700'>Total</li><li>Part</li></ul>");
  assert.deepEqual(list.runs.filter((run) => run.text).map((run) => run.bold ?? list.bold ?? false), [true, false]);
});

test("the lists of the templates arrive as one box each, and no number is lost", async () => {
  const ids = await page.evaluate(() => window.shelfware.templates.map(({ id }) => id));
  let lists = 0;
  for (const id of ids) {
    const deck = await page.evaluate((name) => window.shelfware.convertTemplate(name), id);
    assert.deepEqual(deck.warnings.filter(({ message }) => /numbers are in the original/.test(message)), [], id);
    for (const el of deck.slides.flatMap((slide) => slide.elements)) {
      if (el.kind !== "text" || !el.paragraph?.bullet) continue;
      lists += 1;
      assert.ok(paragraphsOf(el).length >= 3, `${id}: ${seen(el)}`);
    }
  }
  assert.equal(lists, 6);
});
