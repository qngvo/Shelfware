import PptxGenJS from "pptxgenjs";
import { FOOTER_FONT, FOOTER_LOGO_IN, footerLayout, shadesOf } from "../deck/look.ts";
import { numberFormatCode } from "../deck/numbers.ts";
import {
  BULLET_INDENT_PT,
  SLIDE_SIZES,
  type BoxElement,
  type ChartElement,
  type ChartSeries,
  type Deck,
  type Fill,
  type Footer,
  type Insets,
  type LineElement,
  type Paragraph,
  type SlideElement,
  type Stroke,
  type TableElement,
} from "../deck/types.ts";

/** Writes a deck as a PowerPoint file with real text, shapes, tables and charts. Runs in a browser or on a server. */

const MASTER = "Shelfware";
const MASTER_PLAIN = "Shelfware no footer";
const AXIS_TEXT = "5B6660";

export function fileNameFor(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  return `${safe.slice(0, 100) || "Deck"}.pptx`;
}

export async function buildPptx(deck: Deck, options: { speakerNotes: boolean }): Promise<Uint8Array<ArrayBuffer>> {
  const slides = deck.slides.filter((slide) => slide.included);
  if (slides.length === 0) throw new Error("No slides are selected for export.");

  const { widthIn, heightIn } = SLIDE_SIZES[deck.size];
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "DECK", width: widthIn, height: heightIn });
  pptx.layout = "DECK";
  pptx.title = deck.title;
  pptx.author = "";
  pptx.company = "";

  if (deck.footer.enabled) defineFooter(pptx, deck.footer, widthIn, heightIn);

  slides.forEach((slide, index) => {
    const hasFooter = deck.footer.enabled && !(deck.footer.skipFirstSlide && index === 0);
    const target = pptx.addSlide(
      deck.footer.enabled ? { masterName: hasFooter ? MASTER : MASTER_PLAIN } : undefined,
    );
    target.background = slide.background.picture ? { data: slide.background.picture } : { color: slide.background.color };
    for (const element of slide.elements) if (!element.hidden) addElement(pptx, target, element);
    if (options.speakerNotes && slide.speakerNotes) target.addNotes(slide.speakerNotes);
  });

  const bytes = (await pptx.write({ outputType: "uint8array" })) as Uint8Array;
  return new Uint8Array(bytes);
}

function addElement(pptx: PptxGenJS, slide: PptxGenJS.Slide, element: SlideElement): void {
  const { x, y, w, h } = element;
  switch (element.kind) {
    case "box":
      return addBox(pptx, slide, element);
    case "line":
      return addLine(pptx, slide, element);
    case "table":
      return addTable(slide, element);
    case "chart":
      return addChart(pptx, slide, element);
    case "image":
      slide.addImage({ data: element.src, x, y, w, h, altText: element.name, objectName: element.name });
      return;
    case "unreadChart":
      if (element.usePicture) {
        slide.addImage({ data: element.picture, x, y, w, h, altText: element.name, objectName: element.name });
      }
  }
}

function seeThrough(alpha: number): number {
  return Math.round((1 - alpha) * 100);
}

function fillProps(fill: Fill): PptxGenJS.ShapeFillProps {
  return { color: fill.color, transparency: seeThrough(fill.alpha) };
}

function lineProps(stroke: Stroke): PptxGenJS.ShapeLineProps {
  return {
    color: stroke.color,
    transparency: seeThrough(stroke.alpha),
    width: stroke.widthPt,
    dashType: stroke.dash === "dot" ? "sysDot" : stroke.dash,
  };
}

