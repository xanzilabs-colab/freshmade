const MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"] as const;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRIES_PER_MODEL = 1;
const MAX_RETRY_DELAY_MS = 5_000;

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  error?: { message?: string };
};

function retryDelayMs(retryAfter: string | null, attempt: number): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1_000, MAX_RETRY_DELAY_MS);
    }
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) {
      return Math.min(Math.max(retryAt - Date.now(), 0), MAX_RETRY_DELAY_MS);
    }
  }
  return Math.min(500 * 2 ** attempt, MAX_RETRY_DELAY_MS);
}

export async function generateContentWithKey(
  parts: Array<Record<string, unknown>>,
  apiKey: string,
  repair?: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const body = JSON.stringify({
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
    contents: [{ parts: [...parts, ...(repair ? [{ text: repair }] : [])] }],
  });
  let lastError = "Gemini could not process this request.";

  for (const model of MODELS) {
    for (let attempt = 0; attempt <= RETRIES_PER_MODEL; attempt += 1) {
      let response: Response;
      try {
        response = await fetcher(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          },
        );
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Gemini request failed.";
        if (attempt < RETRIES_PER_MODEL) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs(null, attempt)));
          continue;
        }
        break;
      }

      const result = await response.json() as GeminiResponse;
      if (response.ok) {
        const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
        if (!text) throw new Error("Gemini returned an empty response.");
        return text;
      }

      lastError = result.error?.message ?? `Gemini request failed (${response.status}).`;
      if (!RETRYABLE_STATUSES.has(response.status)) throw new Error(lastError);
      if (attempt < RETRIES_PER_MODEL) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs(response.headers.get("Retry-After"), attempt)));
      }
    }
  }

  throw new Error(lastError);
}
