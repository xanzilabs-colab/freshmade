import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  supabaseAdmin: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { POST } from "@/app/api/market/engagement/route";

describe("market listing engagement API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ data: 1, error: null });
    mocks.supabaseAdmin.mockReturnValue({ rpc: mocks.rpc });
  });

  it("maps API event fields to the snake-case SQL record shape", async () => {
    const sessionId = "1bda36d4-0b15-44aa-90a0-81d2e6d9d506";
    const entityId = "a41e6fb9-8675-46ce-86ee-58da82a97dce";
    const request = new Request("https://app.getfetcha.co.za/api/market/engagement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        events: [{ entityType: "vendor", entityId, eventType: "view" }],
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("record_market_listing_engagement", {
      p_session_id: sessionId,
      p_events: [{ entity_type: "vendor", entity_id: entityId, event_type: "view" }],
    });
  });
});
