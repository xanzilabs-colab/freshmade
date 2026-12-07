import { SupportThread } from "@/components/support/support-portal";

export default async function DriverHelpThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupportThread role="driver" basePath="/driver/help" ticketId={id} />;
}
