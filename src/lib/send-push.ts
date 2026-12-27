import "server-only";
import { getFcmErrorMetadata, isInvalidFcmToken, sendFcmBatch } from "@/lib/fcm";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type PushMessage = { title: string; body: string; url: string };

export async function sendPush(userId: string, message: PushMessage) {
  const admin = supabaseAdmin();
  const { data: rows, error } = await admin.from("push_tokens").select("token").eq("user_id", userId);
  if (error) {
    console.error("Could not load Firebase push tokens.", { userId, error: error.message });
    throw error;
  }
  const tokens = [...new Set((rows ?? []).map((row) => row.token))];
  let sent = 0;
  let failed = 0;
  const invalidTokens: string[] = [];

  for (let offset = 0; offset < tokens.length; offset += 500) {
    const batch = tokens.slice(offset, offset + 500);
    let result;
    try {
      result = await sendFcmBatch(batch, message);
    } catch (error) {
      const details = getFcmErrorMetadata(error);
      console.error("Firebase push batch send failed.", {
        userId,
        batchSize: batch.length,
        errorCode: details.code,
        error: details.message,
      });
      throw error;
    }
    sent += result.successCount;
    failed += result.failureCount;
    const errorsByCode: Record<string, number> = {};
    result.responses.forEach((response, index) => {
      if (!response.error) return;
      const code = getFcmErrorMetadata(response.error).code;
      errorsByCode[code] = (errorsByCode[code] ?? 0) + 1;
      if (isInvalidFcmToken(response.error)) invalidTokens.push(batch[index]);
    });
    if (result.failureCount > 0) {
      console.error("Firebase push batch had delivery failures.", {
        userId,
        batchSize: batch.length,
        sent: result.successCount,
        failed: result.failureCount,
        errorsByCode,
      });
    }
  }

  if (invalidTokens.length) {
    const { error: deleteError } = await admin.from("push_tokens")
      .delete().eq("user_id", userId).in("token", invalidTokens);
    if (deleteError) {
      console.error("Could not remove invalid Firebase push tokens.", { userId, count: invalidTokens.length, error: deleteError.message });
      throw deleteError;
    }
  }

  const result = { total: tokens.length, sent, failed, invalidRemoved: invalidTokens.length };
  const status = tokens.length === 0 ? "no_tokens" : failed === 0 ? "success" : sent > 0 ? "partial_failure" : "failure";
  const log = status === "success" ? console.info : status === "no_tokens" ? console.warn : console.error;
  log("Firebase push delivery completed.", { userId, status, ...result });
  return result;
}
