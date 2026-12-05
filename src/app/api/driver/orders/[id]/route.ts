import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { transitionOrder } from "@/lib/orders";

const Action = z.object({ action: z.enum(["picked_up", "on_the_way", "delivered"]), pin: z.string().optional() });
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    const { id } = await params;
    const { action, pin } = Action.parse(await request.json());
    const to = action === "picked_up" ? "picked_up" : action === "on_the_way" ? "out_for_delivery" : "delivered";
    const order = await transitionOrder({ orderId: id, to, actor: { role: "driver", userId: user.id }, ...(pin ? { pin } : {}) });
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
