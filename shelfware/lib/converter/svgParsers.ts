export interface SvgSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  orientation: 'horizontal' | 'vertical' | 'diagonal';
}

export interface ParsedNumericLabel {
  value: number;
  prefix: string;
  suffix: string;
  raw: string;
}

export interface VisualClassificationInput {
  ariaLabel?: string;
  className?: string;
  hasChartDataAttr?: boolean;
  rectCount: number;
  boxLikeRectCount: number;
  barLikeRectCount: number;
  circleCount: number;
  lineOrPathCount: number;
  hasUseRef: boolean;
  hasForeignObject: boolean;
  hasFilterOrMask: boolean;
  hasCurvedPath: boolean;
  hasMarkerArrow: boolean;
  hasGradient: boolean;
  numericTextCount: number;
  totalTextCount: number;
  polylineCount: number;
}

export type VisualTrack = 'chart' | 'diagram' | 'complex-svg';

export function parseNumericLabel(raw: string): ParsedNumericLabel | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Match optional currency/sign prefix, numeric value (with optional commas/decimals), and optional unit suffix
  const match = trimmed.match(/^([\$€£¥+\-]?)\s*([\d,]+(?:\.\d+)?)\s*([%kKmMbBtTxX]?)$/);
  if (!match) return null;
  // Reject bare years like "2026" or "Q4" patterns — years belong on category axes, not value labels
  const numStr = match[2].replace(/,/g, '');
  const numeric = Number(numStr);
  if (!Number.isFinite(numeric)) return null;
  if (!match[1] && !match[3] && numeric >= 1900 && numeric <= 2100 && !numStr.includes('.')) {
    return null;
  }
  const signed = match[1] === '-' ? -numeric : numeric;
  const prefix = match[1] === '-' ? '' : match[1];
  return {
    value: signed,
    prefix,
    suffix: match[3],
    raw: trimmed,
  };
}

export function strokeDashArrayToPptx(dashArray: string | null | undefined): 'solid' | 'dash' | 'sysDot' {
  if (!dashArray) return 'solid';
  const normalized = dashArray.trim().toLowerCase();
  if (!normalized || normalized === 'none') return 'solid';
  const nums = normalized.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return 'solid';
  return nums[0] <= 2.5 ? 'sysDot' : 'dash';
}

/**
 * Parse an SVG path `d` attribute into straight/orthogonal line segments.
 * Returns null if the path contains curves (C, S, Q, T, A) or cannot be cleanly simplified.
 */
