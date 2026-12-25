import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before, beforeEach } from "node:test";
import type { Page } from "playwright-core";
import type { SlideData, SlideElement, TableCellData, TableElement, TextElement } from "../../lib/converter/types.ts";
import { openLab } from "./open-browser.ts";

/** Cells from Excel on the slide, in the full app. 96 pixels are one inch on this page. All numbers are invented. */

type Copied = { text: string; html: string };
const samples = JSON.parse(readFileSync(`${import.meta.dirname}/fixtures/excel-samples.json`, "utf8")) as Record<
  "formats" | "narrow" | "column" | "one-cell" | "empty" | "look" | "grid", Copied
>;
/** Excel's own mark. Without it, one cell or one column is only text in a table, as in many mails. */
const EXCEL = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">';
/** A block as Excel writes it. */
const excel = (rows: string[][]): Copied => ({
  text: rows.map((row) => `${row.join("\t")}\r\n`).join(""),
  html: `${EXCEL}<body><table>${rows.map((row) => `<tr>${row.map((word) => `<td>${word}</td>`).join("")}</tr>`).join("")}</table></body></html>`,
});

const LINE = { color: "94A3B8", alpha: 1, widthPt: 0.75, dash: "solid" as const };
const cell = (value: string, change: Partial<TableCellData> = {}): TableCellData => ({
  text: value, runs: [{ text: value }], color: "111111", fontSizePt: 12, fontFace: "Georgia", align: "left", valign: "middle", isHeader: false,
  borders: { bottom: LINE }, paddingPt: { top: 4, right: 6, bottom: 4, left: 6 }, ...change,
});
const head = (value: string) => cell(value, { isHeader: true, bold: true, color: "FFFFFF", fill: { hex: "1E3A5F", alpha: 1 }, runs: [{ text: value, bold: true }] });
const table: TableElement = {
  id: "Table", kind: "table", x: 1, y: 1, w: 6, h: 1.6, zIndex: 2, label: "Table", colWidthsIn: [3, 1.5, 1.5], rowHeightsIn: [0.4, 0.4, 0.4, 0.4],
  rows: [["US$m", "FY24", "FY25"].map(head), ...[["Revenue", "42.1", "57.9"], ["EBITDA", "10.2", "13.9"], ["Net debt", "8.1", "7.4"]].map((row) => row.map((word) => cell(word)))],
};
const label: TextElement = {
  id: "Note", kind: "text", x: 1, y: 6, w: 3, h: 0.3, zIndex: 1, runs: [{ text: "Source: company" }], label: "Note",
  align: "left", valign: "top", fontFace: "Georgia", fontSizePt: 12, color: "111111",
};
const slide = (id: string, elements: SlideElement[], color = "FFFFFF"): SlideData => ({ id, index: 0, title: id, background: { color }, elements });
const deck = [slide("Results", [label, table]), slide("Empty", [])];

let page: Page;
let close: () => Promise<void>;
const problems: string[] = [];
before(async () => {
  ({ page, close } = await openLab());
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  page.setDefaultTimeout(4000);
  page.on("pageerror", (error) => problems.push(error.message));
});
after(async () => {
  await close();
  assert.deepEqual(problems, []);
});
const open = async (slides: SlideData[]) => {
  await page.evaluate((all) => window.shelfware.openApp(all), slides);
  await page.locator("[data-testid=pptx-slide-canvas]").first().waitFor();
};
beforeEach(() => open(deck));

