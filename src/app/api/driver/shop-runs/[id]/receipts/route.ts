import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const UploadInput = z.object({
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z.number().int().positive().max(8_388_608),
});
const ReceiptInput = z.object({
  path: z.string().min(1).max(500),
  shopName: z.string().trim().min(1).max(160),
  fileName: z.string().trim().min(1).max(255),
  totalCents: z.number().int().min(0).max(2_147_483_647),
});
const extension: Record<z.infer<typeof UploadInput>["mimeType"], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

async function getRun(id: string, driverId: string) {
  const { data, error } = await supabaseAdmin().from("shop_runs")
    .select("id,status,mode").eq("id", id).eq("driver_id", driverId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Shop Run not found.");
  if (data.status !== "shopping") throw new HttpError(409, "Till receipts can only be added while shopping.");
  return data;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { id } = await params;
    const input = UploadInput.parse(await request.json());
    const run = await getRun(id, user.id);
    if (run.mode !== "in_store") throw new HttpError(409, "Till-slip photos are for in-store Shop Runs.");
    const path = `${id}/receipts/${randomUUID()}.${extension[input.mimeType]}`;
    const { data, error } = await supabaseAdmin().storage.from("shop-run-photos").createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("Could not start receipt upload.");
    return Response.json({ path, token: data.token, mimeType: input.mimeType });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { id } = await params;
    const input = ReceiptInput.parse(await request.json());
    await getRun(id, user.id);
    if (!input.path.startsWith(`${id}/receipts/`)) throw new HttpError(400, "Receipt path does not belong to this Shop Run.");
    const { data: file, error: fileError } = await supabaseAdmin().storage.from("shop-run-photos").createSignedUrl(input.path, 60);
    if (fileError || !file?.signedUrl) throw new HttpError(400, "Upload the receipt photo before saving it.");
    const fileName = input.fileName
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .split(/[\\/]/)
      .pop()
      ?.trim();
    if (!fileName) throw new HttpError(400, "Enter a valid receipt file name.");
    const { data, error } = await supabaseAdmin().from("shop_run_receipts").insert({
      run_id: id,
      shop_name: input.shopName,
      file_name: fileName,
      total_cents: input.totalCents,
      photo_path: input.path,
      uploaded_by: user.id,
    }).select("id,file_name,shop_name,total_cents,uploaded_at").single();
    if (error) throw error;
    return Response.json({ receipt: data });
  } catch (error) {
    return toResponse(error);
  }
}
