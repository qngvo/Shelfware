function styleOf(el: Element): CSSStyleDeclaration {
  const view = el.ownerDocument.defaultView;
  if (!view) throw new Error("The page is closed.");
  return view.getComputedStyle(el);
}

/**
 * Makes parts of the page that only exist in CSS real, so the reader can see them:
 * ::before and ::after content (check marks, accent bars) and reused SVG symbols.
 */

const PSEUDO = ["::before", "::after"] as const;

/** What the inside of an element looks like, to notice if an added part changes it. */
function fingerprint(el: Element): string {
  return [el, ...el.children]
    .map((child) => {
      const rect = child.getBoundingClientRect();
      const style = styleOf(child);
      const place = [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(",");
      return [place, style.color, style.backgroundColor, style.fontWeight, style.borderTopWidth, style.borderBottomWidth].join("|");
    })
    .join(";");
}

/** null = no such part. An empty text is still a part: it may be a drawn bar or dot. */
function contentText(css: string, el: Element): string | null {
  if (!css || css === "none" || css === "normal") return null;
  const parts = css.match(/"(?:[^"\\]|\\.)*"|attr\([^)]*\)/g) ?? [];
  return parts
    .map((part) =>
      part.startsWith("attr(")
        ? (el.getAttribute(part.slice(5, -1).trim()) ?? "")
        : part.slice(1, -1).replace(/\\([0-9a-f]{1,6})\s?/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16))).replace(/\\(.)/g, "$1"),
    )
    .join("");
}

/** Returns how many parts could not be made real without moving something else. */
export function revealPseudoElements(root: Element): number {
  let failed = 0;
  for (const el of [root, ...root.querySelectorAll("*")]) {
    if (el.closest("svg") || styleOf(el).display === "none") continue;
    for (const which of PSEUDO) {
      const view = el.ownerDocument.defaultView;
      const style = view?.getComputedStyle(el, which);
      if (!style || style.display === "none") continue;
      const text = contentText(style.content, el);
      if (text === null) continue;
      const isPainted =
        style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none" ||
        parseFloat(style.borderTopWidth) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderBottomWidth) > 0;
      if (!text.trim() && !isPainted) continue;

      // A drawn dot or bar is a shape, so it must not count as part of the text around it.
      const real = el.ownerDocument.createElement(text.trim() ? "span" : "div");
      for (const name of style) {
        if (name !== "content") real.style.setProperty(name, style.getPropertyValue(name));
      }
      real.textContent = text;
      const before = fingerprint(el);
      const childCount = el.children.length;
      el.classList.add(which === "::before" ? "sf-real-before" : "sf-real-after");
      if (which === "::before") el.prepend(real);
      else el.append(real);

      // Compare everything except the part just added.
      const after = fingerprint(el).split(";");
      after.splice(which === "::before" ? 1 : childCount + 1, 1);
      if (after.join(";") !== before) {
        real.remove();
        el.classList.remove("sf-real-before", "sf-real-after");
        failed += 1;
      }
    }
  }
  return failed;
}

export const HIDE_REVEALED =
  ".sf-real-before::before,.sf-real-after::after{content:none!important;display:none!important}";

/** Replaces <use href="#id"> with a real copy of what it points to. */
export function expandReusedSymbols(root: Element): void {
  const doc = root.ownerDocument;
  for (const use of root.querySelectorAll("svg use")) {
    const id = (use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "").replace(/^#/, "");
    const target = id ? doc.getElementById(id) : null;
    if (!target || target.contains(use)) continue;

    const x = use.getAttribute("x") ?? "0";
    const y = use.getAttribute("y") ?? "0";
    const group = doc.createElementNS("http://www.w3.org/2000/svg", "g");
    for (const { name, value } of use.attributes) {
      if (!["href", "xlink:href", "x", "y", "width", "height", "transform"].includes(name)) group.setAttribute(name, value);
    }
    group.setAttribute("transform", `${use.getAttribute("transform") ?? ""} translate(${x} ${y})`.trim());

    if (target.tagName.toLowerCase() === "symbol") {
      const inner = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      const viewBox = target.getAttribute("viewBox");
      if (viewBox) inner.setAttribute("viewBox", viewBox);
      inner.setAttribute("width", use.getAttribute("width") ?? "100%");
      inner.setAttribute("height", use.getAttribute("height") ?? "100%");
      inner.append(...[...target.childNodes].map((child) => child.cloneNode(true)));
      group.append(inner);
    } else {
      const copy = target.cloneNode(true) as Element;
      copy.removeAttribute("id");
      group.append(copy);
    }
    use.replaceWith(group);
  }
}

/** Shows the page in its final state: no entrance animation left half way. */
export const HOLD_STILL =
  "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}";

/** Decks often show one slide at a time with a script. Scripts do not run here, so every slide is made visible. */
export function showSlides(slides: HTMLElement[], body: HTMLElement): void {
  const shown = slides.map((slide) => styleOf(slide).display).find((display) => display !== "none") ?? "block";
  for (const slide of slides) {
    if (slide === body) continue;
    const style = styleOf(slide);
    if (style.display === "none") slide.style.setProperty("display", shown, "important");
    if (style.visibility !== "visible") slide.style.setProperty("visibility", "visible", "important");
    if (Number(style.opacity) < 1) slide.style.setProperty("opacity", "1", "important");
  }
}