const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
/** Ctrl+V with what Excel put in the clipboard. The clipboard of a test page would change the HTML, so the event is made here. */
const paste = ({ text, html }: Copied, withPicture = false) =>
  page.evaluate(
    ({ text, html, withPicture }) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      data.setData("text/html", html);
      if (withPicture) data.items.add(new File([new Uint8Array([1])], "image.png", { type: "image/png" }));
      (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { text, html, withPicture }
  );
const elements = async (at = 0) => (await page.evaluate(() => window.shelfware.slidesNow()))[at].elements;
const undoButton = () => page.getByRole("button", { name: "Undo", exact: true });
/** The message above the slide, without its button. */
const alertText = async () => (await page.getByRole("alert").locator("span").textContent({ timeout: 2000 })) ?? "";
const nothingChanged = async () => {
  assert.deepEqual((await elements()).map((el) => el.id), ["Note", "Table"]);
  assert.equal(await undoButton().isDisabled(), true);
};

// ---------------------------------------------------------------- what is not pasted

test("cells that cannot be trusted change nothing, and the user reads why", async () => {
  await paste({ ...samples.look, text: samples.look.text.replace("57.9", "57.8") }, true);
  assert.match(await alertText(), /could not be read with certainty/);
  await paste(excel(Array.from({ length: 76 }, () => ["7", "8"])));
  assert.match(await alertText(), /at most 75 rows and 75 columns/);
  await nothingChanged();
});

test("empty cells do not land as a white picture", async () => {
  await paste(samples.empty, true);
  assert.match(await alertText(), /The copied cells are empty/);
  await nothingChanged();
});

// ---------------------------------------------------------------- one cell

test("one cell alone becomes a text box, and a lost minus sign is still named", async () => {
  await paste(samples["one-cell"]);
  await page.getByRole("alert").waitFor();
  const box = (await elements()).at(-1);
  assert.ok(box?.kind === "text");
  assert.equal(box.runs.map((run) => run.text).join(""), "12.5");
  assert.equal(box.runs[0].color ?? box.color, "FF0000", "the red is the only sign that it is negative");
  assert.match(await alertText(), /12\.5 is negative in Excel, but has no minus sign/);
  // It stays until the user closes it. A message without a risk goes away after 7 seconds
  await page.waitForTimeout(7600);
  assert.match(await alertText(), /no minus sign/);
  await page.getByRole("button", { name: "Dismiss" }).click();
  assert.equal(await page.getByRole("alert").count(), 0);
});

test("a note about a number goes away with the number", async () => {
  await paste(samples["one-cell"]);
  await page.getByRole("alert").waitFor();
  await press("Control+z");
  assert.equal(await page.getByRole("alert").count(), 0);
  await nothingChanged();
});

// ---------------------------------------------------------------- a new table

const tableAt = async (index: number, at = 0): Promise<TableElement> => {
  const found = (await elements(at)).filter((el): el is TableElement => el.kind === "table")[index];
  assert.ok(found, "no table");
  return found;
};
const wordsOf = (table: TableElement) => table.rows.map((row) => row.map((c) => c.text));
const isInside = ({ x, y, w, h }: TableElement) => x >= 0 && y >= 0 && x + w <= 13.334 && y + h <= 7.501;
const statusText = async () => (await page.getByRole("status").locator("span", { hasText: "pasted" }).textContent({ timeout: 2000 })) ?? "";
/** How many lines the text of each cell has on the screen. */
const linesOf = (id: string) =>
  page.locator(`[data-testid=pptx-slide-canvas] [data-id="${id}"] td`).evaluateAll((cells) =>
    cells.map((td) => {
      const range = document.createRange();
      range.selectNodeContents(td);
      return { text: td.textContent ?? "", lines: new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 4))).size };
    })
  );

test("cells from Excel become a table in the look of the deck, in one Undo step", async () => {
  await paste(samples.look, true);
  assert.equal(await statusText(), "21 cells pasted as Excel shows them.");
  const pasted = await tableAt(1);
  assert.deepEqual(wordsOf(pasted), [
    ["US$ in millions"], ["", "2023A", "2024A", "2025E"], ["Revenue", "42.1", "57.9", "61.1"], ["Product", "30.1", "42.1", "44.0"],
    ["Growth", "", "37.3%", "5.5%"], ["Total", "42.1", "57.9", "61.1"], ["A long label that runs over the empty cell next to it", "", "7", ""],
  ]);
  assert.ok(isInside(pasted), JSON.stringify([pasted.x, pasted.y, pasted.w, pasted.h]));
  assert.equal(pasted.rows[0][0].fill?.hex, "1E3A5F");
  assert.equal(pasted.rows[2][1].fontFace, "Georgia");
  assert.equal(await page.locator(`[data-testid=pptx-slide-canvas] [data-id="${pasted.id}"]`).getAttribute("aria-pressed"), "true");
  assert.deepEqual((await linesOf(pasted.id)).filter(({ lines }) => lines > 1), [], "each cell is on one line");
  await press("Control+z");
  await nothingChanged();
});

