/** Turns drawings, gradients and web pictures into image data that PowerPoint can store. */

const SHARPNESS = 2;
const TIMEOUT_MS = 6000;

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    const timer = setTimeout(() => reject(new Error("Picture took too long to load.")), TIMEOUT_MS);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Picture could not be loaded."));
    };
    image.src = src;
  });
}

function svgUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function draw(
  src: string,
  width: number,
  height: number,
  options: { fit?: string; radius?: number; sharpness?: number; asPhoto?: boolean } = {},
): Promise<string> {
  const image = await load(src);
  const sharpness = options.sharpness ?? SHARPNESS;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * sharpness));
  canvas.height = Math.max(1, Math.round(height * sharpness));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw pictures.");
  const { width: w, height: h } = canvas;
  if (options.radius) {
    context.beginPath();
    context.roundRect(0, 0, w, h, Math.min(options.radius * sharpness, w / 2, h / 2));
    context.clip();
  }
  if (options.fit === "cover") {
    const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
    const drawnW = image.naturalWidth * scale;
    const drawnH = image.naturalHeight * scale;
    context.drawImage(image, (w - drawnW) / 2, (h - drawnH) / 2, drawnW, drawnH);
  } else {
    if (options.asPhoto) {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, w, h);
    }
    context.drawImage(image, 0, 0, w, h);
  }
  return options.asPhoto ? canvas.toDataURL("image/jpeg", 0.9) : canvas.toDataURL("image/png");
}

export interface Background {
  image: string;
  size: string;
  position: string;
  repeat: string;
}

/**
 * Draws a CSS background exactly as the browser shows it: color blends, photos, or a tint over a photo.
 * `opaque` is for whole slides, where a photo can be stored much smaller.
 */
export async function drawBackground(
  background: Background,
  width: number,
  height: number,
  options: { radius: number; opaque: boolean },
): Promise<string> {
  let { image } = background;
  const urls = [...image.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)].map((match) => match[1]);
  for (const url of urls) {
    // A drawing may only contain pictures that are already inside it.
    const photo = await load(url.replace(/\\(.)/g, "$1"));
    const canvas = document.createElement("canvas");
    const shrink = Math.min(1, 2400 / Math.max(photo.naturalWidth, 1));
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * shrink));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * shrink));
    canvas.getContext("2d")?.drawImage(photo, 0, 0, canvas.width, canvas.height);
    image = image.replace(url, canvas.toDataURL("image/png"));
  }

  const style =
    `width:${width}px;height:${height}px;border-radius:${options.radius}px;background-image:${image};` +
    `background-size:${background.size};background-position:${background.position};background-repeat:${background.repeat}`;
  const hasPhoto = urls.length > 0;
  return draw(
    svgUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width * SHARPNESS}" height="${height * SHARPNESS}" viewBox="0 0 ${width} ${height}">` +
        `<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="${style.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></div></foreignObject></svg>`,
    ),
    width,
    height,
    {
      // A blend has no detail to lose. A photo and rounded corners do.
      sharpness: hasPhoto ? (width > 1000 ? 1 : SHARPNESS) : options.radius > 0 ? SHARPNESS : 0.5,
      asPhoto: hasPhoto && options.opaque,
    },
  );
}

/** Copies a web or embedded picture into the deck, cropped the way the page shows it. */
export async function drawPicture(
  src: string,
  width: number,
  height: number,
  options: { fit?: string; radius?: number } = {},
): Promise<string> {
  const storable = /^data:image\/(png|jpe?g|gif);base64,/i.test(src);
  if (storable && options.fit !== "cover" && !options.radius) return src;
  return draw(src, width, height, options);
}

const SVG_STYLES = [
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width", "stroke-dasharray",
  "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "opacity", "display", "visibility", "color",
  "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor", "dominant-baseline",
  "marker-start", "marker-mid", "marker-end", "clip-path", "mask", "filter", "stop-color", "stop-opacity",
];

function freezeStyles(live: Element, copy: Element): void {
  const view = live.ownerDocument.defaultView;
  if (!view) return;
  const from = [live, ...live.querySelectorAll("*")];
  const to = [copy, ...copy.querySelectorAll("*")];
  from.forEach((element, i) => {
    const computed = view.getComputedStyle(element);
    to[i].setAttribute("style", SVG_STYLES.map((name) => `${name}:${computed.getPropertyValue(name)}`).join(";"));
  });
}

/** Draws an inline SVG with the page's own styles applied, so colors and fonts match the page. */
export async function drawSvg(svg: SVGSVGElement): Promise<string> {
  const { width, height } = svg.getBoundingClientRect();
  const copy = svg.cloneNode(true) as SVGSVGElement;
  freezeStyles(svg, copy);

  // Arrowheads and gradients may be defined elsewhere on the page.
  const ids = new Set([...copy.outerHTML.matchAll(/url\((?:&quot;|["'])?#([^"')&]+)/g)].map((match) => match[1]));
  for (const id of ids) {
    const outside = svg.ownerDocument.getElementById(id);
    if (!outside || svg.contains(outside)) continue;
    const definition = outside.cloneNode(true) as Element;
    freezeStyles(outside, definition);
    copy.prepend(definition);
  }

  if (!copy.getAttribute("viewBox")) {
    const w = svg.width.baseVal.value || width;
    const h = svg.height.baseVal.value || height;
    copy.setAttribute("viewBox", `0 0 ${w} ${h}`);
  }
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(width * SHARPNESS));
  copy.setAttribute("height", String(height * SHARPNESS));
  return draw(svgUrl(new XMLSerializer().serializeToString(copy)), width, height);
}

/** Draws text in a font the page loaded, for icon fonts that no other computer has. */
export function drawGlyph(doc: Document, text: string, style: CSSStyleDeclaration, width: number, height: number): string {
  const canvas = doc.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * SHARPNESS));
  canvas.height = Math.max(1, Math.round(height * SHARPNESS));
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.scale(SHARPNESS, SHARPNESS);
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  context.fillStyle = style.color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, width / 2, height / 2);
  return canvas.toDataURL("image/png");
}
