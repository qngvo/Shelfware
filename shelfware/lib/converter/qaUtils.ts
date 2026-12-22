import { clamp, round2, round3 } from './convertUtils.ts';
import type { QaPatch, SlideElement, TextElement } from './types.ts';

export interface QaApplyResult {
  elements: SlideElement[];
  appliedCount: number;
  appliedReasons: string[];
}

/**
 * Ensures single-line widened text boxes don't overrun neighboring text elements
 * sharing the same horizontal baseline (for example nav links or footer + page number).
 */
export function resolveSingleLineTextBounds(
  elements: SlideElement[],
  slideWidthIn: number,
  minGapIn = 0.04
): SlideElement[] {
  const texts = elements.filter((el): el is TextElement => el.kind === 'text');
  if (texts.length < 2) return elements;

  const adjusted = new Map<string, { x: number; w: number }>();

  for (const el of texts) {
    if (!el.noWrap) continue;
    const midY = el.y + el.h / 2;
    const maxYOverlap = Math.max(0.12, el.h * 0.45);

    if (el.align === 'left' || el.align === 'justify') {
      let nearestRightX = slideWidthIn;
      for (const other of texts) {
        if (other.id === el.id) continue;
        // Skip overlapping nested or stacked identical origins
        if (Math.abs(other.x - el.x) < 0.02) continue;
        if (other.x <= el.x + 0.05) continue;
        const otherMidY = other.y + other.h / 2;
        if (Math.abs(otherMidY - midY) > Math.max(maxYOverlap, other.h * 0.45)) continue;
        if (other.x < nearestRightX) nearestRightX = other.x;
      }
      const allowedW = Math.max(0.12, nearestRightX - el.x - minGapIn);
      if (el.w > allowedW && allowedW >= 0.12) {
        adjusted.set(el.id, { x: el.x, w: round3(allowedW) });
      }
    } else if (el.align === 'right') {
      const rightEdge = el.x + el.w;
      let nearestLeftEdge = 0;
      for (const other of texts) {
        if (other.id === el.id) continue;
        const otherRight = other.x + other.w;
        if (otherRight >= rightEdge - 0.05) continue;
        const otherMidY = other.y + other.h / 2;
        if (Math.abs(otherMidY - midY) > Math.max(maxYOverlap, other.h * 0.45)) continue;
        if (otherRight > nearestLeftEdge) nearestLeftEdge = otherRight;
      }
      const minX = nearestLeftEdge > 0 ? nearestLeftEdge + minGapIn : 0;
      if (el.x < minX && rightEdge - minX >= 0.12) {
        adjusted.set(el.id, { x: round3(minX), w: round3(rightEdge - minX) });
      }
    }
  }

  if (adjusted.size === 0) return elements;
  return elements.map((el) => {
    const patch = adjusted.get(el.id);
    return patch ? { ...el, x: patch.x, w: patch.w } : el;
  });
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Validates and clamps a single Vision AI QA/QC patch so coordinates and typography
 * remain safely inside the slide canvas and never distort layouts wildly.
 */
export function validateAndClampQaPatch(
  raw: unknown,
  element: SlideElement,
  widthIn: number,
  heightIn: number
): QaPatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || candidate.id !== element.id) return null;

  // Allow surgical QA edits on text and shape elements only
  if (element.kind !== 'text' && element.kind !== 'shape') return null;

  const reason =
    typeof candidate.reason === 'string' && candidate.reason.trim()
      ? candidate.reason.trim().slice(0, 140)
      : 'Adjusted layout spacing';

  const patch: QaPatch = { id: element.id, reason };
  let changed = false;

  const maxShiftX = Math.max(1.2, widthIn * 0.18);
  const maxShiftY = Math.max(0.8, heightIn * 0.14);

  if (isFiniteNumber(candidate.x)) {
    const clampedX = round3(
      clamp(candidate.x, Math.max(0, element.x - maxShiftX), Math.min(widthIn - 0.1, element.x + maxShiftX))
    );
    if (Math.abs(clampedX - element.x) >= 0.01) {
      patch.x = clampedX;
      changed = true;
    }
  }

  if (isFiniteNumber(candidate.y)) {
    const clampedY = round3(
      clamp(candidate.y, Math.max(0, element.y - maxShiftY), Math.min(heightIn - 0.1, element.y + maxShiftY))
    );
    if (Math.abs(clampedY - element.y) >= 0.01) {
      patch.y = clampedY;
      changed = true;
    }
  }

  const effectiveX = patch.x ?? element.x;
  const effectiveY = patch.y ?? element.y;

  if (isFiniteNumber(candidate.w)) {
    const minW = Math.max(0.12, element.w * 0.65);
    const maxW = Math.min(Math.max(0.2, widthIn - effectiveX), Math.max(element.w * 1.9, element.w + 2.5));
    const clampedW = round3(clamp(candidate.w, minW, maxW));
    if (Math.abs(clampedW - element.w) >= 0.01) {
      patch.w = clampedW;
      changed = true;
    }
  }

  if (isFiniteNumber(candidate.h)) {
    const minH = Math.max(0.12, element.h * 0.6);
    const maxH = Math.min(Math.max(0.16, heightIn - effectiveY), Math.max(element.h * 1.6, element.h + 1.0));
    const clampedH = round3(clamp(candidate.h, minH, maxH));
    if (Math.abs(clampedH - element.h) >= 0.01) {
      patch.h = clampedH;
      changed = true;
    }
  }

  if (element.kind === 'text') {
    if (isFiniteNumber(candidate.fontSizePt)) {
      const minPt = Math.max(6, element.fontSizePt * 0.8);
      const maxPt = Math.min(120, element.fontSizePt * 1.15);
      const clampedPt = round2(clamp(candidate.fontSizePt, minPt, maxPt));
      if (Math.abs(clampedPt - element.fontSizePt) >= 0.25) {
        patch.fontSizePt = clampedPt;
        changed = true;
      }
    }

    if (typeof candidate.noWrap === 'boolean' && candidate.noWrap !== Boolean(element.noWrap)) {
      patch.noWrap = candidate.noWrap;
      changed = true;
    }

    if (
      candidate.align === 'left' ||
      candidate.align === 'center' ||
      candidate.align === 'right' ||
      candidate.align === 'justify'
    ) {
      if (candidate.align !== element.align) {
        patch.align = candidate.align;
        changed = true;
      }
    }
  }

  return changed ? patch : null;
}