export function parseStraightSvgPath(d: string | null | undefined): {
  segments: SvgSegment[];
  hasCurves: boolean;
  closed: boolean;
} {
  if (!d || !d.trim()) return { segments: [], hasCurves: false, closed: false };

  const hasCurves = /[csqtaCSQTA]/.test(d);
  if (hasCurves) {
    return { segments: [], hasCurves: true, closed: /[zZ]/.test(d) };
  }

  const tokens = d.match(/[mlhvzMLHVZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (!tokens) return { segments: [], hasCurves: false, closed: false };

  const segments: SvgSegment[] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let closed = false;

  const pushSeg = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (dx < 0.5 && dy < 0.5) return;
    const orientation: SvgSegment['orientation'] =
      dy < 0.8 ? 'horizontal' : dx < 0.8 ? 'vertical' : 'diagonal';
    segments.push({ x1, y1, x2, y2, orientation });
  };

  while (i < tokens.length) {
    if (/^[mlhvzMLHVZ]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    if (cmd === 'z' || cmd === 'Z') {
      pushSeg(cx, cy, startX, startY);
      cx = startX;
      cy = startY;
      closed = true;
      continue;
    }

    const readNum = () => {
      const n = Number(tokens[i++]);
      return Number.isFinite(n) ? n : 0;
    };

    if (cmd === 'M') {
      const x = readNum();
      const y = readNum();
      cx = x;
      cy = y;
      startX = x;
      startY = y;
      cmd = 'L';
    } else if (cmd === 'm') {
      const dx = readNum();
      const dy = readNum();
      cx += dx;
      cy += dy;
      startX = cx;
      startY = cy;
      cmd = 'l';
    } else if (cmd === 'L') {
      const x = readNum();
      const y = readNum();
      pushSeg(cx, cy, x, y);
      cx = x;
      cy = y;
    } else if (cmd === 'l') {
      const nx = cx + readNum();
      const ny = cy + readNum();
      pushSeg(cx, cy, nx, ny);
      cx = nx;
      cy = ny;
    } else if (cmd === 'H') {
      const x = readNum();
      pushSeg(cx, cy, x, cy);
      cx = x;
    } else if (cmd === 'h') {
      const nx = cx + readNum();
      pushSeg(cx, cy, nx, cy);
      cx = nx;
    } else if (cmd === 'V') {
      const y = readNum();
      pushSeg(cx, cy, cx, y);
      cy = y;
    } else if (cmd === 'v') {
      const ny = cy + readNum();
      pushSeg(cx, cy, cx, ny);
      cy = ny;
    } else {
      i++;
    }
  }

  return { segments, hasCurves: false, closed };
}

export function classifySvgVisual(input: VisualClassificationInput): {
  track: VisualTrack;
  reason: string;
} {
  const hint = `${input.ariaLabel || ''} ${input.className || ''}`.toLowerCase();
  const explicitChartHint =
    input.hasChartDataAttr ||
    /\b(bar|column|line|area|pie|donut|doughnut|scatter|sparkline|trend|revenue|arr)\s*(chart|graph|plot)\b|\bchart\b|\bgraph\b|\bplot\b/.test(
      hint
    );
  const explicitDiagramHint =
    /\b(diagram|flowchart|flow|architecture|process|loop|workflow|map|schema|sequence|org|icon|logo)\b/.test(
      hint
    );

  // Explicit chart signals (excluding flowcharts that have boxes & arrows)
  if (!explicitDiagramHint && (explicitChartHint || input.barLikeRectCount >= 3)) {
    if (
      input.circleCount <= 2 &&
      !input.hasMarkerArrow &&
      input.boxLikeRectCount <= 2 &&
      (input.barLikeRectCount >= 2 || input.polylineCount >= 1 || explicitChartHint)
    ) {
      return {
        track: 'chart',
        reason: explicitChartHint
          ? 'Detected chart hint and series structure'
          : 'Detected evenly aligned bar/column geometry',
      };
    }
  }

  // Complex SVG flags force crisp style-inlined PNG fallback
  const complexityReasons: string[] = [];
  if (input.hasUseRef) complexityReasons.push('contains <use> icon references');
  if (input.hasForeignObject) complexityReasons.push('contains <foreignObject> HTML');
  if (input.hasFilterOrMask) complexityReasons.push('uses SVG filters or masks');
  if (input.hasGradient) complexityReasons.push('uses SVG gradients');
  if (input.hasCurvedPath && input.lineOrPathCount >= 1) complexityReasons.push('contains curved vector paths');

  if (complexityReasons.length > 0) {
    return {
      track: 'complex-svg',
      reason: complexityReasons.join(', '),
    };
  }

  // Otherwise check if clean editable diagram primitives
  const totalPrimitives = input.rectCount + input.circleCount + input.lineOrPathCount + input.totalTextCount;
  if (totalPrimitives > 0 && totalPrimitives <= 160) {
    return {
      track: 'diagram',
      reason: 'Clean geometric primitives (shapes, connectors, and labels)',
    };
  }

  return {
    track: 'complex-svg',
    reason: 'High element density; rasterized for crispness',
  };
}

/**
 * Resolve CSS `var(--name, fallback)` references against a lookup map of custom properties.
 */
export function resolveCssVars(value: string, vars: Record<string, string>): string {
  if (!value || !value.includes('var(')) return value;
  let result = value;
  for (let pass = 0; pass < 4 && result.includes('var('); pass++) {
    result = result.replace(/var\(\s*(--[a-zA-Z0-9\-_]+)(?:\s*,\s*([^)]+))?\s*\)/g, (_m, name, fb) => {
      const resolved = vars[name];
      if (resolved !== undefined && resolved.trim().length > 0) return resolved.trim();
      return fb ? fb.trim() : '';
    });
  }
  return result;
}
