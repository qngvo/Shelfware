import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { AREA_OPACITY, columnTopUnderLines, FONT_PT, isOverlay, overlayScale } from './chartLayout.ts';
import { ASPECT_PRESETS, clamp, sanitizeExportFilename } from './convertUtils.ts';
import { numberFormatCode } from './printedNumbers.ts';
import {
  DEFAULT_EXPORT_SETTINGS,
  buildTransitionXml,
  injectTransitionsIntoSlideXml,
  normalizeHexColor,
} from './exportSettings.ts';
import { fitTableToBox } from './editorUtils.ts';
import { tidyGroups } from './groups.ts';
import { isPie, sliceColors, textColorOn } from './pieChart.ts';
import { addGroups, changeShapes } from './pptxGroups.ts';
import { addParagraphLooks, hasLooks, textItems } from './pptxParagraphs.ts';

import { drawOrder } from './slideObjects.ts';
import type {
  AspectRatioKey,
  BorderStyle,
  ChartElement,
  ChartSeries,
  ExportSettings,
  ImageElement,
  LineElement,
  MasterFooterSettings,
  ShapeElement,
  SlideData,
  TableElement,
  TextElement,
  TextRun,
} from './types.ts';

export interface ExportResult {
  filename: string;
  slideCount: number;
  elementCount: number;
  blob: Blob;
  appliedTransition: boolean;
  appliedFooter: boolean;
}

function alphaToTransparency(alpha: number): number {
  return Math.round(clamp(1 - alpha, 0, 1) * 100);
}

function mapShapeType(
  pptx: PptxGenJS,
  shapeType: ShapeElement['shapeType']
): PptxGenJS.SHAPE_NAME {
  if (shapeType === 'roundRect') return pptx.ShapeType.roundRect;
  if (shapeType === 'oval') return pptx.ShapeType.ellipse;
  return pptx.ShapeType.rect;
}

/** The library takes the corner size in inches. Our shapes store it as a share of the short side. */
function cornerInches(el: ShapeElement): number | undefined {
  return el.shapeType === 'roundRect' ? (el.rectRadius ?? 0.1) * Math.min(el.w, el.h) : undefined;
}

function addShapeToSlide(pptx: PptxGenJS, slide: PptxGenJS.Slide, el: ShapeElement) {
  if (el.gradientDataUrl) {
    // Render gradient fill as embedded background image matching shape bounds so it looks identical in PowerPoint
    slide.addImage({
      data: el.gradientDataUrl,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      rounding: el.shapeType === 'oval',
    });
    if (el.border) {
      slide.addShape(mapShapeType(pptx, el.shapeType), {
        x: el.x,
        y: el.y,
        w: el.w,
        h: el.h,
        fill: { type: 'none' },
        line: {
          color: el.border.color,
          width: el.border.widthPt,
          transparency: alphaToTransparency(el.border.alpha),
          dashType: el.border.dash,
        },
        rectRadius: cornerInches(el),
      });
    }
    return;
  }

  const shapeOpts: PptxGenJS.ShapeProps = {
    x: el.x,
    y: el.y,
    w: el.w,
    h: el.h,
    fill: el.fill
      ? {
          color: el.fill.hex,
          transparency: alphaToTransparency(el.fill.alpha),
        }
      : { type: 'none' },
    line: el.border
      ? {
          color: el.border.color,
          width: el.border.widthPt,
          transparency: alphaToTransparency(el.border.alpha),
          dashType: el.border.dash,
        }
      : { type: 'none' },
    rectRadius: cornerInches(el),
  };

  if (el.shadow) {
    shapeOpts.shadow = {
      type: 'outer',
      color: el.shadow.color,
      opacity: el.shadow.opacity,
      blur: el.shadow.blurPt,
      offset: el.shadow.offsetPt,
      angle: el.shadow.angleDeg,
    };
  }

  slide.addShape(mapShapeType(pptx, el.shapeType), shapeOpts);
}

