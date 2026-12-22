import { clamp, round2 } from './convertUtils.ts';
import type {
  ExportSettings,
  FontMappingSettings,
  MasterFooterSettings,
  SlideTransitionSettings,
  SlideTransitionSpeed,
  SlideTransitionType,
} from './types.ts';

export const TRANSITION_OPTIONS: Array<{
  id: SlideTransitionType;
  label: string;
  description: string;
}> = [
  { id: 'none', label: 'None', description: 'Instant slide switch' },
  { id: 'fade', label: 'Fade', description: 'Smooth cross-fade' },
  { id: 'push', label: 'Push', description: 'Slide pushes left' },
  { id: 'wipe', label: 'Wipe', description: 'Clean left wipe' },
  { id: 'cover', label: 'Cover', description: 'Next slide slides over' },
  { id: 'split', label: 'Split', description: 'Center reveal split' },
  { id: 'zoom', label: 'Zoom', description: 'Subtle scale in' },
];

export const TRANSITION_SPEED_OPTIONS: Array<{
  id: SlideTransitionSpeed;
  label: string;
}> = [
  { id: 'fast', label: 'Fast' },
  { id: 'med', label: 'Medium' },
  { id: 'slow', label: 'Slow' },
];

export const FONT_ROLE_CHOICES: Record<keyof FontMappingSettings, string[]> = {
  sans: ['Calibri', 'Aptos', 'Arial', 'Segoe UI', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS'],
  display: ['Arial', 'Aptos Display', 'Calibri', 'Segoe UI', 'Trebuchet MS', 'Verdana', 'Helvetica'],
  serif: ['Georgia', 'Times New Roman', 'Garamond', 'Cambria', 'Palatino Linotype'],
  mono: ['Consolas', 'Courier New', 'Lucida Console'],
};

export const DEFAULT_FONT_MAPPING: FontMappingSettings = {
  sans: 'Calibri',
  display: 'Arial',
  serif: 'Georgia',
  mono: 'Consolas',
};

export const DEFAULT_TRANSITION_SETTINGS: SlideTransitionSettings = {
  type: 'none',
  speed: 'med',
  advanceAfterSec: 0,
};

export const DEFAULT_MASTER_FOOTER: MasterFooterSettings = {
  enabled: false,
  leftText: '',
  centerText: '',
  showSlideNumber: true,
  showDivider: true,
  textColor: '64748B',
  accentColor: 'CBD5E1',
  fontSizePt: 9,
  logoDataUrl: undefined,
  skipFirstSlide: true,
};

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  transition: { ...DEFAULT_TRANSITION_SETTINGS },
  fontMapping: { ...DEFAULT_FONT_MAPPING },
  footer: { ...DEFAULT_MASTER_FOOTER },
};

const VALID_TRANSITIONS = new Set<SlideTransitionType>([
  'none',
  'fade',
  'push',
  'wipe',
  'cover',
  'split',
  'zoom',
]);

const VALID_SPEEDS = new Set<SlideTransitionSpeed>(['fast', 'med', 'slow']);

