const MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"] as const;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRIES_PER_MODEL = 1;
const MAX_RETRY_DELAY_MS = 5_000;

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  error?: { message?: string };
};

type FallbackKeys = {
  gemini?: string;
  openRouter?: string;
  groq?: string;
};

type FallbackProvider = {
  name: "OpenRouter" | "Groq";
  endpoint: string;
  model: string;
  apiKey: string;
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

async function requestGeminiModel(
  parts: Array<Record<string, unknown>>,
  apiKey: string,
  model: string,
  repair: string | undefined,
  fetcher: typeof fetch,
): Promise<string> {
  const response = await fetcher(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
        contents: [{ parts: [...parts, ...(repair ? [{ text: repair }] : [])] }],
      }),
    },
  );
  const result = await response.json() as GeminiResponse;
  if (!response.ok) throw new Error(result.error?.message ?? `Gemini request failed (${response.status}).`);
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty response.");
  return text;
}

function fallbackProviders(keys: FallbackKeys): FallbackProvider[] {
  return [
    ...(keys.openRouter ? [{
      name: "OpenRouter" as const,
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: "openai/gpt-6-luna",
      apiKey: keys.openRouter,
    }] : []),
    ...(keys.groq ? [{
      name: "Groq" as const,
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      model: "openai/gpt-oss-120b",
      apiKey: keys.groq,
    }] : []),
  ];
}

function fallbackContent(
  parts: Array<Record<string, unknown>>,
  repair: string | undefined,
  provider: FallbackProvider,
): string | Array<Record<string, unknown>> {
  const content: Array<Record<string, unknown>> = [];
  for (const part of [...parts, ...(repair ? [{ text: repair }] : [])]) {
    if (typeof part.text === "string") {
      content.push({ type: "text", text: part.text });
      continue;
    }

    const inlineData = part.inline_data;
    if (!inlineData || typeof inlineData !== "object" || Array.isArray(inlineData)) continue;
    const media = inlineData as Record<string, unknown>;
    if (typeof media.mime_type !== "string" || typeof media.data !== "string") {
      throw new Error("The uploaded file could not be sent to an AI fallback provider.");
    }
    if (media.mime_type.startsWith("image/")) {
      if (provider.name === "Groq") throw new Error("The configured Groq fallback model does not accept image inputs.");
      content.push({ type: "image_url", image_url: { url: `data:${media.mime_type};base64,${media.data}` } });
      continue;
    }
    if (media.mime_type === "application/pdf") {
      if (provider.name === "Groq") throw new Error("The configured Groq fallback model does not accept PDF inputs.");
      content.push({
        type: "file",
        file: { filename: "shopping-list.pdf", file_data: `data:application/pdf;base64,${media.data}` },
      });
      continue;
    }
    throw new Error(`${provider.name} cannot process ${media.mime_type} inputs.`);
  }
  if (!content.length) throw new Error(`${provider.name} received no supported prompt content.`);
  if (content.every((part) => part.type === "text")) {
    return content.map((part) => part.text as string).join("\n\n");
  }
  return content;
}

async function requestFallbackProvider(
  provider: FallbackProvider,
  parts: Array<Record<string, unknown>>,
  repair: string | undefined,
  fetcher: typeof fetch,
): Promise<string> {
  const response = await fetcher(provider.endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json",
      ...(provider.name === "OpenRouter" ? { "X-Title": "Fetcha Shop Lists" } : {}),
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [{ role: "user", content: fallbackContent(parts, repair, provider) }],
      temperature: 0,
      max_tokens: 2_048,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(`${provider.name} returned HTTP ${response.status}: ${result.error?.message ?? "request failed"}`);
  }
  const responseContent = result.choices?.[0]?.message?.content;
  const text = typeof responseContent === "string"
    ? responseContent.trim()
    : Array.isArray(responseContent)
      ? responseContent.map((part) => part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : "").join("").trim()
      : "";
  if (!text) throw new Error(`${provider.name} returned no response content.`);
  return text;
}

export async function generateContentWithFallback(
  parts: Array<Record<string, unknown>>,
  keys: FallbackKeys,
  repair?: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const providers = fallbackProviders(keys);
  if (keys.gemini && !providers.length) return generateContentWithKey(parts, keys.gemini, repair, fetcher);
  if (!keys.gemini && !providers.length) {
    throw new Error("Configure GEMINI_API_KEY, OPENROUTER_API_KEY, or GROQ_API_KEY for Shop List AI.");
  }

  const failures: string[] = [];
  if (keys.gemini) {
    try {
      return await requestGeminiModel(parts, keys.gemini, MODELS[0], repair, fetcher);
    } catch (error) {
      failures.push(`Gemini: ${error instanceof Error ? error.message : "request failed"}`);
    }
  }
  for (const provider of providers) {
    try {
      return await requestFallbackProvider(provider, parts, repair, fetcher);
    } catch (error) {
      failures.push(`${provider.name}: ${error instanceof Error ? error.message : "request failed"}`);
    }
  }
  throw new Error(`All configured Shop List AI providers failed. ${failures.join(" ")}`);
}
