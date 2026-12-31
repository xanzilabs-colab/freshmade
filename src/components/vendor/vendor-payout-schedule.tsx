"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";

type Frequency = "weekly" | "monthly";
type Schedule = {
  vendor_id: string;
  frequency: Frequency;
  weekly_day: number | null;
  monthly_day: number | null;
  enabled: boolean;
  next_run_at: string;
  last_attempt_at: string | null;
  last_request_id: string | null;
  last_result: "requested" | "no_balance" | "bank_details_required" | "vendor_inactive" | "not_eligible" | null;
};
type ScheduleResponse = {
  schedule: Schedule | null;
  bankDetailsSaved: boolean;
  payoutsDisabled?: boolean;
  eligible: boolean;
  eligibleAt: string | null;
  reason: string | null;
  error?: string;
};

const weekdays = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

const lastResultText: Record<NonNullable<Schedule["last_result"]>, string> = {
  requested: "A payout request was created and is waiting for admin approval.",
  no_balance: "No available earnings were ready on the scheduled date. The next date is still scheduled.",
  bank_details_required: "Add payout bank details before the next scheduled date.",
  vendor_inactive: "The shop was not active on the scheduled date. The next date is still scheduled.",
  not_eligible: "The shop did not meet the operating-age requirement on the scheduled date.",
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

export function VendorPayoutSchedule() {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [eligible, setEligible] = useState(false);
  const [eligibleAt, setEligibleAt] = useState<string | null>(null);
  const [bankDetailsSaved, setBankDetailsSaved] = useState(false);
  const [reason, setReason] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("weekly");
  const [weeklyDay, setWeeklyDay] = useState(5);
  const [monthlyDay, setMonthlyDay] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [payoutsDisabled, setPayoutsDisabled] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/vendor/wallet/schedule", { cache: "no-store" });
      const body = await response.json() as ScheduleResponse;
      if (!response.ok) throw new Error(body.error ?? "Could not load your payout schedule.");
      setSchedule(body.schedule);
      setEligible(body.eligible);
      setEligibleAt(body.eligibleAt);
      setBankDetailsSaved(body.bankDetailsSaved);
      setReason(body.reason ?? "");
      setPayoutsDisabled(body.payoutsDisabled === true);
      if (body.schedule) {
        setFrequency(body.schedule.frequency);
        if (body.schedule.weekly_day) setWeeklyDay(body.schedule.weekly_day);
        if (body.schedule.monthly_day) setMonthlyDay(body.schedule.monthly_day);
      }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your payout schedule.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/wallet/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(frequency === "weekly" ? { frequency, weeklyDay } : { frequency, monthlyDay }),
      });
      const body = await response.json() as { schedule?: Schedule; error?: string };
      if (!response.ok || !body.schedule) throw new Error(body.error ?? "Could not save your payout schedule.");
      setSchedule(body.schedule);
      setMessage("Payout schedule saved. Requests will still need admin approval.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your payout schedule.");
    } finally {
      setSaving(false);
    }
  }

  async function disable() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/wallet/schedule", { method: "DELETE" });
      const body = await response.json() as { schedule?: Schedule | null; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not pause your payout schedule.");
      setSchedule(body.schedule ?? null);
      setMessage("Automatic payout requests are paused.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not pause your payout schedule.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="card mt-6 p-4 sm:p-5" aria-labelledby="vendor-payout-schedule-heading">
    <h2 id="vendor-payout-schedule-heading" className="text-xl font-extrabold">Scheduled payouts</h2>
    {payoutsDisabled && <p className="mt-3 rounded-xl bg-[var(--warning-bg)] p-3 text-sm">Scheduled vendor payouts are disabled in PayShap-only mode.</p>}
    <p className="mt-1 text-sm text-[var(--text-2)]">Choose when Fetcha should create a request for your available earnings. Every request still needs admin approval; this does not transfer money automatically.</p>
    {error && <p className="mt-3 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mt-3 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    {loading ? <Loader size={36} label="Loading payout schedule…" className="fm-loader--block" /> : <>
      {!eligible && <p className="mt-4 rounded-xl bg-[var(--bg)] p-3 text-sm text-[var(--text-2)]">
        {reason} {eligibleAt && Date.parse(eligibleAt) > Date.now() && <>Available from <b>{dateLabel(eligibleAt)}</b>.</>}
      </p>}
      {eligible && !bankDetailsSaved && <p className="mt-4 rounded-xl bg-[var(--bg)] p-3 text-sm text-[var(--text-2)]">Save your payout bank details before setting a schedule.</p>}
      {schedule?.enabled && <p className="mt-4 rounded-xl bg-[var(--bg)] p-3 text-sm">
        Next request: <b>{dateLabel(schedule.next_run_at)}</b>
        {schedule.last_attempt_at && schedule.last_result && <span className="mt-1 block text-[var(--text-2)]">{lastResultText[schedule.last_result]}</span>}
      </p>}
      {!payoutsDisabled && <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event)}>
        <label className="text-sm font-bold">Frequency
          <select className="field mt-1" value={frequency} onChange={(event) => setFrequency(event.target.value as Frequency)} disabled={!eligible || saving}>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
          </select>
        </label>
        {frequency === "weekly"
          ? <label className="text-sm font-bold">Day of the week
            <select className="field mt-1" value={weeklyDay} onChange={(event) => setWeeklyDay(Number(event.target.value))} disabled={!eligible || saving}>
              {weekdays.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}
            </select>
          </label>
          : <label className="text-sm font-bold">Day of the month
            <select className="field mt-1" value={monthlyDay} onChange={(event) => setMonthlyDay(Number(event.target.value))} disabled={!eligible || saving}>
              {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => <option key={day} value={day}>{day}</option>)}
            </select>
          </label>}
        <p className="text-xs text-[var(--text-2)] sm:col-span-2">Scheduled requests run at 9:00 South African time. If a monthly day is not in that month, the request runs on the month’s last day.</p>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" className="btn btn-primary" disabled={!eligible || !bankDetailsSaved || saving}>{saving ? "Saving…" : schedule?.enabled ? "Update schedule" : "Save schedule"}</button>
          {schedule?.enabled && <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => void disable()}>Pause schedule</button>}
          <a className="self-center text-sm font-bold text-[var(--primary-700)] underline" href="/vendor/settings/bank">Payout bank details</a>
        </div>
      </form>}
    </>}
  </section>;
}