/** The library ends a paragraph after a run marked breakLine, and reads paragraph settings from its runs. */
function textRuns(paragraphs: Paragraph[]): PptxGenJS.TextProps[] {
  return paragraphs.flatMap((paragraph, p) => {
    const runs = paragraph.runs.length > 0 ? paragraph.runs : [];
    return runs.map((run, r): PptxGenJS.TextProps => ({
      text: run.text,
      options: {
        fontFace: run.font,
        fontSize: run.sizePt,
        color: run.color,
        transparency: seeThrough(run.alpha),
        bold: run.bold,
        italic: run.italic,
        underline: run.underline ? { style: "sng" } : undefined,
        strike: run.strike ? "sngStrike" : undefined,
        superscript: run.script === "super",
        subscript: run.script === "sub",
        charSpacing: run.letterSpacingPt || undefined,
        hyperlink: run.link ? { url: run.link } : undefined,
        align: paragraph.align,
        bullet:
          paragraph.bullet === "none"
            ? false
            : paragraph.bullet === "number"
              ? { type: "number", indent: BULLET_INDENT_PT }
              : { indent: BULLET_INDENT_PT },
        indentLevel: paragraph.level || undefined,
        lineSpacing: paragraph.lineSpacingPt ?? undefined,
        paraSpaceAfter: paragraph.spaceAfterPt || undefined,
        breakLine: r === runs.length - 1 && p < paragraphs.length - 1,
      },
    }));
  });
}

/** This library takes text insets in the order left, right, bottom, top. */
function boxMargin(inset: Insets): [number, number, number, number] {
  return [inset.left, inset.right, inset.bottom, inset.top];
}

function addBox(pptx: PptxGenJS, slide: PptxGenJS.Slide, box: BoxElement): void {
  const { x, y, w, h } = box;
  const shape =
    box.shape === "ellipse"
      ? pptx.ShapeType.ellipse
      : box.shape === "roundRect"
        ? pptx.ShapeType.roundRect
        : pptx.ShapeType.rect;
  if (box.fillPicture) slide.addImage({ data: box.fillPicture, x, y, w, h, objectName: `${box.name} fill` });

  const look = {
    x, y, w, h,
    objectName: box.name,
    fill: box.fill && !box.fillPicture ? fillProps(box.fill) : undefined,
    line: box.border ? lineProps(box.border) : undefined,
    // The corner size is in inches, and the library cannot take more than half the short side.
    rectRadius: box.shape === "roundRect" ? Math.min(box.radiusIn, Math.min(w, h) / 2) : undefined,
    shadow: box.shadow
      ? {
          type: "outer" as const,
          color: box.shadow.color,
          opacity: box.shadow.alpha,
          blur: box.shadow.blurPt,
          offset: box.shadow.offsetPt,
          angle: box.shadow.angleDeg,
        }
      : undefined,
  };
  const hasText = box.paragraphs.some((p) => p.runs.some((run) => run.text !== ""));
  if (hasText) {
    slide.addText(textRuns(box.paragraphs), {
      ...look, shape, margin: boxMargin(box.insetPt), valign: box.valign, wrap: box.wrap, fit: "none",
      vert: box.turn === "none" ? undefined : box.turn === "right" ? "vert" : "vert270",
    });
  } else if (look.fill || look.line) {
    slide.addShape(shape, look);
  }
}

function addLine(pptx: PptxGenJS, slide: PptxGenJS.Slide, line: LineElement): void {
  slide.addShape(pptx.ShapeType.line, {
    x: line.x, y: line.y, w: line.w, h: line.h,
    objectName: line.name,
    flipV: line.rising,
    line: {
      ...lineProps(line.stroke),
      beginArrowType: line.arrowStart ? "triangle" : undefined,
      endArrowType: line.arrowEnd ? "triangle" : undefined,
    },
  });
}

function addTable(slide: PptxGenJS.Slide, table: TableElement): void {
  const border = (stroke: Stroke | null): PptxGenJS.BorderProps =>
    stroke
      ? { type: stroke.dash === "solid" ? "solid" : "dash", pt: stroke.widthPt, color: stroke.color }
      : { type: "none" };
  const rows = table.rows.map((row) =>
    row.map((cell): PptxGenJS.TableCell => ({
      text: textRuns(cell.paragraphs) as unknown as PptxGenJS.TableCell[],
      options: {
        align: cell.paragraphs[0]?.align,
        valign: cell.valign,
        colspan: cell.colspan > 1 ? cell.colspan : undefined,
        rowspan: cell.rowspan > 1 ? cell.rowspan : undefined,
        fill: cell.fill ? fillProps(cell.fill) : undefined,
        border: [border(cell.borders.top), border(cell.borders.right), border(cell.borders.bottom), border(cell.borders.left)],
        // Table cell margins are in inches, unlike text boxes.
        margin: [cell.insetPt.top / 72, cell.insetPt.right / 72, cell.insetPt.bottom / 72, cell.insetPt.left / 72],
      },
    })),
  );
  slide.addTable(rows, {
    x: table.x, y: table.y, w: table.w,
    objectName: table.name,
    colW: table.colWidthsIn,
    rowH: table.rowHeightsIn,
    autoPage: false,
  });
}

