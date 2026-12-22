import { figuresIn, figuresOnElement, missingFigures } from "../deck/numbers.ts";
import {
  BULLET_INDENT_PT,
  NO_INSETS,
  newId,
  type BoxElement,
  type Paragraph,
  type Slide,
  type SlideElement,
  type Stroke,
  type TableCell,
  type TableElement,
  type TextAlign,
} from "../deck/types.ts";
import { SIDES, px, readBorder, readColor, readShadow, type Side } from "./css.ts";
import type { Frame, PageBox } from "./frame.ts";
import { drawBackground, drawGlyph, drawPicture } from "./picture.ts";
import { readSvg } from "./read-svg.ts";
import {
  isShown,
  isSkipped,
  measureText,
  paragraphsOf,
  runOf,
  turnOf,
  SPEAKER_NOTES,
  styleOf,
  visibleTextNodes,
  type MeasuredText,
} from "./read-text.ts";

/** Reads one laid-out slide of the page into slide elements, in paint order. */

export interface SlideNote {
  elementId: string | null;
  message: string;
}

const ICON_FONT = /^[\ue000-\uf8ff\u{f0000}-\u{ffffd}\s]+$/u;
const PICTURE_TAGS = new Set(["IMG", "CANVAS", "VIDEO", "PICTURE", "SVG", "INPUT", "SELECT", "TEXTAREA", "BUTTON"]);

interface Look {
  shape: Pick<BoxElement, "shape" | "radiusIn" | "fill" | "fillPicture" | "border" | "shadow">;
  /** Borders on some sides only, drawn as their own bars. */
  bars: SlideElement[];
  isVisible: boolean;
}

export async function readSlide(root: HTMLElement, frame: Frame, sourceIndex: number): Promise<{ slide: Slide; notes: SlideNote[] }> {
  const reader = new SlideReader(root, frame);
  return reader.read(sourceIndex);
}

class SlideReader {
  private readonly root: HTMLElement;
  private readonly frame: Frame;
  private readonly elements: SlideElement[] = [];
  private readonly notes: SlideNote[] = [];
  private readonly accounted: string[] = [];
  private hasHiddenText = false;
  private hasTurnedText = false;

  constructor(root: HTMLElement, frame: Frame) {
    this.root = root;
    this.frame = frame;
  }

  async read(sourceIndex: number): Promise<{ slide: Slide; notes: SlideNote[] }> {
    const expected = visibleTextNodes(this.root).flatMap((node) => figuresIn(node.data));
    const background = await this.readBackground();
    await this.readBlock(this.root, 1);

    const shown = [...this.accounted, ...this.elements.flatMap(figuresOnElement)];
    const missing = [...new Set(missingFigures(expected, shown))];
    if (missing.length > 0) {
      this.note(null, `These numbers are on the original but were not found on this slide: ${missing.join(", ")}. Compare the two.`);
    }
    if (this.hasHiddenText) this.note(null, "The original has hidden text on this slide. It was left out.");
    if (this.hasTurnedText) this.note(null, "Text at an angle is shown straight. Turn it in PowerPoint if you need it.");

    const speakerNotes = [
      this.root.getAttribute("data-notes") ?? "",
      ...[...this.root.querySelectorAll(SPEAKER_NOTES)].map((el) => el.textContent?.trim() ?? ""),
    ];
    return {
      slide: {
        id: newId(),
        title: this.titleOf(sourceIndex),
        background,
        elements: this.elements,
        speakerNotes: speakerNotes.filter(Boolean).join("\n"),
        included: true,
        sourceIndex,
      },
      notes: this.notes,
    };
  }

  private note(elementId: string | null, message: string): void {
    this.notes.push({ elementId, message });
  }

  private titleOf(index: number): string {
    const heading = [...this.root.querySelectorAll("h1, h2, h3")].find((el) => isShown(el) && el.textContent?.trim());
    const boxes = this.elements.filter((el) => el.kind === "box" && el.paragraphs.length > 0) as BoxElement[];
    const size = (box: BoxElement) => Math.max(...box.paragraphs.flatMap((p) => p.runs.map((r) => r.sizePt)));
    const largest = [...boxes].sort((a, b) => size(b) - size(a))[0];
    const text = heading?.textContent ?? largest?.paragraphs[0].runs.map((r) => r.text).join("") ?? "";
    return text.replace(/\s+/g, " ").trim().slice(0, 90) || `Slide ${index + 1}`;
  }

