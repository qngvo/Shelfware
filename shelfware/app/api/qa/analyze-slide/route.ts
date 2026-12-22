import {
  GEMINI_MODEL,
  errorResponse,
  getGeminiClient,
  isFiniteNum,
  readJsonObject,
} from '@/lib/converter/gemini';

const MAX_IMAGE_BASE64_CHARS = 8_000_000;

const QA_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'One short plain-language sentence describing QA findings.' },
    issuesFound: {
      type: 'number',
      description: 'Total number of distinct visual text wrap, drift, border-clip, or overlap issues detected.',
    },
    patches: {
      type: 'array',
      description:
        'Minimal surgical layout fixes keyed by element id. Return [] if the converted slide already matches cleanly.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Exact id from the provided elements list.' },
          x: { type: 'number', description: 'Optional updated x position in inches.' },
          y: { type: 'number', description: 'Optional updated y position in inches.' },
          w: { type: 'number', description: 'Optional updated width in inches.' },
          h: { type: 'number', description: 'Optional updated height in inches.' },
          fontSizePt: { type: 'number', description: 'Optional updated font size in points.' },
          noWrap: {
            type: 'boolean',
            description: 'Set true when a single-line header, badge, nav link, or footer wrapped unexpectedly.',
          },
          align: {
            type: 'string',
            enum: ['left', 'center', 'right', 'justify'],
            description: 'Optional text alignment adjustment.',
          },
          reason: { type: 'string', description: 'Short reason for this fix.' },
        },
        required: ['id', 'reason'],
      },
    },
  },
  required: ['summary', 'issuesFound', 'patches'],
};

const SYSTEM_INSTRUCTION =
  'You are a meticulous presentation QA/QC engineer comparing HTML slides to their converted editable PowerPoint output. Return strictly valid JSON matching the schema with only high-confidence, minimal coordinate/wrap/alignment fixes.';

function stripDataUrlPrefix(value: string): string {
  const idx = value.indexOf('base64,');
  return idx >= 0 ? value.slice(idx + 'base64,'.length).trim() : value.trim();
}

function readImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const data = stripDataUrlPrefix(value);
  return data.length > 64 && data.length <= MAX_IMAGE_BASE64_CHARS ? data : null;
}

function readElements(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  const inches = (value: unknown) => Number(Number(value || 0).toFixed(3));
  return raw
    .slice(0, 180)
    .filter((el): el is Record<string, unknown> => Boolean(el) && typeof el === 'object')
    .map((el) => ({
      id: String(el.id || ''),
      kind: String(el.kind || ''),
      x: inches(el.x),
      y: inches(el.y),
      w: inches(el.w),
      h: inches(el.h),
      text: typeof el.text === 'string' ? el.text.slice(0, 140) : undefined,
      fontSizePt: isFiniteNum(el.fontSizePt) ? Number(el.fontSizePt.toFixed(1)) : undefined,
      align: typeof el.align === 'string' ? el.align : undefined,
      noWrap: typeof el.noWrap === 'boolean' ? el.noWrap : undefined,
      sourceTag: typeof el.sourceTag === 'string' ? el.sourceTag : undefined,
    }));
}

function readPatches(raw: unknown, allowedIds: Set<string>) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (p): p is Record<string, unknown> & { id: string } =>
        Boolean(p) && typeof p === 'object' && typeof p.id === 'string' && allowedIds.has(p.id)
    )
    .slice(0, 40)
    .map((p) => ({
      id: p.id,
      ...(isFiniteNum(p.x) ? { x: p.x } : {}),
      ...(isFiniteNum(p.y) ? { y: p.y } : {}),
      ...(isFiniteNum(p.w) ? { w: p.w } : {}),
      ...(isFiniteNum(p.h) ? { h: p.h } : {}),
      ...(isFiniteNum(p.fontSizePt) ? { fontSizePt: p.fontSizePt } : {}),
      ...(typeof p.noWrap === 'boolean' ? { noWrap: p.noWrap } : {}),
      ...(p.align === 'left' || p.align === 'center' || p.align === 'right' || p.align === 'justify'
        ? { align: p.align }
        : {}),
      reason:
        typeof p.reason === 'string' && p.reason.trim()
          ? p.reason.trim().slice(0, 140)
          : 'Adjusted layout spacing',
    }));
}