function addChart(pptx: PptxGenJS, slide: PptxGenJS.Slide, element: ChartElement): void {
  const { chart } = element;
  const isColumn = chart.type === "column" || chart.type === "stackedColumn";
  const lines = isColumn ? chart.series.filter((s) => s.asLine) : [];
  const main = chart.series.filter((s) => !lines.includes(s));

  const data = (series: ChartSeries[]) =>
    series.map((s) => ({
      name: s.name,
      labels: chart.categories,
      // An empty value must stay empty. The library writes null as a blank cell.
      values: s.values as number[],
    }));
  const look = (series: ChartSeries[]): PptxGenJS.IChartOpts => ({
    chartColors: series.length === 1 && series[0].pointColors ? series[0].pointColors : series.map((s) => s.color),
    showValue: true,
    dataLabelFormatCode: series[0] ? numberFormatCode(series[0].format) : "General",
    dataLabelFontSize: 11,
    dataLabelFontFace: chart.font,
    dataLabelColor: "1B2A27",
  });
  const shared: PptxGenJS.IChartOpts = {
    x: element.x, y: element.y, w: element.w, h: element.h,
    objectName: element.name,
    altText: element.name,
    showLegend: chart.series.length > 1 || chart.type === "pie" || chart.type === "doughnut",
    legendPos: "b",
    legendFontSize: 11,
    legendFontFace: chart.font,
    legendColor: AXIS_TEXT,
    showTitle: false,
    displayBlanksAs: "gap",
    catAxisLabelColor: AXIS_TEXT,
    catAxisLabelFontSize: 11,
    catAxisLabelFontFace: chart.font,
    catAxisLineShow: true,
    // Every value is printed on the chart, so a scale and gridlines would only repeat it.
    valAxisHidden: true,
    valAxisLineShow: false,
    valGridLine: { style: "none" },
    catGridLine: { style: "none" },
  };

  if (chart.type === "pie" || chart.type === "doughnut") {
    slide.addChart(chart.type === "pie" ? pptx.ChartType.pie : pptx.ChartType.doughnut, data(main.slice(0, 1)), {
      ...shared,
      ...look(main.slice(0, 1)),
      chartColors: main[0]?.pointColors ?? shadesOf(main[0]?.color ?? "0E5A47", chart.categories.length),
      showPercent: false,
    });
    return;
  }

  const columns: PptxGenJS.IChartOpts = {
    ...look(main),
    barDir: chart.type === "bar" ? "bar" : "col",
    barGrouping: chart.type === "stackedColumn" ? "stacked" : "clustered",
    barGapWidthPct: 60,
    // Bars start at zero. Left alone, PowerPoint may cut the axis and make small differences look large.
    valAxisMinVal: main.some((s) => s.values.some((v) => (v ?? 0) < 0)) ? undefined : 0,
    dataLabelPosition: chart.type === "stackedColumn" ? "ctr" : undefined,
    ...(chart.type === "stackedColumn" ? { dataLabelColor: "FFFFFF" } : {}),
  };
  const lineLook = (series: ChartSeries[]): PptxGenJS.IChartOpts => ({
    ...look(series), chartColors: series.map((s) => s.color),
    lineSize: 2.25, lineDataSymbol: "circle", lineDataSymbolSize: 7, dataLabelPosition: "t",
  });

  if (lines.length > 0 && main.length > 0) {
    // The axes must exist, only without labels: PowerPoint ignores the second scale if its axis is deleted.
    const bare = {
      valAxisHidden: false, valAxisLineShow: false, valAxisLabelPos: "none", valGridLine: { style: "none" as const },
    } as PptxGenJS.IChartPropsAxisVal;
    const [low, high] = lineScale(lines);
    // The library takes a list of charts plus one set of options. Its types do not describe that form.
    const addCombined = slide.addChart.bind(slide) as unknown as (
      charts: PptxGenJS.IChartMulti[],
      options: PptxGenJS.IChartOpts,
    ) => void;
    addCombined(
      [
        { type: pptx.ChartType.bar, data: data(main), options: columns },
        {
          type: pptx.ChartType.line,
          data: data(lines),
          options: { ...lineLook(lines), secondaryValAxis: true, secondaryCatAxis: true },
        },
      ],
      {
        ...shared,
        valAxes: [
          // Headroom above the bars, so the line does not cross their labels.
          { ...bare, valAxisMaxVal: columnTop(main, chart.type === "stackedColumn") * 1.6 },
          { ...bare, valAxisMinVal: low, valAxisMaxVal: high },
        ],
        catAxes: [{ catAxisLabelColor: AXIS_TEXT, catAxisLabelFontSize: 11, catAxisLabelFontFace: chart.font }, { catAxisHidden: true }],
      },
    );
    return;
  }

  if (chart.type === "line" || chart.type === "area") {
    const type = chart.type === "line" ? pptx.ChartType.line : pptx.ChartType.area;
    slide.addChart(type, data(main), { ...shared, ...lineLook(main) });
    return;
  }
  slide.addChart(pptx.ChartType.bar, data(main.length > 0 ? main : lines), {
    ...shared,
    ...columns,
    // PowerPoint draws the first horizontal bar at the bottom. Turn the order so it reads top to bottom.
    ...(chart.type === "bar" ? ({ catAxisOrientation: "maxMin" } as unknown as PptxGenJS.IChartOpts) : {}),
  });
}