function addLineToSlide(pptx: PptxGenJS, slide: PptxGenJS.Slide, el: LineElement) {
  const isHoriz = el.orientation === 'horizontal';
  const isVert = el.orientation === 'vertical';
  const lineStyle: PptxGenJS.ShapeLineProps = {
    color: el.color,
    width: el.widthPt,
    transparency: alphaToTransparency(el.alpha),
    dashType: el.dash,
  };
  if (el.arrowStart && el.arrowStart !== 'none') {
    lineStyle.beginArrowType = el.arrowStart;
  }
  if (el.arrowEnd && el.arrowEnd !== 'none') {
    lineStyle.endArrowType = el.arrowEnd;
  }

  slide.addShape(pptx.ShapeType.line, {
    x: el.x,
    y: el.y,
    w: isVert ? 0 : Math.max(0.03, el.w),
    h: isHoriz ? 0 : Math.max(0.03, el.h),
    flipV: el.flipV || undefined,
    line: lineStyle,
  });
}

/** What is left to correct in the finished chart file, because the library has no option for it. */
type ChartCorrection = ((chartXml: string) => string) | null;

function addChartToSlide(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  el: ChartElement,
  deckFont: string | null
): ChartCorrection {
  const typeMap: Record<ChartElement['chartType'], PptxGenJS.CHART_NAME> = {
    col: pptx.ChartType.bar,
    bar: pptx.ChartType.bar,
    line: pptx.ChartType.line,
    area: pptx.ChartType.area,
    pie: pptx.ChartType.pie,
    doughnut: pptx.ChartType.doughnut,
    scatter: pptx.ChartType.scatter,
  };

  const overlays = el.series.filter((s) => isOverlay(el, s));
  // A pie shows one series. The numbers of the others stay out of the sheet behind the chart, where a reader would find them
  const main = isPie(el.chartType) ? el.series.slice(0, 1) : el.series.filter((s) => !isOverlay(el, s));

  const dataOf = (series: ChartSeries[]) =>
    series.map((s) => ({ name: s.name || 'Series', labels: el.categories, values: s.values }));
  const formatOf = (series: ChartSeries | undefined) =>
    series?.format
      ? numberFormatCode(series.format)
      : // "General" prints a number as it is. With #,##0.## a 5 would read "5."
        [el.valuePrefix && `"${el.valuePrefix}"`, 'General', el.valueSuffix && `"${el.valueSuffix}"`].filter(Boolean).join('');
  const hasLoss = main.some((s) => s.values.some((v) => v < 0));

  const chartFonts = deckFont
    ? {
        titleFontFace: deckFont,
        legendFontFace: deckFont,
        dataLabelFontFace: deckFont,
        catAxisLabelFontFace: deckFont,
        valAxisLabelFontFace: deckFont,
      }
    : {};
  const chartOpts: PptxGenJS.IChartOpts = {
    ...chartFonts,
    x: el.x,
    y: el.y,
    w: el.w,
    h: el.h,
    barDir: el.chartType === 'bar' ? 'bar' : 'col',
    chartColors: isPie(el.chartType) ? sliceColors(el) : main.map((s) => s.color || '1D4ED8'),
    // White lines between the slices, as on the slide
    ...(isPie(el.chartType) ? { dataBorder: { pt: 1.5, color: 'FFFFFF' } } : {}),
    showTitle: Boolean(el.title),
    title: el.title || undefined,
    titleFontSize: FONT_PT.title,
    showLegend: el.showLegend,
    legendPos: 'b',
    showValue: el.showDataLabels,
    dataLabelPosition: el.chartType === 'line' || el.chartType === 'area' || el.chartType === 'scatter' ? 't' : 'outEnd',
    dataLabelFormatCode: formatOf(main[0]),
    dataLabelColor: '1E293B',
    dataLabelFontSize: FONT_PT.labels,
    catAxisLabelColor: '475569',
    catAxisLabelFontSize: FONT_PT.names,
    valAxisLabelColor: '64748B',
    valAxisLabelFontSize: FONT_PT.numbers,
    valGridLine: { color: 'E2E8F0', size: 0.75 },
    catGridLine: { style: 'none' },
    // Bars start at zero. Left alone, PowerPoint may cut the axis and make small differences look large
    valAxisMinVal: (el.chartType === 'col' || el.chartType === 'bar') && !hasLoss ? 0 : undefined,
  };
  const lineOpts: PptxGenJS.IChartOpts = { lineDataSymbol: 'circle', lineSize: 2.5 };

  if (overlays.length === 0) {
    slide.addChart(typeMap[el.chartType] || pptx.ChartType.bar, dataOf(main), {
      ...chartOpts,
      ...(el.chartType === 'line' ? lineOpts : {}),
      // PowerPoint puts the numbers on the area. On a solid one they could not be read
      ...(el.chartType === 'area' ? { chartColorsOpacity: AREA_OPACITY * 100 } : {}),
      // PowerPoint draws the first horizontal bar at the bottom. Turn the order so it reads top to bottom.
      // Category names stay at the edge: next to the zero line, the bar of a loss would cover them
      ...(el.chartType === 'bar'
        ? ({ catAxisOrientation: 'maxMin', catAxisLabelPos: 'low' } as unknown as PptxGenJS.IChartOpts)
        : {}),
    });
    // PowerPoint puts the numbers of a doughnut on its slices
    if (el.chartType === 'doughnut') return (xml) => setSliceLabelColors(xml, sliceColors(el).map(textColorOn));
    return correctFormats(main.map(formatOf));
  }

  // Columns with a line above them, each on its own scale. The axes must exist, only without labels:
  // PowerPoint ignores the second scale if its axis is deleted.
  const bareAxis = {
    valAxisHidden: false,
    valAxisLineShow: false,
    valAxisLabelPos: 'none',
    valGridLine: { style: 'none' },
  } as PptxGenJS.IChartPropsAxisVal;
  const lineScale = overlayScale(overlays);
  // The library takes a list of charts plus one set of options. Its types do not describe that form.
  const addCombined = slide.addChart.bind(slide) as unknown as (
    charts: PptxGenJS.IChartMulti[],
    options: PptxGenJS.IChartOpts
  ) => void;
  addCombined(
    [
      { type: pptx.ChartType.bar, data: dataOf(main), options: chartOpts },
      {
        type: pptx.ChartType.line,
        data: dataOf(overlays),
        options: {
          ...lineOpts,
          ...chartFonts,
          chartColors: overlays.map((s) => s.color),
          showValue: el.showDataLabels,
          dataLabelPosition: 't',
          dataLabelFormatCode: formatOf(overlays[0]),
          dataLabelColor: '1E293B',
          dataLabelFontSize: FONT_PT.labels,
          secondaryValAxis: true,
          secondaryCatAxis: true,
        },
      },
    ],
    {
      ...chartOpts,
      valAxes: [
        { ...bareAxis, valAxisMaxVal: columnTopUnderLines(main) },
        { ...bareAxis, valAxisMinVal: lineScale.min, valAxisMaxVal: lineScale.max },
      ],
      catAxes: [{ ...chartFonts, catAxisLabelColor: '475569', catAxisLabelFontSize: FONT_PT.names }, { catAxisHidden: true }],
    }
  );
  return correctFormats([...main, ...overlays].map(formatOf));
}

