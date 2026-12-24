export type AspectRatioKey = '16:9' | '16:10' | '4:3';

export type SplitMode = 'auto' | 'section' | 'class' | 'hr' | 'single';

export type ElementKind = 'shape' | 'text' | 'table' | 'image' | 'line' | 'chart' | 'blank';

export type ChartKind = 'col' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter';

export type UnparsedChartFallback = 'blank' | 'png';

export type DiagramMode = 'auto' | 'png';

export interface AspectPreset {
  key: AspectRatioKey;
  label: string;
  widthIn: number;
  heightIn: number;
  viewportW: number;
  viewportH: number;
}

export interface RgbaColor {
  hex: string; // 6-char uppercase hex without '#'
  alpha: number; // 0..1
}

export interface BorderStyle {
  color: string; // 6-char hex
  alpha: number; // 0..1
  widthPt: number;
  dash: 'solid' | 'dash' | 'sysDot';
}

export interface ShadowStyle {
  color: string; // 6-char hex
  opacity: number; // 0..1
  blurPt: number;
  offsetPt: number;
  angleDeg: number;
}

export interface BaseElement {
  id: string;
  kind: ElementKind;
  x: number; // inches
  y: number; // inches
  w: number; // inches
  h: number; // inches
  zIndex: number;
  hidden?: boolean;
  label?: string;
  /** The groups it is in, from the outermost to the innermost. Missing: none. See groups.ts. */
  groups?: string[];
  sourceTag?: string;
  /** Optional style-inlined 2x PNG snapshot so users can switch any SVG-derived element to PNG */
  fallbackPngDataUrl?: string;
  warningReason?: string;
}

export interface ShapeElement extends BaseElement {
  kind: 'shape';
  shapeType: 'rect' | 'roundRect' | 'oval';
  fill?: RgbaColor;
  gradientDataUrl?: string;
  border?: BorderStyle;
  rectRadius?: number; // 0..1 ratio used by PptxGenJS
  shadow?: ShadowStyle;
}

export interface LineElement extends BaseElement {
  kind: 'line';
  color: string; // 6-char hex
  alpha: number; // 0..1
  widthPt: number;
  orientation: 'horizontal' | 'vertical' | 'diagonal';
  dash: 'solid' | 'dash' | 'sysDot';
  flipV?: boolean;
  arrowStart?: 'none' | 'triangle' | 'oval';
  arrowEnd?: 'none' | 'triangle' | 'oval';
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string; // 6-char hex
  fontSizePt?: number;
  fontFace?: string;
  letterSpacingPt?: number;
  hyperlink?: string;
  breakLine?: boolean;
  /**
   * In a text box, with `breakLine`: what starts after the break. A new paragraph with this look, or only a new line in
   * the `same` paragraph. Missing: a new paragraph without bullet or indent.
   */
  paragraph?: ParagraphLook | 'same';
  /** Color behind the text, 6-char hex. Used in table cells. */
  highlight?: string;
  /** Footnote marks and chemical formulas. Used in table cells. */
  script?: 'super' | 'sub';
}

/** 1. 2. 3. or a. b. c. and so on. */
export type NumberStyle = '1' | 'a' | 'A' | 'i' | 'I';

/** The kinds of bullets that a user can choose. */
export type BulletType = { sign: string } | { numbers: NumberStyle };

/** What stands in front of a paragraph: a sign, or its number in the list. */
export type Bullet = {
  /** The room for it, left of the text. */
  hangPt: number;
  /** 6-char hex. Missing: the color of the text. */
  color?: string;
} & ({ sign: string } | { numbers: NumberStyle; startAt?: number });

export interface ParagraphLook {
  bullet?: Bullet;
  /** 0 is the first level. */
  level?: number;
  /** Where the text starts, from the left edge of the box. */
  leftPt?: number;
  /** In the first paragraph of a box it has no effect, as in PowerPoint. */
  spaceBeforePt?: number;
  /** Only if it is not the one of the box. */
  lineSpacingPt?: number;
}

export interface TextElement extends BaseElement {
  kind: 'text';
  runs: TextRun[];
  /** The look of the first paragraph. Every other one has it on the break before it. */
  paragraph?: ParagraphLook;
  /** How much further in the next level is. The user sets it by dragging a bullet. */
  levelPt?: number;
  align: 'left' | 'center' | 'right' | 'justify';
  valign: 'top' | 'middle' | 'bottom';
  fontFace: string;
  fontSizePt: number;
  color: string; // 6-char hex
  bold?: boolean;
  italic?: boolean;
  lineSpacingPt?: number;
  paddingPt?: { top: number; right: number; bottom: number; left: number };
  fill?: RgbaColor;
  border?: BorderStyle;
  rectRadius?: number;
  rotationDeg?: number;
  noWrap?: boolean;
}

export interface TableCellBorders {
  top?: BorderStyle;
  right?: BorderStyle;
  bottom?: BorderStyle;
  left?: BorderStyle;
}