  // --- Background ---

  private async readBackground(): Promise<Slide["background"]> {
    const rect = this.root.getBoundingClientRect();
    const chain: Element[] = [];
    for (let el: Element | null = this.root; el; el = el.parentElement) chain.push(el);
    let color: string | null = null;
    let picture: string | null = null;
    for (const el of chain) {
      const style = styleOf(el);
      const fill = readColor(style.backgroundColor);
      // A plain grey behind the slides is the page's desk, not part of the slide.
      if (el !== this.root && fill && isDeskGrey(fill.color)) break;
      if (!picture && style.backgroundImage !== "none") {
        picture = await this.backgroundPicture(style, rect.width, rect.height, { radius: 0, opaque: true });
      }
      if (fill && fill.alpha > 0.95) {
        color = fill.color;
        break;
      }
      if (picture) break;
    }
    return { color: color ?? "FFFFFF", picture };
  }

  private async backgroundPicture(
    style: CSSStyleDeclaration, w: number, h: number, options: { radius: number; opaque: boolean },
  ): Promise<string | null> {
    const { backgroundImage: image, backgroundSize: size, backgroundPosition: position, backgroundRepeat: repeat } = style;
    try {
      return await drawBackground({ image, size, position, repeat }, w, h, options);
    } catch {
      this.note(null, "A background picture could not be copied from the web. Add it in PowerPoint.");
      return null;
    }
  }

  // --- Blocks ---