function correctFormats(formats: string[]): ChartCorrection {
  return new Set(formats).size > 1 ? (xml) => setSeriesFormats(xml, formats) : null;
}

function setSliceLabelColors(chartXml: string, colors: string[]): string {
  let index = 0;
  return chartXml.replace(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g, (label) =>
    label.replace(/<a:srgbClr val="[^"]*"/, `<a:srgbClr val="${colors[index++]}"`)
  );
}

/**
 * The library writes one number format for all series of a chart. This gives each series its own, so
 * a margin of 18% next to revenue does not read "$18.0M".
 */
function setSeriesFormats(chartXml: string, formats: string[]): string {
  const attribute = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  let index = 0;
  return chartXml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (series) => {
    const format = attribute(formats[index++]);
    return series.replace(/(<c:numFmt formatCode=)"[^"]*"/g, (_, start: string) => `${start}"${format}"`);
  });
}

function addTextToSlide(
  slide: PptxGenJS.Slide,
  el: TextElement,
  deckFont: string | null
) {
  const items = textItems(el, (run) => ({
    text: run.text,
    options: {
      bold: run.bold ?? el.bold,
      italic: run.italic ?? el.italic,
      underline: run.underline ? { style: 'sng' } : undefined,
      strike: run.strike ? 'sngStrike' : undefined,
      color: run.color ?? el.color,
      fontSize: run.fontSizePt ?? el.fontSizePt,
      fontFace: deckFont ?? run.fontFace ?? el.fontFace,
      charSpacing: run.letterSpacingPt,
      hyperlink: run.hyperlink ? { url: run.hyperlink } : undefined,
      breakLine: run.breakLine,
    },
  }));

  const opts: PptxGenJS.TextPropsOptions = {
    x: el.x,
    y: el.y,
    w: el.w,
    h: el.h,
    align: el.align,
    valign: el.valign,
    margin: 0,
    wrap: !el.noWrap,
    fit: 'none',
    autoFit: false,
    lineSpacing: el.lineSpacingPt,
    fontFace: deckFont ?? el.fontFace,
    fontSize: el.fontSizePt,
    color: el.color,
  };

  if (el.fill) {
    opts.fill = {
      color: el.fill.hex,
      transparency: alphaToTransparency(el.fill.alpha),
    };
  }
  if (el.border) {
    opts.line = {
      color: el.border.color,
      width: el.border.widthPt,
      transparency: alphaToTransparency(el.border.alpha),
    };
  }

  slide.addText(items, opts);
}

