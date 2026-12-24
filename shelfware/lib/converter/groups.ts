import { round3 } from './convertUtils.ts';
import { computeSelectionBounds, type ElementBounds, type ElementBoundsEntry } from './editorUtils.ts';
import type { SlideData, SlideElement } from './types.ts';

/**
 * Who belongs together, and what a click selects. A group has no record of its own: each object names the groups it is
 * in, from the outermost to the innermost. So a group is exactly its objects, and its frame is the frame around them.
 * What groups do to the layer order is in slideObjects.ts.
 */

/** The same object in other groups. */
export function inGroups(el: SlideElement, groups: string[]): SlideElement {
  if (groups.length > 0) return { ...el, groups };
  const loose = { ...el };
  delete loose.groups;
  return loose;
}

const outerGroup = (el: SlideElement) => el.groups?.[0];

/** Objects from back to front, cut into what moves as one: a group at this depth, or an object that is in none. */
export function unitsOf(ordered: SlideElement[], depth = 0): SlideElement[][] {
  const units: SlideElement[][] = [];
  for (const el of ordered) {
    const group = el.groups?.[depth];
    const last = units.at(-1);
    if (group && last?.[0].groups?.[depth] === group) last.push(el);
    else units.push([el]);
  }
  return units;
}

// ---------------------------------------------------------------- what is selected

/** These objects, and all others in the same groups. */
export function wholeGroups(elements: SlideElement[], ids: string[]): string[] {
  const groups = new Set(elements.filter((el) => ids.includes(el.id)).map(outerGroup));
  return elements.filter((el) => ids.includes(el.id) || (el.groups && groups.has(outerGroup(el)))).map((el) => el.id);
}

/** The group that the user works in: a part of it is selected, and nothing else. */
export function groupEntered(elements: SlideElement[], ids: string[]): string | null {
  const chosen = elements.filter((el) => ids.includes(el.id));
  const group = chosen[0] && outerGroup(chosen[0]);
  if (!group || chosen.some((el) => outerGroup(el) !== group)) return null;
  return wholeGroups(elements, ids).length > chosen.length ? group : null;
}

/** A part of a group can be selected, but never together with something else. Then it is the whole group. */
export function fitSelection(elements: SlideElement[], ids: string[]): string[] {
  return groupEntered(elements, ids) ? ids : wholeGroups(elements, ids);
}

/** What is selected after a click. The first click takes the group, the next one the object in it, as in PowerPoint. */
export function selectByClick(elements: SlideElement[], ids: string[], id: string, isAdding = false): string[] {
  const unit = wholeGroups(elements, [id]);
  const isInside = groupEntered(elements, ids) !== null && ids.some((each) => unit.includes(each));
  const target = isInside ? [id] : unit;
  if (isAdding) {
    const isOn = target.every((each) => ids.includes(each));
    return isOn ? ids.filter((each) => !target.includes(each)) : fitSelection(elements, [...new Set([...ids, ...target])]);
  }
  const isGroupSelected = unit.length > 1 && ids.length === unit.length && unit.every((each) => ids.includes(each));
  return isGroupSelected ? [id] : target;
}

/** What is selected after a click in the layers list. It selects single objects, also in a group. */
export function selectInList(elements: SlideElement[], ids: string[], id: string, isAdding: boolean): string[] {
  if (!isAdding) return [id];
  if (!ids.includes(id)) return fitSelection(elements, [...ids, id]);
  const rest = ids.filter((each) => each !== id);
  if (groupEntered(elements, rest)) return rest;
  // Next to other objects a group cannot stay without this one
  const unit = wholeGroups(elements, [id]);
  return rest.filter((each) => !unit.includes(each));
}

/** What is selected, with a group as one. Inside a group, each object counts. */
export function selectedUnits(elements: SlideElement[], ids: string[]): SlideElement[][] {
  const chosen = elements.filter((el) => ids.includes(el.id));
  if (groupEntered(elements, ids)) return chosen.map((el) => [el]);
  const units = new Map<string, SlideElement[]>();
  for (const el of chosen) {
    const name = outerGroup(el) ?? el.id;
    units.set(name, [...(units.get(name) ?? []), el]);
  }
  return [...units.values()];
}

/** As in PowerPoint, some objects of a group cannot become a group in it. */
export function canGroup(elements: SlideElement[], ids: string[]): boolean {
  return !groupEntered(elements, ids) && selectedUnits(elements, ids).length > 1;
}

export function canUngroup(elements: SlideElement[], ids: string[]): boolean {
  return elements.some((el) => el.groups && ids.includes(el.id));
}

// ---------------------------------------------------------------- after a change

/** A group needs two objects or groups in it. Gives the same list back when all have them. */
export function tidyGroups(elements: SlideElement[]): SlideElement[] {
  const parts = new Map<string, Set<string>>();
  for (const { id, groups = [] } of elements) {
    groups.forEach((group, i) => parts.set(group, (parts.get(group) ?? new Set()).add(groups[i + 1] ?? id)));
  }
  const isGroup = (group: string) => (parts.get(group)?.size ?? 0) > 1;
  if ([...parts.keys()].every(isGroup)) return elements;
  return elements.map((el) => (!el.groups || el.groups.every(isGroup) ? el : inGroups(el, el.groups.filter(isGroup))));
}

/** Runs after every change of the deck, so no command has to think of the group that it leaves behind. */
export function tidySlides(slides: SlideData[]): SlideData[] {
  const tidy = slides.map((slide) => {
    const elements = tidyGroups(slide.elements);
    return elements === slide.elements ? slide : { ...slide, elements };
  });
  return tidy.every((slide, i) => slide === slides[i]) ? slides : tidy;
}

/** Aligns or distributes groups as if each were one object. */
export function arrangeUnits(
  units: SlideElement[][],
  rule: (frames: ElementBoundsEntry[]) => Map<string, ElementBounds>
): Map<string, ElementBounds> {
  const framed = units.flatMap((unit) => {
    // The user lines up what can be seen
    const frame = computeSelectionBounds(unit.filter((el) => !el.hidden));
    return frame ? [{ unit, frame: { id: unit[0].id, ...frame } }] : [];
  });
  const places = rule(framed.map(({ frame }) => frame));
  return new Map(
    framed.flatMap(({ unit, frame }) => {
      const to = places.get(frame.id) ?? frame;
      return unit.map(({ id, x, y, w, h }) => [id, { x: round3(x + to.x - frame.x), y: round3(y + to.y - frame.y), w, h }] as const);
    })
  );
}
