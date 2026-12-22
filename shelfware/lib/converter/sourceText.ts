import { figuresIn } from './printedNumbers.ts';

/** Reads text from the source page without gluing pieces together or changing what a number says. */

const RAISED: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '(': '⁽', ')': '⁾', ',': '⸴', ' ': ' ',
};
const LOWERED: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '(': '₍', ')': '₎', ' ': ' ',
};

/** "1" inside <sup> becomes "¹", so "FY25<sup>1</sup>" never turns into "FY251". null = has no raised form. */
export function scriptText(tag: string, text: string): string | null {
  const table = tag === 'sup' ? RAISED : tag === 'sub' ? LOWERED : null;
  if (!table || !/\d/.test(text)) return null;
  const mapped = Array.from(text, (ch) => table[ch]);
  return mapped.every((ch) => ch !== undefined) ? mapped.join('') : null;
}

const BLOCK_TAGS = /^(br|div|p|li|ul|ol|h[1-6]|tr|section)$/;

/** The text of a table cell. A line break counts as a space: "10<br>20" must not read "1020". */
export function cellText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    const tag = node.parentElement?.tagName.toLowerCase() ?? '';
    return scriptText(tag, text) ?? text;
  }
  const inner = Array.from(node.childNodes, cellText).join('');
  return node instanceof node.ownerDocument!.defaultView!.Element && BLOCK_TAGS.test(node.tagName.toLowerCase())
    ? ` ${inner} `
    : inner;
}

const SKIPPED = 'script, style, noscript, template, title, defs, aside.notes, [data-notes]';

/** Every number a reader can see on the slide. */
export function visibleFigures(win: Window, slide: Element): string[] {
  const figures: string[] = [];
  const visit = (node: Node, visible: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      const tag = node.parentElement?.tagName.toLowerCase() ?? '';
      if (visible && scriptText(tag, text) === null) figures.push(...figuresIn(text));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el !== slide && el.matches(SKIPPED)) return;
    const style = win.getComputedStyle(el);
    if (style.display === 'none' || Number(style.opacity) <= 0.02) return;
    el.childNodes.forEach((child) => visit(child, style.visibility === 'visible'));
  };
  visit(slide, true);
  return figures;
}

const DRAWS_WITH_SCRIPT =
  /tailwindcss|chart(?:\.umd)?(?:\.min)?\.js|chartjs|new Chart\(|d3(?:\.v\d)?(?:\.min)?\.js|echarts|highcharts|plotly|apexcharts|mermaid|unpkg\.com\/react|babel/i;

/** Scripts in a file never run here, so a deck that draws itself with one arrives incomplete. */
export function drawsWithScript(html: string): boolean {
  const scripts = html.match(/<script\b[\s\S]*?<\/script>/gi) ?? [];
  return /<canvas\b/i.test(html) || scripts.some((script) => DRAWS_WITH_SCRIPT.test(script));
}