function toTableBorder(border: BorderStyle | undefined): PptxGenJS.BorderProps {
  if (!border) return { type: 'none' };
  return { type: border.dash === 'solid' ? 'solid' : 'dash', pt: border.widthPt, color: border.color };
}

/** What the library has on a slide so far. It writes one shape for each. */
const shapesOn = (slide: PptxGenJS.Slide) => (slide as unknown as { _slideObjects: Array<{ options: { x: number; y: number } }> })._slideObjects;

function addTableToSlide(
  slide: PptxGenJS.Slide,
  el: TableElement,
  deckFont: string | null
) {
  const { colWidthsIn, rowHeightsIn } = fitTableToBox(el);
  const tableData: PptxGenJS.TableRow[] = el.rows.map((row) =>
    row.map((cell) => ({
      // An empty cell still needs one run, or PowerPoint falls back to 18pt and makes the row tall.
      text: (cell.runs.length > 0 ? cell.runs : [{ text: '' } as TextRun]).map((run) => ({
        text: run.text,
        options: {
          bold: run.bold ?? false,
          italic: run.italic ?? false,
          underline: run.underline ? { style: 'sng' as const } : undefined,
          strike: run.strike ? ('sngStrike' as const) : undefined,
          color: run.color ?? cell.color,
          fontSize: run.fontSizePt ?? cell.fontSizePt,
          fontFace: deckFont ?? run.fontFace ?? cell.fontFace,
          charSpacing: run.letterSpacingPt,
          hyperlink: run.hyperlink ? { url: run.hyperlink } : undefined,
          breakLine: run.breakLine,
          highlight: run.highlight,
          superscript: run.script === 'super' || undefined,
          subscript: run.script === 'sub' || undefined,
        },
      })),
      options: {
        bold: cell.bold,
        italic: cell.italic,
        color: cell.color,
        fontSize: cell.fontSizePt,
        fontFace: deckFont ?? cell.fontFace,
        align: cell.align,
        valign: cell.valign,
        textDirection: cell.textDirection,
        lineSpacing: cell.lineSpacingPt,
        colspan: cell.colspan,
        rowspan: cell.rowspan,
        fill: cell.fill
          ? {
              color: cell.fill.hex,
              transparency: alphaToTransparency(cell.fill.alpha),
            }
          : undefined,
        border: [
          toTableBorder(cell.borders.top),
          toTableBorder(cell.borders.right),
          toTableBorder(cell.borders.bottom),
          toTableBorder(cell.borders.left),
        ],
        // PptxGenJS reads margins as points or inches depending on the top value, so always pass inches.
        margin: [
          cell.paddingPt.top / 72,
          cell.paddingPt.right / 72,
          cell.paddingPt.bottom / 72,
          cell.paddingPt.left / 72,
        ],
      },
    }))
  );

  slide.addTable(tableData, {
    x: el.x,
    y: el.y,
    w: el.w,
    colW: colWidthsIn,
    rowH: rowHeightsIn,
    autoPage: false,
    border: { type: 'none' },
  });

  // The library converts a table place below zero from inches three times, which breaks the file. So a table that
  // hangs over the left or top edge gets its place back here, in inches. The library then converts it once.
  const added = shapesOn(slide).at(-1);
  if (added && el.x < 0) added.options.x = el.x;
  if (added && el.y < 0) added.options.y = el.y;
}

