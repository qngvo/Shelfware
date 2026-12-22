import {
  ASPECT_PRESETS,
  clamp,
  computeObjectFitBox,
  computeSlideFitTransform,
  mapFontFamily,
  parseBoxShadow,
  parseCssColor,
  parseLinearGradient,
  pxToInches,
  pxToPt,
  resolveShapeGeometry,
  round2,
  round3,
  stripScriptsFromHtml,
  suggestAspectRatioForSize,
} from './convertUtils.ts';
import { expandSingleLineBounds, resolveSingleLineTextBounds } from './qaUtils.ts';
import { drawBackground } from './backgroundPicture.ts';
import {
  HIDE_REVEALED,
  HOLD_STILL,
  expandReusedSymbols,
  revealPseudoElements,
  showSlides,
} from './prepareSlide.ts';
import { figuresOnElement, missingFigures } from './printedNumbers.ts';
import { cellText, drawsWithScript, scriptText, visibleFigures } from './sourceText.ts';
import { processInlineSvgVisual } from './svgEngine.ts';
import type {
  AspectRatioKey,
  BorderStyle,
  ConversionOptions,
  ExtractionWarning,
  ImageElement,
  LineElement,
  RgbaColor,
  ShapeElement,
  SlideData,
  SlideElement,
  SplitMode,
  TableCellData,
  TableElement,
  TextElement,
  TextRun,
} from './types.ts';

export interface ExtractionResult {
  slides: SlideData[];
  warnings: ExtractionWarning[];
  viewportW: number;
  viewportH: number;
  resolvedAspectRatio: AspectRatioKey;
  detectedSlideSize?: { width: number; height: number };
  suggestedAspectRatio?: AspectRatioKey;
}

const INLINE_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'br',
  'cite',
  'code',
  'del',
  'em',
  'i',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'u',
  'var',
  'wbr',
]);

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'meta', 'link', 'title', 'head', 'template']);

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ').replace(/\s{2,}/g, ' ');
}

function applyTextTransform(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') {
    return text.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return text;
}

function isFontBold(fontWeight: string): boolean {
  const num = parseInt(fontWeight, 10);
  if (!Number.isNaN(num)) return num >= 600;
  return fontWeight === 'bold' || fontWeight === 'bolder';
}

function parseDash(style: string): 'solid' | 'dash' | 'sysDot' {
  if (style === 'dashed') return 'dash';
  if (style === 'dotted') return 'sysDot';
  return 'solid';
}

function hasOnlyInlineChildren(el: Element): boolean {
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child.textContent || '').trim().length > 0) continue;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as Element).tagName.toLowerCase();
      if (!INLINE_TAGS.has(tag)) return false;
    }
  }
  return true;
}

function hasDirectVisibleText(el: Element): boolean {
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim().length > 0) {
      return true;
    }
  }
  return false;
}

function isElementVisible(win: Window, el: Element, skipHidden: boolean): boolean {
  if (!skipHidden) return true;
  const cs = win.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  if (parseFloat(cs.opacity || '1') <= 0.02) return false;
  return true;
}

async function rasterizeUrlToPng(
  url: string,
  widthPx: number,
  heightPx: number,
  scale = 2
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(url), 1800);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(widthPx * scale));
        canvas.height = Math.max(1, Math.round(heightPx * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(url);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(url);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(url);
    };
    img.src = url;
  });
}

