import { randomUUID } from "node:crypto";
import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type VendorDocumentKind = "id_document" | "selfie" | "bank_proof";
type PrivateDocumentKind = VendorDocumentKind | "driver_license";

const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const DOCUMENT_COLUMNS: Record<VendorDocumentKind, "id_doc_path" | "selfie_path" | "bank_proof_path"> = {
  id_document: "id_doc_path",
  selfie: "selfie_path",
  bank_proof: "bank_proof_path",
};

function hasExpectedSignature(buffer: Buffer, mime: string) {
  if (mime === "application/pdf") return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  if (mime === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mime === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

export function validateVendorPrivateDocument(kind: PrivateDocumentKind, buffer: Buffer, mime: string) {
  const extension = vendorDocumentExtension(kind, mime);
  if (!buffer.length || buffer.length > MAX_FILE_SIZE) throw new HttpError(400, "The file must be smaller than 8 MB.");
  if (!hasExpectedSignature(buffer, mime)) throw new HttpError(400, "The file contents do not match the selected file type.");
  return extension;
}

export function validateRestrictedCategoryDocument(buffer: Buffer, mime: string) {
  const extension = vendorDocumentExtension("id_document", mime);
  if (!buffer.length || buffer.length > MAX_FILE_SIZE) throw new HttpError(400, "The file must be smaller than 8 MB.");
  if (!hasExpectedSignature(buffer, mime)) throw new HttpError(400, "The file contents do not match the selected file type.");
  return extension;
}

function vendorDocumentExtension(kind: PrivateDocumentKind, mime: string) {
  const extension = MIME_EXTENSIONS[mime];
  if (!extension || (kind === "selfie" && mime === "application/pdf")) {
    throw new HttpError(400, kind === "selfie" ? "Upload a selfie as a JPEG, PNG, or WebP image." : "Upload a PDF, JPEG, PNG, or WebP file.");
  }
  return extension;
}

export async function prepareVendorPrivateDocumentUpload(vendorId: string, kind: VendorDocumentKind, mime: string, size: number) {
  const extension = vendorDocumentExtension(kind, mime);
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE_SIZE) throw new HttpError(400, "The file must be smaller than 8 MB.");
  const admin = supabaseAdmin();
  const path = `${vendorId}/compliance/${kind}/${randomUUID()}.${extension}`;
  const { data, error } = await admin.storage.from("vendor-private").createSignedUploadUrl(path);
  if (error) throw error;
  return { path: data.path, token: data.token };
}

export async function attachVendorPrivateDocument(vendorId: string, kind: VendorDocumentKind, path: string, buffer: Buffer, mime: string) {
  validateVendorPrivateDocument(kind, buffer, mime);
  const expectedPrefix = `${vendorId}/compliance/${kind}/`;
  if (!path.startsWith(expectedPrefix)) throw new HttpError(400, "That upload does not belong to this vendor or document type.");

  const admin = supabaseAdmin();
  const column = DOCUMENT_COLUMNS[kind];
  const { data: existing, error: existingError } = await admin.from("vendor_private")
    .select("id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", vendorId).maybeSingle();
  if (existingError) throw existingError;
  const oldPath = kind === "id_document" ? existing?.id_doc_path : kind === "selfie" ? existing?.selfie_path : existing?.bank_proof_path;
  const { error: saveError } = await admin.from("vendor_private").upsert({ vendor_id: vendorId, [column]: path }, { onConflict: "vendor_id" });
  if (saveError) {
    const { error: cleanupError } = await admin.storage.from("vendor-private").remove([path]);
    if (cleanupError) console.error("Could not remove an unreferenced vendor document upload.", cleanupError);
    throw saveError;
  }

  const { data: documents, error: documentsError } = await admin.from("vendor_private")
    .select("id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", vendorId).single();
  if (documentsError) throw documentsError;
  if (documents.id_doc_path && documents.selfie_path && documents.bank_proof_path) {
    const { error: deadlineError } = await admin.from("vendors").update({ compliance_documents_due_at: null }).eq("id", vendorId);
    if (deadlineError) throw deadlineError;
  }
  if (oldPath && oldPath !== path) {
    const { error: removeError } = await admin.storage.from("vendor-private").remove([oldPath]);
    if (removeError) console.error("Could not remove the replaced vendor document.", removeError);
  }
  return path;
}

export async function replaceVendorPrivateDocument(vendorId: string, kind: VendorDocumentKind, buffer: Buffer, mime: string) {
  const extension = validateVendorPrivateDocument(kind, buffer, mime);
  const path = `${vendorId}/compliance/${kind}/${randomUUID()}.${extension}`;
  const { error } = await supabaseAdmin().storage.from("vendor-private").upload(path, buffer, { contentType: mime, upsert: false });
  if (error) throw error;
  return attachVendorPrivateDocument(vendorId, kind, path, buffer, mime);
}

export async function signedVendorPrivateDocument(path: string | null, expiresIn = 60) {
  if (!path) return null;
  const { data, error } = await supabaseAdmin().storage.from("vendor-private").createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data.signedUrl;
}
