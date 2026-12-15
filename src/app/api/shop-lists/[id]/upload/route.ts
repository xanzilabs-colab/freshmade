import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  fileName: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive().max(8_388_608),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
});

const extensions: Record<z.infer<typeof Input>["mimeType"], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (list.status !== "draft") throw new HttpError(409, "Only a draft Shop List can accept an upload.");
    const path = `${user.id}/${id}/${randomUUID()}.${extensions[input.mimeType]}`;
    const { data: signed, error: signedError } = await admin.storage.from("shop-list-uploads")
      .createSignedUploadUrl(path);
    if (signedError || !signed) throw signedError ?? new Error("Could not start the list upload.");
    const { error: updateError } = await admin.from("shop_lists").update({
      source: "upload",
      upload_path: path,
    }).eq("id", id).eq("owner_id", user.id).eq("status", "draft");
    if (updateError) throw updateError;
    return Response.json({ path, token: signed.token, mimeType: input.mimeType });
  } catch (error) {
    return toResponse(error);
  }
}
