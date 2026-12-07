import { z } from "zod";
import { randomUUID } from "node:crypto";
import { HttpError, toResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { AttachmentMime, supportActor, supportSettingNumber } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  fileName: z.string().trim().min(1).max(200),
  size: z.number().int().positive(),
  currentCount: z.number().int().min(0).max(4),
});

export async function POST(request: Request) {
  try {
    const actor = await supportActor();
    const input = Input.parse(await request.json());
    const extension = input.fileName.split(".").pop()?.toLowerCase() ?? "";
    const mime = AttachmentMime[extension as keyof typeof AttachmentMime];
    if (!mime) throw new HttpError(400, "Only JPEG, PNG, WebP and PDF files are allowed.");
    const settings = await getSettings();
    const maxFile = supportSettingNumber(settings, "support_max_file_mb", 5) * 1024 * 1024;
    const maxFiles = supportSettingNumber(settings, "support_max_files", 4);
    if (input.size > maxFile) throw new HttpError(400, `Each file must be ${maxFile / (1024 * 1024)} MB or smaller.`);
    if (input.currentCount >= maxFiles) throw new HttpError(400, `You can attach up to ${maxFiles} files.`);

    const bucket = supabaseAdmin().storage.from("support-files");
    const { data: files, error: listError } = await bucket.list(actor.userId, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
    if (listError) throw listError;
    const cutoff = Date.now() - 86_400_000;
    const uploadsToday = (files ?? []).filter((file) => file.created_at && Date.parse(file.created_at) >= cutoff).length;
    const dailyLimit = supportSettingNumber(settings, "support_uploads_per_day", 30);
    if (uploadsToday >= dailyLimit) throw new HttpError(429, "Too many uploads today.");

    const path = `${actor.userId}/${randomUUID()}.${extension}`;
    const { data, error } = await bucket.createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("Could not start the upload.");
    return Response.json({ path, token: data.token, mime });
  } catch (error) {
    return toResponse(error);
  }
}
