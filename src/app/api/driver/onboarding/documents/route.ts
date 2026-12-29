import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { randomUUID } from "node:crypto";

const Input = z.object({
  kind: z.enum(["id_document", "driver_license"]),
  mime: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().positive().max(8 * 1024 * 1024),
});

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    await requireManualDriver(user.id);
    const input = Input.parse(await request.json());
    const documentType = input.kind === "id_document" ? "id" : "license";
    const path = `${user.id}/driver-onboarding/${documentType}/${randomUUID()}.${input.mime === "application/pdf" ? "pdf" : input.mime === "image/jpeg" ? "jpg" : input.mime === "image/png" ? "png" : "webp"}`;
    const { data, error } = await supabaseAdmin().storage.from("vendor-private").createSignedUploadUrl(path);
    if (error) throw error;
    return Response.json({ path: data.path, token: data.token, kind: input.kind });
  } catch (error) { return toResponse(error); }
}

async function requireManualDriver(driverId: string) {
  const status = await supabaseAdmin().from("driver_profiles")
    .select("manually_onboarded").eq("user_id", driverId).single();
  if (status.error) throw status.error;
  if (!status.data.manually_onboarded) throw new HttpError(403, "This account does not use manual driver onboarding.");
}
