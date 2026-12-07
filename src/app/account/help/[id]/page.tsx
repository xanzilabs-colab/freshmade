import { SupportThread } from "@/components/support/support-portal";

export default async function CustomerHelpThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="customer-app"><SupportThread role="customer" basePath="/account/help" ticketId={id} /></div>;
}
