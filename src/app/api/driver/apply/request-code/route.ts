import { z } from "zod";
import { requireGoogleAccount } from "@/lib/google-auth";
import { HttpError } from "@/lib/errors";
import { sendDriverSignupCode } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { toWhatsAppWindowResponse } from "@/lib/whatsapp-window";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function POST(request: Request) {
  try {
    const user = await requireGoogleAccount();
    const { data: profile, error } = await supabaseAdmin().from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (profile?.role !== "customer") throw new HttpError(409, "This account cannot submit a driver application.");
    await sendDriverSignupCode(Input.parse(await request.json()).phone);
    return Response.json({ message: "If you can receive messages on this WhatsApp number, a verification code is on its way." });
  } catch (error) {
    return toWhatsAppWindowResponse(error, "Hello, I need help verifying my Fetcha driver application WhatsApp number.");
  }
}
