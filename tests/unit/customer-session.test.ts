import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  refreshSession: vi.fn(),
  signInAnonymously: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  supabaseBrowser: () => ({
    auth: {
      getSession: mocks.getSession,
      refreshSession: mocks.refreshSession,
      signInAnonymously: mocks.signInAnonymously,
      signOut: mocks.signOut,
    },
  }),
}));

import { ensureCustomerSession } from "@/lib/customer-session";

describe("customer session recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ role: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "existing-customer" } } },
      error: null,
    });
    mocks.refreshSession.mockResolvedValue({ data: { session: null }, error: null });
    mocks.signInAnonymously.mockResolvedValue({ error: null });
    mocks.signOut.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preserves an existing session when its customer profile cannot be verified", async () => {
    await expect(ensureCustomerSession()).rejects.toThrow("customer profile could not be verified");
    expect(mocks.signInAnonymously).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("still creates a guest session when no session exists", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });

    await expect(ensureCustomerSession()).resolves.toBeUndefined();
    expect(mocks.signInAnonymously).toHaveBeenCalledOnce();
  });
});
