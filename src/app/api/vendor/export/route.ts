import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Query = z.object({
  type: z.enum(["statement", "sales", "payouts"]),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  format: z.enum(["csv", "pdf"]),
});

function csvCell(value: unknown) {
  if (typeof value === "number") return String(value);
  const text = String(value ?? "").replace(/^[\s]*([=+\-@])/, "'$1");
  return `"${text.replace(/"/g, '""')}"`;
}

function csvResponse(name: string, rows: unknown[][]) {
  const body = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

function money(cents: number) {
  return `ZAR ${(cents / 100).toFixed(2)}`;
}

async function pdfResponse(name: string, title: string, lines: string[]) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  let page = document.addPage([595.28, 841.89]);
  let y = 790;
  page.drawText(title, { x: 48, y, size: 20, font: bold, color: rgb(0.176, 0.404, 0.384) });
  y -= 36;
  for (const line of lines) {
    if (y < 58) {
      page = document.addPage([595.28, 841.89]);
      y = 790;
    }
    page.drawText(line.slice(0, 100), { x: 48, y, size: 10, font, color: rgb(0.12, 0.16, 0.2) });
    y -= 18;
  }
  const bytes = await document.save();
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const query = Query.parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    const from = new Date(`${query.from}T00:00:00.000+02:00`);
    const to = new Date(`${query.to}T23:59:59.999+02:00`);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) {
      throw new HttpError(400, "Choose a valid date range.");
    }
    if (to.getTime() - from.getTime() > 366 * 24 * 60 * 60_000) throw new HttpError(400, "Reports can cover up to one year.");

    const admin = supabaseAdmin();
    const fromIso = from.toISOString();
    const toIso = to.toISOString();
    const filename = `fetcha-${query.type}-${query.from}-to-${query.to}`;
    if (query.type === "sales") {
      const { data, error } = await admin.from("orders")
        .select("number,service_number,status,fulfilment,subtotal_cents,discount_cents,delivery_fee_cents,total_cents,vendor_earnings_cents,created_at")
        .eq("vendor_id", vendor.id).in("status", ["delivered", "collected"])
        .gte("created_at", fromIso).lte("created_at", toIso).order("created_at");
      if (error) throw error;
      const rows = [
        ["Order", "Status", "Fulfilment", "Subtotal cents", "Discount cents", "Delivery fee cents", "Customer total cents", "Vendor earnings cents", "Created at"],
        ...(data ?? []).map((order) => [order.service_number ?? String(order.number), order.status, order.fulfilment, order.subtotal_cents, order.discount_cents, order.delivery_fee_cents, order.total_cents, order.vendor_earnings_cents, order.created_at]),
      ];
      return query.format === "csv" ? csvResponse(filename, rows) : pdfResponse(filename, "Sales report", rows.slice(1).map((row) => `Order #${row[0]} · ${row[1]} · ${row[2]} · ${money(Number(row[7]))} · ${row[8]}`));
    }

    if (query.type === "payouts") {
      const { data, error } = await admin.from("payouts").select("amount_cents,status,method,reference,requested_at,paid_at")
        .eq("vendor_id", vendor.id).gte("requested_at", fromIso).lte("requested_at", toIso).order("requested_at");
      if (error) throw error;
      const rows = [
        ["Amount cents", "Status", "Method", "Reference", "Requested at", "Paid at"],
        ...(data ?? []).map((payout) => [payout.amount_cents, payout.status, payout.method, payout.reference, payout.requested_at, payout.paid_at]),
      ];
      return query.format === "csv" ? csvResponse(filename, rows) : pdfResponse(filename, "Payout report", rows.slice(1).map((row) => `${money(Number(row[0]))} · ${row[1]} · ${row[2]} · ${row[3] ?? "No reference"} · ${row[4]}`));
    }

    const [{ data: orders, error: ordersError }, { data: ledger, error: ledgerError }, { data: payouts, error: payoutsError }, { data: privateDetails, error: privateError }] = await Promise.all([
      admin.from("orders").select("created_at,subtotal_cents,discount_cents,total_cents,vendor_earnings_cents")
        .eq("vendor_id", vendor.id).in("status", ["delivered", "collected"]).gte("created_at", fromIso).lte("created_at", toIso).order("created_at"),
      admin.from("ledger_entries").select("type,amount_cents,created_at").eq("vendor_id", vendor.id).gte("created_at", fromIso).lte("created_at", toIso),
      admin.from("payouts").select("amount_cents").eq("vendor_id", vendor.id).eq("status", "paid").gte("paid_at", fromIso).lte("paid_at", toIso),
      admin.from("vendor_private").select("id_doc_path").eq("vendor_id", vendor.id).maybeSingle(),
    ]);
    if (ordersError) throw ordersError;
    if (ledgerError) throw ledgerError;
    if (payoutsError) throw payoutsError;
    if (privateError) throw privateError;
    const completed = orders ?? [];
    const entries = ledger ?? [];
    const gross = completed.reduce((sum, order) => sum + order.subtotal_cents, 0);
    const discounts = completed.reduce((sum, order) => sum + order.discount_cents, 0);
    const fees = entries.filter((entry) => entry.type === "fee").reduce((sum, entry) => sum + Math.abs(entry.amount_cents), 0);
    const paidOut = (payouts ?? []).reduce((sum, payout) => sum + payout.amount_cents, 0);
    const months = new Map<string, { orders: number; sales: number }>();
    for (const order of completed) {
      const month = new Intl.DateTimeFormat("en-ZA", { year: "numeric", month: "2-digit", timeZone: "Africa/Johannesburg" }).format(new Date(order.created_at));
      const record = months.get(month) ?? { orders: 0, sales: 0 };
      record.orders += 1;
      record.sales += order.vendor_earnings_cents;
      months.set(month, record);
    }
    const summaryRows: unknown[][] = [
      ["Business", vendor.business_name],
      ["Period", `${query.from} to ${query.to}`],
      ["ID document on file", privateDetails?.id_doc_path ? "Yes" : "No"],
      ["Completed orders", completed.length],
      ["Gross item sales cents", gross],
      ["Promotions/discounts cents", discounts],
      ["Platform fees cents", fees],
      ["Payouts cents", paidOut],
      [],
      ["Month (SAST)", "Completed orders", "Vendor earnings cents"],
      ...[...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, values]) => [month, values.orders, values.sales]),
    ];
    if (query.format === "csv") return csvResponse(filename, summaryRows);
    const lines = [
      `Business: ${vendor.business_name}`,
      `Period: ${query.from} to ${query.to}`,
      `ID document on file: ${privateDetails?.id_doc_path ? "Yes" : "No"}`,
      `Completed orders: ${completed.length}`,
      `Gross item sales: ${money(gross)}`,
      `Promotions/discounts: ${money(discounts)}`,
      `Platform fees: ${money(fees)}`,
      `Payouts: ${money(paidOut)}`,
      "",
      "Monthly summary (SAST)",
      ...[...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, values]) => `${month} · ${values.orders} orders · ${money(values.sales)}`),
      "",
      "Generated by Fetcha from platform records. Cash sales made outside Fetcha are not included.",
    ];
    return pdfResponse(filename, "Vendor statement", lines);
  } catch (error) { return toResponse(error); }
}
