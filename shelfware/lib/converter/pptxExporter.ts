import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { ASPECT_PRESETS, clamp, sanitizeExportFilename } from './convertUtils.ts';
import { numberFormatCode } from './printedNumbers.ts';
import {
  DEFAULT_EXPORT_SETTINGS,
  buildTransitionXml,
  injectTransitionsIntoSlideXml,
  normalizeHexColor,
  resolveMappedFont,
} from './exportSettings.ts';
import type {
  AspectRatioKey,
  ChartElement,
  ChartSeries,
  ExportSettings,
  FontMappingSettings,
  ImageElement,
  LineElement,
  MasterFooterSettings,
  ShapeElement,
  SlideData,
  SlideElement,
  TableElement,
  TextElement,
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

function addChartToSlide(pptx: PptxGenJS, slide: PptxGenJS.Slide, el: ChartElement) {
  const typeMap: Record<ChartElement['chartType'], PptxGenJS.CHART_NAME> = {
    col: pptx.ChartType.bar,
    bar: pptx.ChartType.bar,
    line: pptx.ChartType.line,
    area: pptx.ChartType.area,
    pie: pptx.ChartType.pie,
    doughnut: pptx.ChartType.doughnut,
    scatter: pptx.ChartType.scatter,
  };

  const isOverlay = (s: ChartSeries) => el.chartType === 'col' && Boolean(s.asLine);
  const overlays = el.series.filter(isOverlay);
  const main = el.series.filter((s) => !isOverlay(s));

  const dataOf = (series: ChartSeries[]) =>
    series.map((s) => ({ name: s.name || 'Series', labels: el.categories, values: s.values }));
  const formatOf = (series: ChartSeries | undefined) =>
    series?.format
      ? numberFormatCode(series.format)
      : el.valuePrefix || el.valueSuffix
        ? `"${el.valuePrefix || ''}"#,##0.##"${el.valueSuffix || ''}"`
        : '#,##0.##';
  const hasLoss = main.some((s) => s.values.some((v) => v < 0));

  const chartOpts: PptxGenJS.IChartOpts = {
    x: el.x,
    y: el.y,
    w: el.w,
    h: el.h,
    barDir: el.chartType === 'bar' ? 'bar' : 'col',
    chartColors: main.map((s) => s.color || '1D4ED8'),
    showTitle: Boolean(el.title),
    title: el.title || undefined,
    showLegend: el.showLegend,
    legendPos: 'b',
    showValue: el.showDataLabels,
    dataLabelPosition: el.chartType === 'col' || el.chartType === 'bar' ? 'outEnd' : 't',
    dataLabelFormatCode: formatOf(main[0]),
    dataLabelColor: '1E293B',
    dataLabelFontSize: 10,
    catAxisLabelColor: '475569',
    catAxisLabelFontSize: 10,
    valAxisLabelColor: '64748B',
    valAxisLabelFontSize: 9,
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
      // PowerPoint draws the first horizontal bar at the bottom. Turn the order so it reads top to bottom
      ...(el.chartType === 'bar'
        ? ({ catAxisOrientation: 'maxMin' } as unknown as PptxGenJS.IChartOpts)
        : {}),
    });
    return;
  }

  // Columns with a line above them, each on its own scale. The axes must exist, only without labels:
  // PowerPoint ignores the second scale if its axis is deleted.
  const bareAxis = {
    valAxisHidden: false,
    valAxisLineShow: false,
    valAxisLabelPos: 'none',
    valGridLine: { style: 'none' },
  } as PptxGenJS.IChartPropsAxisVal;
  const columnTop = Math.max(1, ...main.flatMap((s) => s.values));
  const points = overlays.flatMap((s) => s.values);
  const low = Math.min(...points);
  const high = Math.max(...points);
  const span = high - low || Math.abs(high) || 1;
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
          chartColors: overlays.map((s) => s.color),
          showValue: el.showDataLabels,
          dataLabelPosition: 't',
          dataLabelFormatCode: formatOf(overlays[0]),
          dataLabelColor: '1E293B',
          dataLabelFontSize: 10,
          secondaryValAxis: true,
          secondaryCatAxis: true,
        },
      },
    ],
    {
      ...chartOpts,
      valAxes: [
        { ...bareAxis, valAxisMaxVal: columnTop * 1.6 },
        { ...bareAxis, valAxisMinVal: low - span * 4, valAxisMaxVal: high + span * 0.8 },
      ],
      catAxes: [{ catAxisLabelColor: '475569', catAxisLabelFontSize: 10 }, { catAxisHidden: true }],
    }
  );
}

