/**
 * The deck: Shelfware's core record. Importers create it, the editor changes it, exporters read it.
 * Positions and sizes are in inches, text sizes in points: PowerPoint's own units.
 * Colours are six-digit hex without "#".
 */

export type SlideSize = "16:9" | "16:10" | "4:3";

export interface SlideDimensions {
  widthIn: number;
  heightIn: number;
  /** Width of the matching web page, used to turn pixels into inches. */
  widthPx: number;
  heightPx: number;
}

export const SLIDE_SIZES: Record<SlideSize, SlideDimensions> = {
  "16:9": { widthIn: 13.333, heightIn: 7.5, widthPx: 1280, heightPx: 720 },
  "16:10": { widthIn: 12, heightIn: 7.5, widthPx: 1280, heightPx: 800 },
  "4:3": { widthIn: 10, heightIn: 7.5, widthPx: 1024, heightPx: 768 },
};

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Fill {
  color: string;
  /** 0 = invisible, 1 = solid. */
  alpha: number;
}

export type Dash = "solid" | "dash" | "dot";

export interface Stroke extends Fill {
  widthPt: number;
  dash: Dash;
}

export interface Shadow extends Fill {
  blurPt: number;
  offsetPt: number;
  angleDeg: number;
}

/** A piece of text with one look. Every property is resolved: there is nothing to inherit. */
export interface TextRun {
  text: string;
  font: string;
  sizePt: number;
  color: string;
  alpha: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  script: "normal" | "super" | "sub";
  letterSpacingPt: number;
  link: string | null;
}

export type TextStyle = Omit<TextRun, "text">;
export type TextAlign = "left" | "center" | "right" | "justify";

export interface Paragraph {
  runs: TextRun[];
  align: TextAlign;
  bullet: "none" | "bullet" | "number";
  level: number;
  lineSpacingPt: number | null;
  spaceAfterPt: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface ElementBase extends Bounds {
  id: string;
  /** Short name shown in the object list and in PowerPoint's Selection Pane. */
  name: string;
  hidden: boolean;
}

/** A shape, a text box, or both at once, exactly as PowerPoint treats them. */
export interface BoxElement extends ElementBase {
  kind: "box";
  shape: "rect" | "roundRect" | "ellipse";
  /** Corner radius in inches. Used by roundRect only. */
  radiusIn: number;
  fill: Fill | null;
  /** Picture of a gradient or photo background, drawn in place of the fill. */
  fillPicture: string | null;
  border: Stroke | null;
  shadow: Shadow | null;
  paragraphs: Paragraph[];
  valign: "top" | "middle" | "bottom";
  wrap: boolean;
  insetPt: Insets;
  /** Text turned a quarter: "right" reads top to bottom, "left" reads bottom to top. */
  turn: "none" | "right" | "left";
}

/** Drawn corner to corner of its bounds. Zero height = horizontal, zero width = vertical. */
export interface LineElement extends ElementBase {
  kind: "line";
  stroke: Stroke;
  /** false: top-left to bottom-right. true: bottom-left to top-right. */
  rising: boolean;
  arrowStart: boolean;
  arrowEnd: boolean;
}

export interface TableCell {
  paragraphs: Paragraph[];
  fill: Fill | null;
  valign: "top" | "middle" | "bottom";
  colspan: number;
  rowspan: number;
  borders: { top: Stroke | null; right: Stroke | null; bottom: Stroke | null; left: Stroke | null };
  insetPt: Insets;
}

export interface TableElement extends ElementBase {
  kind: "table";
  rows: TableCell[][];
  colWidthsIn: number[];
  rowHeightsIn: number[];
}

export interface ImageElement extends ElementBase {
  kind: "image";
  src: string;
}

/** How a number was printed in the source, so it prints the same way in PowerPoint. */
export interface NumberFormat {
  prefix: string;
  suffix: string;
  decimals: number;
  /** Negative numbers as (3.0) instead of -3.0. */
  parentheses: boolean;
}

export type ChartType = "column" | "stackedColumn" | "bar" | "line" | "area" | "pie" | "doughnut";

export interface ChartSeries {
  name: string;
  /** null = no number. It stays empty; it never becomes zero. */
  values: (number | null)[];
  color: string;
  /** One colour per point, when the source coloured each bar differently. */
  pointColors: string[] | null;
  format: NumberFormat;
  /** Drawn as a line on its own axis, over the columns. */
  asLine: boolean;
}

export interface ChartData {
  type: ChartType;
  /** One font for every label on the chart. */
  font: string;
  categories: string[];
  series: ChartSeries[];
}

export interface ChartElement extends ElementBase {
  kind: "chart";
  chart: ChartData;
}

/** A chart whose numbers could not all be read. Blank on export unless the user picks the picture. */
export interface UnreadChartElement extends ElementBase {
  kind: "unreadChart";
  picture: string;
  reason: string;
  usePicture: boolean;
}

export type SlideElement =
  | BoxElement
  | LineElement
  | TableElement
  | ImageElement
  | ChartElement
  | UnreadChartElement;

export interface Slide {
  id: string;
  title: string;
  background: { color: string; picture: string | null };
  /** In paint order: later elements sit on top. */
  elements: SlideElement[];
  speakerNotes: string;
  /** false = kept in the deck but left out of the export. */
  included: boolean;
  /** Position of this slide in the source file, to show the original beside it. */
  sourceIndex: number;
}

/** Something the import could not carry over exactly, for a person to look at. */
export interface ImportNote {
  id: string;
  /** null = about the whole file. */
  slideId: string | null;
  elementId: string | null;
  message: string;
  done: boolean;
}

export interface Footer {
  enabled: boolean;
  leftText: string;
  centerText: string;
  pageNumbers: boolean;
  rule: boolean;
  color: string;
  logo: string | null;
  skipFirstSlide: boolean;
}

export interface Deck {
  id: string;
  title: string;
  size: SlideSize;
  slides: Slide[];
  notes: ImportNote[];
  footer: Footer;
  source: { fileName: string; html: string };
  createdAt: string;
  updatedAt: string;
}

export const NO_FOOTER: Footer = {
  enabled: false,
  leftText: "Strictly private and confidential",
  centerText: "",
  pageNumbers: true,
  rule: true,
  color: "5B6660",
  logo: null,
  skipFirstSlide: true,
};

/** Space between the edge of a list and its text. The bullet hangs in it. */
export const BULLET_INDENT_PT = 14;

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export function newId(): string {
  return crypto.randomUUID();
}
