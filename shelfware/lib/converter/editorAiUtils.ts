import type { SlideData, SlideElement, TextElement } from './types.ts';

export type EditorOpType = 'update' | 'delete';

export interface SlideEditOp {
  op: EditorOpType;
  id: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
  fontSizePt?: number;
  fontFace?: string;
  color?: string; // 6-char uppercase hex
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right' | 'justify';
  noWrap?: boolean;
  fillColor?: string; // 6-char uppercase hex or 'none'
  fillAlpha?: number; // 0..1
  borderColor?: string; // 6-char uppercase hex or 'none'
  borderWidthPt?: number;
  shapeType?: 'rect' | 'roundRect' | 'oval';
  lineColor?: string; // 6-char uppercase hex
  lineWidthPt?: number;
  hidden?: boolean;
}

export interface SlideEditPlan {
  reply: string;
  ops: SlideEditOp[];
  backgroundColor?: string; // 6-char uppercase hex
}

export interface EditorChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  plan?: SlideEditPlan;
  applied?: boolean;
  appliedSummary?: string[];
  error?: boolean;
  createdAt: number;
}

export interface EditorHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CompactEditorElement {
  id: string;
  kind: SlideElement['kind'];
  selected?: boolean;
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: boolean;
  text?: string;
  fontFace?: string;
  fontSizePt?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  align?: string;
  noWrap?: boolean;
  fillColor?: string;
  fillAlpha?: number;
  borderColor?: string;
  borderWidthPt?: number;
  shapeType?: string;
  lineColor?: string;
  lineWidthPt?: number;
}