  private async readBlock(el: Element, parentOpacity: number): Promise<void> {
    if (isSkipped(el)) return;
    const style = styleOf(el);
    if (style.display === "none") return;
    const opacity = parentOpacity * Number(style.opacity);
    if (opacity <= 0.02) {
      if (el.textContent?.trim()) this.hasHiddenText = true;
      return;
    }
    const tag = el.tagName.toUpperCase();
    const rect = el.getBoundingClientRect();
    const isRoot = el === this.root;
    const visible = style.visibility === "visible";

    if (tag === "SVG") return visible ? this.readDrawing(el as SVGSVGElement, opacity) : undefined;
    if (tag === "IMG") return visible ? this.readImage(el as HTMLImageElement, style) : undefined;
    if (tag === "TABLE") return this.readTable(el as HTMLTableElement, opacity);
    if (tag === "CANVAS" || tag === "VIDEO") {
      this.note(null, `A ${tag === "VIDEO" ? "video" : "script-drawn picture"} could not be carried over.`);
      return;
    }
    if (tag === "HR") {
      const stroke = SIDES.map((side) => readBorder(style, side, this.frame.ptPerPx, opacity)).find(Boolean);
      if (stroke) {
        this.elements.push(this.rule(stroke, { left: rect.left, top: rect.top + rect.height / 2, width: rect.width, height: 0 }, "Divider"));
        return;
      }
    }

    const look = visible && rect.width > 0.5 && rect.height > 0.5 ? await this.lookOf(el, style, rect, opacity, isRoot) : null;
    const nodes = visibleTextNodes(el);

    if (!isRoot && nodes.length > 0 && nodes.every((n) => ICON_FONT.test(n.data))) {
      if (look?.isVisible) this.elements.push(this.shapeOf(look, rect, "Shape"));
      this.elements.push({
        id: newId(), name: "Icon", hidden: false, kind: "image", ...this.frame.place(rect),
        src: drawGlyph(el.ownerDocument, nodes.map((n) => n.data).join(""), styleOf(nodes[0].parentElement ?? el), rect.width, rect.height),
      });
      return;
    }

    if (!isRoot && nodes.length > 0 && isTextBlock(el)) {
      this.readTextBlock(el, style, nodes, opacity, look, rect);
      if (look) this.elements.push(...look.bars);
      return;
    }

    if (look?.isVisible) this.elements.push(this.shapeOf(look, rect, nameOf(el)));
    if (look) this.elements.push(...look.bars);
    if ((tag === "UL" || tag === "OL") && this.readSimpleList(el, opacity)) return;

    for (const child of inPaintOrder(el)) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (visible) this.readLooseText(child as Text, el, style, opacity);
      } else {
        await this.readBlock(child as Element, opacity);
      }
    }
  }

  private shapeOf(look: Look, rect: PageBox, name: string): BoxElement {
    return {
      id: newId(), name, hidden: false, kind: "box", ...this.frame.place(rect), ...look.shape,
      paragraphs: [], valign: "middle", wrap: true, insetPt: NO_INSETS, turn: "none",
    };
  }

  private rule(stroke: Stroke, box: PageBox, name: string): SlideElement {
    return {
      id: newId(), name, hidden: false, kind: "line", ...this.frame.place(box),
      stroke, rising: false, arrowStart: false, arrowEnd: false,
    };
  }

  private async lookOf(el: Element, style: CSSStyleDeclaration, rect: DOMRect, opacity: number, isRoot: boolean): Promise<Look> {
    const isTextPaint = style.getPropertyValue("-webkit-background-clip") === "text" || style.backgroundClip === "text";
    const hasPaint = !isRoot && !isTextPaint;
    const fill = hasPaint ? readColor(style.backgroundColor, opacity) : null;
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => {
      const css = style.getPropertyValue(`border-${corner}-radius`).split(" ")[0];
      return css.endsWith("%") ? (px(css) / 100) * Math.min(rect.width, rect.height) : px(css);
    });
    const even = corners.every((c) => Math.abs(c - corners[0]) < 1);
    const radius = even ? Math.min(corners[0], rect.width / 2, rect.height / 2) : 0;
    const isPercent = style.borderTopLeftRadius.startsWith("50%");
    const square = Math.abs(rect.width - rect.height) < Math.min(rect.width, rect.height) * 0.1;
    const isEllipse = even && radius > 0 && (isPercent || (square && radius >= rect.width * 0.45));

    const picture =
      hasPaint && style.backgroundImage !== "none"
        ? await this.backgroundPicture(style, rect.width, rect.height, { radius: isEllipse ? Math.max(rect.width, rect.height) : radius, opaque: false })
        : null;

    const borders = SIDES.map((side) => readBorder(style, side, this.frame.ptPerPx, opacity));
    const [first] = borders;
    const uniform = borders.every(
      (b) => b && first && b.color === first.color && b.widthPt === first.widthPt && b.dash === first.dash,
    );
    const shadow = hasPaint ? readShadow(style.boxShadow, this.frame.ptPerPx, opacity) : null;
    return {
      shape: {
        shape: isEllipse ? "ellipse" : radius > 0.5 ? "roundRect" : "rect",
        radiusIn: isEllipse ? 0 : radius * this.frame.inPerPx,
        fill, fillPicture: picture, border: uniform ? first : null, shadow,
      },
      bars: uniform ? [] : SIDES.flatMap((side, i) => this.sideBar(side, borders[i], style, rect)),
      isVisible: Boolean(fill || picture || uniform || (shadow && fill)),
    };
  }

  /** A border on one side. Thick ones are accent bars, thin ones are lines. */
  private sideBar(side: Side, stroke: Stroke | null, style: CSSStyleDeclaration, rect: DOMRect): SlideElement[] {
    if (!stroke) return [];
    const thick = px(style.getPropertyValue(`border-${side.toLowerCase()}-width`));
    const level = side === "Top" || side === "Bottom";
    const edge: PageBox = {
      left: side === "Right" ? rect.right - thick : rect.left,
      top: side === "Bottom" ? rect.bottom - thick : rect.top,
      width: level ? rect.width : thick,
      height: level ? thick : rect.height,
    };
    if (thick >= 3 && stroke.dash === "solid") {
      const { color, alpha } = stroke;
      return [
        {
          id: newId(), name: "Accent bar", hidden: false, kind: "box", ...this.frame.place(edge),
          shape: "rect", radiusIn: 0, fill: { color, alpha }, fillPicture: null, border: null, shadow: null,
          paragraphs: [], valign: "middle", wrap: true, insetPt: NO_INSETS, turn: "none",
        },
      ];
    }
    const line: PageBox = level
      ? { ...edge, top: edge.top + thick / 2, height: 0 }
      : { ...edge, left: edge.left + thick / 2, width: 0 };
    return [this.rule(stroke, line, "Line")];
  }

  // --- Text ---

  private readTextBlock(
    el: Element, style: CSSStyleDeclaration, nodes: Text[], opacity: number, look: Look | null, rect: DOMRect,
  ): void {
    const text = measureText(nodes, style);
    if (!text) return;
    const turn = turnOf(el, this.root);
    if (turn === null) this.hasTurnedText = true;
    if (turn === "right" || turn === "left") {
      const turned = paragraphsOf(el, this.frame.ptPerPx, opacity).map((p) => ({ ...p, lineSpacingPt: null }));
      if (turned.length === 0) return;
      const base = look?.isVisible ? this.shapeOf(look, rect, nameFrom(turned)) : this.textBox(turned, rect, false);
      this.elements.push({ ...base, paragraphs: turned, wrap: false, valign: "middle", turn });
      return;
    }
    // One line needs no line spacing: centred in its line box, it sits exactly where the page shows it.
    const paragraphs = paragraphsOf(el, this.frame.ptPerPx, opacity).map((p) =>
      text.lines === 1 ? { ...p, lineSpacingPt: null } : p,
    );
    if (paragraphs.length === 0) return;
    const content: PageBox = {
      left: rect.left + px(style.borderLeftWidth) + px(style.paddingLeft),
      top: text.top,
      width: 0,
      height: text.bottom - text.top,
    };
    content.width = rect.right - px(style.borderRightWidth) - px(style.paddingRight) - content.left;
    const wrap = text.lines > paragraphs.length;

    if (!look?.isVisible) {
      this.elements.push(this.textBox(paragraphs, fitted(content, text, paragraphs[0].align, wrap), wrap));
      return;
    }
    const pt = (pixels: number) => Math.max(0, Math.round(pixels * this.frame.ptPerPx * 10) / 10);
    const above = text.top - rect.top;
    const below = rect.bottom - text.bottom;
    const centred = Math.abs(above - below) <= 4;
    this.elements.push({
      ...this.shapeOf(look, rect, nameFrom(paragraphs)),
      paragraphs,
      wrap,
      valign: centred ? "middle" : "top",
      insetPt: {
        top: centred ? 0 : pt(above), bottom: 0,
        left: pt(content.left - rect.left), right: pt(rect.right - content.left - content.width),
      },
    });
  }

  /** Text that sits directly beside blocks, such as a label next to an icon. */
  private readLooseText(node: Text, parent: Element, style: CSSStyleDeclaration, opacity: number): void {
    const value = node.data.replace(/\s+/g, " ").trim();
    const text = value ? measureText([node], style) : null;
    if (!text) return;
    const run = runOf(node, value, parent, this.frame.ptPerPx, opacity);
    const paragraphs: Paragraph[] = [
      { runs: [run], align: "left", bullet: "none", level: 0, lineSpacingPt: null, spaceAfterPt: 0 },
    ];
    const box = { left: text.left, top: text.top, width: text.right - text.left, height: text.bottom - text.top };
    this.elements.push(this.textBox(paragraphs, box, text.lines > 1));
  }

  private textBox(paragraphs: Paragraph[], box: PageBox, wrap: boolean): BoxElement {
    return {
      id: newId(), name: nameFrom(paragraphs), hidden: false, kind: "box", ...this.frame.place(box),
      shape: "rect", radiusIn: 0, fill: null, fillPicture: null, border: null, shadow: null,
      paragraphs, valign: paragraphs.every((p) => p.lineSpacingPt === null) ? "middle" : "top", wrap, insetPt: NO_INSETS, turn: "none",
    };
  }

  /** A plain bulleted list becomes one text box with real bullets. Anything fancier is read item by item. */
  private readSimpleList(list: Element, opacity: number): boolean {
    const items = listItems(list);
    if (!items) return false;
    const measured = items.map(({ el }) => measureText(ownText(el), styleOf(el)));
    const lines: MeasuredText[] = [];
    for (const m of measured) {
      if (!m || (lines.length > 0 && m.top < lines[lines.length - 1].bottom - 2)) return false;
      lines.push(m);
    }

    const { ptPerPx } = this.frame;
    const paragraphs = items.flatMap(({ el, level, numbered }, i) => {
      const own = paragraphsOf(el, ptPerPx, opacity, (part) => /^(UL|OL)$/.test(part.tagName));
      const gap = i < items.length - 1 ? lines[i + 1].top - lines[i].bottom : 0;
      return own.map((p, line): Paragraph => ({
        ...p,
        bullet: numbered ? "number" : "bullet",
        level,
        spaceAfterPt: line === own.length - 1 ? Math.max(0, Math.round(gap * ptPerPx * 10) / 10) : 0,
      }));
    });
    const rects = items.map(({ el }) => el.getBoundingClientRect());
    const left = rects[0].left + px(styleOf(items[0].el).paddingLeft) - BULLET_INDENT_PT / ptPerPx;
    const box = {
      left, top: lines[0].top,
      width: Math.max(...rects.map((r) => r.right)) - left, height: lines[lines.length - 1].bottom - lines[0].top,
    };
    this.elements.push({ ...this.textBox(paragraphs, box, true), name: "List" });
    return true;
  }

  // --- Pictures and drawings ---

  private async readImage(img: HTMLImageElement, style: CSSStyleDeclaration): Promise<void> {
    const rect = img.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const name = img.alt || "Picture";
    const contain = style.objectFit === "contain" || style.objectFit === "scale-down";
    let box: PageBox = rect;
    if (contain && img.naturalWidth > 0) {
      const scale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      const width = img.naturalWidth * scale;
      const height = img.naturalHeight * scale;
      box = { left: rect.left + (rect.width - width) / 2, top: rect.top + (rect.height - height) / 2, width, height };
    }
    const radius = px(style.borderTopLeftRadius) * (style.borderTopLeftRadius.includes("%") ? rect.width / 100 : 1);
    try {
      const src = await drawPicture(img.currentSrc || img.src, box.width, box.height, { fit: style.objectFit, radius });
      this.elements.push({ id: newId(), name, hidden: false, kind: "image", ...this.frame.place(box), src });
    } catch {
      this.note(null, `The picture "${name}" could not be copied. Add it in PowerPoint.`);
    }
  }

  private async readDrawing(svg: SVGSVGElement, opacity: number): Promise<void> {
    if (!this.frame.shows(svg.getBoundingClientRect())) return;
    const reading = await readSvg(svg, this.frame, opacity);
    this.elements.push(...reading.elements);
    this.notes.push(...reading.notes);
    this.accounted.push(...reading.accounted);
  }

  // --- Tables ---

  private async readTable(table: HTMLTableElement, opacity: number): Promise<void> {
    const rows = [...table.rows].filter((row) => styleOf(row).display !== "none" && row.cells.length > 0);
    const rect = table.getBoundingClientRect();
    if (rows.length === 0 || rect.width < 1) return;

    // Lay the cells on a grid, so merged cells do not shift the columns after them.
    const taken: boolean[][] = rows.map(() => []);
    const placed = rows.flatMap((row, r) =>
      [...row.cells].map((cell) => {
        let c = 0;
        while (taken[r][c]) c++;
        const rowspan = Math.min(cell.rowSpan || 1, rows.length - r);
        for (let i = 0; i < rowspan; i++) for (let j = 0; j < cell.colSpan; j++) taken[r + i][c + j] = true;
        return { cell, r, c, rowspan, colspan: cell.colSpan, rect: cell.getBoundingClientRect() };
      }),
    );
    const columnCount = Math.max(...taken.map((row) => row.length));
    const edges = Array.from({ length: columnCount + 1 }, (_, c) => {
      const starts = placed.filter((p) => p.c === c).map((p) => p.rect.left);
      const ends = placed.filter((p) => p.c + p.colspan === c).map((p) => p.rect.right);
      return starts.length > 0 ? Math.min(...starts) : ends.length > 0 ? Math.max(...ends) : Number.NaN;
    });
    for (let c = 0; c <= columnCount; c++) {
      if (Number.isNaN(edges[c])) edges[c] = rect.left + (rect.width * c) / columnCount;
    }

    const { inPerPx } = this.frame;
    const overlays: Element[] = [];
    const grid: TableCell[][] = rows.map(() => []);
    const read = placed.map((p) => ({ ...p, cell: this.readCell(p, table, rows.length, opacity, overlays) }));
    for (const p of read) grid[p.r].push(p.cell);
    // PowerPoint draws the line under a merged cell for its first column only, so the cells below carry it too.
    for (const above of read.filter((p) => p.colspan > 1 && p.cell.borders.bottom)) {
      for (const below of read) {
        const isUnder = below.r === above.r + above.rowspan && below.c >= above.c && below.c < above.c + above.colspan;
        if (isUnder) below.cell.borders.top ??= above.cell.borders.bottom;
      }
    }

    const body: PageBox = {
      left: edges[0], top: rows[0].getBoundingClientRect().top,
      width: edges[columnCount] - edges[0],
      height: rows[rows.length - 1].getBoundingClientRect().bottom - rows[0].getBoundingClientRect().top,
    };
    const caption = table.caption;
    if (caption) await this.readBlock(caption, opacity);
    const element: TableElement = {
      id: newId(), name: caption?.textContent?.trim() || "Table", hidden: false, kind: "table", ...this.frame.place(body),
      rows: grid,
      colWidthsIn: edges.slice(1).map((edge, c) => (edge - edges[c]) * inPerPx),
      rowHeightsIn: rows.map((row) => row.getBoundingClientRect().height * inPerPx),
    };
    this.elements.push(element);
    for (const part of overlays) await this.readBlock(part, opacity);
  }

  private readCell(
    p: { cell: HTMLTableCellElement; r: number; rowspan: number; colspan: number; rect: DOMRect },
    table: HTMLTableElement, rowCount: number, opacity: number, overlays: Element[],
  ): TableCell {
    const { cell } = p;
    const { ptPerPx } = this.frame;
    const style = styleOf(cell);
    const row = cell.parentElement ?? cell;
    const group = row.parentElement ?? row;

    // Icons and colored tags cannot live inside a PowerPoint cell, so they sit on top of the table.
    const isOverlay = (part: Element) => {
      if (/^(svg|IMG)$/.test(part.tagName)) return true;
      const own = styleOf(part);
      return readColor(own.backgroundColor) !== null || own.backgroundImage !== "none" || px(own.borderTopWidth) > 0;
    };
    const collect = (parent: Element) => {
      for (const child of parent.children) {
        if (isSkipped(child)) continue;
        if (isOverlay(child)) overlays.push(child);
        else collect(child);
      }
    };
    collect(cell);

    const fill = [cell, row, group, table].map((el) => readColor(styleOf(el).backgroundColor, opacity)).find(Boolean) ?? null;
    const border = (side: Side): Stroke | null => {
      const sources: Element[] = [cell];
      if (side === "Top" || side === "Bottom") sources.push(row);
      if (side === "Top" && p.r === 0) sources.push(group, table);
      if (side === "Bottom" && p.r + p.rowspan === rowCount) sources.push(group, table);
      return sources.map((el) => readBorder(styleOf(el), side, ptPerPx, opacity)).find(Boolean) ?? null;
    };
    const inset = (side: Side) => Math.round(px(style.getPropertyValue(`padding-${side.toLowerCase()}`)) * ptPerPx * 10) / 10;
    return {
      paragraphs: paragraphsOf(cell, ptPerPx, opacity, isOverlay).map((paragraph) => ({ ...paragraph, lineSpacingPt: null })),
      fill,
      valign: style.verticalAlign === "middle" ? "middle" : style.verticalAlign === "bottom" ? "bottom" : "top",
      colspan: p.colspan,
      rowspan: p.rowspan,
      borders: { top: border("Top"), right: border("Right"), bottom: border("Bottom"), left: border("Left") },
      insetPt: { top: inset("Top"), right: inset("Right"), bottom: inset("Bottom"), left: inset("Left") },
    };
  }
}

