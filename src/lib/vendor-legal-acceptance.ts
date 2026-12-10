import "server-only";
import { createHash } from "node:crypto";
import { foodSafetyPolicy, vendorTerms } from "@/lib/vendor-legal-documents";

function sha256(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function vendorLegalDocumentHashes() {
  return {
    vendorTerms: sha256(vendorTerms),
    foodSafety: sha256(foodSafetyPolicy),
  };
}
