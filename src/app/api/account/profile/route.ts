import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ fullName: z.string().trim().min(2).max(80) });

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("profiles")
      .select("full_name,phone_e164,phone_verified,is_guest,fetcha_id").eq("id", user.id).single();
    if (error) throw error;
    return Response.json({ profile: { ...data, email: user.email ?? null } });
  } catch (error) { return toResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireCustomer();
    const input = Input.parse(await request.json());
    const { error } = await supabaseAdmin().from("profiles").update({ full_name: input.fullName }).eq("id", user.id);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}