// --- Page questions ---

function isDeskGrey(color: string): boolean {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) <= 20;
}

function nameOf(el: Element): string {
  return el.getAttribute("aria-label") || "Shape";
}

function nameFrom(paragraphs: Paragraph[]): string {
  return paragraphs[0].runs.map((run) => run.text).join("").slice(0, 40).trim() || "Text";
}

function hasOwnLook(el: Element): boolean {
  const style = styleOf(el);
  return (
    readColor(style.backgroundColor) !== null || (style.backgroundImage !== "none" && style.backgroundClip !== "text") ||
    SIDES.some((side) => readBorder(style, side, 1, 1) !== null)
  );
}

/** true when everything inside flows as text, so it can be one PowerPoint text box. */
function isTextBlock(el: Element): boolean {
  if (/^(UL|OL)$/.test(el.tagName)) return false;
  const hasOwnText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  const flows = (part: Element): boolean =>
    [...part.children].every((child) => {
      if (isSkipped(child) || child.tagName === "BR" || child.tagName === "WBR") return true;
      if (PICTURE_TAGS.has(child.tagName.toUpperCase())) return false;
      const { display, position, float } = styleOf(child);
      if (display === "none") return true;
      if (position === "absolute" || position === "fixed" || float !== "none") return false;
      const inLine = /^(inline|contents)$/.test(display) || (display === "inline-block" && hasOwnText);
      return inLine && !(hasOwnLook(child) && child.textContent?.trim()) && flows(child);
    });
  return flows(el);
}

