import {
  formatEditorPrompt,
  sanitizeSlideEditPlan,
  type EditorHistoryTurn,
} from '@/lib/converter/editorAiUtils';
import {
  GEMINI_MODEL,
  errorResponse,
  getGeminiClient,
  isFiniteNum,
  readJsonObject,
} from '@/lib/converter/gemini';

const EDITOR_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Concise 1-2 sentence plain-language summary of the edits applied to the slide.',
    },
    backgroundColor: {
      type: 'string',
      description:
        'Optional 6-char hex slide background color (e.g. "0F172A") only when user requests changing the slide background.',
    },
    ops: {
      type: 'array',
      description: 'Element edits keyed by exact id from the provided slide JSON.',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: ['update', 'delete'] },
          id: { type: 'string', description: 'Exact element id from the active slide JSON.' },
          x: { type: 'number', description: 'Optional updated x position in inches.' },
          y: { type: 'number', description: 'Optional updated y position in inches.' },
          w: { type: 'number', description: 'Optional updated width in inches.' },
          h: { type: 'number', description: 'Optional updated height in inches.' },
          text: {
            type: 'string',
            description: 'Optional replacement plain text for a text element (use \\n for line breaks).',
          },
          fontSizePt: { type: 'number', description: 'Optional font size in points (6-140).' },
          fontFace: {
            type: 'string',
            enum: ['Calibri', 'Arial', 'Georgia', 'Consolas', 'Verdana', 'Trebuchet MS'],
          },
          color: { type: 'string', description: 'Optional 6-char hex text color (e.g. "FFFFFF").' },
          bold: { type: 'boolean' },
          italic: { type: 'boolean' },
          align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
          noWrap: { type: 'boolean' },
          fillColor: {
            type: 'string',
            description: 'Optional 6-char hex fill color for a shape or text box, or "none" to clear.',
          },
          fillAlpha: { type: 'number', description: 'Optional fill opacity from 0 to 1.' },
          borderColor: { type: 'string', description: 'Optional 6-char hex border color, or "none" to remove.' },
          borderWidthPt: { type: 'number', description: 'Optional border width in points (0-12).' },
          shapeType: { type: 'string', enum: ['rect', 'roundRect', 'oval'] },
          lineColor: { type: 'string', description: 'Optional 6-char hex line color.' },
          lineWidthPt: { type: 'number', description: 'Optional line thickness in points.' },
          hidden: { type: 'boolean' },
        },
        required: ['op', 'id'],
      },
    },
  },
  required: ['reply', 'ops'],
};

const SYSTEM_INSTRUCTION = [
  'You are the built-in AI slide editor inside Shelfware.',
  'Your only job is to edit the active PowerPoint slide according to the user request — rewriting copy, adjusting colors/fills/borders/corner shapes, changing fonts/sizes/alignment, resizing/repositioning/aligning elements, hiding/deleting elements, or updating the slide background color.',
  'Do NOT do web research or add citations. Stay focused strictly on editing this slide.',
  'When elements have "selected": true, prioritize editing ONLY those selected elements unless the user explicitly asks to change other elements or the entire slide.',
  'Use ONLY exact element ids from the provided slide JSON. Keep positions (x, y, w, h) within the slide dimensions (0..widthIn, 0..heightIn) and avoid overlapping unrelated elements.',
  'Ensure strong readable contrast between text color and fill/background color (e.g., light text on dark fills, dark text on light fills).',
  'Always use 6-character hex strings without leading "#" for colors (e.g., "0F172A", "2563EB", "FFFFFF").',
  'Keep your "reply" concise (1-2 short plain sentences) explaining the edits made. Return strictly valid JSON matching the schema.',
].join(' ');

function readHistory(raw: unknown): EditorHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-10)
    .filter((item): item is { role: 'user' | 'assistant'; text: string } => {
      if (!item || typeof item !== 'object') return false;
      const turn = item as { role?: unknown; text?: unknown };
      return (
        (turn.role === 'user' || turn.role === 'assistant') &&
        typeof turn.text === 'string' &&
        Boolean(turn.text.trim())
      );
    })
    .map((item) => ({ role: item.role, text: item.text.slice(0, 1000) }));
}

export async function POST(request: Request): Promise<Response> {
  const ai = getGeminiClient();
  if (!ai) {
    return errorResponse(
      503,
      'MISSING_API_KEY',
      'Slide editor AI is unavailable because GEMINI_API_KEY is not configured.'
    );
  }

  const body = await readJsonObject(request);
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 3000) : '';
  if (!message) {
    return errorResponse(400, 'INVALID_REQUEST', 'Please describe the slide edit you want.');
  }

  const slide =
    body.slide && typeof body.slide === 'object' ? (body.slide as Record<string, unknown>) : {};
  const elements: unknown[] = Array.isArray(slide.elements) ? slide.elements.slice(0, 120) : [];
  const allowedIds = new Set(
    elements
      .map((el) => (el && typeof el === 'object' ? (el as Record<string, unknown>).id : undefined))
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
  );
  if (allowedIds.size === 0) {
    return errorResponse(400, 'EMPTY_SLIDE', 'No active slide elements found to edit.');
  }

  const widthIn = isFiniteNum(slide.widthIn) && slide.widthIn > 1 ? slide.widthIn : 13.333;
  const heightIn = isFiniteNum(slide.heightIn) && slide.heightIn > 1 ? slide.heightIn : 7.5;
  const prompt = formatEditorPrompt(
    readHistory(body.history),
    message,
    JSON.stringify(slide).slice(0, 16000)
  );

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: SYSTEM_INSTRUCTION,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json', schema: EDITOR_RESPONSE_SCHEMA },
    });
    const rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      return errorResponse(502, 'EMPTY_RESPONSE', 'No edit plan was returned. Please try rephrasing your request.');
    }
    return Response.json(sanitizeSlideEditPlan(JSON.parse(rawText), allowedIds, widthIn, heightIn));
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Slide edit request failed.';
    console.error('[editor/chat] error:', detail);
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(detail)) {
      return errorResponse(429, 'RATE_LIMITED', 'API rate limit reached. Wait a moment or check your billing quota.');
    }
    if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(detail)) {
      return errorResponse(403, 'AUTH_ERROR', 'API key permission error. Please check GEMINI_API_KEY.');
    }
    return errorResponse(502, 'UPSTREAM_ERROR', 'The slide editor assistant could not answer. Please try again.');
  }
}