export async function POST(request: Request): Promise<Response> {
  const ai = getGeminiClient();
  if (!ai) {
    return errorResponse(
      503,
      'MISSING_API_KEY',
      'Vision AI QA/QC is unavailable because GEMINI_API_KEY is not configured.'
    );
  }

  const body = await readJsonObject(request);
  const converted = readImage(body.pptxPngBase64);
  if (!converted) {
    return errorResponse(400, 'INVALID_REQUEST', 'Missing valid pptxPngBase64 image snapshot.');
  }
  const elements = readElements(body.elements);
  if (elements.length === 0) {
    return Response.json({ summary: 'No elements to inspect.', issuesFound: 0, patches: [] });
  }

  const original = readImage(body.originalPngBase64);
  const widthIn = isFiniteNum(body.widthIn) && body.widthIn > 1 ? body.widthIn : 13.333;
  const heightIn = isFiniteNum(body.heightIn) && body.heightIn > 1 ? body.heightIn : 7.5;
  const title = String(body.slideTitle || 'Untitled').slice(0, 80);
  const aspectRatio = String(body.aspectRatio || '16:9').slice(0, 10);

  const text = (value: string) => ({ type: 'text' as const, text: value });
  const image = (data: string) => ({ type: 'image' as const, mime_type: 'image/png' as const, data });
  const input = [
    ...(original ? [text('IMAGE 1 — Original HTML slide render (ground truth):'), image(original)] : []),
    text(
      original
        ? 'IMAGE 2 — Converted editable PPTX output preview (to inspect and fix):'
        : 'Converted editable PPTX output preview (inspect for unintended wraps, overlaps, tight border clipping, or drift):'
    ),
    image(converted),
    text(
      [
        `Slide "${title}" (${aspectRatio}, ${widthIn}" × ${heightIn}").`,
        'Return minimal surgical patches ONLY for genuine defects you can clearly see:',
        '- Trailing 1-letter wraps (e.g. "Summar\\ny", "BarBoard\\ns", "Venue\\ns", "Contract\\ns") -> widen w slightly and/or set noWrap: true.',
        '- Single-line footers, headers, nav items, or pill badges wrapping onto 2 lines -> widen w and/or set noWrap: true.',
        '- Text hugging or overflowing its bordered pill/badge -> adjust x/w/align to center cleanly with breathing room.',
        '- Text overlapping adjacent text, shapes, or drifting horizontally off-column -> nudge x/y/w cleanly.',
        '- Keep font size changes rare and tiny (max -1pt) only when widening alone cannot prevent collision.',
        'Do NOT touch elements that already look clean. If everything looks good, return patches: [].',
        `Elements JSON:\n${JSON.stringify(elements)}`,
      ].join('\n')
    ),
  ];

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction: SYSTEM_INSTRUCTION,
      input,
      response_format: { type: 'text', mime_type: 'application/json', schema: QA_RESPONSE_SCHEMA },
    });
    const rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      return Response.json({ summary: 'No QA changes suggested.', issuesFound: 0, patches: [] });
    }
    const parsed = JSON.parse(rawText) as { summary?: unknown; issuesFound?: unknown; patches?: unknown };
    const patches = readPatches(parsed.patches, new Set(elements.map((el) => el.id)));
    return Response.json({
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 200)
          : patches.length > 0
            ? `Adjusted ${patches.length} element${patches.length === 1 ? '' : 's'}.`
            : 'Layout passed QA check.',
      issuesFound: isFiniteNum(parsed.issuesFound) ? Math.max(0, Math.round(parsed.issuesFound)) : patches.length,
      patches,
    });
  } catch (err) {
    console.error('[qa/analyze-slide] error:', err instanceof Error ? err.message : String(err));
    return errorResponse(502, 'QA_UPSTREAM_ERROR', 'Vision AI QA/QC request failed.');
  }
}
