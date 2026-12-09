import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getDriverWallet } from "@/lib/driver-wallet";
import { zar } from "@/lib/money";
import { BankAccountForm } from "@/components/payout/bank-account-form";
import { PayoutRequest } from "@/components/vendor/payout-request";
import { isPaystackTestMode } from "@/lib/payments";

export const dynamic = "force-dynamic";

export default async function DriverEarningsPage() {
  const user = await requireRole("driver");
  const { data: profile, error } = await supabaseAdmin().from("driver_profiles")
    .select("is_demo").eq("user_id", user.id).single();
  if (error) throw error;
  const wallet = await getDriverWallet(user.id, profile.is_demo);
  const paystackTestMode = isPaystackTestMode();

  return <main className="driver-main"><div className="driver-page">
    <h1 className="driver-h1">Earnings</h1>
    <p className="driver-sub">Your delivery wallet and recent activity.</p>
    <section className="driver-hero">
      <small className="driver-hero-label">{profile.is_demo ? "DEMO ONLY · NOT WITHDRAWABLE" : "AVAILABLE TO REQUEST"}</small>
      <div className="driver-big">{zar(wallet.available_cents)}</div>
      <div className="driver-hero-row">
        <div className="driver-hero-stat"><b>{wallet.entries.filter((entry) => entry.status === "available").length}</b><span>Completed</span></div>
        <div className="driver-hero-stat"><b>{zar(wallet.pending_cents)}</b><span>Pending</span></div>
        <div className="driver-hero-stat"><b>{wallet.entries.length}</b><span>Entries</span></div>
      </div>
    </section>
    <p className="driver-notice">{profile.is_demo
      ? "These are fictional delivery estimates for demonstration only. They are not real earnings and cannot be withdrawn."
      : paystackTestMode
        ? "Paystack test mode is active. Test payments exercise order flow but do not create real delivery earnings. Only deliveries paid with live payments can earn; past test deliveries remain excluded."
      : "Your delivery fee is credited to your wallet when a paid delivery is completed. Save your bank details and request a payout once your available balance reaches R50."}</p>
    {!profile.is_demo && <><BankAccountForm endpoint="/api/driver/bank" /><PayoutRequest audience="driver" /></>}
    <section className="driver-section">
      <div className="driver-section-heading"><h2>Earning activity</h2><span>{wallet.entries.length} entries</span></div>
      {wallet.entries.length ? <div className="driver-card">{wallet.entries.map((entry) => <article className="driver-list-row" key={entry.id}>
        <div><b>{entry.order_id ? `Order #${entry.order_number ?? entry.order_id.slice(0, 8)}` : "Payout"}</b><small>{entry.memo}</small><small>{entry.status} · {new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.created_at))}</small></div>
        <span>{zar(entry.amount_cents)}</span>
      </article>)}</div> : <div className="driver-card driver-empty"><span className="driver-empty-icon">R</span><h3>No earnings activity yet</h3><p>Completed delivery wallet entries will appear here.</p></div>}
    </section>
  </div></main>;
}
