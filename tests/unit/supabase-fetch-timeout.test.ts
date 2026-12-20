import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout } from "@/lib/supabase/fetch-with-timeout";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchWithTimeout", () => {
  it("aborts an in-flight request when its operation signal expires", async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => (
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      })
    ));
    vi.stubGlobal("fetch", fetchMock);
    const operationController = new AbortController();

    const request = fetchWithTimeout("https://supabase.test/rest/v1/vendors", undefined, operationController.signal);
    operationController.abort(new Error("operation deadline reached"));

    await expect(request).rejects.toThrow("operation deadline reached");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
