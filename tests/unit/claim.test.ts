import { beforeEach, describe, expect, it, vi } from "vitest";
import { completeClaim, createClaimLink } from "@/lib/claim";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  supabaseServer: vi.fn(),
  from: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: mocks.supabaseServer }));

type QueryResult = { data?: unknown; error?: unknown };
type Query = {
  select: (...args: unknown[]) => Query;
  eq: (...args: unknown[]) => Query;
  is: (...args: unknown[]) => Query;
  insert: (value: unknown) => Query;
  update: (value: unknown) => Query;
  maybeSingle: () => Promise<QueryResult>;
  then: (
    resolve: (value: QueryResult) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise<unknown>;
};

function makeQuery(result: QueryResult, callbacks: {
  onInsert?: (value: unknown) => void;
  onUpdate?: (value: unknown) => void;
} = {}) {
  const query: Query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    is: vi.fn(() => query),
    insert: vi.fn((value: unknown) => {
      callbacks.onInsert?.(value);
      return query;
    }),
    update: vi.fn((value: unknown) => {
      callbacks.onUpdate?.(value);
      return query;
    }),
    maybeSingle: vi.fn(async () => result),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.supabaseAdmin.mockReturnValue({
    from: mocks.from,
    auth: { admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser, generateLink: mocks.generateLink } },
  });
  mocks.supabaseServer.mockResolvedValue({ auth: { verifyOtp: mocks.verifyOtp } });
  mocks.createUser.mockResolvedValue({ data: { user: { id: "vendor-user" } }, error: null });
  mocks.deleteUser.mockResolvedValue({ error: null });
  mocks.generateLink.mockResolvedValue({ data: { properties: { hashed_token: "magic-token" } }, error: null });
  mocks.verifyOtp.mockResolvedValue({ error: null });
});

describe("vendor WhatsApp claim links", () => {
  it("uses the vendor portal host rather than the generic app URL", async () => {
    let inserted: unknown;
    mocks.from.mockReturnValue(makeQuery({ error: null }, { onInsert: (value) => { inserted = value; } }));

    const link = await createClaimLink("vendor-1", "+27815918802");

    expect(link).toMatch(/^https:\/\/vendor\.getfetcha\.co\.za\/vendor\/claim\/[A-Za-z0-9_-]+$/);
    expect(inserted).toEqual(expect.objectContaining({
      vendor_id: "vendor-1",
      phone_e164: "+27815918802",
      purpose: "claim",
    }));
  });

  it("claims a WhatsApp-onboarded vendor without stealing a customer's unique phone number", async () => {
    let profileUpdate: unknown;
    const claimResult = {
      data: {
        vendor_id: "vendor-1",
        phone_e164: "+27815918802",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        used_at: null,
        vendors: { id: "vendor-1", business_name: "Test Shop", email: null, owner_id: null },
      },
      error: null,
    };
    const calls: Record<string, number> = {};
    mocks.from.mockImplementation((table: string) => {
      calls[table] = (calls[table] ?? 0) + 1;
      if (table === "vendor_claim_tokens") {
        return makeQuery(calls[table] === 1 ? claimResult : { error: null });
      }
      if (table === "profiles") {
        return makeQuery(calls[table] === 1
          ? { data: { id: "customer-user" }, error: null }
          : { error: null }, {
          onUpdate: (value) => { profileUpdate = value; },
        });
      }
      return makeQuery({ data: { id: "vendor-1" }, error: null });
    });

    await completeClaim("claim-token");

    expect(profileUpdate).toEqual(expect.objectContaining({
      role: "vendor",
      phone_e164: null,
      phone_verified: true,
    }));
    expect(mocks.createUser).toHaveBeenCalledOnce();
    expect(mocks.verifyOtp).toHaveBeenCalledOnce();
  });
});
