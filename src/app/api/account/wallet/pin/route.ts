import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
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
    return Response.json({ saved: data === "saved" });
  } catch (error) {
    return toResponse(error);
  }
}