/** Photos, several layers and round blends. A single linear blend has its own path. */
function needsDrawing(backgroundImage: string): boolean {
  return /url\(|radial-gradient|conic-gradient|gradient\(.*gradient\(/.test(backgroundImage);
}

function lostPicture(slideIndex: number): ExtractionWarning {
  return {
    slideIndex,
    level: 'warning',
    message: `Slide ${slideIndex + 1}: a background picture could not be copied from the web. Add it in PowerPoint.`,
  };
}

function resolveSlideContainers(doc: Document, splitMode: SplitMode): HTMLElement[] {
  const body = doc.body;
  if (!body) return [];

  if (splitMode === 'single') {
    return [body];
  }

  if (splitMode === 'hr') {
    // Wrap segments separated by <hr> inside synthetic slide divs
    const wrapper = doc.createElement('div');
    const children = Array.from(body.childNodes);
    let current = doc.createElement('div');
    current.className = 'slidepress-hr-slide';
    let hasContent = false;

    for (const node of children) {
      if (node.nodeType === Node.ELEMENT_NODE && (node as Element).tagName.toLowerCase() === 'hr') {
        if (hasContent) {
          wrapper.appendChild(current);
          current = doc.createElement('div');
          current.className = 'slidepress-hr-slide';
          hasContent = false;
        }
      } else if (
        node.nodeType === Node.ELEMENT_NODE &&
        SKIP_TAGS.has((node as Element).tagName.toLowerCase())
      ) {
        continue;
      } else {
        if (
          (node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim().length > 0) ||
          node.nodeType === Node.ELEMENT_NODE
        ) {
          hasContent = true;
        }
        current.appendChild(node.cloneNode(true));
      }
    }
    if (hasContent) wrapper.appendChild(current);
    const slides = Array.from(wrapper.children) as HTMLElement[];
    if (slides.length > 0) {
      body.innerHTML = '';
      slides.forEach((s) => {
        s.style.boxSizing = 'border-box';
        s.style.position = 'relative';
        s.style.width = '100%';
        s.style.minHeight = '100vh';
        body.appendChild(s);
      });
      return slides;
    }
    return [body];
  }

  if (splitMode === 'class') {
    const byClass = Array.from(
      doc.querySelectorAll('.slide, [data-slide], article.slide, section.slide')
    ) as HTMLElement[];
    if (byClass.length > 0) return byClass;
    return [body];
  }

  if (splitMode === 'section') {
    const reveal = Array.from(doc.querySelectorAll('.reveal .slides > section')) as HTMLElement[];
    if (reveal.length > 0) return reveal;
    const sections = Array.from(doc.querySelectorAll('section')) as HTMLElement[];
    if (sections.length > 0) return sections;
    return [body];
  }

  // Auto mode: reveal -> .slide / [data-slide] -> multiple top-level sections -> body
  const reveal = Array.from(doc.querySelectorAll('.reveal .slides > section')) as HTMLElement[];
  if (reveal.length > 0) return reveal;

  const explicitSlides = Array.from(
    doc.querySelectorAll('.slide, [data-slide]')
  ) as HTMLElement[];
  if (explicitSlides.length > 0) {
    // Filter out nested slides if someone nested .slide inside .slide
    return explicitSlides.filter(
      (el) => !explicitSlides.some((other) => other !== el && other.contains(el))
    );
  }

  const directSections = Array.from(body.querySelectorAll(':scope > section')) as HTMLElement[];
  if (directSections.length >= 2) return directSections;

  const anySections = Array.from(doc.querySelectorAll('section')) as HTMLElement[];
  if (anySections.length >= 2) {
    return anySections.filter(
      (el) => !anySections.some((other) => other !== el && other.contains(el))
    );
  }

  return [body];
}

function extractBorderStyle(cs: CSSStyleDeclaration, scale = 1): BorderStyle | undefined {
  const wTop = parseFloat(cs.borderTopWidth) || 0;
  const wRight = parseFloat(cs.borderRightWidth) || 0;
  const wBottom = parseFloat(cs.borderBottomWidth) || 0;
  const wLeft = parseFloat(cs.borderLeftWidth) || 0;

  if (wTop <= 0.25 || wRight <= 0.25 || wBottom <= 0.25 || wLeft <= 0.25) return undefined;
  const avg = (wTop + wRight + wBottom + wLeft) / 4;
  const color = parseCssColor(cs.borderTopColor);
  if (!color) return undefined;
  if (cs.borderTopStyle === 'none' || cs.borderTopStyle === 'hidden') return undefined;

  return {
    color: color.hex,
    alpha: color.alpha,
    widthPt: round2(clamp(avg * 0.75 * scale, 0.5, 8)),
    dash: parseDash(cs.borderTopStyle),
  };
}

function isNeutralLightGrayHex(hex: string): boolean {
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min <= 20 && min >= 190 && max <= 248;
}

/** Text painted with a color blend has no color of its own, so it takes the first color of the blend. */
function readTextColor(cs: CSSStyleDeclaration): RgbaColor | null {
  const own = parseCssColor(cs.getPropertyValue('-webkit-text-fill-color') || cs.color);
  if (own || !paintsText(cs)) return own;
  const first = cs.backgroundImage.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\)/);
  return first ? parseCssColor(first[0]) : null;
}

function paintsText(cs: CSSStyleDeclaration): boolean {
  return cs.getPropertyValue('-webkit-background-clip') === 'text' || cs.backgroundClip === 'text';
}

function extractInlineRuns(
  win: Window,
  node: Node,
  inherited: {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    color: string;
    fontSizePt: number;
    fontFace: string;
    letterSpacingPt?: number;
    textTransform: string;
    hyperlink?: string;
  },
  viewportW: number,
  slideWidthIn: number,
  scaleText: number,
  isRoot = false
): TextRun[] {
  const runs: TextRun[] = [];

  if (node.nodeType === Node.TEXT_NODE) {
    const raw = node.textContent || '';
    if (!raw) return runs;
    const normalized = normalizeWhitespace(raw);
    if (!normalized) return runs;
    const raised = scriptText(node.parentElement?.tagName.toLowerCase() ?? '', normalized);
    const text = raised ?? applyTextTransform(normalized, inherited.textTransform);
    runs.push({
      text,
      bold: inherited.bold || undefined,
      italic: inherited.italic || undefined,
      underline: inherited.underline || undefined,
      strike: inherited.strike || undefined,
      color: inherited.color,
      fontSizePt: inherited.fontSizePt,
      fontFace: inherited.fontFace,
      letterSpacingPt: inherited.letterSpacingPt,
      hyperlink: inherited.hyperlink,
    });
    return runs;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return runs;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (SKIP_TAGS.has(tag)) return runs;

  if (tag === 'br') {
    runs.push({ text: '', breakLine: true });
    return runs;
  }

  const cs = win.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return runs;

  const colorParsed = readTextColor(cs);
  const fontPx = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing && cs.letterSpacing !== 'normal' ? parseFloat(cs.letterSpacing) : NaN;
  const textDec = cs.textDecorationLine || cs.textDecoration || '';
  const href = tag === 'a' ? (el as HTMLAnchorElement).getAttribute('href') || undefined : inherited.hyperlink;
  const safeHref = href && /^https?:\/\//i.test(href) ? href : undefined;

  const nextInherited = {
    bold: isFontBold(cs.fontWeight) || tag === 'strong' || tag === 'b',
    italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique' || tag === 'em' || tag === 'i',
    underline: textDec.includes('underline') || tag === 'u',
    strike: textDec.includes('line-through') || tag === 's' || tag === 'del',
    color: colorParsed ? colorParsed.hex : inherited.color,
    // A raised character is already small, so it needs the size of the text around it
    fontSizePt:
      scriptText(tag, el.textContent || '') !== null
        ? inherited.fontSizePt
        : pxToPt(fontPx, viewportW, slideWidthIn, scaleText),
    fontFace: mapFontFamily(cs.fontFamily),
    letterSpacingPt: Number.isFinite(lsPx) && Math.abs(lsPx) > 0.2 ? round2(lsPx * 0.75) : undefined,
    textTransform: cs.textTransform || inherited.textTransform,
    hyperlink: safeHref,
  };

  for (const child of Array.from(el.childNodes)) {
    runs.push(...extractInlineRuns(win, child, nextInherited, viewportW, slideWidthIn, scaleText, false));
  }

  if (!isRoot && (cs.display === 'block' || cs.display === 'flex' || cs.display === 'grid') && runs.length > 0) {
    runs.push({ text: '', breakLine: true });
  }

  return runs;
}

function trimEdgeWhitespaceRuns(runs: TextRun[]): TextRun[] {
  const result = runs.map((r) => ({ ...r }));
  while (result.length > 0) {
    if (result[0].breakLine) {
      result.shift();
      continue;
    }
    result[0].text = result[0].text.replace(/^\s+/, '');
    if (result[0].text.length === 0) result.shift();
    else break;
  }
  while (result.length > 0) {
    const last = result[result.length - 1];
    if (last.breakLine) {
      result.pop();
      continue;
    }
    last.text = last.text.replace(/\s+$/, '');
    if (last.text.length === 0) result.pop();
    else break;
  }
  return result;
}

function guessSlideTitle(elements: SlideElement[], fallbackIndex: number): string {
  const textEls = elements.filter((e): e is TextElement => e.kind === 'text' && !e.hidden);
  const headings = textEls
    .filter((e) => e.sourceTag === 'h1' || e.sourceTag === 'h2' || e.sourceTag === 'h3')
    .sort((a, b) => {
      const rank = (tag?: string) => (tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3);
      return rank(a.sourceTag) - rank(b.sourceTag) || a.y - b.y;
    });
  for (const h of headings) {
    const joined = h.runs.map((r) => r.text).join('').trim();
    if (joined.length >= 2) {
      return joined.length > 48 ? `${joined.slice(0, 45).trim()}…` : joined;
    }
  }
  const bySize = [...textEls].sort((a, b) => b.fontSizePt - a.fontSizePt || a.y - b.y);
  for (const t of bySize) {
    const joined = t.runs.map((r) => r.text).join('').trim();
    if (joined.length >= 2) {
      return joined.length > 48 ? `${joined.slice(0, 45).trim()}…` : joined;
    }
  }
  return `Slide ${fallbackIndex + 1}`;
}

export async function extractSlidesFromHtml(
  rawHtml: string,
  options: ConversionOptions,
  extra?: { autoDetectAspectRatio?: boolean }
): Promise<ExtractionResult> {
  let activeAspectRatio: AspectRatioKey = options.aspectRatio;
  let preset = ASPECT_PRESETS[activeAspectRatio] || ASPECT_PRESETS['16:9'];
  let { viewportW, viewportH, widthIn, heightIn } = preset;
  const cleanHtml = stripScriptsFromHtml(rawHtml).trim();
  const warnings: ExtractionWarning[] = [];

  if (!cleanHtml) {
    return { slides: [], warnings, viewportW, viewportH, resolvedAspectRatio: activeAspectRatio };
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-same-origin');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = `${viewportW}px`;
  iframe.style.height = `${viewportH}px`;
  iframe.style.border = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      throw new Error('Could not initialize sandboxed preview frame.');
    }

    const baseReset = `
      <style>
        *, *::before, *::after { box-sizing: border-box; }
        html, body {
          margin: 0;
          padding: 0;
          width: ${viewportW}px;
          overflow: visible;
          font-family: "DM Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          background: #ffffff;
          color: #0f172a;
        }
        img { max-width: 100%; }
      </style>
    `;

    // Check if the user supplied a complete HTML document
    const hasHtmlTag = /<html[\s>]/i.test(cleanHtml);
    const hasBodyTag = /<body[\s>]/i.test(cleanHtml);
    let srcdoc = '';
    if (hasHtmlTag) {
      srcdoc = cleanHtml.replace(/<head([^>]*)>/i, `<head$1>${baseReset}`);
      if (!/<head[\s>]/i.test(srcdoc)) {
        srcdoc = srcdoc.replace(/<html([^>]*)>/i, `<html$1><head>${baseReset}</head>`);
      }
    } else if (hasBodyTag) {
      srcdoc = `<!doctype html><html><head>${baseReset}</head>${cleanHtml}</html>`;
    } else {
      srcdoc = `<!doctype html><html><head>${baseReset}</head><body>${cleanHtml}</body></html>`;
    }

    doc.open();
    doc.write(srcdoc);
    doc.close();

    // Append layout safety override AFTER user <style> so body { display:flex; background:#e5e7eb }
    // never squishes fixed-width slides (flex-shrink:1) during measurement.
    const safetyStyle = doc.createElement('style');
    safetyStyle.textContent = `
      html, body {
        display: block !important;
        margin: 0 !important;
        padding: 0 !important;
        width: ${viewportW}px !important;
        min-height: 0 !important;
        height: auto !important;
        overflow: visible !important;
      }
      .slide, [data-slide], body > section {
        flex-shrink: 0 !important;
        margin: 0 !important;
      }
    `;
    doc.head.appendChild(safetyStyle);
    const preparationStyle = doc.createElement('style');
    preparationStyle.textContent = HOLD_STILL + HIDE_REVEALED;
    doc.head.appendChild(preparationStyle);

    // Give layout/fonts/images a brief chance to settle
    await new Promise((r) => window.setTimeout(r, 120));
    if ('fonts' in doc && doc.fonts?.ready) {
      await Promise.race([doc.fonts.ready, new Promise((r) => window.setTimeout(r, 500))]);
    }

    const slideNodes = resolveSlideContainers(doc, options.splitMode);
    showSlides(slideNodes, doc.body);
    if (drawsWithScript(rawHtml)) {
      warnings.push({
        slideIndex: 0,
        level: 'warning',
        message:
          'This file draws part of its look with a script. Scripts from a file never run here, so parts may be missing. Ask the tool that made it for plain HTML with CSS and SVG.',
      });
    }
    const slides: SlideData[] = [];
    let detectedSlideSize: { width: number; height: number } | undefined;
    let suggestedAspectRatio: AspectRatioKey | undefined;
    let reportedRatioWarning = false;

    // Auto-select the closest PPTX aspect ratio preset from the first slide's natural CSS dimensions
    if (extra?.autoDetectAspectRatio && slideNodes.length > 0) {
      const firstNode = slideNodes[0];
      firstNode.style.flexShrink = '0';
      const firstRect = firstNode.getBoundingClientRect();
      if (firstRect.width >= 200 && firstRect.height >= 200) {
        const autoKey = suggestAspectRatioForSize(firstRect.width, firstRect.height);
        if (autoKey && autoKey !== activeAspectRatio) {
          activeAspectRatio = autoKey;
          preset = ASPECT_PRESETS[autoKey];
          viewportW = preset.viewportW;
          viewportH = preset.viewportH;
          widthIn = preset.widthIn;
          heightIn = preset.heightIn;
          iframe.style.width = `${viewportW}px`;
          iframe.style.height = `${viewportH}px`;
          safetyStyle.textContent = `
            html, body {
              display: block !important;
              margin: 0 !important;
              padding: 0 !important;
              width: ${viewportW}px !important;
              min-height: 0 !important;
              height: auto !important;
              overflow: visible !important;
            }
            .slide, [data-slide], body > section {
              flex-shrink: 0 !important;
              margin: 0 !important;
            }
          `;
          // Let updated layout settle cleanly before reading bounding boxes
          void doc.body.offsetHeight;
        }
      }
    }

    for (let sIdx = 0; sIdx < slideNodes.length; sIdx++) {
      const slideNode = slideNodes[sIdx];
      const sourceHtml = slideNode.outerHTML;
      expandReusedSymbols(slideNode);
      revealPseudoElements(slideNode);
      const expectedFigures = visibleFigures(win as Window, slideNode);
      const accountedFigures: string[] = [];
      // Preserve authored slide dimensions (never let flex-shrink or width overrides distort them)
      slideNode.style.flexShrink = '0';
      const initialRect = slideNode.getBoundingClientRect();
      if (slideNode !== doc.body && initialRect.width < 120) {
        slideNode.style.width = `${viewportW}px`;
      }
      if (slideNode !== doc.body && initialRect.height < 120) {
        slideNode.style.minHeight = `${viewportH}px`;
      }

      const slideRect = slideNode.getBoundingClientRect();
      const originX = slideRect.left;
      const originY = slideRect.top;
      const slidePxW = Math.max(120, slideRect.width || viewportW);
      const slidePxH = Math.max(120, slideRect.height || viewportH);

      if (sIdx === 0) {
        detectedSlideSize = { width: Math.round(slidePxW), height: Math.round(slidePxH) };
      }

      const fit = computeSlideFitTransform(slidePxW, slidePxH, viewportW, viewportH);
      const { fitScale, offsetX, offsetY } = fit;

      if (fit.suggestedAspectRatio && !suggestedAspectRatio) {
        suggestedAspectRatio = fit.suggestedAspectRatio;
      }

      if (fit.ratioMismatch && !reportedRatioWarning) {
        reportedRatioWarning = true;
        const hint = fit.suggestedAspectRatio
          ? ` Switch aspect ratio to ${fit.suggestedAspectRatio} in Options to fill the slide edge-to-edge.`
          : '';
        warnings.push({
          slideIndex: sIdx,
          level: 'info',
          message: `HTML slide size is ${Math.round(slidePxW)}×${Math.round(slidePxH)}px while ${options.aspectRatio} uses ${viewportW}×${viewportH}px. Scaled uniformly to prevent text drift.${hint}`,
        });
      } else if (slideRect.height > viewportH + 16 && !fit.ratioMismatch) {
        warnings.push({
          slideIndex: sIdx,
          level: 'info',
          message: `Slide ${sIdx + 1} content is taller than ${viewportH}px (${Math.round(slideRect.height)}px). Scaled uniformly to fit slide height.`,
        });
      }

      const toInX = (px: number) => pxToInches((px - originX) * fitScale + offsetX, viewportW, widthIn);
      const toInY = (px: number) => pxToInches((px - originY) * fitScale + offsetY, viewportH, heightIn);
      const toInW = (px: number) => pxToInches(px * fitScale, viewportW, widthIn);
      const toInH = (px: number) => pxToInches(px * fitScale, viewportH, heightIn);

      // Extract slide background from slideNode; avoid leaking a gray outer page backdrop onto explicit .slide cards
      const slideCs = win.getComputedStyle(slideNode);
      const bodyCs = win.getComputedStyle(doc.body);
      const htmlCs = win.getComputedStyle(doc.documentElement);

      let bgHex = 'FFFFFF';
      let bgGradientDataUrl: string | undefined;

      const ownBg = parseCssColor(slideCs.backgroundColor);
      const bodyBg = parseCssColor(bodyCs.backgroundColor);
      const htmlBg = parseCssColor(htmlCs.backgroundColor);
      const fallbackPageBg =
        slideNode === doc.body
          ? bodyBg || htmlBg
          : (bodyBg && !isNeutralLightGrayHex(bodyBg.hex) ? bodyBg : null) ||
            (htmlBg && !isNeutralLightGrayHex(htmlBg.hex) ? htmlBg : null);
      const bgColorCandidate = ownBg || fallbackPageBg;
      if (bgColorCandidate) {
        bgHex = bgColorCandidate.hex;
      }

      const gradInfo =
        parseLinearGradient(slideCs.backgroundImage, slidePxW, slidePxH) ||
        (slideNode === doc.body
          ? parseLinearGradient(htmlCs.backgroundImage, viewportW, viewportH)
          : null);
      if (gradInfo) {
        bgGradientDataUrl = await rasterizeUrlToPng(gradInfo.svgDataUrl, viewportW, viewportH, 1);
        if (gradInfo.stops[0]) bgHex = gradInfo.stops[0].hex;
      }
      if (needsDrawing(slideCs.backgroundImage)) {
        const drawn = drawBackground(slideCs, slidePxW, slidePxH, { radius: 0, opaque: true });
        bgGradientDataUrl = (await drawn.catch(() => undefined)) ?? bgGradientDataUrl;
        if (!bgGradientDataUrl) warnings.push(lostPicture(sIdx));
      }

      // Extract speaker notes if present
      let notes = slideNode.getAttribute('data-notes') || undefined;
      const notesEl = slideNode.querySelector('aside.notes, [data-notes]');
      if (notesEl && notesEl !== slideNode) {
        const noteText = (notesEl.textContent || '').trim();
        if (noteText) notes = notes ? `${notes}\n${noteText}` : noteText;
      }

      const elements: SlideElement[] = [];
      let order = 0;
      const svgJobs: Array<Promise<void>> = [];

      const pushElement = (el: SlideElement) => {
        if (el.kind === 'line') {
          if (el.w <= 0.005 && el.h <= 0.005) return;
        } else if (el.w <= 0.005 || el.h <= 0.005) {
          return;
        }
        elements.push(el);
      };

      // Preserve top/bottom accent borders defined directly on the slide container (e.g. border-top: 6px solid #4f46e5)
      if (slideNode !== doc.body) {
        const sTopW = parseFloat(slideCs.borderTopWidth) || 0;
        if (sTopW >= 1 && slideCs.borderTopStyle !== 'none' && slideCs.borderTopStyle !== 'hidden') {
          const topCol = parseCssColor(slideCs.borderTopColor);
          if (topCol) {
            pushElement({
              id: nextId('ln'),
              kind: 'line',
              x: round3(clamp(toInX(slideRect.left), 0, widthIn)),
              y: round3(clamp(toInY(slideRect.top + sTopW / 2), 0, heightIn)),
              w: round3(Math.max(0.1, toInW(slideRect.width))),
              h: 0,
              zIndex: 0.5,
              color: topCol.hex,
              alpha: topCol.alpha,
              widthPt: round2(clamp(sTopW * 0.75 * fitScale, 0.5, 12)),
              orientation: 'horizontal',
              dash: parseDash(slideCs.borderTopStyle || 'solid'),
              label: 'Top accent bar',
              sourceTag: 'slide-border',
            });
          }
        }
      }

      const walk = (node: Element, parentZ: number, insideTable = false, insideList = false) => {
        const tag = node.tagName.toLowerCase();
        if (SKIP_TAGS.has(tag)) return;
        if (node.matches('aside.notes')) return;
        if (!isElementVisible(win, node, options.skipHidden)) return;

        const cs = win.getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        const isZeroBox = rect.width < 1 && rect.height < 1;
        const parsedZ = cs.zIndex && cs.zIndex !== 'auto' ? parseInt(cs.zIndex, 10) : NaN;
        const effectiveZ = Number.isFinite(parsedZ) ? parsedZ * 100 + order : parentZ + order * 0.001;
        order += 1;

        // Horizontal rule <hr>
        if (tag === 'hr') {
          const borderColor =
            parseCssColor(cs.borderTopColor) ||
            parseCssColor(cs.backgroundColor) || { hex: 'CBD5E1', alpha: 1 };
          const hPx = Math.max(1, parseFloat(cs.borderTopWidth) || rect.height || 1);
          const lineEl: LineElement = {
            id: nextId('ln'),
            kind: 'line',
            x: round3(clamp(toInX(rect.left), 0, widthIn)),
            y: round3(clamp(toInY(rect.top + rect.height / 2), 0, heightIn)),
            w: round3(Math.max(0.1, toInW(rect.width))),
            h: 0,
            zIndex: effectiveZ,
            color: borderColor.hex,
            alpha: borderColor.alpha,
            widthPt: round2(clamp(hPx * 0.75 * fitScale, 0.5, 6)),
            orientation: 'horizontal',
            dash: parseDash(cs.borderTopStyle || 'solid'),
            label: 'Divider line',
            sourceTag: 'hr',
          };
          pushElement(lineEl);
          return;
        }

        // Inline SVG -> Two-track engine (native editable Chart | clean Diagram shapes/arrows | style-inlined 2x PNG)
        if (tag === 'svg') {
          if (!options.preserveSvgs || isZeroBox) return;
          const result = processInlineSvgVisual({
            doc,
            win,
            svgEl: node as SVGElement,
            slideIndex: sIdx,
            zIndex: effectiveZ,
            options,
            coords: {
              toInX,
              toInY,
              toInW,
              toInH,
              viewportW,
              widthIn,
              heightIn,
              fitScale,
            },
            nextId,
          });
          result.elements.forEach((el) => pushElement(el));
          result.pendingJobs.forEach((job) => svgJobs.push(job));
          result.warnings.forEach((w) => warnings.push(w));
          accountedFigures.push(...result.accountedFigures);
          return;
        }

        // <img> elements
        if (tag === 'img') {
          if (isZeroBox) return;
          const imgEl = node as HTMLImageElement;
          const rawSrc = imgEl.getAttribute('src') || '';
          if (!rawSrc) return;
          const fit = (cs.objectFit === 'cover' || cs.objectFit === 'contain' || cs.objectFit === 'fill'
            ? cs.objectFit
            : 'contain') as 'contain' | 'cover' | 'fill';
          const box = computeObjectFitBox(
            imgEl.naturalWidth || rect.width,
            imgEl.naturalHeight || rect.height,
            toInX(rect.left),
            toInY(rect.top),
            toInW(rect.width),
            toInH(rect.height),
            fit
          );
          const brPx = parseFloat(cs.borderTopLeftRadius) || 0;
          const imgRecord: ImageElement = {
            id: nextId('img'),
            kind: 'image',
            x: round3(box.x),
            y: round3(box.y),
            w: round3(box.w),
            h: round3(box.h),
            zIndex: effectiveZ,
            dataUrl: rawSrc,
            alt: imgEl.alt || 'Slide image',
            objectFit: fit,
            rectRadius: brPx > 1 ? round3(clamp(brPx / Math.min(rect.width, rect.height), 0.02, 0.5)) : undefined,
            label: imgEl.alt || 'Image',
            sourceTag: 'img',
          };
          pushElement(imgRecord);

          if (/^data:/i.test(rawSrc)) {
            if (rawSrc.startsWith('data:image/svg+xml')) {
              svgJobs.push(
                rasterizeUrlToPng(rawSrc, rect.width, rect.height, 2).then((png) => {
                  imgRecord.dataUrl = png;
                })
              );
            }
          } else if (/^https?:\/\//i.test(rawSrc)) {
            svgJobs.push(
              rasterizeUrlToPng(rawSrc, rect.width, rect.height, 1.5).then((res) => {
                if (res.startsWith('data:')) {
                  imgRecord.dataUrl = res;
                } else {
                  warnings.push({
                    slideIndex: sIdx,
                    level: 'warning',
                    message: `External image "${imgEl.alt || rawSrc}" may require CORS access to embed in PPTX.`,
                  });
                }
              })
            );
          }
          return;
        }

        // Native editable <table>
        if (tag === 'table' && !insideTable) {
          if (isZeroBox) return;
          const trNodes = Array.from(node.querySelectorAll('tr')).filter(
            (tr) => tr.closest('table') === node
          );
          if (trNodes.length === 0) return;

          const tableRows: TableCellData[][] = [];
          const colWidthsPx: number[] = [];
          const rowHeightsPx: number[] = [];

          trNodes.forEach((tr) => {
            const trRect = tr.getBoundingClientRect();
            rowHeightsPx.push(Math.max(24, trRect.height));
            const cellNodes = Array.from(tr.children).filter(
              (c) => c.tagName.toLowerCase() === 'td' || c.tagName.toLowerCase() === 'th'
            );
            const rowCells: TableCellData[] = [];
            let colCursor = 0;

            cellNodes.forEach((cell) => {
              const cellCs = win.getComputedStyle(cell);
              const cellRect = cell.getBoundingClientRect();
              const colspan = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1);
              const rowspan = Math.max(1, parseInt(cell.getAttribute('rowspan') || '1', 10) || 1);
              if (colspan === 1) {
                colWidthsPx[colCursor] = Math.max(colWidthsPx[colCursor] || 0, cellRect.width);
              }
              colCursor += colspan;

              const isHeader = cell.tagName.toLowerCase() === 'th';
              const cellColor = parseCssColor(cellCs.color) || { hex: '0F172A', alpha: 1 };
              const cellFill = parseCssColor(cellCs.backgroundColor) || parseCssColor(win.getComputedStyle(tr).backgroundColor) || undefined;
              const borderC =
                parseCssColor(cellCs.borderBottomColor) ||
                parseCssColor(cellCs.borderTopColor) || { hex: 'E2E8F0', alpha: 1 };
              const borderW =
                parseFloat(cellCs.borderBottomWidth) ||
                parseFloat(cellCs.borderTopWidth) ||
                1;

              const align =
                cellCs.textAlign === 'center' || cellCs.textAlign === 'right'
                  ? cellCs.textAlign
                  : 'left';
              const valign =
                cellCs.verticalAlign === 'top' || cellCs.verticalAlign === 'bottom'
                  ? cellCs.verticalAlign
                  : 'middle';

              const cellFontPx = parseFloat(cellCs.fontSize) || 14;
              const cellLhPx = parseFloat(cellCs.lineHeight);
              const cellLineHeight =
                Number.isFinite(cellLhPx) && cellFontPx > 0
                  ? round2(clamp(cellLhPx / cellFontPx, 1.05, 1.9))
                  : undefined;
              const padScale = 0.75 * fitScale;
              const cellPad = {
                top: round2(clamp((parseFloat(cellCs.paddingTop) || 0) * padScale, 1, 24)),
                right: round2(clamp((parseFloat(cellCs.paddingRight) || 0) * padScale, 2, 24)),
                bottom: round2(clamp((parseFloat(cellCs.paddingBottom) || 0) * padScale, 1, 24)),
                left: round2(clamp((parseFloat(cellCs.paddingLeft) || 0) * padScale, 2, 24)),
              };

              rowCells.push({
                text: applyTextTransform(
                  normalizeWhitespace(cellText(cell)).trim(),
                  cellCs.textTransform || 'none'
                ),
                bold: isHeader || isFontBold(cellCs.fontWeight),
                italic: cellCs.fontStyle === 'italic',
                color: cellColor.hex,
                fontSizePt: pxToPt(cellFontPx, viewportW, widthIn, options.scaleText * fitScale),
                fontFace: mapFontFamily(cellCs.fontFamily),
                fill: cellFill,
                align,
                valign,
                colspan: colspan > 1 ? colspan : undefined,
                rowspan: rowspan > 1 ? rowspan : undefined,
                borderColor: borderC.hex,
                borderWidthPt: round2(clamp(borderW * 0.75 * fitScale, 0.5, 3)),
                paddingPt: cellPad,
                lineHeight: cellLineHeight,
                isHeader,
              });
            });

            if (rowCells.length > 0) tableRows.push(rowCells);
          });

          const totalTableW = Math.max(0.5, toInW(rect.width));
          const maxCols = Math.max(
            1,
            ...tableRows.map((r) => r.reduce((sum, c) => sum + (c.colspan || 1), 0))
          );
          const rawSum = Array.from({ length: maxCols }, (_, i) => colWidthsPx[i] || rect.width / maxCols).reduce(
            (a, b) => a + b,
            0
          );
          const colWidthsIn = Array.from({ length: maxCols }, (_, i) => {
            const px = colWidthsPx[i] || rect.width / maxCols;
            return round3((px / Math.max(1, rawSum)) * totalTableW);
          });
          const rowHeightsIn = rowHeightsPx.map((h) => round3(Math.max(0.28, toInH(h))));

          const tableEl: TableElement = {
            id: nextId('tbl'),
            kind: 'table',
            x: round3(clamp(toInX(rect.left), 0, widthIn)),
            y: round3(clamp(toInY(rect.top), 0, heightIn)),
            w: round3(totalTableW),
            h: round3(Math.max(0.4, toInH(rect.height))),
            zIndex: effectiveZ,
            rows: tableRows,
            colWidthsIn,
            rowHeightsIn,
            borderColor: 'CBD5E1',
            borderWidthPt: 0.75,
            label: `Table (${tableRows.length}×${maxCols})`,
            sourceTag: 'table',
          };
          pushElement(tableEl);
          return;
        }

        // Visual background shape / border for non-root containers
        if (node !== slideNode && !isZeroBox) {
          const fill = parseCssColor(cs.backgroundColor);
          const isTextPaint = paintsText(cs);
          const drawsPicture = !isTextPaint && needsDrawing(cs.backgroundImage);
          const grad =
            isTextPaint || drawsPicture ? null : parseLinearGradient(cs.backgroundImage, rect.width, rect.height);
          const border = extractBorderStyle(cs, fitScale);
          const shadow = parseBoxShadow(cs.boxShadow);
          const radiusPx = parseFloat(cs.borderTopLeftRadius) || 0;

          if (fill || grad || border || shadow || drawsPicture) {
            const geom = resolveShapeGeometry(radiusPx, rect.width, rect.height);
            const shapeEl: ShapeElement = {
              id: nextId('shp'),
              kind: 'shape',
              x: round3(clamp(toInX(rect.left), 0, widthIn)),
              y: round3(clamp(toInY(rect.top), 0, heightIn)),
              w: round3(Math.max(0.05, toInW(rect.width))),
              h: round3(Math.max(0.05, toInH(rect.height))),
              zIndex: effectiveZ,
              shapeType: geom.shapeType,
              rectRadius: geom.rectRadius,
              fill: fill || undefined,
              border,
              shadow,
              label: tag === 'div' ? 'Box shape' : `${tag} shape`,
              sourceTag: tag,
            };
            pushElement(shapeEl);

            if (grad) {
              svgJobs.push(
                rasterizeUrlToPng(grad.svgDataUrl, rect.width, rect.height, 1.5).then((png) => {
                  shapeEl.gradientDataUrl = png;
                })
              );
              if (!shapeEl.fill && grad.stops[0]) {
                shapeEl.fill = { hex: grad.stops[0].hex, alpha: grad.stops[0].alpha };
              }
            }
            if (drawsPicture) {
              svgJobs.push(
                drawBackground(cs, rect.width, rect.height, { radius: radiusPx, opaque: false }).then(
                  (png) => {
                    shapeEl.gradientDataUrl = png;
                  },
                  () => {
                    warnings.push(lostPicture(sIdx));
                  }
                )
              );
            }
          }
          if (!border) {
            // Check single-side borders (e.g., top/bottom/left/right dividers)
            const sides: Array<{
              key: 'top' | 'bottom' | 'left' | 'right';
              width: number;
              color: string;
              style: string;
            }> = [
              { key: 'top', width: parseFloat(cs.borderTopWidth) || 0, color: cs.borderTopColor, style: cs.borderTopStyle },
              { key: 'bottom', width: parseFloat(cs.borderBottomWidth) || 0, color: cs.borderBottomColor, style: cs.borderBottomStyle },
              { key: 'left', width: parseFloat(cs.borderLeftWidth) || 0, color: cs.borderLeftColor, style: cs.borderLeftStyle },
              { key: 'right', width: parseFloat(cs.borderRightWidth) || 0, color: cs.borderRightColor, style: cs.borderRightStyle },
            ];
            for (const side of sides) {
              if (side.width < 0.75 || side.style === 'none' || side.style === 'hidden') continue;
              const c = parseCssColor(side.color);
              if (!c) continue;
              if (side.key === 'top' || side.key === 'bottom') {
                const yPos = side.key === 'top' ? rect.top : rect.bottom;
                pushElement({
                  id: nextId('ln'),
                  kind: 'line',
                  x: round3(clamp(toInX(rect.left), 0, widthIn)),
                  y: round3(clamp(toInY(yPos), 0, heightIn)),
                  w: round3(Math.max(0.05, toInW(rect.width))),
                  h: 0,
                  zIndex: effectiveZ + 0.01,
                  color: c.hex,
                  alpha: c.alpha,
                  widthPt: round2(clamp(side.width * 0.75, 0.5, 6)),
                  orientation: 'horizontal',
                  dash: parseDash(side.style),
                  label: 'Divider line',
                  sourceTag: tag,
                });
              } else {
                const xPos = side.key === 'left' ? rect.left : rect.right;
                pushElement({
                  id: nextId('ln'),
                  kind: 'line',
                  x: round3(clamp(toInX(xPos), 0, widthIn)),
                  y: round3(clamp(toInY(rect.top), 0, heightIn)),
                  w: 0,
                  h: round3(Math.max(0.05, toInH(rect.height))),
                  zIndex: effectiveZ + 0.01,
                  color: c.hex,
                  alpha: c.alpha,
                  widthPt: round2(clamp(side.width * 0.75, 0.5, 6)),
                  orientation: 'vertical',
                  dash: parseDash(side.style),
                  label: 'Vertical rule',
                  sourceTag: tag,
                });
              }
            }
          }
        }

        // List items <li> -> native bullet / numbered text box
        if (tag === 'li' && !isZeroBox) {
          const parentTag = node.parentElement?.tagName.toLowerCase();
          const bulletMode: 'bullet' | 'number' = parentTag === 'ol' ? 'number' : 'bullet';
          // Gather inline runs excluding nested ul/ol
          const colorParsed = readTextColor(cs) || { hex: '0F172A', alpha: 1 };
          const fontPx = parseFloat(cs.fontSize) || 16;
          const baseProps = {
            bold: isFontBold(cs.fontWeight),
            italic: cs.fontStyle === 'italic',
            underline: (cs.textDecorationLine || '').includes('underline'),
            strike: (cs.textDecorationLine || '').includes('line-through'),
            color: colorParsed.hex,
            fontSizePt: pxToPt(fontPx, viewportW, widthIn, options.scaleText * fitScale),
            fontFace: mapFontFamily(cs.fontFamily),
            textTransform: cs.textTransform || 'none',
          };
          const runs: TextRun[] = [];
          const nestedLists: Element[] = [];
          for (const child of Array.from(node.childNodes)) {
            if (child.nodeType === Node.ELEMENT_NODE) {
              const cTag = (child as Element).tagName.toLowerCase();
              if (cTag === 'ul' || cTag === 'ol') {
                nestedLists.push(child as Element);
                continue;
              }
            }
            runs.push(...extractInlineRuns(win, child, baseProps, viewportW, widthIn, options.scaleText * fitScale));
          }
          const cleanRuns = trimEdgeWhitespaceRuns(runs);
          if (cleanRuns.length > 0) {
            const lhPx = parseFloat(cs.lineHeight);
            const padL = parseFloat(cs.paddingLeft) || 0;
            const padR = parseFloat(cs.paddingRight) || 0;
            const textEl: TextElement = {
              id: nextId('txt'),
              kind: 'text',
              x: round3(clamp(toInX(rect.left + padL), 0, widthIn)),
              y: round3(clamp(toInY(rect.top), 0, heightIn)),
              w: round3(Math.max(0.25, toInW(rect.width - padL - padR))),
              h: round3(Math.max(0.18, toInH(rect.height))),
              zIndex: effectiveZ + 0.05,
              runs: cleanRuns,
              align: cs.textAlign === 'center' || cs.textAlign === 'right' || cs.textAlign === 'justify' ? cs.textAlign : 'left',
              valign: 'top',
              fontFace: baseProps.fontFace,
              fontSizePt: baseProps.fontSizePt,
              color: baseProps.color,
              bold: baseProps.bold,
              italic: baseProps.italic,
              lineSpacingPt: Number.isFinite(lhPx) ? round2(pxToPt(lhPx, viewportW, widthIn, options.scaleText * fitScale)) : undefined,
              bullet: cs.listStyleType === 'none' ? undefined : bulletMode,
              isList: true,
              label: cleanRuns.map((r) => r.text).join('').slice(0, 32) || 'List item',
              sourceTag: 'li',
            };
            pushElement(textEl);
          }
          nestedLists.forEach((nl) => walk(nl, effectiveZ + 1, insideTable, true));
          return;
        }

        // Leaf text element (only inline children + visible text, NOT multi-child flex/grid rows)
        const isMultiChildLayoutContainer =
          (cs.display.includes('flex') || cs.display.includes('grid')) && node.children.length >= 2;
        const isLeafText =
          node !== slideNode &&
          !isZeroBox &&
          !isMultiChildLayoutContainer &&
          tag !== 'ul' &&
          tag !== 'ol' &&
          hasOnlyInlineChildren(node) &&
          (node.textContent || '').trim().length > 0;

        if (isLeafText) {
          const colorParsed = readTextColor(cs) || { hex: '0F172A', alpha: 1 };
          const fontPx = parseFloat(cs.fontSize) || 16;
          const lsPx = cs.letterSpacing && cs.letterSpacing !== 'normal' ? parseFloat(cs.letterSpacing) : NaN;
          const baseProps = {
            bold: isFontBold(cs.fontWeight) || tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'strong' || tag === 'b',
            italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique',
            underline: (cs.textDecorationLine || '').includes('underline'),
            strike: (cs.textDecorationLine || '').includes('line-through'),
            color: colorParsed.hex,
            fontSizePt: pxToPt(fontPx, viewportW, widthIn, options.scaleText * fitScale),
            fontFace: mapFontFamily(cs.fontFamily),
            letterSpacingPt: Number.isFinite(lsPx) && Math.abs(lsPx) > 0.2 ? round2(lsPx * 0.75) : undefined,
            textTransform: cs.textTransform || 'none',
          };

          const rawRuns = extractInlineRuns(win, node, baseProps, viewportW, widthIn, options.scaleText * fitScale, true);
          const runs = trimEdgeWhitespaceRuns(rawRuns);

          if (runs.length > 0) {
            const padT = parseFloat(cs.paddingTop) || 0;
            const padR = parseFloat(cs.paddingRight) || 0;
            const padB = parseFloat(cs.paddingBottom) || 0;
            const padL = parseFloat(cs.paddingLeft) || 0;
            const lhPx = parseFloat(cs.lineHeight);
            const hasPaddingBox = padT + padR + padB + padL > 0;
            const hasVisualBox = Boolean(
              parseCssColor(cs.backgroundColor) || extractBorderStyle(cs, fitScale)
            );

            // Count true visual lines rendered in the original HTML using Range client rects
            let visualLineCount = 1;
            try {
              const lineTops: number[] = [];
              const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
              let textNode = walker.nextNode();
              while (textNode) {
                if ((textNode.textContent || '').trim().length > 0) {
                  const r = doc.createRange();
                  r.selectNodeContents(textNode);
                  for (const cr of Array.from(r.getClientRects())) {
                    if (cr.width < 1 || cr.height < 2) continue;
                    const midY = cr.top + cr.height / 2;
                    if (!lineTops.some((y) => Math.abs(y - midY) < fontPx * 0.45)) {
                      lineTops.push(midY);
                    }
                  }
                }
                textNode = walker.nextNode();
              }
              if (lineTops.length > 0) visualLineCount = lineTops.length;
            } catch {
              visualLineCount = Math.max(1, Math.round(rect.height / Math.max(1, fontPx * 1.45)));
            }

            const hasExplicitNoWrap = cs.whiteSpace === 'nowrap' || cs.whiteSpace === 'pre';
            const preview = runs.map((r) => r.text).join('').trim();
            const isCompactBoxBadge =
              hasVisualBox && visualLineCount === 1 && rect.width <= 200;
            const isInsideChrome = Boolean(node.closest('header, nav, footer, a, button'));

            const boxX = isCompactBoxBadge ? rect.left : rect.left + (hasPaddingBox ? padL : 0);
            const boxY = isCompactBoxBadge ? rect.top : rect.top + (hasPaddingBox ? padT : 0);
            const boxW = isCompactBoxBadge
              ? Math.max(8, rect.width)
              : Math.max(8, rect.width - (hasPaddingBox ? padL + padR : 0));
            const boxH = isCompactBoxBadge
              ? Math.max(8, rect.height)
              : Math.max(8, rect.height - (hasPaddingBox ? padT + padB : 0));

            const align = isCompactBoxBadge
              ? cs.textAlign === 'right'
                ? 'right'
                : 'center'
              : cs.textAlign === 'center' || cs.textAlign === 'right' || cs.textAlign === 'justify'
                ? cs.textAlign
                : cs.display.includes('flex') && cs.justifyContent === 'center'
                  ? 'center'
                  : 'left';
            const valign = isCompactBoxBadge
              ? 'middle'
              : cs.display.includes('flex') && cs.alignItems === 'center'
                ? 'middle'
                : cs.display.includes('flex') && cs.alignItems === 'flex-end'
                  ? 'bottom'
                  : 'top';

            const isLikelySingleLine =
              !runs.some((r) => r.breakLine) &&
              (hasExplicitNoWrap || visualLineCount === 1 || boxH <= fontPx * 1.65);

            // Prevent single-letter trailing wraps (e.g. "Summar\ny", "discussion" orphan)
            const noWrap =
              !runs.some((r) => r.breakLine) &&
              (hasExplicitNoWrap ||
                (isLikelySingleLine &&
                  (isCompactBoxBadge || isInsideChrome || preview.length <= 120)));

            const rawX = toInX(boxX);
            const rawW = toInW(boxW);
            const slackIn = isCompactBoxBadge
              ? 0.04
              : isLikelySingleLine
                ? Math.max(0.24, rawW * 0.14)
                : 0.08;
            const expanded = expandSingleLineBounds(rawX, rawW, slackIn, align, widthIn);

            const textEl: TextElement = {
              id: nextId('txt'),
              kind: 'text',
              x: expanded.x,
              y: round3(clamp(toInY(boxY), 0, heightIn)),
              w: expanded.w,
              h: round3(Math.max(0.16, toInH(boxH) + 0.04)),
              zIndex: effectiveZ + 0.05,
              runs,
              align,
              valign,
              fontFace: baseProps.fontFace,
              fontSizePt: baseProps.fontSizePt,
              color: baseProps.color,
              bold: baseProps.bold,
              italic: baseProps.italic,
              lineSpacingPt: Number.isFinite(lhPx)
                ? round2(pxToPt(lhPx, viewportW, widthIn, options.scaleText * fitScale))
                : undefined,
              paddingPt: { top: 0, right: 0, bottom: 0, left: 0 },
              noWrap: noWrap || undefined,
              label: preview.length > 34 ? `${preview.slice(0, 32)}…` : preview,
              sourceTag: tag,
            };
            pushElement(textEl);
          }
          return;
        }

        // Handle mixed container (both direct text nodes and child blocks)
        if (hasDirectVisibleText(node) && !isZeroBox) {
          for (const child of Array.from(node.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim().length > 0) {
              const range = doc.createRange();
              range.selectNodeContents(child);
              const tRect = range.getBoundingClientRect();
              if (tRect.width > 1 && tRect.height > 1) {
                const colorParsed = readTextColor(cs) || { hex: '0F172A', alpha: 1 };
                const fontPx = parseFloat(cs.fontSize) || 16;
                const text = applyTextTransform(
                  normalizeWhitespace(child.textContent || '').trim(),
                  cs.textTransform || 'none'
                );
                pushElement({
                  id: nextId('txt'),
                  kind: 'text',
                  x: round3(clamp(toInX(tRect.left), 0, widthIn)),
                  y: round3(clamp(toInY(tRect.top), 0, heightIn)),
                  w: round3(Math.max(0.16, toInW(tRect.width) + 0.08)),
                  h: round3(Math.max(0.16, toInH(tRect.height) + 0.04)),
                  zIndex: effectiveZ + 0.05,
                  runs: [
                    {
                      text,
                      bold: isFontBold(cs.fontWeight) || undefined,
                      italic: cs.fontStyle === 'italic' || undefined,
                      color: colorParsed.hex,
                      fontSizePt: pxToPt(fontPx, viewportW, widthIn, options.scaleText * fitScale),
                      fontFace: mapFontFamily(cs.fontFamily),
                    },
                  ],
                  align: 'left',
                  valign: 'top',
                  fontFace: mapFontFamily(cs.fontFamily),
                  fontSizePt: pxToPt(fontPx, viewportW, widthIn, options.scaleText * fitScale),
                  color: colorParsed.hex,
                  bold: isFontBold(cs.fontWeight),
                  label: text.slice(0, 32),
                  sourceTag: 'text',
                });
              }
            }
          }
        }

        // Recurse into child elements
        for (const child of Array.from(node.children)) {
          walk(child, effectiveZ, insideTable, insideList || tag === 'ul' || tag === 'ol');
        }
      };

      walk(slideNode, 0, false, false);
      await Promise.all(svgJobs);

      // Sort by painting z-order
      elements.sort((a, b) => a.zIndex - b.zIndex);

      // Clean out empty SVG placeholders and clamp widened single-line text boxes before neighbors
      const validElements = resolveSingleLineTextBounds(
        elements.filter((el) => {
          if (el.kind === 'image' && !el.dataUrl) return false;
          return true;
        }),
        widthIn,
        0.04
      );

      const shownFigures = [...accountedFigures, ...validElements.flatMap(figuresOnElement)];
      const lostFigures = [...new Set(missingFigures(expectedFigures, shownFigures))];
      if (lostFigures.length > 0) {
        warnings.push({
          slideIndex: sIdx,
          level: 'warning',
          message: `Slide ${sIdx + 1}: these numbers are in the original but were not found on the converted slide: ${lostFigures.join(', ')}. Compare the two.`,
        });
      }

      if (slidePxH > viewportH * 1.6 && slideNodes.length === 1) {
        warnings.push({
          slideIndex: sIdx,
          level: 'info',
          message: 'Detected a long single-page document. Tip: wrap slides in <section class="slide"> or separate with <hr> for multi-slide decks.',
        });
      }

      slides.push({
        id: nextId('slide'),
        index: sIdx,
        title: guessSlideTitle(validElements, sIdx),
        background: {
          color: bgHex,
          gradientDataUrl: bgGradientDataUrl,
        },
        elements: validElements,
        notes,
        sourceHtml,
      });
    }

    return {
      slides,
      warnings,
      viewportW,
      viewportH,
      resolvedAspectRatio: activeAspectRatio,
      detectedSlideSize,
      suggestedAspectRatio,
    };
  } finally {
    iframe.remove();
  }
}
