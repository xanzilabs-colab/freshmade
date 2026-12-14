import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { notifyWalletPinChanged } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  pin: z.string().regex(/^\d{6}$/),
  currentPin: z.string().regex(/^\d{6}$/).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Save your Fetcha account before setting a wallet PIN.");
    const input = Input.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("set_customer_wallet_pin", {
      p_customer: user.id,
      p_pin: input.pin,
      p_current_pin: input.currentPin ?? null,
    });
    if (error) throw error;
    const messages: Record<string, string> = {
      invalid_wallet_pin: "Choose a six-digit wallet PIN.",
      wallet_not_found: "Your Fetcha wallet could not be found.",
    };
    if (messages[data]) throw new HttpError(409, messages[data]);
    if (data === "pin_locked") throw new HttpError(429, "Wallet PIN changes are temporarily locked. Try again in 15 minutes.");
    if (data === "pin_not_set") throw new HttpError(409, "Your wallet PIN has not been set yet.");
    if (data === "invalid_current_pin") throw new HttpError(409, "The current wallet PIN is incorrect.");
    if (data !== "saved") throw new HttpError(409, "Could not save your wallet PIN.");

    const admin = supabaseAdmin();
    try {
      const { data: profile, error: profileError } = await admin.from("profiles")
        .select("full_name,phone_e164,phone_verified").eq("id", user.id).single();
      if (profileError) throw profileError;
      if (!profile.phone_verified || !profile.phone_e164) {
        return Response.json({
          saved: true,
          notificationStatus: "unavailable",
          message: "Your wallet PIN is saved, but we could not send a WhatsApp confirmation because your number is not verified. Verify it in your profile.",
        });
      }

      const notificationStatus = await notifyWalletPinChanged({
        customerId: user.id,
        phone: profile.phone_e164,
        name: profile.full_name?.trim() || "there",
        changedExistingPin: Boolean(input.currentPin),
      });
      const message = notificationStatus === "sent"
        ? `Your wallet PIN is ${input.currentPin ? "changed" : "set"}. A confirmation was sent to your verified WhatsApp number.`
        : notificationStatus === "pending"
          ? `Your wallet PIN is ${input.currentPin ? "changed" : "set"}. The WhatsApp confirmation is queued for delivery.`
          : notificationStatus === "skipped"
            ? `Your wallet PIN is ${input.currentPin ? "changed" : "set"}, but WhatsApp notifications are opted out.`
            : `Your wallet PIN is ${input.currentPin ? "changed" : "set"}, but we could not confirm WhatsApp delivery.`;
      return Response.json({ saved: true, notificationStatus, message });
    } catch (notificationError) {
      console.error("Wallet PIN saved, but WhatsApp confirmation could not be completed.", {
        customerId: user.id,
        error: notificationError instanceof Error ? notificationError.message : String(notificationError),
      });
      return Response.json({
        saved: true,
        notificationStatus: "failed",
        message: "Your wallet PIN is saved, but we could not send its WhatsApp confirmation. Check your verified number or contact support.",
      });
    }
  } catch (error) {
    return toResponse(error);
  }
}
