import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { selectPart } from '@/lib/converter/editText';
import type { EdgeSnap, ElementBoundsEntry, SnapGuide } from '@/lib/converter/editorUtils';
import { moveLevel, paragraphsOf } from '@/lib/converter/paragraphs';
import type { TextEdit } from '@/lib/converter/textLook';
import type { TextElement } from '@/lib/converter/types';
import { trackPointer } from './trackPointer';

interface BulletDragOptions {
  slideRef: RefObject<HTMLElement | null>;
  slideWidthIn: number;
  /** From points to pixels of the slide. */
  ptToPx: (pt: number) => number;
  /** Measures what is around a text box, and `more`. The answer snaps an edge to it. */
  getSnap: (id: string, more: ElementBoundsEntry[]) => (axis: 'x' | 'y', position: number, cross: { from: number; to: number }) => EdgeSnap;
  onGuides: (guides: SnapGuide[]) => void;
  onEdit: (id: string, edit: TextEdit) => void;
}

const isIn = (x: number, from: number, size: number) => x >= from && x <= from + size;

/** The paragraph whose sign is under the mouse. The styles make the area around a sign, and only where it can be dragged. */
function signUnder(blocks: HTMLElement[], { clientX, clientY }: { clientX: number; clientY: number }): HTMLElement | undefined {
  return blocks.find((block) => {
    const area = getComputedStyle(block, '::after');
    if (block.dataset.sign === undefined || area.position !== 'absolute') return false;
    const { left, top, width } = block.getBoundingClientRect();
    const scale = width / block.offsetWidth;
    return isIn(clientX, left + parseFloat(area.left) * scale, parseFloat(area.width) * scale) && isIn(clientY, top + parseFloat(area.top) * scale, parseFloat(area.height) * scale);
  });
}

/** The user drags a bullet to the left or right. All bullets of its level go along, and so do the deeper ones. */
export function useBulletDrag({ slideRef, slideWidthIn, ptToPx, getSnap, onGuides, onEdit }: BulletDragOptions) {
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);

  /** Starts a drag if there is a bullet under the mouse. False: there is none, or it cannot be dragged. */
  const startBulletDrag = (e: PointerEvent, el: TextElement): boolean => {
    const slide = slideRef.current;
    if (!slide || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return false;
    const blocks = [...slide.querySelectorAll<HTMLElement>(`[data-text="${CSS.escape(el.id)}"] [data-paragraph]`)];
    const block = signUnder(blocks, e);
    const paragraphs = paragraphsOf(el);
    const index = Number(block?.dataset.paragraph ?? -1);
    const grabbed = paragraphs[index];
    const bullet = grabbed?.look.bullet;
    if (!bullet) return false;

    const level = grabbed.look.level ?? 0;
    const words = el.x + (grabbed.look.leftPt ?? 0) / 72;
    const edges = [words - bullet.hangPt / 72, words];
    // A sign looks right when it stands under the words of the level above
    const above = paragraphs.find(({ look }) => look.bullet && (look.level ?? 0) === level - 1);
    const snap = getSnap(el.id, above ? [{ id: 'level above', x: el.x + (above.look.leftPt ?? 0) / 72, y: el.y, w: 0, h: el.h }] : []);
    const pxPerPt = slide.getBoundingClientRect().width / (slideWidthIn * 72);

    /** The browser shows the change at once. The text itself changes when the mouse goes up. */
    const show = (changed: TextElement) => {
      for (const { look, from } of paragraphsOf(changed)) {
        const at = paragraphs.findIndex((each) => each.from === from);
        blocks[at]?.style.setProperty('--text-left', `${ptToPx(look.leftPt ?? 0)}px`);
      }
    };
    let byPt = 0;
    stopRef.current?.();
    stopRef.current = trackPointer(
      e,
      (now) => {
        const wanted = now.dx / pxPerPt;
        // Alt switches snapping off, as for objects on the slide
        const near = now.altKey ? [] : edges.map((edge) => ({ edge, ...snap('x', edge + wanted / 72, { from: el.y, to: el.y + el.h }) })).filter(({ guides }) => guides.length > 0);
        const best = near.sort((a, b) => Math.abs(a.position - a.edge - wanted / 72) - Math.abs(b.position - b.edge - wanted / 72))[0];
        byPt = best ? (best.position - best.edge) * 72 : wanted;
        const changed = moveLevel(el, level, byPt);
        show(changed);
        // The edge of the box or the level above can stop the bullet before it gets there
        const leftPt = paragraphsOf(changed)[index].look.leftPt ?? 0;
        onGuides(best && Math.abs(leftPt - (grabbed.look.leftPt ?? 0) - byPt) < 0.1 ? best.guides : []);
      },
      (how) => {
        onGuides([]);
        if (how === 'done') return onEdit(el.id, { moveLevel: { level, byPt } });
        show(el);
        // As in PowerPoint, a click on the sign selects its line
        const editor = blocks[index]?.closest<HTMLElement>('[contenteditable]');
        if (how === 'click' && editor) selectPart(editor, grabbed);
      },
      { surface: slide }
    );
    return true;
  };

  return startBulletDrag;
}
