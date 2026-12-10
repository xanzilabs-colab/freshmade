import type { Metadata } from "next";
import { VendorLegalDocumentPage } from "@/components/vendor/vendor-legal-document-page";
import { foodSafetyPolicy } from "@/lib/vendor-legal-documents";

export const metadata: Metadata = { title: "Food Safety Policy | FreshMade" };

export default function FoodSafetyPage() {
  return <VendorLegalDocumentPage document={foodSafetyPolicy} />;
}
