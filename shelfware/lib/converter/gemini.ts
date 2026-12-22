import 'server-only';
import { GoogleGenAI } from '@google/genai';

/**
 * The only door to Google's AI service. Without GEMINI_API_KEY in the settings file it stays shut:
 * every AI request answers "not configured" and nothing is sent.
 */

export const GEMINI_MODEL = 'gemini-helium';

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  return apiKey ? new GoogleGenAI({ apiKey }) : null;
}

export function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Reads a JSON request body. Anything that is not a JSON object becomes an empty one. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function errorResponse(status: number, code: string, error: string): Response {
  return Response.json({ error, code }, { status });
}
