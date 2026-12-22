import type { CSSProperties } from "react";
import {
  BULLET_INDENT_PT,
  SLIDE_SIZES,
  type Fill,
  type Footer,
  type Paragraph,
  type Slide,
  type SlideElement,
  type SlideSize,
  type Stroke,
  type TextRun,
} from "@/lib/deck/types";
import { FOOTER_FONT, FOOTER_LOGO_IN, footerLayout } from "@/lib/deck/look";
import { ChartView } from "./chart-view";

/**
 * Shows a slide at any size. Every length is a share of the slide's own width (cqw),
 * so a thumbnail and the main canvas are the same drawing.
 */

type Unit = (inches: number) => string;

function unitFor(size: SlideSize): Unit {
  const { widthIn } = SLIDE_SIZES[size];
  return (inches) => `${((inches / widthIn) * 100).toFixed(4)}cqw`;
}

export function cssColor({ color, alpha }: Fill): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16));
  return alpha >= 1 ? `#${color}` : `rgb(${r} ${g} ${b} / ${alpha})`;
}

function cssBorder(stroke: Stroke | null, unit: Unit): string {
  if (!stroke) return "0";
  const style = stroke.dash === "dash" ? "dashed" : stroke.dash === "dot" ? "dotted" : "solid";
  return `max(1px, ${unit(stroke.widthPt / 72)}) ${style} ${cssColor(stroke)}`;
}

export function SlideView({
  slide,
  size,
  footer,
  pageNumber,
}: {
  slide: Slide;
  size: SlideSize;
  footer?: Footer;
  pageNumber?: number;
}) {
  const { widthIn, heightIn } = SLIDE_SIZES[size];
  const unit = unitFor(size);
  const hasFooter = footer?.enabled && !(footer.skipFirstSlide && pageNumber === 1);
  return (
    <div style={{ containerType: "inline-size", width: "100%" }}>
      <div
        style={{
          position: "relative",
          overflow: "hidden",
          aspectRatio: `${widthIn} / ${heightIn}`,
          backgroundColor: `#${slide.background.color}`,
          backgroundImage: slide.background.picture ? `url("${slide.background.picture}")` : undefined,
          backgroundSize: "100% 100%",
        }}
      >
        {hasFooter && <FooterView footer={footer} pageNumber={pageNumber ?? 1} size={size} unit={unit} />}
        {slide.elements.map((element) => (element.hidden ? null : <ElementView key={element.id} element={element} unit={unit} />))}
      </div>
    </div>
  );
}

function FooterView({ footer, pageNumber, size, unit }: { footer: Footer; pageNumber: number; size: SlideSize; unit: Unit }) {
  const { widthIn, heightIn } = SLIDE_SIZES[size];
  const at = footerLayout(footer, widthIn, heightIn);
  const text = (left: number, width: number, textAlign: CSSProperties["textAlign"]): CSSProperties => ({
    position: "absolute", top: unit(at.y), left: unit(left), width: unit(width), lineHeight: unit(at.h), textAlign,
    color: `#${footer.color}`, fontFamily: `${FOOTER_FONT.font}, Arial, sans-serif`, fontSize: unit(FOOTER_FONT.sizePt / 72), whiteSpace: "nowrap",
  });
  return (
    <>
      {footer.rule && (
        <div style={{ position: "absolute", top: unit(at.y - 0.05), left: unit(at.left), width: unit(at.right - at.left), borderTop: `1px solid #${footer.color}` }} />
      )}
      {footer.logo && (
        // eslint-disable-next-line @next/next/no-img-element -- the picture is stored inside the deck
        <img alt="" src={footer.logo} style={{ position: "absolute", top: unit(at.y), left: unit(at.left), width: unit(FOOTER_LOGO_IN.w), height: unit(FOOTER_LOGO_IN.h), objectFit: "contain" }} />
      )}
      <div style={text(at.textLeft, widthIn * 0.4, "left")}>{footer.leftText}</div>
      <div style={text(widthIn * 0.35, widthIn * 0.3, "center")}>{footer.centerText}</div>
      {footer.pageNumbers && <div style={text(at.right - 0.6, 0.6, "right")}>{pageNumber}</div>}
    </>
  );
}

