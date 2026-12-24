import { scrollToShow, type Box } from '@/lib/converter/zoom';

/** The part of the page around an element that scrolls. For the slide, that is the grey area. */
export function scrollAreaOf(el: Element): HTMLElement | null {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (/auto|scroll/.test(overflowX + overflowY)) return parent;
  }
  return null;
}

/** What can be seen of a scroll area on the screen, without its scrollbars. */
export function visibleBox(area: HTMLElement | null): Box {
  const window = { left: 0, top: 0, right: globalThis.innerWidth, bottom: globalThis.innerHeight };
  if (!area) return window;
  const { left, top } = area.getBoundingClientRect();
  return {
    left: Math.max(window.left, left),
    top: Math.max(window.top, top),
    right: Math.min(window.right, left + area.clientWidth),
    bottom: Math.min(window.bottom, top + area.clientHeight),
  };
}

/** Scrolls the area around `el` just far enough to show this part of the screen. */
export function showInArea(el: Element, box: Box): void {
  const area = scrollAreaOf(el);
  if (!area) return;
  const { left, top } = area.getBoundingClientRect();
  const { x, y } = scrollToShow(box, { left, top, right: left + area.clientWidth, bottom: top + area.clientHeight });
  area.scrollBy(x, y);
}