const FONT_ALLOWLIST = new Set([
  'Calibri',
  'Arial',
  'Georgia',
  'Consolas',
  'Verdana',
  'Trebuchet MS',
]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function normalizeHex(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return cleaned
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  return undefined;
}

export function getTextElementContent(el: TextElement): string {
  return el.runs.map((r) => (r.breakLine ? '\n' : r.text)).join('');
}

export function serializeSlideForEditor(
  slide: SlideData,
  selectedElementIds: string[],
  widthIn: number,
  heightIn: number
): {
  title: string;
  slideIndex: number;
  widthIn: number;
  heightIn: number;
  backgroundColor: string;
  selectedIds: string[];
  elements: CompactEditorElement[];
} {
  const selectedSet = new Set(selectedElementIds);
  const elements: CompactEditorElement[] = slide.elements.slice(0, 120).map((el) => {
    const base: CompactEditorElement = {
      id: el.id,
      kind: el.kind,
      ...(selectedSet.has(el.id) ? { selected: true } : {}),
      ...(el.label ? { label: el.label.slice(0, 60) } : {}),
      x: round2(el.x),
      y: round2(el.y),
      w: round2(el.w),
      h: round2(el.h),
      ...(el.hidden ? { hidden: true } : {}),
    };

    if (el.kind === 'text') {
      return {
        ...base,
        text: getTextElementContent(el).slice(0, 600),
        fontFace: el.fontFace,
        fontSizePt: round2(el.fontSizePt),
        color: el.color,
        ...(el.bold ? { bold: true } : {}),
        ...(el.italic ? { italic: true } : {}),
        align: el.align,
        ...(el.noWrap ? { noWrap: true } : {}),
        ...(el.fill ? { fillColor: el.fill.hex, fillAlpha: round2(el.fill.alpha) } : {}),
        ...(el.border ? { borderColor: el.border.color, borderWidthPt: round2(el.border.widthPt) } : {}),
      };
    }

    if (el.kind === 'shape') {
      return {
        ...base,
        shapeType: el.shapeType,
        ...(el.fill ? { fillColor: el.fill.hex, fillAlpha: round2(el.fill.alpha) } : {}),
        ...(el.border ? { borderColor: el.border.color, borderWidthPt: round2(el.border.widthPt) } : {}),
      };
    }

    if (el.kind === 'line') {
      return {
        ...base,
        lineColor: el.color,
        lineWidthPt: round2(el.widthPt),
      };
    }

    return base;
  });

  return {
    title: slide.title || 'Untitled slide',
    slideIndex: slide.index,
    widthIn: round2(widthIn),
    heightIn: round2(heightIn),
    backgroundColor: normalizeHex(slide.background.color) || 'FFFFFF',
    selectedIds: selectedElementIds.filter((id) => slide.elements.some((e) => e.id === id)),
    elements,
  };
}

export function sanitizeSlideEditPlan(
  raw: unknown,
  allowedIds: Set<string>,
  widthIn: number,
  heightIn: number
): SlideEditPlan {
  const safeW = isFiniteNum(widthIn) && widthIn > 1 ? widthIn : 13.333;
  const safeH = isFiniteNum(heightIn) && heightIn > 1 ? heightIn : 7.5;
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const backgroundColor = normalizeHex(obj.backgroundColor);
  const rawOps = Array.isArray(obj.ops) ? obj.ops : [];
  const ops: SlideEditOp[] = [];

  for (const item of rawOps.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || !allowedIds.has(o.id)) continue;
    const opType: EditorOpType = o.op === 'delete' ? 'delete' : 'update';

    if (opType === 'delete') {
      ops.push({ op: 'delete', id: o.id });
      continue;
    }

    const clean: SlideEditOp = { op: 'update', id: o.id };
    let hasMutation = false;

    if (isFiniteNum(o.x)) {
      clean.x = round2(clamp(o.x, 0, Math.max(0, safeW - 0.1)));
      hasMutation = true;
    }
    if (isFiniteNum(o.y)) {
      clean.y = round2(clamp(o.y, 0, Math.max(0, safeH - 0.1)));
      hasMutation = true;
    }
    if (isFiniteNum(o.w)) {
      clean.w = round2(clamp(o.w, 0.1, safeW));
      hasMutation = true;
    }
    if (isFiniteNum(o.h)) {
      clean.h = round2(clamp(o.h, 0.05, safeH));
      hasMutation = true;
    }
    if (typeof o.text === 'string') {
      clean.text = o.text.slice(0, 2000);
      hasMutation = true;
    }
    if (isFiniteNum(o.fontSizePt)) {
      clean.fontSizePt = round2(clamp(o.fontSizePt, 6, 140));
      hasMutation = true;
    }
    if (typeof o.fontFace === 'string' && FONT_ALLOWLIST.has(o.fontFace.trim())) {
      clean.fontFace = o.fontFace.trim();
      hasMutation = true;
    }
    const textHex = normalizeHex(o.color);
    if (textHex) {
      clean.color = textHex;
      hasMutation = true;
    }
    if (typeof o.bold === 'boolean') {
      clean.bold = o.bold;
      hasMutation = true;
    }
    if (typeof o.italic === 'boolean') {
      clean.italic = o.italic;
      hasMutation = true;
    }
    if (o.align === 'left' || o.align === 'center' || o.align === 'right' || o.align === 'justify') {
      clean.align = o.align;
      hasMutation = true;
    }
    if (typeof o.noWrap === 'boolean') {
      clean.noWrap = o.noWrap;
      hasMutation = true;
    }
    if (o.fillColor === 'none') {
      clean.fillColor = 'none';
      hasMutation = true;
    } else {
      const fillHex = normalizeHex(o.fillColor);
      if (fillHex) {
        clean.fillColor = fillHex;
        hasMutation = true;
      }
    }
    if (isFiniteNum(o.fillAlpha)) {
      clean.fillAlpha = round2(clamp(o.fillAlpha, 0, 1));
      hasMutation = true;
    }
    if (o.borderColor === 'none') {
      clean.borderColor = 'none';
      hasMutation = true;
    } else {
      const borderHex = normalizeHex(o.borderColor);
      if (borderHex) {
        clean.borderColor = borderHex;
        hasMutation = true;
      }
    }
    if (isFiniteNum(o.borderWidthPt)) {
      clean.borderWidthPt = round2(clamp(o.borderWidthPt, 0, 12));
      hasMutation = true;
    }
    if (o.shapeType === 'rect' || o.shapeType === 'roundRect' || o.shapeType === 'oval') {
      clean.shapeType = o.shapeType;
      hasMutation = true;
    }
    const lineHex = normalizeHex(o.lineColor);
    if (lineHex) {
      clean.lineColor = lineHex;
      hasMutation = true;
    }
    if (isFiniteNum(o.lineWidthPt)) {
      clean.lineWidthPt = round2(clamp(o.lineWidthPt, 0.25, 16));
      hasMutation = true;
    }
    if (typeof o.hidden === 'boolean') {
      clean.hidden = o.hidden;
      hasMutation = true;
    }

    if (hasMutation) ops.push(clean);
  }

  const reply =
    typeof obj.reply === 'string' && obj.reply.trim()
      ? obj.reply.trim().slice(0, 800)
      : ops.length > 0 || backgroundColor
        ? `Ready to update ${ops.length} element${ops.length === 1 ? '' : 's'}${backgroundColor ? ' and slide background' : ''}.`
        : 'No slide changes were needed.';

  return {
    reply,
    ops,
    ...(backgroundColor ? { backgroundColor } : {}),
  };
}

