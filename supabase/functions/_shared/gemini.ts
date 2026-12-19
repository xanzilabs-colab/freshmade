import { generateContentWithFallback } from "./gemini-client.ts";

export async function generateContent(parts: Array<Record<string, unknown>>, repair?: string) {
  return generateContentWithFallback(parts, {
    gemini: Deno.env.get("GEMINI_API_KEY"),
    openRouter: Deno.env.get("OPENROUTER_API_KEY"),
    groq: Deno.env.get("GROQ_API_KEY"),
  }, repair);
}

export function parseJson<T>(text: string, validate: (value: unknown) => T): T {
  return validate(JSON.parse(text));
}

export async function generateJson<T>(
  parts: Array<Record<string, unknown>>,
  validate: (value: unknown) => T,
) {
  let lastError: unknown;
  let repair: string | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const text = await generateContent(parts, repair);
    try {
      return parseJson(text, validate);
    } catch (error) {
      lastError = error;
      repair = "Your previous response was invalid. Return corrected JSON only, matching the required schema exactly.";
    }
  }
  throw new Error(`Gemini returned invalid JSON after one retry: ${lastError instanceof Error ? lastError.message : "invalid response"}`);
}
