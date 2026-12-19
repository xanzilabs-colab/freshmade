import { afterEach, describe, expect, it, vi } from "vitest";
import { generateContentWithFallback, generateContentWithKey } from "../../supabase/functions/_shared/gemini-client";

describe("Gemini request resilience", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("retries a high-demand response, then falls back to the stable Flash model", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"index":0}' }] } }],
      }), { status: 200 }));

    const result = generateContentWithKey([{ text: "product details" }], "test-api-key", undefined, fetchMock);
    await vi.runAllTimersAsync();

    await expect(result).resolves.toBe('{"index":0}');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toContain("gemini-3.5-flash-lite");
    expect(String(fetchMock.mock.calls[2][0])).toContain("gemini-3.6-flash");
  });
});

describe("Shop List AI provider fallback", () => {
  it("uses OpenRouter immediately when Gemini reports high demand", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: '{"index":0}' } }],
      }), { status: 200 }));

    await expect(generateContentWithFallback(
      [{ text: "product details" }],
      { gemini: "gemini-key", openRouter: "openrouter-key", groq: "groq-key" },
      undefined,
      fetchMock,
    )).resolves.toBe('{"index":0}');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("generativelanguage.googleapis.com");
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://openrouter.ai/api/v1/chat/completions");
  });

  it("tries Groq immediately when OpenRouter is also unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Provider unavailable." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: '{"product_id":null,"confidence":0}' } }],
      }), { status: 200 }));

    await expect(generateContentWithFallback(
      [{ text: "match this item" }],
      { gemini: "gemini-key", openRouter: "openrouter-key", groq: "groq-key" },
      undefined,
      fetchMock,
    )).resolves.toBe('{"product_id":null,"confidence":0}');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toBe("https://api.groq.com/openai/v1/chat/completions");
  });

  it("passes uploaded photos to the OpenRouter fallback", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: '{"items":[]}' } }],
      }), { status: 200 }));

    await generateContentWithFallback(
      [{ text: "Read this list." }, { inline_data: { mime_type: "image/png", data: "aGVsbG8=" } }],
      { gemini: "gemini-key", openRouter: "openrouter-key" },
      undefined,
      fetchMock,
    );

    const request = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ content: Array<{ type: string; image_url?: { url?: string } }> }>;
    };
    expect(request.messages[0].content[1]).toMatchObject({
      type: "image_url",
      image_url: { url: "data:image/png;base64,aGVsbG8=" },
    });
  });
});
