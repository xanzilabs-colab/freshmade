import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/auth/native-oauth/start/route";

const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

afterEach(() => {
  if (originalSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
});

function nativeAuthorizeUrl(app: "customer" | "vendor" | "driver") {
  const callbackHost = app === "customer" ? "app" : app;
  const authorizeUrl = new URL("https://project.supabase.co/auth/v1/authorize");
  authorizeUrl.searchParams.set("provider", "google");
  authorizeUrl.searchParams.set("redirect_to", `https://${callbackHost}.getfetcha.co.za/auth/callback/${app}?app=${app}&native=1`);
  return authorizeUrl;
}

describe("native OAuth bootstrap", () => {
  it("sets app context in the browser before redirecting to Supabase", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    const authorizeUrl = nativeAuthorizeUrl("vendor");
    const requestUrl = new URL("https://itsfreshmade.vercel.app/auth/native-oauth/start");
    requestUrl.searchParams.set("app", "vendor");
    requestUrl.searchParams.set("authorize_url", authorizeUrl.toString());

    const response = await GET(new NextRequest(requestUrl));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(authorizeUrl.toString());
    const cookies = response.headers.get("set-cookie") ?? "";
    expect(cookies).toContain("fetcha-auth-app=vendor");
    expect(cookies).toContain("fetcha-auth-native=1");
    expect(cookies).toContain("HttpOnly");
  });

  it("rejects authorize URLs outside the configured Supabase project", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    const authorizeUrl = nativeAuthorizeUrl("customer");
    authorizeUrl.hostname = "attacker.example";
    const requestUrl = new URL("https://itsfreshmade.vercel.app/auth/native-oauth/start");
    requestUrl.searchParams.set("app", "customer");
    requestUrl.searchParams.set("authorize_url", authorizeUrl.toString());

    const response = await GET(new NextRequest(requestUrl));

    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
  });
});