/**
 * Applies a batch of Vision AI QA/QC patches cleanly to a slide's elements.
 */
export function applyQaPatchesToElements(
  elements: SlideElement[],
  patches: unknown[],
  widthIn: number,
  heightIn: number
): QaApplyResult {
  if (!Array.isArray(patches) || patches.length === 0) {
    return { elements, appliedCount: 0, appliedReasons: [] };
  }

  const byId = new Map<string, SlideElement>();
  elements.forEach((el) => byId.set(el.id, el));

  const validPatches = new Map<string, QaPatch>();
  const appliedReasons: string[] = [];

  for (const raw of patches) {
    if (!raw || typeof raw !== 'object') continue;
    const id = (raw as Record<string, unknown>).id;
    if (typeof id !== 'string') continue;
    const el = byId.get(id);
    if (!el) continue;
    const valid = validateAndClampQaPatch(raw, el, widthIn, heightIn);
    if (valid && !validPatches.has(id)) {
      validPatches.set(id, valid);
      appliedReasons.push(valid.reason);
    }
  }

  if (validPatches.size === 0) {
    return { elements, appliedCount: 0, appliedReasons: [] };
  }

  const updated = elements.map((el) => {
    const patch = validPatches.get(el.id);
    if (!patch) return el;

    if (el.kind === 'text') {
      const nextFontSize = patch.fontSizePt ?? el.fontSizePt;
      const fontScale = el.fontSizePt > 0 ? nextFontSize / el.fontSizePt : 1;
      return {
        ...el,
        x: patch.x ?? el.x,
        y: patch.y ?? el.y,
        w: patch.w ?? el.w,
        h: patch.h ?? el.h,
        fontSizePt: nextFontSize,
        noWrap: patch.noWrap ?? el.noWrap,
        align: patch.align ?? el.align,
        runs:
          patch.fontSizePt !== undefined
            ? el.runs.map((r) => ({
                ...r,
                fontSizePt:
                  r.fontSizePt !== undefined
                    ? round2(clamp(r.fontSizePt * fontScale, 6, 120))
                    : undefined,
              }))
            : el.runs,
      };
    }

    if (el.kind === 'shape') {
      return {
        ...el,
        x: patch.x ?? el.x,
        y: patch.y ?? el.y,
        w: patch.w ?? el.w,
        h: patch.h ?? el.h,
      };
    }

    return el;
  });

  return {
    elements: updated,
    appliedCount: validPatches.size,
    appliedReasons,
  };
}

/**
 * Computes anchored expansion bounds for a single-line text box so widening it
 * never shifts right-aligned or centered labels off their visual anchor.
 */
export function expandSingleLineBounds(
  x: number,
  w: number,
  slackIn: number,
  align: 'left' | 'center' | 'right' | 'justify',
  slideWidthIn: number
): { x: number; w: number } {
  const safeSlack = Math.max(0, slackIn);
  if (align === 'right') {
    const rightEdge = Math.min(slideWidthIn, x + w);
    const nextX = clamp(x - safeSlack, 0, rightEdge - 0.12);
    return { x: round3(nextX), w: round3(Math.max(0.12, rightEdge - nextX)) };
  }
  if (align === 'center') {
    const center = x + w / 2;
    const half = Math.min(w / 2 + safeSlack / 2, center, slideWidthIn - center);
    const nextX = clamp(center - half, 0, slideWidthIn - 0.12);
    return { x: round3(nextX), w: round3(clamp(half * 2, 0.12, slideWidthIn - nextX)) };
  }
  const nextX = clamp(x, 0, slideWidthIn - 0.12);
  return { x: round3(nextX), w: round3(clamp(w + safeSlack, 0.12, slideWidthIn - nextX)) };
}
