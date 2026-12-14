import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  fileName: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive().max(5_242_880),
});

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Sign in to your customer account before uploading parcel photos.");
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
    const path = `${user.id}/${randomUUID()}.${extension}`;
    const { data, error } = await supabaseAdmin().storage.from("parcel-images").createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("Could not start the parcel photo upload.");
    return Response.json({ path: data.path, token: data.token, mime });
  } catch (error) {
    return toResponse(error);
  }
}
