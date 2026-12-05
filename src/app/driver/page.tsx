import { hasSupabaseEnv } from "@/lib/env";
import { DriverBoard } from "@/components/driver/driver-board";

export const dynamic = "force-dynamic";
export default function DriverPage() {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-black">Configure Supabase</h1></main>;
  return <DriverBoard />;
}