function ElementView({ element, unit }: { element: SlideElement; unit: Unit }) {
  const place: CSSProperties = {
    position: "absolute", left: unit(element.x), top: unit(element.y), width: unit(element.w), height: unit(element.h),
  };
  switch (element.kind) {
    case "box": {
      const radius = element.shape === "ellipse" ? "50%" : element.shape === "roundRect" ? unit(element.radiusIn) : 0;
      const { shadow, border, insetPt } = element;
      const angle = ((shadow?.angleDeg ?? 0) * Math.PI) / 180;
      const half = border ? `calc(max(1px, ${unit(border.widthPt / 72)}) / -2)` : 0;
      return (
        <div
          style={{
            ...place,
            borderRadius: radius,
            backgroundColor: element.fill && !element.fillPicture ? cssColor(element.fill) : undefined,
            backgroundImage: element.fillPicture ? `url("${element.fillPicture}")` : undefined,
            backgroundSize: "100% 100%",
            boxShadow: shadow
              ? `${unit((shadow.offsetPt * Math.cos(angle)) / 72)} ${unit((shadow.offsetPt * Math.sin(angle)) / 72)} ${unit(shadow.blurPt / 72)} ${cssColor(shadow)}`
              : undefined,
          }}
        >
          {border && <div style={{ position: "absolute", inset: half, border: cssBorder(border, unit), borderRadius: radius }} />}
          {element.paragraphs.length > 0 && (
            <div
              style={{
                position: "absolute", inset: 0, display: "flex", flexDirection: "column",
                justifyContent: element.valign === "top" ? "flex-start" : element.valign === "bottom" ? "flex-end" : "center",
                padding: [insetPt.top, insetPt.right, insetPt.bottom, insetPt.left].map((pt) => unit(pt / 72)).join(" "),
                writingMode: element.turn === "none" ? undefined : "vertical-rl",
                transform: element.turn === "left" ? "rotate(180deg)" : undefined,
              }}
            >
              <Paragraphs paragraphs={element.paragraphs} wrap={element.wrap} unit={unit} />
            </div>
          )}
        </div>
      );
    }
    case "line":
      return <LineView element={element} unit={unit} />;
    case "image":
      // eslint-disable-next-line @next/next/no-img-element -- the picture is stored inside the deck
      return <img alt={element.name} src={element.src} draggable={false} style={place} />;
    case "chart":
      return (
        <div style={place}>
          <ChartView chart={element.chart} w={element.w} h={element.h} />
        </div>
      );
    case "unreadChart":
      return element.usePicture ? (
        // eslint-disable-next-line @next/next/no-img-element -- the picture is stored inside the deck
        <img alt={element.name} src={element.picture} draggable={false} style={place} />
      ) : (
        <div style={{ ...place, border: "1.5px dashed var(--redline)", display: "grid", placeItems: "center", textAlign: "center", color: "var(--redline)", fontSize: unit(0.17), padding: unit(0.1) }}>
          Chart not read. Blank in PowerPoint.
        </div>
      );
    case "table":
      return (
        <table style={{ ...place, height: "auto", tableLayout: "fixed", borderCollapse: "collapse" }}>
          <colgroup>
            {element.colWidthsIn.map((width, i) => (
              <col key={i} style={{ width: unit(width) }} />
            ))}
          </colgroup>
          <tbody>
            {element.rows.map((row, r) => (
              <tr key={r} style={{ height: unit(element.rowHeightsIn[r] ?? 0) }}>
                {row.map((cell, c) => (
                  <td
                    key={c}
                    colSpan={cell.colspan}
                    rowSpan={cell.rowspan}
                    style={{
                      backgroundColor: cell.fill ? cssColor(cell.fill) : undefined,
                      verticalAlign: cell.valign,
                      borderTop: cssBorder(cell.borders.top, unit), borderRight: cssBorder(cell.borders.right, unit),
                      borderBottom: cssBorder(cell.borders.bottom, unit), borderLeft: cssBorder(cell.borders.left, unit),
                      padding: [cell.insetPt.top, cell.insetPt.right, cell.insetPt.bottom, cell.insetPt.left].map((pt) => unit(pt / 72)).join(" "),
                    }}
                  >
                    <Paragraphs paragraphs={cell.paragraphs} wrap unit={unit} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

function LineView({ element, unit }: { element: Extract<SlideElement, { kind: "line" }>; unit: Unit }) {
  const { stroke, w, h, rising } = element;
  const color = cssColor(stroke);
  const width = `max(1px, ${unit(stroke.widthPt / 72)})`;
  const across = w > 0 ? "100%" : "0";
  const down = h > 0 ? "100%" : "0";
  const dash = stroke.dash === "dash" ? 4 : stroke.dash === "dot" ? 1.2 : 0;
  const head = (id: string) => (
    <marker id={`${element.id}-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill={color} />
    </marker>
  );
  return (
    <svg
      style={{ position: "absolute", left: unit(element.x), top: unit(element.y), width: unit(Math.max(w, 0.01)), height: unit(Math.max(h, 0.01)), overflow: "visible" }}
    >
      <defs>
        {element.arrowStart && head("start")}
        {element.arrowEnd && head("end")}
      </defs>
      <line
        x1="0" y1={rising ? down : "0"} x2={across} y2={rising ? "0" : down}
        stroke={color}
        style={{ strokeWidth: width, strokeDasharray: dash ? `${unit((stroke.widthPt * dash) / 72)} ${unit((stroke.widthPt * 2.5) / 72)}` : undefined }}
        markerStart={element.arrowStart ? `url(#${element.id}-start)` : undefined}
        markerEnd={element.arrowEnd ? `url(#${element.id}-end)` : undefined}
      />
    </svg>
  );
}

function Paragraphs({ paragraphs, wrap, unit }: { paragraphs: Paragraph[]; wrap: boolean; unit: Unit }) {
  return paragraphs.map((paragraph, i) => {
    const indent = paragraph.bullet === "none" ? 0 : BULLET_INDENT_PT * (paragraph.level + 1);
    const first = paragraph.runs[0];
    return (
      <div
        key={i}
        style={{
          display: "flex",
          justifyContent: paragraph.align === "center" ? "center" : paragraph.align === "right" ? "flex-end" : "flex-start",
          lineHeight: paragraph.lineSpacingPt ? unit(paragraph.lineSpacingPt / 72) : 1.18,
          marginBottom: unit(paragraph.spaceAfterPt / 72),
          // Without this, the page's own text size sets the height of every line.
          fontSize: unit(Math.max(0, ...paragraph.runs.map((run) => run.sizePt)) / 72),
          minHeight: first ? unit((first.sizePt * 1.18) / 72) : undefined,
        }}
      >
        {paragraph.bullet !== "none" && first && (
          <span style={{ ...runStyle(first, unit), flexShrink: 0, width: unit(BULLET_INDENT_PT / 72), marginLeft: unit((indent - BULLET_INDENT_PT) / 72), textDecoration: "none" }}>
            {paragraph.bullet === "bullet" ? "•" : `${numberOf(paragraphs, i)}.`}
          </span>
        )}
        <span
          style={{
            display: "block", minWidth: 0, flexShrink: wrap ? 1 : 0, textAlign: paragraph.align,
            whiteSpace: wrap ? "pre-wrap" : "pre", width: paragraph.align === "justify" ? "100%" : undefined,
          }}
        >
          {paragraph.runs.map((run, r) => (
            <span key={r} style={runStyle(run, unit)}>
              {run.text}
            </span>
          ))}
        </span>
      </div>
    );
  });
}

function numberOf(paragraphs: Paragraph[], index: number): number {
  const { level } = paragraphs[index];
  let number = 1;
  for (let i = index - 1; i >= 0 && paragraphs[i].level >= level; i--) {
    if (paragraphs[i].level === level && paragraphs[i].bullet === "number") number += 1;
  }
  return number;
}

function runStyle(run: TextRun, unit: Unit): CSSProperties {
  return {
    fontFamily: `"${run.font}", Arial, sans-serif`,
    fontSize: unit((run.sizePt * (run.script === "normal" ? 1 : 0.66)) / 72),
    fontWeight: run.bold ? 700 : 400,
    fontStyle: run.italic ? "italic" : undefined,
    color: cssColor(run),
    textDecoration: [run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ") || undefined,
    verticalAlign: run.script === "super" ? "super" : run.script === "sub" ? "sub" : undefined,
    letterSpacing: run.letterSpacingPt ? unit(run.letterSpacingPt / 72) : undefined,
  };
}
