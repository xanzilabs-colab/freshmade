import "server-only";
import { isInvalidFcmToken, sendFcmBatch } from "@/lib/fcm";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type PushMessage = { title: string; body: string; url: string };

export async function sendPush(userId: string, message: PushMessage) {
  const admin = supabaseAdmin();
  const { data: rows, error } = await admin.from("push_tokens").select("token").eq("user_id", userId);
  if (error) throw error;
  const tokens = [...new Set((rows ?? []).map((row) => row.token))];
  let sent = 0;
  let failed = 0;
  const invalidTokens: string[] = [];

  for (let offset = 0; offset < tokens.length; offset += 500) {
    const batch = tokens.slice(offset, offset + 500);
    const result = await sendFcmBatch(batch, message);
    sent += result.successCount;
    failed += result.failureCount;
    result.responses.forEach((response, index) => {
      if (response.error && isInvalidFcmToken(response.error)) invalidTokens.push(batch[index]);
    });
  }

  if (invalidTokens.length) {
    const { error: deleteError } = await admin.from("push_tokens")
      .delete().eq("user_id", userId).in("token", invalidTokens);
    if (deleteError) throw deleteError;
  }

  return { total: tokens.length, sent, failed, invalidRemoved: invalidTokens.length };
}
