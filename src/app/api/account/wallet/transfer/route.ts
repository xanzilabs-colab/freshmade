import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { notifyWalletTransfer } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  walletId: z.string().trim().toUpperCase().regex(/^FW-[A-F0-9]{12}$/),
  amountCents: z.number().int().min(100).max(500_000),
  pin: z.string().regex(/^\d{6}$/),
  idempotencyKey: z.string().uuid(),
});

type TransferResult = {
  status: string;
  transferId?: string;
  balanceCents?: number;
  recipientWalletId?: string;
  recipientName?: string | null;
  recipientPhone?: string;
  amountCents?: number;
  idempotent?: boolean;
};

const transferMessages: Record<string, string> = {
  invalid_amount: "Transfers must be between R1.00 and R5,000.00.",
  invalid_pin: "Enter your six-digit wallet PIN.",
  pin_locked: "Transfers are temporarily locked after too many incorrect PIN attempts. Try again in 15 minutes.",
  pin_not_set: "Set a wallet PIN before transferring funds.",
  wallet_not_found: "We could not find a wallet with that ID.",
  cannot_transfer_to_self: "Choose a different Fetcha wallet.",
  recipient_phone_unverified: "The recipient must verify their WhatsApp number before receiving wallet transfers.",
  insufficient_balance: "Your available wallet balance is too low for this transfer.",
};

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Save your Fetcha account before transferring wallet funds.");
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("full_name").eq("id", user.id).single();
    if (profileError) throw profileError;
    const { data, error } = await admin.rpc("transfer_customer_wallet", {
      p_sender: user.id,
      p_recipient_wallet_id: input.walletId,
      p_amount_cents: input.amountCents,
      p_pin: input.pin,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw error;
    const result = data as TransferResult;
    if (result.status !== "completed") {
      const status = result.status === "pin_locked" ? 429 : result.status === "wallet_not_found" ? 404 : 409;
      throw new HttpError(status, transferMessages[result.status] ?? "Could not complete the wallet transfer.");
    }

    if (result.transferId && result.recipientPhone && result.amountCents) {
      await notifyWalletTransfer({
        transferId: result.transferId,
        recipientPhone: result.recipientPhone,
        recipientName: result.recipientName?.trim() || "there",
        senderName: profile.full_name?.trim() || "A Fetcha customer",
        amountCents: result.amountCents,
      });
    }
    return Response.json({
      status: "completed",
      balanceCents: result.balanceCents,
      recipientWalletId: result.recipientWalletId,
      notificationQueued: Boolean(result.recipientPhone),
    });
  } catch (error) {
    return toResponse(error);
  }
}
