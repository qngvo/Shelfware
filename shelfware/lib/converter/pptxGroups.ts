/**
 * Puts groups into a finished slide file, because the library cannot write them. The library writes one shape after
 * the other, and never one inside another, so each shape can be found by its number.
 */

const SHAPE = /<p:(sp|pic|graphicFrame)>[\s\S]*?<\/p:\1>/g;
/** Changes the shapes of a slide file, one after the other. */
export function changeShapes(slideXml: string, change: (shape: string, index: number) => string): string {
  let index = -1;
  return slideXml.replace(SHAPE, (shape) => change(shape, ++index));
}
/** Where a shape is and how large, in the units of the file. */
const PLACE = /<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/;

function groupStart(id: number, name: string, shapes: string[]): string {
  const places = shapes.map((shape) => shape.match(PLACE)?.slice(1).map(Number) ?? []);
  const x = Math.min(...places.map(([left]) => left));
  const y = Math.min(...places.map(([, top]) => top));
  const cx = Math.max(...places.map(([left, , width]) => left + width)) - x;
  const cy = Math.max(...places.map(([, top, , height]) => top + height)) - y;
  return (
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>` +
    // The second pair says how the inside is scaled: not at all
    `<a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="${x}" y="${y}"/><a:chExt cx="${cx}" cy="${cy}"/>` +
    '</a:xfrm></p:grpSpPr>'
  );
}

/**
 * `groupsOf`: for each shape in the file, the groups it is in, from the outermost to the innermost. The shapes of a
 * group follow each other.
 */
export function addGroups(slideXml: string, groupsOf: string[][]): string {
  const shapes = slideXml.match(SHAPE) ?? [];
  let nextId = Math.max(1, ...[...slideXml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((match) => Number(match[1])));
  let groupCount = 0;
  return changeShapes(slideXml, (shape, i) => {
    const groups = groupsOf[i] ?? [];
    const starts = groups
      .filter((group) => !groupsOf[i - 1]?.includes(group))
      .map((group) => groupStart(++nextId, `Group ${++groupCount}`, shapes.filter((_, j) => groupsOf[j]?.includes(group))));
    const ends = groups.filter((group) => !groupsOf[i + 1]?.includes(group));
    return starts.join('') + shape + '</p:grpSp>'.repeat(ends.length);
  });
}
