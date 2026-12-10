import Link from "next/link";
import type { VendorLegalDocument } from "@/lib/vendor-legal-documents";

export function VendorLegalDocumentPage({ document }: { document: VendorLegalDocument }) {
  return <main className="vendor-page vendor-legal-page">
    <Link className="vendor-legal-back" href="/vendor">‹ Back to vendor dashboard</Link>
    <article className="card vendor-legal-article">
      <p className="vendor-legal-eyebrow">FRESHMADE VENDOR POLICY</p>
      <h1>{document.title}</h1>
      <p className="vendor-legal-intro">Please read this document carefully. Your acceptance is recorded in your vendor account.</p>
      {document.sections.map((section) => <section key={section.heading}>
        <h2>{section.heading}</h2>
        {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </section>)}
    </article>
  </main>;
}
