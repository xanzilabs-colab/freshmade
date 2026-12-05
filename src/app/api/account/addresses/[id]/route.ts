import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await context.params;
    const addressId = Id.parse(id);
    const { data, error } = await supabaseAdmin().rpc("delete_customer_address", {
      p_customer: user.id,
      p_id: addressId,
    });
    if (error) throw error;
    if (!data) throw new HttpError(404, "Address not found.");
    return Response.json({ deleted: true });
  } catch (error) { return toResponse(error); }
}
