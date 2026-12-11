import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  outcome: z.enum(["paid", "partially_paid", "not_collected"]),
  method: z.enum(["cash", "card"]).optional(),
  amountReceived: z.number().int().min(0).optional(),
  changeGiven: z.number().int().min(0).optional(),
  note: z.string().trim().max(300).optional(),
  receiptReference: z.string().trim().max(100).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("admin").catch(async () => {
      const current = await requireRole("vendor").catch(() => requireRole("driver"));
      return current;
    });
    const role = (await supabaseAdmin().from("profiles").select("role").eq("id", user.id).single()).data?.role;
    if (!role || !["vendor", "driver", "admin"].includes(role)) throw new HttpError(403, "Staff access required.");
    const { id } = await params;
    const input = Input.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("confirm_collection_payment", {
      p_order: id,
      p_actor: user.id,
      p_actor_role: role,
      p_idempotency_key: randomUUID(),
      p_outcome: input.outcome === "partially_paid" ? "paid" : input.outcome,
      p_method: input.method ?? null,
      p_amount_received: input.amountReceived ?? 0,
      p_change_given: input.changeGiven ?? 0,
      p_note: input.note ?? null,
      p_receipt_reference: input.receiptReference ?? null,
    });
    if (error) {
      const messages: Record<string, string> = {
        order_not_found: "Order not found.",
        not_manual_payment: "This order is not set up for payment at handoff.",
        not_order_vendor: "This is not your order.",
        not_order_driver: "This delivery is not assigned to you.",
        reason_required: "Add a reason for payment not collected.",
        invalid_amount: "Enter a valid amount received and change.",
        card_change_not_allowed: "Card payments cannot include change.",
        partial_payment_reason_required: "Explain the short payment.",
      };
      throw new HttpError(409, messages[error.message] ?? "Could not confirm this payment.");
    }
    return Response.json({ status: data });
  } catch (error) {
    return toResponse(error);
  }
}