function inPaintOrder(el: Element): ChildNode[] {
  const container = styleOf(el).display;
  const layer = (node: ChildNode): number => {
    if (node.nodeType !== Node.ELEMENT_NODE) return 0;
    const style = styleOf(node as Element);
    const layered = style.position !== "static" || /flex|grid/.test(container);
    const z = layered ? Number(style.zIndex) || 0 : 0;
    return z !== 0 ? z : style.position !== "static" ? 0.5 : 0;
  };
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE)
    .map((node) => ({ node, layer: layer(node) }))
    .sort((a, b) => a.layer - b.layer)
    .map(({ node }) => node);
}

/** One-line text keeps its exact place even when the PowerPoint font is a little wider. */
function fitted(content: PageBox, text: MeasuredText, align: TextAlign, wrap: boolean): PageBox {
  if (wrap || content.width > text.right - text.left) return content;
  const width = text.right - text.left;
  const left = align === "center" ? text.left : align === "right" ? content.left + content.width - width : content.left;
  return { ...content, left, width };
}

interface ListItem {
  el: Element;
  level: number;
  numbered: boolean;
}

function ownText(item: Element): Text[] {
  return visibleTextNodes(item).filter((node) => node.parentElement?.closest("li") === item);
}

/** null = the list has something a plain bulleted text box cannot show. */
function listItems(list: Element, level = 0): ListItem[] | null {
  const items: ListItem[] = [];
  for (const item of list.children) {
    if (isSkipped(item)) continue;
    const style = styleOf(item);
    if (item.tagName !== "LI" || style.display !== "list-item" || style.listStyleType === "none") return null;
    if (hasOwnLook(item) || !isShown(item) || ownText(item).length === 0) return null;
    items.push({ el: item, level, numbered: /decimal|alpha|roman/.test(style.listStyleType) });
    for (const child of item.children) {
      if (/^(UL|OL)$/.test(child.tagName)) {
        const nested = listItems(child, level + 1);
        if (!nested) return null;
        items.push(...nested);
      } else if (!/^inline$/.test(styleOf(child).display) || hasOwnLook(child) || !isTextBlock(child) || PICTURE_TAGS.has(child.tagName.toUpperCase())) {
        return null;
      }
    }
  }
  return items.length > 0 ? items : null;
}