function columnTop(series: ChartSeries[], stacked: boolean): number {
  const count = Math.max(...series.map((s) => s.values.length));
  const tops = Array.from({ length: count }, (_, i) => {
    const values = series.map((s) => Math.max(0, s.values[i] ?? 0));
    return stacked ? values.reduce((a, b) => a + b, 0) : Math.max(...values);
  });
  return Math.max(...tops, 1);
}

/** Puts the line in the top part of the chart, above the bars. */
function lineScale(series: ChartSeries[]): [number, number] {
  const values = series.flatMap((s) => s.values.filter((v) => v !== null));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.abs(max) || 1;
  return [min - span * 4, max + span * 0.8];
}

function defineFooter(pptx: PptxGenJS, footer: Footer, widthIn: number, heightIn: number): void {
  const at = footerLayout(footer, widthIn, heightIn);
  const text = { fontFace: FOOTER_FONT.font, fontSize: FOOTER_FONT.sizePt, color: footer.color, valign: "middle" as const, margin: 0 };
  const objects: NonNullable<PptxGenJS.SlideMasterProps["objects"]> = [];
  if (footer.rule) {
    objects.push({ line: { x: at.left, y: at.y - 0.05, w: at.right - at.left, h: 0, line: { color: footer.color, width: 0.5 } } });
  }
  if (footer.logo) {
    objects.push({
      image: {
        data: footer.logo, x: at.left, y: at.y, ...FOOTER_LOGO_IN,
        sizing: { type: "contain", ...FOOTER_LOGO_IN },
      },
    });
  }
  if (footer.leftText) {
    objects.push({ text: { text: footer.leftText, options: { ...text, x: at.textLeft, y: at.y, w: widthIn * 0.4, h: at.h, align: "left" } } });
  }
  if (footer.centerText) {
    objects.push({ text: { text: footer.centerText, options: { ...text, x: widthIn * 0.35, y: at.y, w: widthIn * 0.3, h: at.h, align: "center" } } });
  }
  pptx.defineSlideMaster({
    title: MASTER,
    background: { color: "FFFFFF" },
    objects,
    slideNumber: footer.pageNumbers
      ? { x: at.right - 0.6, y: at.y, w: 0.6, h: at.h, fontFace: text.fontFace, fontSize: text.fontSize, color: footer.color, align: "right", valign: "middle" }
      : undefined,
  });
  pptx.defineSlideMaster({ title: MASTER_PLAIN, background: { color: "FFFFFF" } });
}