test("the sizes in the table are the ones on the screen", async () => {
  await paste(samples.look);
  const { id, w, h, rowHeightsIn } = await tableAt(1);
  const drawn = await page.locator(`[data-testid=pptx-slide-canvas] [data-id="${id}"] table`).evaluate((el) => {
    const slide = el.closest("[data-slide-surface]")!.getBoundingClientRect().width / 13.333;
    const rows = [...(el as HTMLTableElement).rows].map((row) => row.getBoundingClientRect().height / slide);
    return { w: el.getBoundingClientRect().width / slide, rows };
  });
  assert.ok(Math.abs(drawn.w - w) < 0.03, `${drawn.w} ${w}`);
  assert.ok(drawn.rows.every((height, i) => Math.abs(height - rowHeightsIn[i]) < 0.03), JSON.stringify([drawn.rows, rowHeightsIn]));
  assert.ok(Math.abs(h - rowHeightsIn.reduce((a, b) => a + b, 0)) < 0.001);
});

test("risky numbers are named in red, with the other notes", async () => {
  await paste(samples.formats);
  const note = (await alertText()).split("\n");
  assert.match(note[0], /^41 cells pasted as Excel shows them\.( The text is \d+ pt, so that the table fits\.)? Check 4 of them:$/);
  assert.deepEqual(note.slice(1, 5), [
    "Shortened, 1.23457E+11: Excel shortened this number.",
    "Red without minus, 12.5 is negative in Excel, but has no minus sign.",
    "Minus dropped, 7.5: Excel hides minus signs here. Check if it is negative.",
    "and 1 more.",
  ]);
});

test("pasted twice there are two tables, not exactly on top of each other, and two steps to undo", async () => {
  await paste(samples.grid);
  await paste(samples.grid);
  const [first, second] = [await tableAt(1), await tableAt(2)];
  assert.notDeepEqual([first.x, first.y], [second.x, second.y]);
  await press("Control+z");
  assert.equal((await elements()).length, 3);
  await press("Control+z");
  await nothingChanged();
});

test("a wide block gets smaller text and the note says so", async () => {
  const months = Array.from({ length: 24 }, (_, i) => `1,2${10 + i}.5`);
  await paste(excel([["Month", ...months.map((_, i) => `M${i + 1}`)], ["Revenue", ...months], ["EBITDA", ...months]]));
  const [, size] = /The text is (\d+) pt, so that the table fits/.exec(await statusText()) ?? [];
  const pasted = await tableAt(1);
  assert.equal(pasted.rows[1][1].fontSizePt, Number(size));
  assert.ok(Number(size) < 12 && isInside(pasted));
  assert.deepEqual((await linesOf(pasted.id)).filter(({ lines }) => lines > 1), []);
});

test("a block that is too large for a slide runs over the edge, whole, and the note says so", async () => {
  await paste(excel(Array.from({ length: 70 }, (_, i) => [`Item ${i + 1}`, `${i}.5`])));
  assert.match(await statusText(), /The text is 8 pt\. The table runs past the slide\./);
  const pasted = await tableAt(1);
  assert.equal(pasted.rows.length, 70);
  assert.equal(pasted.y, 0);
});

test("on a dark slide in a deck without a table, the text can be read", async () => {
  await open([slide("Dark", [], "0F172A")]);
  await paste(samples.grid);
  const pasted = await tableAt(0);
  assert.ok(parseInt(pasted.rows[1][1].color.slice(0, 2), 16) > 200);
});

test("while the original HTML is shown, no cells are pasted behind it", async () => {
  await page.getByText("Original", { exact: true }).click();
  await paste(samples.grid);
  await page.getByText("PPTX Preview", { exact: true }).click();
  await nothingChanged();
});

// ---------------------------------------------------------------- into a table

const onCell = (row: number, col: number) => page.locator(`[data-testid=pptx-slide-canvas] [data-drawn="Table"] td[data-cell="${row},${col}"]`);
const theTable = async (): Promise<TableElement> => {
  const found = (await elements()).find((el) => el.id === "Table");
  assert.ok(found?.kind === "table");
  return found;
};
const START = [["US$m", "FY24", "FY25"], ["Revenue", "42.1", "57.9"], ["EBITDA", "10.2", "13.9"], ["Net debt", "8.1", "7.4"]];