function addTextToSlide(
  slide: PptxGenJS.Slide,
  el: TextElement,
  fontMapping: FontMappingSettings
) {
  const mappedBaseFont = resolveMappedFont(el.fontFace, fontMapping);
  const textItems: PptxGenJS.TextProps[] = el.runs.map((run) => ({
    text: run.text,
    options: {
      bold: run.bold ?? el.bold,
      italic: run.italic ?? el.italic,
      underline: run.underline ? { style: 'sng' } : undefined,
      strike: run.strike ? 'sngStrike' : undefined,
      color: run.color ?? el.color,
      fontSize: run.fontSizePt ?? el.fontSizePt,
      fontFace: resolveMappedFont(run.fontFace ?? el.fontFace, fontMapping),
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
    fontFace: mappedBaseFont,
    fontSize: el.fontSizePt,
    color: el.color,
  };

  if (el.bullet === 'bullet') {
    opts.bullet = { indent: 14 };
  } else if (el.bullet === 'number') {
    opts.bullet = { type: 'number', indent: 16 };
  }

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

  slide.addText(textItems, opts);
}

function addTableToSlide(
  slide: PptxGenJS.Slide,
  el: TableElement,
  fontMapping: FontMappingSettings
) {
  const tableData: PptxGenJS.TableRow[] = el.rows.map((row) =>
    row.map((cell) => ({
      text: cell.text,
      options: {
        bold: cell.bold,
        italic: cell.italic,
        color: cell.color,
        fontSize: cell.fontSizePt,
        fontFace: resolveMappedFont(cell.fontFace, fontMapping),
        align: cell.align,
        valign: cell.valign,
        colspan: cell.colspan,
        rowspan: cell.rowspan,
        fill: cell.fill
          ? {
              color: cell.fill.hex,
              transparency: alphaToTransparency(cell.fill.alpha),
            }
          : undefined,
        border: [
          { type: 'solid', pt: cell.borderWidthPt ?? el.borderWidthPt, color: cell.borderColor ?? el.borderColor },
          { type: 'none' },
          { type: 'solid', pt: cell.borderWidthPt ?? el.borderWidthPt, color: cell.borderColor ?? el.borderColor },
          { type: 'none' },
        ],
        margin: cell.paddingPt
          ? [cell.paddingPt.top, cell.paddingPt.right, cell.paddingPt.bottom, cell.paddingPt.left]
          : [5, 7, 5, 7],
      },
    }))
  );

  slide.addTable(tableData, {
    x: el.x,
    y: el.y,
    w: el.w,
    colW: el.colWidthsIn,
    rowH: el.rowHeightsIn,
    autoPage: false,
    border: { type: 'none' },
  });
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
  const fontMapping = settings.fontMapping;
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
      objects: buildBrandedMasterObjects(footer, preset.widthIn, preset.heightIn, fontMapping.sans),
    };
    if (footer.showSlideNumber) {
      masterProps.slideNumber = {
        x: preset.widthIn - 0.98,
        y: barY,
        w: 0.5,
        h: barH,
        fontFace: fontMapping.sans,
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

    const sorted: SlideElement[] = [...slideData.elements]
      .filter((el) => !el.hidden && el.kind !== 'blank')
      .sort((a, b) => a.zIndex - b.zIndex);

    for (const el of sorted) {
      elementCount += 1;
      if (el.kind === 'shape') addShapeToSlide(pptx, slide, el);
      else if (el.kind === 'line') addLineToSlide(pptx, slide, el);
      else if (el.kind === 'text') addTextToSlide(slide, el, fontMapping);
      else if (el.kind === 'table') addTableToSlide(slide, el, fontMapping);
      else if (el.kind === 'image') addImageToSlide(slide, el);
      else if (el.kind === 'chart') addChartToSlide(pptx, slide, el);
    }

    if (includeNotes && slideData.notes) {
      slide.addNotes(slideData.notes);
    }
  });

  const filename = sanitizeExportFilename(deckTitle);
  const needsTransitionXml = Boolean(buildTransitionXml(settings.transition));

  let blob: Blob;
  if (needsTransitionXml) {
    const rawBuf = await pptx.write({ outputType: 'arraybuffer' });
    const zip = await JSZip.loadAsync(rawBuf as ArrayBuffer);
    const slideFiles = Object.keys(zip.files).filter((name) =>
      /^ppt\/slides\/slide\d+\.xml$/i.test(name)
    );
    await Promise.all(
      slideFiles.map(async (fileName) => {
        const xml = await zip.file(fileName)?.async('string');
        if (!xml) return;
        zip.file(fileName, injectTransitionsIntoSlideXml(xml, settings.transition));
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
