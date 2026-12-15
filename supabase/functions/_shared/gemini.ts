import { generateContentWithKey } from "./gemini-client.ts";

export async function generateContent(parts: Array<Record<string, unknown>>, repair?: string) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured for Supabase Edge Functions.");
  return generateContentWithKey(parts, apiKey, repair);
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