test("cells go into a table from the selected cell, and keep its look", async () => {
  await onCell(1, 1).click();
  await paste(excel([["43.0", "58.8"], ["11.1", "14.8"]]), true);
  assert.equal(await statusText(), "4 cells pasted as Excel shows them.");
  const now = await theTable();
  assert.deepEqual(wordsOf(now), [START[0], ["Revenue", "43.0", "58.8"], ["EBITDA", "11.1", "14.8"], START[3]]);
  assert.deepEqual([now.rows[1][1].fontFace, now.rows[1][1].align, now.w], ["Georgia", "left", 6]);
  assert.equal((await elements()).length, 2, "no second table and no picture");
  await press("Control+z");
  assert.deepEqual(wordsOf(await theTable()), START);
  assert.equal(await undoButton().isDisabled(), true);
});

test("a block of selected cells is filled from its first cell, and one number does not fill all of them", async () => {
  await onCell(3, 2).click();
  await onCell(2, 1).click({ modifiers: ["Shift"] });
  await paste(excel([["9.9"]]));
  assert.deepEqual(wordsOf(await theTable()), [START[0], START[1], ["EBITDA", "9.9", "13.9"], START[3]]);
});

test("a table that is too small grows, and one Undo gives back its words and sizes", async () => {
  const before = await theTable();
  await onCell(3, 0).click();
  await paste(excel([["Net debt", "8.8", "7.7"], ["Cash of the company and all of its subsidiaries, in local currency", "1,234,567,890,123,456.55", "2.2"]]));
  assert.equal(await statusText(), "6 cells pasted as Excel shows them. 1 row was added.");
  const now = await theTable();
  assert.equal(now.rows.length, 5);
  assert.deepEqual((await linesOf("Table")).filter(({ text, lines }) => /^[\d,.]+$/.test(text) && lines > 1), [], "no number on two lines");
  assert.ok(now.colWidthsIn[1] > 1.55, `the column got wider: ${now.colWidthsIn[1]}`);
  await press("Control+z");
  assert.deepEqual(await theTable(), before);
  assert.equal(await undoButton().isDisabled(), true);
});

test("what was pasted is selected, so the next key is about it", async () => {
  await onCell(1, 1).click();
  await paste(excel([["1.1", "2.2"], ["3.3", "4.4"]]));
  await press("Delete");
  assert.deepEqual(wordsOf(await theTable()), [START[0], ["Revenue", "", ""], ["EBITDA", "", ""], START[3]]);
});

test("with the cursor in a cell, several cells go in from there, and one goes in at the cursor", async () => {
  await onCell(2, 1).dblclick();
  await page.keyboard.type("5");
  await paste(excel([["11.1", "14.8"]]));
  assert.deepEqual((await wordsOf(await theTable()))[2], ["EBITDA", "11.1", "14.8"]);
  await onCell(1, 1).dblclick();
  await press("End");
  await paste(excel([["43.0"]]));
  await press("Escape");
  assert.equal(wordsOf(await theTable())[1][1], "42.143.0");
});

test("with the cursor in a text box, several cells are refused, and one goes in at the cursor", async () => {
  const note = page.locator('[data-testid=pptx-slide-canvas] [data-id="Note"]');
  await note.dblclick();
  await paste(samples.grid);
  assert.match(await alertText(), /Click outside the text box first/);
  await press("Escape", "Escape");
  await nothingChanged();
  await note.dblclick();
  await paste(samples["one-cell"]);
  assert.match(await alertText(), /12\.5 is negative in Excel/);
});

test("one cell at the cursor brings its words, without the signs that Excel puts around them", async () => {
  const twoLines = { text: '"FY24\nactual"\r\n', html: `${EXCEL}<table><tr><td>FY24<br>actual</td></tr></table>` };
  await onCell(1, 1).dblclick();
  await press("End");
  await paste({ text: " $(1,250.5)\r\n", html: `${EXCEL}<table><tr><td>$(1,250.5)</td></tr></table>` });
  await press("Escape");
  await onCell(2, 1).dblclick();
  await press("End");
  await paste(twoLines);
  await press("Escape", "Escape");
  const now = wordsOf(await theTable());
  assert.deepEqual([now[1][1], now[2][1]], ["42.1$(1,250.5)", "10.2FY24\nactual"]);
  const note = page.locator('[data-testid=pptx-slide-canvas] [data-id="Note"]');
  await note.dblclick();
  await press("End");
  await paste(twoLines);
  await press("Escape");
  const box = (await elements()).find((el) => el.id === "Note");
  assert.equal(box?.kind === "text" && box.runs.map((run) => (run.breakLine ? "\n" : run.text)).join(""), "Source: companyFY24\nactual");
});

