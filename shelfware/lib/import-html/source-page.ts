import { SLIDE_SIZES, type SlideSize } from "../deck/types.ts";

/** Opens an uploaded HTML file safely in a hidden frame and finds its slides. */

const DRAWS_WITH_SCRIPT = /tailwindcss|chart(?:\.umd)?(?:\.min)?\.js|chartjs|new Chart\(|d3(?:\.v\d)?(?:\.min)?\.js|echarts|highcharts|plotly|apexcharts|mermaid|unpkg\.com\/react|babel/i;

/** No scripts, no forms, no frames, nothing sent out. Pictures, fonts and styles may load. */
const POLICY =
  "default-src 'none'; style-src 'unsafe-inline' https:; font-src https: data:; img-src https: http: data: blob:";

export function cleanHtml(raw: string): { html: string; drawsWithScript: boolean } {
  const doc = new DOMParser().parseFromString(raw, "text/html");
  const scripts = [...doc.querySelectorAll("script")];
  const drawsWithScript =
    scripts.some((s) => DRAWS_WITH_SCRIPT.test(`${s.getAttribute("src") ?? ""} ${s.textContent}`)) ||
    doc.querySelector("canvas") !== null;

  doc
    .querySelectorAll("script, noscript, iframe, object, embed, base, meta[http-equiv], form [type=submit]")
    .forEach((el) => el.remove());
  for (const el of doc.querySelectorAll("*")) {
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name) || /^\s*javascript:/i.test(value)) el.removeAttribute(name);
    }
  }
  doc.head.insertAdjacentHTML(
    "afterbegin",
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="referrer" content="no-referrer">`,
  );
  return { html: `<!doctype html>${doc.documentElement.outerHTML}`, drawsWithScript };
}

/** Show the page in its final state: no entrance animation left half way. */
const STILL =
  "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}";

export async function openInFrame(frame: HTMLIFrameElement, cleanedHtml: string): Promise<Document> {
  frame.setAttribute("sandbox", "allow-same-origin");
  const loaded = new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }));
  frame.srcdoc = cleanedHtml;
  await Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, 8000))]);
  const doc = frame.contentDocument;
  if (!doc?.body) throw new Error("The file could not be opened.");
  addStyle(doc, STILL);
  await Promise.race([doc.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2000))]);
  return doc;
}

export function addStyle(doc: Document, css: string): void {
  const style = doc.createElement("style");
  style.textContent = css;
  doc.head.append(style);
}

function outermost(elements: HTMLElement[]): HTMLElement[] {
  return elements.filter((el) => !elements.some((other) => other !== el && other.contains(el)));
}

/** Brothers of the same slide-like size, for decks that do not name their slides. */
function sameSizeBlocks(doc: Document): HTMLElement[] {
  for (const parent of [doc.body, ...doc.body.querySelectorAll<HTMLElement>("*")]) {
    const children = [...parent.children].filter((c): c is HTMLElement => c.tagName !== "STYLE" && "style" in c);
    if (children.length < 2) continue;
    const rects = children.map((c) => c.getBoundingClientRect());
    const first = rects[0];
    const ratio = first.width / first.height;
    if (first.width < 600 || ratio < 1.2 || ratio > 2) continue;
    if (rects.every((r) => Math.abs(r.width - first.width) < 2 && Math.abs(r.height - first.height) < 2)) return children;
  }
  return [];
}

function locateSlides(doc: Document): HTMLElement[] {
  const all = (selector: string) => [...doc.querySelectorAll<HTMLElement>(selector)];

  const reveal = all(".reveal .slides section");
  if (reveal.length > 0) return reveal.filter((s) => !s.querySelector("section"));

  const named = outermost(all(".slide, [data-slide]"));
  if (named.length > 0) return named;

  const sections = outermost(all("section"));
  if (sections.length >= 2) return sections;

  const blocks = sameSizeBlocks(doc);
  return blocks.length > 0 ? blocks : [doc.body];
}

/** Finds the slides and lays every one out at full size, also those a script would show one by one. */
export function findSlides(doc: Document, size: SlideSize): HTMLElement[] {
  const view = doc.defaultView;
  if (!view) return [];
  const slides = locateSlides(doc);
  const { widthPx } = SLIDE_SIZES[size];

  if (slides[0] === doc.body) {
    addStyle(doc, `html,body{width:${widthPx}px!important;margin:0!important;overflow:visible!important}`);
    return slides;
  }
  addStyle(
    doc,
    `html,body{display:block!important;width:${widthPx}px!important;height:auto!important;min-height:0!important;` +
      `margin:0!important;padding:0!important;overflow:visible!important}`,
  );

  const shown = slides.map((s) => view.getComputedStyle(s).display).find((d) => d !== "none") ?? "block";
  for (const slide of slides) {
    for (let el: HTMLElement | null = slide; el && el !== doc.body; el = el.parentElement) {
      if (view.getComputedStyle(el).transform !== "none") el.style.setProperty("transform", "none", "important");
    }
    if (view.getComputedStyle(slide).display === "none") slide.style.setProperty("display", shown, "important");
    slide.style.setProperty("visibility", "visible", "important");
    slide.style.setProperty("opacity", "1", "important");
    slide.style.setProperty("flex-shrink", "0", "important");
  }
  for (const slide of slides) {
    const { width, height } = slide.getBoundingClientRect();
    if (width < 200) slide.style.setProperty("width", `${widthPx}px`, "important");
    if (height < 200) slide.style.setProperty("min-height", `${SLIDE_SIZES[size].heightPx}px`, "important");
  }
  return slides;
}

export function closestSize(width: number, height: number): SlideSize {
  const sizes = Object.keys(SLIDE_SIZES) as SlideSize[];
  const gap = (size: SlideSize) =>
    Math.abs(width / height - SLIDE_SIZES[size].widthPx / SLIDE_SIZES[size].heightPx);
  return sizes.reduce((best, size) => (gap(size) < gap(best) ? size : best));
}
