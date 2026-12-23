/** Where the letters in a text box are on the screen. The box itself can be much wider, and nobody sees it. */
export function visibleText(box: Element): { left: number; top: number; right: number; bottom: number } | null {
  const lines: DOMRect[] = [];
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    lines.push(...[...range.getClientRects()].filter((line) => line.width > 0));
  }
  if (lines.length === 0) return null;
  return {
    left: Math.min(...lines.map((line) => line.left)),
    top: Math.min(...lines.map((line) => line.top)),
    right: Math.max(...lines.map((line) => line.right)),
    bottom: Math.max(...lines.map((line) => line.bottom)),
  };
}