test("a risky number is named by its row in the table on the slide", async () => {
  await onCell(3, 1).click();
  await paste(samples["one-cell"]);
  assert.match(await alertText(), /Check 1 of them:\nNet debt, 12\.5 is negative/);
  assert.equal((await theTable()).rows[3][1].runs[0].color, "FF0000");
});

test("the note about a risky number stays while the number is there, and comes back with it", async () => {
  await onCell(3, 1).click();
  await paste(samples["one-cell"]);
  const isShown = async () => (await page.getByRole("alert").count()) === 1;
  // Another change, and Undo of that one
  await press("Escape", "ArrowRight", "Control+z");
  assert.equal(wordsOf(await theTable())[3][1], "12.5");
  assert.equal(await isShown(), true);
  await press("Control+z");
  assert.deepEqual(wordsOf(await theTable()), START);
  assert.equal(await isShown(), false);
  await press("Control+y");
  assert.equal(await isShown(), true);
  await onCell(3, 1).dblclick();
  await press("Control+a");
  await page.keyboard.type("(12.5)");
  await press("Escape");
  await page.getByRole("alert").waitFor({ state: "detached" }).catch(() => {});
  assert.match(wordsOf(await theTable())[3][1], /^\(12\.5\)$/);
});

test("an older message does not hide the note, and Dismiss closes only what was read", async () => {
  const upload = page.locator('input[type=file][accept*="html"]').first();
  await upload.setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  assert.match(await alertText(), /Please upload an \.html/);
  await paste(samples.formats);
  assert.match(await alertText(), /^41 cells pasted/);
  await upload.setInputFiles({ name: "b.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  assert.match(await alertText(), /Please upload an \.html/);
  await page.getByRole("button", { name: "Dismiss" }).click();
  assert.match(await alertText(), /^41 cells pasted/, "it was not read yet");
});

test("many columns or rows in a small table: no number runs into the next one, and the note says that it is past the slide", async () => {
  const months = Array.from({ length: 24 }, (_, i) => `1,2${10 + i}.5`);
  await onCell(1, 1).click();
  await paste(excel([months]));
  assert.match(await statusText(), /22 columns were added\. The table runs past the slide\./);
  const overlaps = await page.locator('[data-testid=pptx-slide-canvas] [data-id="Table"] td').evaluateAll((cells) => cells.filter((td) => td.scrollWidth > td.clientWidth + 1).map((td) => td.textContent));
  assert.deepEqual(overlaps, []);
  await press("Control+z");
  await onCell(1, 1).click();
  await paste(excel(Array.from({ length: 40 }, (_, i) => [`${i}.5`])));
  assert.match(await statusText(), /37 rows were added\. The table runs past the slide\./);
});

test("text from a mail that uses a table for its layout lands as text", async () => {
  await paste({ text: "Hello\r\n\r\nNet debt fell.\r\n", html: "<table><tr><td><p>Hello</p><p>Net debt fell.</p></td></tr></table>" });
  const box = (await elements()).at(-1);
  assert.ok(box?.kind === "text");
  assert.match(box.runs.map((run) => run.text).join(""), /Hello.*Net debt fell\./);
});

test("a number that would be lost behind a merged cell stops the paste", async () => {
  const merged = { ...table, rows: table.rows.map((row, i) => (i === 2 ? [cell("EBITDA", { colspan: 3 })] : row)) };
  await open([slide("Results", [label, merged])]);
  await onCell(1, 0).click();
  await paste(excel([["Revenue", "43.0"], ["EBITDA", "11.1"]]));
  assert.match(await alertText(), /The table has a merged cell where 11\.1 would go/);
  await nothingChanged();
});

test("text from another program still asks for a double-click, and cells beside a table still make a new one", async () => {
  await onCell(1, 1).click();
  await paste({ text: "61.2", html: "" });
  assert.match(await alertText(), /Double-click the cell first/);
  await nothingChanged();
  await press("Escape");
  await paste(samples.grid);
  assert.equal((await elements()).length, 3);
});

// ---------------------------------------------------------------- copy and cut cells

const pickCells = async (from: [number, number], to: [number, number]) => {
  await onCell(...from).click();
  await onCell(...to).click({ modifiers: ["Shift"] });
};
const clipboardText = () => page.evaluate(() => navigator.clipboard.readText());
const looked = (table: TableElement) => table.rows.map((row) => row.map((c) => [c.text, c.fill?.hex, c.runs[0]?.color ?? c.color, c.borders.bottom?.color, c.colspan ?? 1]));

test("copied cells go into other cells and take their look, in one Undo step", async () => {
  await pickCells([1, 1], [1, 2]);
  await press("Control+c");
  await onCell(3, 1).click();
  await press("Control+v");
  assert.deepEqual(wordsOf(await theTable()), [START[0], START[1], START[2], ["Net debt", "42.1", "57.9"]]);
  assert.equal(await page.getByRole("alert").count(), 0);
  await press("Control+z");
  await nothingChanged();
});

test("copied cells grow the table where they do not fit, and the note says so", async () => {
  await pickCells([1, 0], [2, 2]);
  await press("Control+c");
  await onCell(3, 0).click();
  await press("Control+v");
  assert.equal((await page.getByRole("status").locator("span", { hasText: "added" }).textContent())?.trim(), "1 row was added.");
  assert.deepEqual(wordsOf(await theTable()).slice(3), [START[1], START[2]]);
});

test("Ctrl+X empties the cells and keeps the rows, and one Undo brings the words back", async () => {
  await pickCells([1, 1], [2, 2]);
  await press("Control+x");
  assert.deepEqual(wordsOf(await theTable()), [START[0], ["Revenue", "", ""], ["EBITDA", "", ""], START[3]]);
  assert.equal(await clipboardText(), "42.1\t57.9\r\n10.2\t13.9\r\n");
  await onCell(1, 1).click();
  await press("Control+v");
  assert.deepEqual(wordsOf(await theTable()), START);
  await press("Control+z", "Control+z");
  await nothingChanged();
});

test("copied cells pasted beside the table are a new table that looks the same", async () => {
  await pickCells([1, 0], [2, 1]);
  await press("Control+c", "Escape", "Escape", "Escape");
  await press("Control+v");
  const part = await tableAt(1);
  const source = await theTable();
  assert.deepEqual(looked(part), looked(source).slice(1, 3).map((row) => row.slice(0, 2)));
  assert.deepEqual([part.w, part.x, part.y].map((n) => Math.round(n * 100) / 100), [4.5, 1.2, 1.6]);
  assert.notEqual(part.id, source.id);
});

test("copied cells go to a second tab", async () => {
  await pickCells([1, 1], [1, 2]);
  await press("Control+c");
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.waitForFunction(() => "shelfware" in window);
    await other.evaluate((all) => window.shelfware.openApp(all), [slide("Other", [table])]);
    await other.locator('[data-testid=pptx-slide-canvas] td[data-cell="3,1"]').click();
    await other.keyboard.press("Control+v");
    await other.locator('[data-testid=pptx-slide-canvas] td[data-cell="3,2"]', { hasText: "57.9" }).waitFor({ timeout: 3000 });
  } finally {
    await other.close();
  }
});

test("the menu copies the cells or the full table, as it says", async () => {
  const choose = async (name: string) => {
    await onCell(2, 1).click({ button: "right" });
    await page.getByRole("menuitem", { name }).click();
  };
  await choose("Copy table");
  await press("PageDown", "Control+v");
  assert.equal((await tableAt(0, 1)).rows.length, 4);
  await press("Control+z", "PageUp");
  await choose("Copy cells");
  await onCell(3, 2).click();
  await onCell(3, 2).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Paste" }).click();
  assert.equal(wordsOf(await theTable())[3][2], "10.2");
  await choose("Cut cells");
  assert.equal(wordsOf(await theTable())[2][1], "");
});

test("one copied cell goes in at the cursor, several do not go into a text box", async () => {
  await onCell(1, 1).click();
  await press("Control+c");
  const note = page.locator('[data-testid=pptx-slide-canvas] [data-id="Note"]');
  await note.dblclick();
  await press("End", "Control+v", "Escape");
  const box = (await elements()).find((el) => el.id === "Note");
  assert.equal(box?.kind === "text" && box.runs.map((run) => (run.breakLine ? "|" : run.text)).join(""), "Source: company42.1");
  await pickCells([1, 1], [1, 2]);
  await press("Control+c");
  await note.dblclick();
  await press("Control+v");
  assert.match(await alertText(), /Click outside the text box first/);
});

test("while words in a cell are selected, Ctrl+C is about the words", async () => {
  await onCell(1, 0).dblclick();
  await press("Control+a", "Control+c", "Escape");
  assert.equal(await clipboardText(), "Revenue");
});