export interface TableCellData {
  /** Plain text of the cell, with '\n' between lines. Used for labels and the QA snapshot. */
  text: string;
  /** Styled pieces of the cell. A run with breakLine ends its line. This is what gets exported. */
  runs: TextRun[];
  bold?: boolean;
  italic?: boolean;
  color: string; // 6-char hex
  fontSizePt: number;
  fontFace: string;
  fill?: RgbaColor;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  /** vert reads downward, vert270 reads upward. */
  textDirection?: 'vert' | 'vert270';
  colspan?: number;
  rowspan?: number;
  /** A missing side means the HTML shows no line there. */
  borders: TableCellBorders;
  paddingPt: { top: number; right: number; bottom: number; left: number };
  lineSpacingPt?: number;
  isHeader?: boolean;
}

export interface TableElement extends BaseElement {
  kind: 'table';
  rows: TableCellData[][];
  colWidthsIn: number[];
  rowHeightsIn: number[];
}

export interface ImageElement extends BaseElement {
  kind: 'image';
  dataUrl: string;
  alt: string;
  isSvg?: boolean;
  objectFit?: 'contain' | 'cover' | 'fill';
  rectRadius?: number;
}

/** How a number was printed in the source, so it prints the same way in PowerPoint. */
export interface NumberFormat {
  prefix: string;
  suffix: string;
  decimals: number;
  /** Negative numbers as (3.0) instead of -3.0. */
  parentheses: boolean;
}

export interface ChartSeries {
  name: string;
  values: number[];
  color: string; // 6-char hex
  /** Missing on charts that were not read from printed numbers. */
  format?: NumberFormat;
  /** Drawn as a line on its own axis above the columns, such as a margin over revenue. */
  asLine?: boolean;
}

export interface ChartElement extends BaseElement {
  kind: 'chart';
  chartType: ChartKind;
  title?: string;
  categories: string[];
  series: ChartSeries[];
  showLegend: boolean;
  showDataLabels: boolean;
  valuePrefix?: string;
  valueSuffix?: string;
}

export interface BlankElement extends BaseElement {
  kind: 'blank';
  reason: string;
  originalKind: 'chart' | 'diagram';
}

export type SlideElement =
  | ShapeElement
  | LineElement
  | TextElement
  | TableElement
  | ImageElement
  | ChartElement
  | BlankElement;

export interface SlideBackground {
  color: string; // 6-char hex
  gradientDataUrl?: string;
  imageDataUrl?: string;
}

export interface ExtractionWarning {
  slideIndex: number;
  level: 'info' | 'warning';
  message: string;
}

export interface SlideData {
  id: string;
  index: number;
  title: string;
  background: SlideBackground;
  elements: SlideElement[];
  excluded?: boolean;
  notes?: string;
  sourceHtml?: string;
}

export interface ConversionOptions {
  aspectRatio: AspectRatioKey;
  splitMode: SplitMode;
  preserveSvgs: boolean;
  /** Export tables made of layout blocks (<div>) as real tables. */
  convertDivTables: boolean;
  diagramMode: DiagramMode;
  unparsedChartFallback: UnparsedChartFallback;
  skipHidden: boolean;
  includeNotes: boolean;
  scaleText: number; // multiplier, default 1.0
  paddingPx: number; // outer frame offset, default 0
  autoQaQc: boolean;
}

export interface QaPatch {
  id: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  fontSizePt?: number;
  noWrap?: boolean;
  align?: 'left' | 'center' | 'right' | 'justify';
  reason: string;
}

export interface QaSlideResult {
  summary: string;
  issuesFound: number;
  patches: QaPatch[];
}

export type QaRunState = 'idle' | 'running' | 'done' | 'error';

export type SlideTransitionType = 'none' | 'fade' | 'push' | 'wipe' | 'cover' | 'split' | 'zoom';

export type SlideTransitionSpeed = 'fast' | 'med' | 'slow';

export interface SlideTransitionSettings {
  type: SlideTransitionType;
  speed: SlideTransitionSpeed;
  advanceAfterSec: number; // 0 = advance on click only
}

export interface MasterFooterSettings {
  enabled: boolean;
  leftText: string;
  centerText: string;
  showSlideNumber: boolean;
  showDivider: boolean;
  textColor: string; // 6-char hex without '#'
  accentColor: string; // 6-char hex without '#'
  fontSizePt: number;
  logoDataUrl?: string;
  skipFirstSlide: boolean;
}

export interface ExportSettings {
  transition: SlideTransitionSettings;
  /** One font for all text in the file. null keeps the font that each text has. */
  deckFont: string | null;
  footer: MasterFooterSettings;
}

export interface DeckSummary {
  totalSlides: number;
  includedSlides: number;
  totalElements: number;
  textCount: number;
  shapeCount: number;
  tableCount: number;
  chartCount: number;
  imageCount: number;
  lineCount: number;
  blankCount: number;
}

export interface HtmlTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  slideCount: number;
  aspectRatio: AspectRatioKey;
  accentHex: string;
  previewSummary: string[];
  html: string;
}
