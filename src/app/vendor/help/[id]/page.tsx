import { SupportThread } from "@/components/support/support-portal";

export default async function VendorHelpThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupportThread role="vendor" basePath="/vendor/help" ticketId={id} />;
}
