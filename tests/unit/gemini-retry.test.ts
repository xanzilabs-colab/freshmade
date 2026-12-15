import { afterEach, describe, expect, it, vi } from "vitest";
import { generateContent } from "../../supabase/functions/_shared/gemini";

describe("Gemini request resilience", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("retries a high-demand response, then falls back to the stable Flash model", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Deno", { env: { get: () => "test-api-key" } });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model currently experiencing high demand." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"index":0}' }] } }],
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = generateContent([{ text: "product details" }]);
    await vi.runAllTimersAsync();

    await expect(result).resolves.toBe('{"index":0}');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toContain("gemini-3.5-flash-lite");
    expect(String(fetchMock.mock.calls[2][0])).toContain("gemini-3.6-flash");
  });
});
