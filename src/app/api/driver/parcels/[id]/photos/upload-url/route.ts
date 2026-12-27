import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Input = z.object({
  fileName: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive().max(5_242_880),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { id } = await params;
    const parcelId = z.string().uuid().parse(id);
    const input = Input.parse(await request.json());
    const extension = input.fileName.split(".").pop()?.toLowerCase();
    const mime = extension === "jpg" || extension === "jpeg"
      ? "image/jpeg"
      : extension === "png"
        ? "image/png"
        : extension === "webp"
          ? "image/webp"
          : null;
    if (!mime) throw new HttpError(400, "Parcel photos must be JPEG, PNG or WebP.");

    const admin = supabaseAdmin();
    const { data: parcel, error: parcelError } = await admin.from("parcel_deliveries")
      .select("id,status")
      .eq("id", parcelId)
      .eq("driver_id", user.id)
      .maybeSingle();
    if (parcelError) throw parcelError;
    if (!parcel) throw new HttpError(404, "Parcel not found.");
    if (parcel.status !== "assigned") throw new HttpError(409, "Pickup photos can only be uploaded before confirming collection.");

    const path = `${user.id}/${parcelId}/pickup/${randomUUID()}.${extension}`;
    const { data, error } = await admin.storage.from("parcel-images").createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("Could not start the pickup photo upload.");
    return Response.json({ path: data.path, token: data.token, mime });
  } catch (error) {
    return toResponse(error);
  }
}
