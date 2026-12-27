import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { getFcmErrorMetadata, isInvalidFcmToken, sendFcmBatch, sendFcmNotification } from "@/lib/fcm";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getVapidConfig } from "@/lib/vapid";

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

export async function sendPushToUserDevices(userId: string, message: PushMessage) {
  const firebaseWeb = await sendPush(userId, message);
  const admin = supabaseAdmin();
  const { data: subscriptions, error } = await admin.from("push_subscriptions")
    .select("id,kind,endpoint,keys").eq("user_id", userId);
  if (error) {
    console.error("Could not load push subscriptions.", { userId, error: error.message });
    throw error;
  }

  const webPushSubscriptions = (subscriptions ?? []).filter((subscription) => subscription.kind === "webpush");
  const fcmSubscriptions = (subscriptions ?? []).filter((subscription) => subscription.kind === "fcm");
  let sent = firebaseWeb.sent;
  let failed = firebaseWeb.failed;
  let invalidRemoved = firebaseWeb.invalidRemoved;
  let webPushSent = 0;
  let nativeFcmSent = 0;

  if (webPushSubscriptions.length) {
    const config = getVapidConfig();
    if (!config.publicKey || !config.privateKey) {
      failed += webPushSubscriptions.length;
      console.error("Web Push is not configured for server-to-server delivery.", {
        userId,
        subscriptions: webPushSubscriptions.length,
      });
    } else {
      let vapidReady = false;
      try {
        setVapidDetails(config.subject, config.publicKey, config.privateKey);
        vapidReady = true;
      } catch {
        failed += webPushSubscriptions.length;
        console.error("Web Push VAPID configuration is invalid.", {
          userId,
          subscriptions: webPushSubscriptions.length,
        });
      }

      if (vapidReady) {
        for (const subscription of webPushSubscriptions) {
          try {
            await sendNotification(
              { endpoint: subscription.endpoint, keys: subscription.keys as { p256dh: string; auth: string } },
              JSON.stringify(message),
            );
            sent += 1;
            webPushSent += 1;
          } catch (reason) {
            const statusCode = typeof reason === "object" && reason !== null && "statusCode" in reason
              && typeof reason.statusCode === "number"
              ? reason.statusCode
              : undefined;
            if (statusCode === 404 || statusCode === 410) {
              const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
              if (deleteError) throw deleteError;
              invalidRemoved += 1;
              continue;
            }
            failed += 1;
            console.error("Web Push delivery failed.", { userId, statusCode });
          }
        }
      }
    }
  }

  for (const subscription of fcmSubscriptions) {
    try {
      await sendFcmNotification(subscription.endpoint, message);
      sent += 1;
      nativeFcmSent += 1;
    } catch (reason) {
      if (isInvalidFcmToken(reason)) {
        const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
        if (deleteError) throw deleteError;
        invalidRemoved += 1;
        continue;
      }
      failed += 1;
      const details = getFcmErrorMetadata(reason);
      console.error("Native FCM push delivery failed.", { userId, errorCode: details.code, error: details.message });
    }
  }

  const total = firebaseWeb.total + (subscriptions ?? []).length;
  const status = total === 0
    ? "no_tokens"
    : sent === total
      ? "success"
      : sent > 0
        ? "partial_failure"
        : invalidRemoved === total
          ? "expired_tokens"
          : "failure";
  const result = {
    total,
    sent,
    failed,
    invalidRemoved,
    status,
    firebaseWebTokens: firebaseWeb.total,
    webPushSent,
    nativeFcmSent,
  };
  const log = status === "success" ? console.info : status === "no_tokens" || status === "expired_tokens" ? console.warn : console.error;
  log("Push delivery to user devices completed.", { userId, ...result });
  return result;
}