function addImageToSlide(slide: PptxGenJS.Slide, el: ImageElement) {
  if (!el.dataUrl) return;
  if (el.dataUrl.startsWith('data:')) {
    slide.addImage({
      data: el.dataUrl,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      altText: el.alt,
      rounding: el.rectRadius !== undefined && el.rectRadius >= 0.45,
    });
  } else {
    slide.addImage({
      path: el.dataUrl,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      altText: el.alt,
    });
  }
}

function buildBrandedMasterObjects(
  footer: MasterFooterSettings,
  widthIn: number,
  heightIn: number,
  fontFace: string
): PptxGenJS.SlideMasterProps['objects'] {
  const objects: NonNullable<PptxGenJS.SlideMasterProps['objects']> = [];
  const marginX = 0.48;
  const barH = 0.34;
  const barY = heightIn - barH - 0.1;
  const textColor = normalizeHexColor(footer.textColor, '64748B');
  const accentColor = normalizeHexColor(footer.accentColor, 'CBD5E1');
  const fontSize = clamp(footer.fontSizePt || 9, 7, 14);

  if (footer.showDivider) {
    objects.push({
      line: {
        x: marginX,
        y: barY - 0.05,
        w: widthIn - marginX * 2,
        h: 0,
        line: { color: accentColor, width: 0.75 },
      },
    });
  }

  let leftTextX = marginX;
  if (footer.logoDataUrl && footer.logoDataUrl.startsWith('data:image/')) {
    const logoW = 0.24;
    const logoH = 0.24;
    objects.push({
      image: {
        data: footer.logoDataUrl,
        x: marginX,
        y: barY + (barH - logoH) / 2,
        w: logoW,
        h: logoH,
      },
    });
    leftTextX = marginX + logoW + 0.1;
  }

  const trimmedLeft = footer.leftText.trim();
  const trimmedCenter = footer.centerText.trim();

  if (trimmedLeft) {
    objects.push({
      text: {
        text: trimmedLeft,
        options: {
          x: leftTextX,
          y: barY,
          w: trimmedCenter ? (widthIn / 2 - leftTextX - 0.15) : (widthIn - leftTextX - marginX - 0.9),
          h: barH,
          fontFace,
          fontSize,
          color: textColor,
          align: 'left',
          valign: 'middle',
          margin: 0,
        },
      },
    });
  }

  if (trimmedCenter) {
    const centerW = Math.min(4.2, widthIn * 0.36);
    objects.push({
      text: {
        text: trimmedCenter,
        options: {
          x: (widthIn - centerW) / 2,
          y: barY,
          w: centerW,
          h: barH,
          fontFace,
          fontSize,
          color: textColor,
          align: 'center',
          valign: 'middle',
          margin: 0,
        },
      },
    });
  }

  return objects;
}

