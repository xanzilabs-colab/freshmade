import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("toggle"), usesOwnDrivers: z.boolean() }),
  z.object({ action: z.literal("review"), driverId: z.string().uuid(), approve: z.boolean() }),
]);

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const { data: store, error: storeError } = await admin.from("vendors")
      .select("store_code,uses_own_drivers").eq("id", vendor.id).single();
    if (storeError) throw storeError;
    const { data: rows, error: rowsError } = await admin.from("store_drivers")
      .select("driver_id,status,created_at").eq("vendor_id", vendor.id).order("created_at", { ascending: false });
    if (rowsError) throw rowsError;
    const driverIds = (rows ?? []).map((row) => row.driver_id);
    const { data: profiles, error: profilesError } = driverIds.length
      ? await admin.from("profiles").select("id,full_name,phone_e164").in("id", driverIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const names = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    return Response.json({
      storeCode: store.store_code,
      usesOwnDrivers: store.uses_own_drivers,
      approvedCount: (rows ?? []).filter((row) => row.status === "approved").length,
      drivers: (rows ?? []).map((row) => ({
        driverId: row.driver_id,
        status: row.status,
        name: names.get(row.driver_id)?.full_name ?? names.get(row.driver_id)?.phone_e164 ?? "Driver",
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "toggle") {
      const { error } = await admin.from("vendors")
        .update({ uses_own_drivers: input.usesOwnDrivers })
        .eq("id", vendor.id);
      if (error) throw error;
      return Response.json({ saved: true });
    }
    const { error } = await admin.rpc("review_store_driver", {
      p_driver: input.driverId,
      p_approve: input.approve,
    });
    if (error?.message.includes("Not allowed")) throw new HttpError(403, "You cannot review this driver.");
    if (error) throw error;
    return Response.json({ reviewed: true });
  } catch (error) {
    return toResponse(error);
  }
}
