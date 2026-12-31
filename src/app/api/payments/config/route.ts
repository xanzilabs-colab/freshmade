import { NextResponse } from "next/server";
import { onlyPayShapEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { onlyPayShap: onlyPayShapEnabled() },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
