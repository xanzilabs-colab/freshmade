import type { Metadata } from "next";
import { VendorLegalDocumentPage } from "@/components/vendor/vendor-legal-document-page";
import { vendorTerms } from "@/lib/vendor-legal-documents";

export const metadata: Metadata = { title: "Vendor Terms of Use | FreshMade" };

export default function VendorTermsPage() {
  return <VendorLegalDocumentPage document={vendorTerms} />;
}