function buildRunsFromText(text: string, el: TextElement) {
  const lines = text.split('\n');
  return lines.flatMap((line, i) => {
    const run = {
      text: line,
      bold: el.bold || undefined,
      italic: el.italic || undefined,
      color: el.color,
      fontSizePt: el.fontSizePt,
      fontFace: el.fontFace,
    };
    return i < lines.length - 1 ? [run, { text: '', breakLine: true }] : [run];
  });
}

export function applySlideEditPlan(
  slide: SlideData,
  plan: SlideEditPlan,
  widthIn: number,
  heightIn: number
): {
  slide: SlideData;
  appliedCount: number;
  deletedIds: string[];
  changedBackground: boolean;
  summaryLabels: string[];
} {
  const safeW = isFiniteNum(widthIn) && widthIn > 1 ? widthIn : 13.333;
  const safeH = isFiniteNum(heightIn) && heightIn > 1 ? heightIn : 7.5;
  const deleteIds = new Set<string>();
  const updatesById = new Map<string, SlideEditOp[]>();

  for (const op of plan.ops) {
    if (op.op === 'delete') {
      deleteIds.add(op.id);
    } else {
      const list = updatesById.get(op.id) || [];
      list.push(op);
      updatesById.set(op.id, list);
    }
  }

  let appliedCount = 0;
  const nextElements: SlideElement[] = [];

  for (const el of slide.elements) {
    if (deleteIds.has(el.id)) {
      appliedCount += 1;
      continue;
    }

    const patches = updatesById.get(el.id);
    if (!patches || patches.length === 0) {
      nextElements.push(el);
      continue;
    }

    let next: SlideElement = el;
    for (const p of patches) {
      const nextW = p.w !== undefined ? clamp(p.w, 0.1, safeW) : next.w;
      const nextH = p.h !== undefined ? clamp(p.h, 0.05, safeH) : next.h;
      const nextX =
        p.x !== undefined
          ? clamp(p.x, 0, Math.max(0, safeW - nextW))
          : clamp(next.x, 0, Math.max(0, safeW - nextW));
      const nextY =
        p.y !== undefined
          ? clamp(p.y, 0, Math.max(0, safeH - nextH))
          : clamp(next.y, 0, Math.max(0, safeH - nextH));

      next = {
        ...next,
        x: round2(nextX),
        y: round2(nextY),
        w: round2(nextW),
        h: round2(nextH),
        ...(p.hidden !== undefined ? { hidden: p.hidden } : {}),
      };

      if (next.kind === 'text') {
        const nextFontFace = p.fontFace ?? next.fontFace;
        const nextFontSizePt = p.fontSizePt ?? next.fontSizePt;
        const nextColor = p.color ?? next.color;
        const nextBold = p.bold !== undefined ? p.bold : next.bold;
        const nextItalic = p.italic !== undefined ? p.italic : next.italic;
        const nextAlign = p.align ?? next.align;
        const nextNoWrap = p.noWrap !== undefined ? p.noWrap : next.noWrap;

        let nextFill = next.fill;
        if (p.fillColor === 'none') {
          nextFill = undefined;
        } else if (p.fillColor) {
          nextFill = {
            hex: p.fillColor,
            alpha: p.fillAlpha !== undefined ? clamp(p.fillAlpha, 0, 1) : (next.fill?.alpha ?? 1),
          };
        } else if (p.fillAlpha !== undefined && next.fill) {
          nextFill = { ...next.fill, alpha: clamp(p.fillAlpha, 0, 1) };
        }

        let nextBorder = next.border;
        if (p.borderColor === 'none') {
          nextBorder = undefined;
        } else if (p.borderColor) {
          nextBorder = {
            color: p.borderColor,
            alpha: next.border?.alpha ?? 1,
            widthPt: p.borderWidthPt !== undefined ? clamp(p.borderWidthPt, 0, 12) : (next.border?.widthPt ?? 1),
            dash: next.border?.dash ?? 'solid',
          };
        } else if (p.borderWidthPt !== undefined && next.border) {
          nextBorder = { ...next.border, widthPt: clamp(p.borderWidthPt, 0, 12) };
        }

        const updatedTextEl: TextElement = {
          ...next,
          fontFace: nextFontFace,
          fontSizePt: nextFontSizePt,
          color: nextColor,
          bold: nextBold,
          italic: nextItalic,
          align: nextAlign,
          noWrap: nextNoWrap,
          fill: nextFill,
          border: nextBorder,
        };

        const runs =
          p.text !== undefined
            ? buildRunsFromText(p.text, updatedTextEl)
            : next.runs.map((r) => ({
                ...r,
                ...(p.fontFace !== undefined ? { fontFace: p.fontFace } : {}),
                ...(p.fontSizePt !== undefined ? { fontSizePt: p.fontSizePt } : {}),
                ...(p.color !== undefined ? { color: p.color } : {}),
                ...(p.bold !== undefined ? { bold: p.bold || undefined } : {}),
                ...(p.italic !== undefined ? { italic: p.italic || undefined } : {}),
              }));

        next = {
          ...updatedTextEl,
          runs,
          ...(p.text !== undefined ? { label: p.text.trim().slice(0, 34) || 'Text box' } : {}),
        };
      } else if (next.kind === 'shape') {
        let nextFill = next.fill;
        if (p.fillColor === 'none') {
          nextFill = undefined;
        } else if (p.fillColor) {
          nextFill = {
            hex: p.fillColor,
            alpha: p.fillAlpha !== undefined ? clamp(p.fillAlpha, 0, 1) : (next.fill?.alpha ?? 1),
          };
        } else if (p.fillAlpha !== undefined && next.fill) {
          nextFill = { ...next.fill, alpha: clamp(p.fillAlpha, 0, 1) };
        }

        let nextBorder = next.border;
        if (p.borderColor === 'none') {
          nextBorder = undefined;
        } else if (p.borderColor) {
          nextBorder = {
            color: p.borderColor,
            alpha: next.border?.alpha ?? 1,
            widthPt: p.borderWidthPt !== undefined ? clamp(p.borderWidthPt, 0, 12) : (next.border?.widthPt ?? 1),
            dash: next.border?.dash ?? 'solid',
          };
        } else if (p.borderWidthPt !== undefined && next.border) {
          nextBorder = { ...next.border, widthPt: clamp(p.borderWidthPt, 0, 12) };
        }

        next = {
          ...next,
          shapeType: p.shapeType ?? next.shapeType,
          fill: nextFill,
          border: nextBorder,
          ...(p.shapeType === 'roundRect' && next.rectRadius === undefined ? { rectRadius: 0.12 } : {}),
          // Drop gradient raster when user explicitly sets a flat solid fill color
          ...(p.fillColor ? { gradientDataUrl: undefined } : {}),
        };
      } else if (next.kind === 'line') {
        next = {
          ...next,
          color: p.lineColor ?? p.color ?? p.borderColor ?? next.color,
          widthPt: p.lineWidthPt ?? p.borderWidthPt ?? next.widthPt,
        };
      }
    }

    appliedCount += 1;
    nextElements.push(next);
  }

  let nextBackground = slide.background;
  let changedBackground = false;
  if (plan.backgroundColor) {
    nextBackground = {
      color: plan.backgroundColor,
      gradientDataUrl: undefined,
      imageDataUrl: slide.background.imageDataUrl,
    };
    changedBackground = true;
  }

  const summaryLabels: string[] = [];
  const updateCount = appliedCount - deleteIds.size;
  if (updateCount > 0) {
    summaryLabels.push(`Updated ${updateCount} element${updateCount === 1 ? '' : 's'}`);
  }
  if (deleteIds.size > 0) {
    summaryLabels.push(`Removed ${deleteIds.size} element${deleteIds.size === 1 ? '' : 's'}`);
  }
  if (changedBackground && plan.backgroundColor) {
    summaryLabels.push(`Background #${plan.backgroundColor}`);
  }

  return {
    slide: {
      ...slide,
      elements: nextElements,
      background: nextBackground,
    },
    appliedCount,
    deletedIds: Array.from(deleteIds),
    changedBackground,
    summaryLabels,
  };
}

export function formatEditorPrompt(
  history: EditorHistoryTurn[],
  message: string,
  slideSnapshotJson: string
): string {
  const parts: string[] = [];
  parts.push(`--- ACTIVE SLIDE JSON ---\n${slideSnapshotJson}\n--- END SLIDE JSON ---`);

  const recent = history
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && t.text.trim())
    .slice(-8);

  if (recent.length > 0) {
    parts.push('--- RECENT EDIT CONVERSATION ---');
    for (const turn of recent) {
      parts.push(`${turn.role === 'user' ? 'User' : 'Editor'}: ${turn.text.trim().slice(0, 800)}`);
    }
    parts.push('--- END CONVERSATION ---');
  }

  parts.push(`User request: ${message.trim()}`);
  return parts.join('\n\n');
}
