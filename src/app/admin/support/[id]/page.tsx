import { AdminSupportDetail } from "../support-detail";

export default async function AdminSupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="admin-main">
    <AdminSupportDetail ticketId={id} />
  </main>;
}