export async function generatePptxFromSlides(
  slides: SlideData[],
  deckTitle: string,
  aspectRatio: AspectRatioKey,
  includeNotes: boolean,
  exportSettings?: ExportSettings
): Promise<ExportResult> {
  const includedSlides = slides.filter((s) => !s.excluded);
  if (includedSlides.length === 0) {
    throw new Error('No slides selected for export. Include at least one slide.');
  }

  const settings = exportSettings || DEFAULT_EXPORT_SETTINGS;
  const { deckFont } = settings;
  const footerFont = deckFont ?? 'Calibri';
  const footer = settings.footer;
  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const pptx = new PptxGenJS();

  const layoutName = `SHELFWARE_${aspectRatio.replace(':', 'X')}`;
  pptx.defineLayout({
    name: layoutName,
    width: preset.widthIn,
    height: preset.heightIn,
  });
  pptx.layout = layoutName;
  pptx.title = deckTitle.trim() || 'Shelfware Deck';
  pptx.author = footer.leftText.trim() || 'Shelfware';
  pptx.subject = 'Converted from HTML to editable PPTX';

  const hasFooterBranding = Boolean(
    footer.enabled &&
      (footer.leftText.trim() || footer.centerText.trim() || footer.showSlideNumber || footer.logoDataUrl)
  );

  const BRANDED_MASTER = 'SHELFWARE_BRANDED_MASTER';
  const PLAIN_MASTER = 'SHELFWARE_PLAIN_MASTER';

  if (hasFooterBranding) {
    const barH = 0.34;
    const barY = preset.heightIn - barH - 0.1;
    const masterProps: PptxGenJS.SlideMasterProps = {
      title: BRANDED_MASTER,
      background: { color: 'FFFFFF' },
      objects: buildBrandedMasterObjects(footer, preset.widthIn, preset.heightIn, footerFont),
    };
    if (footer.showSlideNumber) {
      masterProps.slideNumber = {
        x: preset.widthIn - 0.98,
        y: barY,
        w: 0.5,
        h: barH,
        fontFace: footerFont,
        fontSize: clamp(footer.fontSizePt || 9, 7, 14),
        color: normalizeHexColor(footer.textColor, '64748B'),
        align: 'right',
        valign: 'middle',
      };
    }
    pptx.defineSlideMaster(masterProps);

    if (footer.skipFirstSlide) {
      pptx.defineSlideMaster({
        title: PLAIN_MASTER,
        background: { color: 'FFFFFF' },
      });
    }
  }

  let elementCount = 0;
  const chartCorrections: ChartCorrection[] = [];
  /** For each slide and each shape on it, the groups that the shape is in. */
  const groupsOfShapes: string[][][] = [];
  /** The same for the text boxes whose paragraphs have a look, such as bullets. */
  const listsOfShapes: Array<Map<number, TextElement>> = [];

  includedSlides.forEach((slideData, idx) => {
    const useBrandedMaster = hasFooterBranding && !(footer.skipFirstSlide && idx === 0);
    const slide = hasFooterBranding
      ? pptx.addSlide({ masterName: useBrandedMaster ? BRANDED_MASTER : PLAIN_MASTER })
      : pptx.addSlide();
    slide.background = { color: slideData.background.color || 'FFFFFF' };

    if (slideData.background.gradientDataUrl) {
      slide.addImage({
        data: slideData.background.gradientDataUrl,
        x: 0,
        y: 0,
        w: preset.widthIn,
        h: preset.heightIn,
      });
    }

    // What is not in the file does not count for a group either
    const sorted = tidyGroups(drawOrder(slideData.elements).filter((el) => !el.hidden && el.kind !== 'blank'));
    const groupsOf: string[][] = shapesOn(slide).map(() => []);
    groupsOfShapes.push(groupsOf);
    const lists = new Map<number, TextElement>();
    listsOfShapes.push(lists);

    for (const el of sorted) {
      elementCount += 1;
      if (el.kind === 'shape') addShapeToSlide(pptx, slide, el);
      else if (el.kind === 'line') addLineToSlide(pptx, slide, el);
      else if (el.kind === 'text') {
        if (hasLooks(el)) lists.set(shapesOn(slide).length, el);
        addTextToSlide(slide, el, deckFont);
      }
      else if (el.kind === 'table') addTableToSlide(slide, el, deckFont);
      else if (el.kind === 'image') addImageToSlide(slide, el);
      else if (el.kind === 'chart') chartCorrections.push(addChartToSlide(pptx, slide, el, deckFont));
      // One object can become two shapes, or none
      while (groupsOf.length < shapesOn(slide).length) groupsOf.push(el.groups ?? []);
    }

    if (includeNotes && slideData.notes) {
      slide.addNotes(slideData.notes);
    }
  });

  const filename = sanitizeExportFilename(deckTitle);
  const needsTransitionXml = Boolean(buildTransitionXml(settings.transition));

  const hasGroups = groupsOfShapes.flat(2).length > 0;
  const hasLists = listsOfShapes.some((lists) => lists.size > 0);

  let blob: Blob;
  if (needsTransitionXml || hasGroups || hasLists || chartCorrections.some(Boolean)) {
    const rawBuf = await pptx.write({ outputType: 'arraybuffer' });
    const zip = await JSZip.loadAsync(rawBuf as ArrayBuffer);
    const slideFiles = Object.keys(zip.files).filter((name) =>
      /^ppt\/slides\/slide\d+\.xml$/i.test(name)
    );
    await Promise.all(
      slideFiles.map(async (fileName) => {
        const xml = await zip.file(fileName)?.async('string');
        if (!xml) return;
        const index = Number(fileName.match(/\d+/)?.[0]) - 1;
        const [groupsOf, lists] = [groupsOfShapes[index], listsOfShapes[index]];
        const withLists = changeShapes(xml, (shape, i) => {
          const list = lists.get(i);
          return list ? addParagraphLooks(shape, list) : shape;
        });
        const withGroups = groupsOf.some((groups) => groups.length > 0) ? addGroups(withLists, groupsOf) : withLists;
        zip.file(fileName, injectTransitionsIntoSlideXml(withGroups, settings.transition));
      })
    );
    // The library numbers the chart files in the order the charts were added
    const chartNumber = (name: string) => Number(name.match(/^ppt\/charts\/chart(\d+)\.xml$/)?.[1] ?? 0);
    const chartFiles = Object.keys(zip.files).filter(chartNumber).sort((a, b) => chartNumber(a) - chartNumber(b));
    await Promise.all(
      chartFiles.map(async (fileName, idx) => {
        const correct = chartCorrections[idx];
        const xml = correct && (await zip.file(fileName)?.async('string'));
        if (xml) zip.file(fileName, correct(xml));
      })
    );
    blob = await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    });
  } else {
    const rawOutput = await pptx.write({ outputType: 'blob' });
    blob =
      rawOutput instanceof Blob
        ? rawOutput
        : new Blob([rawOutput as ArrayBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          });
  }

  return {
    filename,
    slideCount: includedSlides.length,
    elementCount,
    blob,
    appliedTransition: needsTransitionXml,
    appliedFooter: hasFooterBranding,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
