import { supabaseServer } from "@/lib/supabase/server";
import { withTimeout } from "@/lib/net/withTimeout";

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    const supabase = await supabaseServer();
    const { error } = await withTimeout(
      supabase.from("app_settings").select("key").limit(1),
      3000,
      "health",
    );
    const latency = Date.now() - started;
    const status = error ? "degraded" : latency > 1500 ? "slow" : "ok";
    return Response.json(
      { status, latency },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { status: "degraded", latency: Date.now() - started },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