export function normalizeHexColor(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(clean)) return clean;
  if (/^[0-9A-F]{3}$/.test(clean)) {
    return `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  return fallback.replace(/^#/, '').toUpperCase();
}

export function sanitizeExportSettings(raw: unknown): ExportSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      transition: { ...DEFAULT_TRANSITION_SETTINGS },
      fontMapping: { ...DEFAULT_FONT_MAPPING },
      footer: { ...DEFAULT_MASTER_FOOTER },
    };
  }
  const obj = raw as Partial<ExportSettings>;
  const tr = obj.transition || ({} as Partial<SlideTransitionSettings>);
  const fm = obj.fontMapping || ({} as Partial<FontMappingSettings>);
  const ft = obj.footer || ({} as Partial<MasterFooterSettings>);

  const transitionType: SlideTransitionType =
    tr.type && VALID_TRANSITIONS.has(tr.type) ? tr.type : DEFAULT_TRANSITION_SETTINGS.type;
  const speed: SlideTransitionSpeed =
    tr.speed && VALID_SPEEDS.has(tr.speed) ? tr.speed : DEFAULT_TRANSITION_SETTINGS.speed;
  const advanceAfterSec =
    typeof tr.advanceAfterSec === 'number' && Number.isFinite(tr.advanceAfterSec)
      ? round2(clamp(tr.advanceAfterSec, 0, 120))
      : 0;

  const fontMapping: FontMappingSettings = {
    sans: typeof fm.sans === 'string' && fm.sans.trim() ? fm.sans.trim() : DEFAULT_FONT_MAPPING.sans,
    display: typeof fm.display === 'string' && fm.display.trim() ? fm.display.trim() : DEFAULT_FONT_MAPPING.display,
    serif: typeof fm.serif === 'string' && fm.serif.trim() ? fm.serif.trim() : DEFAULT_FONT_MAPPING.serif,
    mono: typeof fm.mono === 'string' && fm.mono.trim() ? fm.mono.trim() : DEFAULT_FONT_MAPPING.mono,
  };

  const footer: MasterFooterSettings = {
    enabled: Boolean(ft.enabled),
    leftText: typeof ft.leftText === 'string' ? ft.leftText.slice(0, 120) : '',
    centerText: typeof ft.centerText === 'string' ? ft.centerText.slice(0, 80) : '',
    showSlideNumber: ft.showSlideNumber !== false,
    showDivider: ft.showDivider !== false,
    textColor: normalizeHexColor(ft.textColor, DEFAULT_MASTER_FOOTER.textColor),
    accentColor: normalizeHexColor(ft.accentColor, DEFAULT_MASTER_FOOTER.accentColor),
    fontSizePt:
      typeof ft.fontSizePt === 'number' && Number.isFinite(ft.fontSizePt)
        ? Math.round(clamp(ft.fontSizePt, 7, 14))
        : DEFAULT_MASTER_FOOTER.fontSizePt,
    logoDataUrl:
      typeof ft.logoDataUrl === 'string' && ft.logoDataUrl.startsWith('data:image/')
        ? ft.logoDataUrl
        : undefined,
    skipFirstSlide: ft.skipFirstSlide !== false,
  };

  return {
    transition: { type: transitionType, speed, advanceAfterSec },
    fontMapping,
    footer,
  };
}

/**
 * Resolves a deck element's extracted PPTX font family through the user's
 * batch export font mapping overrides.
 */
export function resolveMappedFont(
  fontFace: string | undefined,
  fontMapping: FontMappingSettings
): string {
  const f = (fontFace || '').trim().toLowerCase();
  if (!f) return fontMapping.sans;
  if (f === 'consolas' || f === 'courier new' || f === 'courier' || f.includes('mono')) {
    return fontMapping.mono;
  }
  if (f === 'georgia' || f === 'times new roman' || f === 'garamond' || f === 'cambria' || f.includes('serif')) {
    return fontMapping.serif;
  }
  if (f === 'arial' || f === 'aptos display') {
    return fontMapping.display;
  }
  if (f === 'calibri' || f === 'verdana' || f === 'trebuchet ms' || f === 'helvetica' || f === 'inter' || f === 'segoe ui' || f === 'dm sans' || f === 'plus jakarta sans') {
    return fontMapping.sans;
  }
  return fontFace || fontMapping.sans;
}

/**
 * Builds an OOXML <p:transition> element conforming to ECMA-376 PresentationML.
 * Returns null when transition type is "none" and auto-advance is disabled.
 */
export function buildTransitionXml(settings: SlideTransitionSettings): string | null {
  const hasAdvance = settings.advanceAfterSec > 0;
  if (settings.type === 'none' && !hasAdvance) return null;

  const attrs: string[] = [`spd="${settings.speed}"`];
  if (hasAdvance) {
    const advMs = Math.round(clamp(settings.advanceAfterSec, 0.5, 120) * 1000);
    attrs.push(`advTm="${advMs}"`);
    attrs.push('advClick="1"');
  }

  let effectXml = '';
  switch (settings.type) {
    case 'fade':
      effectXml = '<p:fade/>';
      break;
    case 'push':
      effectXml = '<p:push dir="l"/>';
      break;
    case 'wipe':
      effectXml = '<p:wipe dir="l"/>';
      break;
    case 'cover':
      effectXml = '<p:cover dir="l"/>';
      break;
    case 'split':
      effectXml = '<p:split/>';
      break;
    case 'zoom':
      effectXml = '<p:zoom/>';
      break;
    case 'none':
    default:
      effectXml = '';
      break;
  }

  if (!effectXml) {
    return `<p:transition ${attrs.join(' ')}/>`;
  }
  return `<p:transition ${attrs.join(' ')}>${effectXml}</p:transition>`;
}

/**
 * Injects or replaces the <p:transition> node inside a PresentationML slide XML document
 * respecting the ECMA-376 child ordering (<p:cSld>, <p:clrMapOvr>, <p:transition>, <p:timing>, <p:extLst>).
 */
export function injectTransitionsIntoSlideXml(
  slideXml: string,
  settings: SlideTransitionSettings
): string {
  const transitionXml = buildTransitionXml(settings);
  // Strip any existing transition node first so re-running stays idempotent
  const cleaned = slideXml.replace(/<p:transition\b[^>]*?(?:\/>|>[\s\S]*?<\/p:transition>)/g, '');
  if (!transitionXml) return cleaned;

  const timingIdx = cleaned.indexOf('<p:timing');
  if (timingIdx !== -1) {
    return `${cleaned.slice(0, timingIdx)}${transitionXml}${cleaned.slice(timingIdx)}`;
  }

  const extLstIdx = cleaned.indexOf('<p:extLst');
  if (extLstIdx !== -1) {
    return `${cleaned.slice(0, extLstIdx)}${transitionXml}${cleaned.slice(extLstIdx)}`;
  }

  const closeTagIdx = cleaned.lastIndexOf('</p:sld>');
  if (closeTagIdx !== -1) {
    return `${cleaned.slice(0, closeTagIdx)}${transitionXml}${cleaned.slice(closeTagIdx)}`;
  }

  return cleaned;
}

export function getTransitionSummaryLabel(settings: SlideTransitionSettings): string {
  if (settings.type === 'none' && settings.advanceAfterSec <= 0) return 'No transition';
  const match = TRANSITION_OPTIONS.find((t) => t.id === settings.type);
  const parts: string[] = [];
  if (settings.type !== 'none') parts.push(`${match?.label || settings.type} (${settings.speed})`);
  if (settings.advanceAfterSec > 0) parts.push(`${settings.advanceAfterSec}s auto`);
  return parts.join(' · ');
}

export type ExportScope = 'included' | 'current' | 'range';

export interface ParsedSlideRange {
  /** 0-based slide indices sorted ascending and deduplicated */
  indices: number[];
  error: string | null;
}

/**
 * Parses a human-friendly 1-based slide range string like "1, 3-5, 8".
 */
export function parseSlideRange(input: string, totalSlides: number): ParsedSlideRange {
  const trimmed = input.trim();
  if (totalSlides <= 0) {
    return { indices: [], error: 'No slides available to export.' };
  }
  if (!trimmed) {
    return { indices: [], error: `Enter slide numbers between 1 and ${totalSlides} (e.g. 1-2, 4).` };
  }

  const picked = new Set<number>();
  const segments = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) {
    return { indices: [], error: `Enter slide numbers between 1 and ${totalSlides}.` };
  }

  for (const seg of segments) {
    const rangeMatch = seg.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (start < 1 || end < 1 || start > totalSlides || end > totalSlides) {
        return { indices: [], error: `Range "${seg}" is outside 1–${totalSlides}.` };
      }
      if (start > end) {
        return { indices: [], error: `Invalid range "${seg}": start must be ≤ end.` };
      }
      for (let n = start; n <= end; n++) {
        picked.add(n - 1);
      }
      continue;
    }

    if (/^\d+$/.test(seg)) {
      const num = parseInt(seg, 10);
      if (num < 1 || num > totalSlides) {
        return { indices: [], error: `Slide ${num} is outside 1–${totalSlides}.` };
      }
      picked.add(num - 1);
      continue;
    }

    return { indices: [], error: `Could not understand "${seg}". Use numbers like 1, 3-5.` };
  }

  return {
    indices: Array.from(picked).sort((a, b) => a - b),
    error: null,
  };
}

export function resolveExportSlideIndices<T extends { excluded?: boolean }>(
  slides: T[],
  scope: ExportScope,
  activeSlideIndex: number,
  rangeInput: string
): ParsedSlideRange {
  if (slides.length === 0) {
    return { indices: [], error: 'No slides available to export.' };
  }
  if (scope === 'current') {
    const safeIdx = Math.max(0, Math.min(slides.length - 1, activeSlideIndex));
    return { indices: [safeIdx], error: null };
  }
  if (scope === 'range') {
    return parseSlideRange(rangeInput, slides.length);
  }
  const included = slides
    .map((s, idx) => (s.excluded ? -1 : idx))
    .filter((idx) => idx !== -1);
  if (included.length === 0) {
    return { indices: [], error: 'Include at least one slide to export.' };
  }
  return { indices: included, error: null };
}

