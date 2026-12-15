import { generateJson } from "../_shared/gemini.ts";
import { parsePrompt, validateParsedItems } from "./prompt.ts";
import { preflight, requireCustomer, respond, statusForError } from "../_shared/http.ts";

type Input = { listId?: unknown; text?: unknown; uploadPath?: unknown; mimeType?: unknown };

Deno.serve(async (request) => {
  const preflightResponse = preflight(request);
  if (preflightResponse) return preflightResponse;
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  try {
    const input = await request.json() as Input;
    if (typeof input.listId !== "string") return respond({ error: "A list is required." }, 400);
    const { admin, user } = await requireCustomer(request, input.listId, true);
    let parts: Array<Record<string, unknown>>;
    if (typeof input.text === "string" && input.text.trim()) {
      if (input.text.length > 15_000) return respond({ error: "Pasted lists must be 15,000 characters or less." }, 400);
      parts = [{ text: `${parsePrompt}\n\nRead this shopping list:\n${input.text.trim()}` }];
    } else {
      if (typeof input.uploadPath !== "string" || !input.uploadPath.startsWith(`${user.id}/${input.listId}/`)) {
        return respond({ error: "Upload this list file before parsing it." }, 400);
      }
      const { data: list, error: listError } = await admin.from("shop_lists")
        .select("upload_path").eq("id", input.listId).eq("owner_id", user.id).single();
      if (listError) throw listError;
      if (list.upload_path !== input.uploadPath) return respond({ error: "This file is not attached to your list." }, 403);
      const { data: file, error: downloadError } = await admin.storage.from("shop-list-uploads").download(input.uploadPath);
      if (downloadError || !file) throw downloadError ?? new Error("Could not read the uploaded list.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      const mimeType = typeof input.mimeType === "string" ? input.mimeType : file.type;
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mimeType)) {
        return respond({ error: "Upload a JPEG, PNG, WebP or PDF list." }, 400);
      }
      parts = [
        { text: parsePrompt },
        { inline_data: { mime_type: mimeType, data: btoa(binary) } },
      ];
    }
    const items = await generateJson(parts, validateParsedItems);
    return respond({ items });
  } catch (error) {
    const status = statusForError(error);
    return respond({ error: error instanceof Error ? error.message : "Could not read this list. You can enter items manually." }, status);
  }
});
