/** Reads "1-3, 5" as slide positions, counting from zero. */
export function parseSlideNumbers(
  input: string,
  count: number,
): { ok: true; indexes: number[] } | { ok: false; message: string } {
  const picked = new Set<number>();
  const parts = input.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return { ok: false, message: `Type slide numbers from 1 to ${count}, for example 1-3, 5.` };
  for (const part of parts) {
    const match = part.match(/^(\d+)(?:\s*[-\u2013]\s*(\d+))?$/);
    if (!match) return { ok: false, message: `"${part}" is not a slide number. Use numbers like 1-3, 5.` };
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to > count || from > to) return { ok: false, message: `"${part}" is outside slides 1 to ${count}.` };
    for (let n = from; n <= to; n++) picked.add(n - 1);
  }
  return { ok: true, indexes: [...picked].sort((a, b) => a - b) };
}
