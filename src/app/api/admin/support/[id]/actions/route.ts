import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import {
  requireSupportAdmin,
  supportAdminAssign,
  supportAdminMessage,
  supportAdminRequestParty,
  supportAdminResolve,
  supportAdminSetPriority,
  supportAdminSetStatus,
} from "@/lib/support";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), body: z.unknown(), internal: z.boolean().default(false), status: z.string().optional(), attachmentPaths: z.array(z.string()).max(4).default([]) }),
  z.object({ action: z.literal("status"), status: z.unknown() }),
  z.object({ action: z.literal("priority"), priority: z.unknown() }),
  z.object({ action: z.literal("assign"), adminId: z.unknown() }),
  z.object({ action: z.literal("resolve"), resolution: z.unknown() }),
  z.object({ action: z.literal("request_party"), party: z.enum(["vendor", "driver"]), message: z.unknown() }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireSupportAdmin();
    const { id } = await params;
    const input = Input.parse(await request.json());
    if (input.action === "reply") {
      await supportAdminMessage(id, input.body, { internal: input.internal, setStatus: input.status, attachmentPaths: input.attachmentPaths }, user.id);
    } else if (input.action === "status") {
      await supportAdminSetStatus(id, input.status, user.id);
    } else if (input.action === "priority") {
      await supportAdminSetPriority(id, input.priority, user.id);
    } else if (input.action === "assign") {
      await supportAdminAssign(id, input.adminId, user.id);
    } else if (input.action === "resolve") {
      await supportAdminResolve(id, input.resolution, user.id);
    } else if (input.action === "request_party") {
      const result = await supportAdminRequestParty(id, input.party, input.message, user.id);
      return Response.json({ ok: true, ...result });
    } else {
      throw new HttpError(400, "Choose a valid support action.");
    }
    return Response.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}
