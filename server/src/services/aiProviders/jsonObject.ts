/**
 * One JSON object out of a model's reply: the reply itself, else without
 * markdown fences, else the text between the first "{" and the last "}".
 * Throws a SyntaxError when there is no object (callers may ask for a repair).
 */
export function parseJsonObject(text: string): Record<string, unknown> {
  const raw = String(text ?? "").trim();
  const tries = [raw, raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim()];
  const a = raw.indexOf("{");
  const z = raw.lastIndexOf("}");
  if (a >= 0 && z > a) tries.push(raw.slice(a, z + 1));
  for (const t of tries) {
    try {
      const v = JSON.parse(t);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* next */
    }
  }
  throw new SyntaxError("The AI reply was not a JSON object");
}

/** The system line non-strict providers get: the schema in words. */
export const jsonOnlyInstruction = (schema: unknown) =>
  `Respond with ONLY a single JSON object matching this JSON Schema (no markdown fences, no commentary):\n${JSON.stringify(schema)}`;
