import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { reporterReply, supportActor } from "@/lib/support";

const Input = z.object({
  message: z.unknown(),
  attachmentPaths: z.array(z.string().max(260)).max(4).default([]),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await supportActor();
    const { id } = await params;
    const input = Input.parse(await request.json());
    await reporterReply(actor, id, input.message, input.attachmentPaths);
    return Response.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}
