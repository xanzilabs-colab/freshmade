import { sendNotification, setVapidDetails } from "web-push";
import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { getVapidConfig, isSupportedPushEndpoint } from "@/lib/vapid";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { getFcmErrorMetadata, isInvalidFcmToken, sendFcmNotification } from "@/lib/fcm";

const Input = z.union([
  z.object({ kind: z.literal("webpush"), endpoint: z.string().url().max(2048).refine(isSupportedPushEndpoint) }),
  z.object({ kind: z.literal("fcm"), endpoint: z.string().min(1).max(4096), backgroundTest: z.boolean().optional() }),
  z.object({ kind: z.literal("firebase-web"), endpoint: z.string().min(1).max(4096) }),
]);

export async function POST(request: Request) {
  try {
    const supabase = await supabaseServer();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw new HttpError(401, "Sign in to test push notifications.");
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.kind === "firebase-web") {
      const { data: tokenRow, error: tokenError } = await admin.from("push_tokens")
        .select("token").eq("user_id", user.id).eq("token", input.endpoint).maybeSingle();
      if (tokenError) throw tokenError;
      if (!tokenRow) throw new HttpError(404, "This device has no saved Firebase push token. Enable notifications and try again.");
      const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).single();
      if (profileError) throw profileError;
      try {
        const messageId = await sendFcmNotification(tokenRow.token, {
          title: "Fetcha test",
          body: "Push notifications are reaching this device.",
          url: profile.role === "admin" ? "/admin/account" : profile.role === "vendor" ? "/vendor/account" : profile.role === "driver" ? "/driver/account" : "/account/notifications",
        });
        console.info("Firebase accepted web push test notification.", { userId: user.id, messageId });
      } catch (reason) {
        if (isInvalidFcmToken(reason)) {
          const { error: deleteError } = await admin.from("push_tokens").delete().eq("user_id", user.id).eq("token", input.endpoint);
          if (deleteError) throw deleteError;
          console.warn("Expired Firebase web push test token removed.", { userId: user.id });
          throw new HttpError(410, "This Firebase push token expired. Enable notifications again.");
        }
        const details = getFcmErrorMetadata(reason);
        console.error("Firebase web push test delivery failed.", { userId: user.id, errorCode: details.code, error: details.message });
        throw new HttpError(502, "Firebase rejected this device's test notification. Check the Firebase service account configuration.");
      }
      return Response.json({ sent: true });
    }
    const { data: subscription, error } = await admin.from("push_subscriptions")
      .select("id,kind,endpoint,keys").eq("user_id", user.id).eq("endpoint", input.endpoint).eq("kind", input.kind).maybeSingle();
    if (error) throw error;
    if (!subscription) throw new HttpError(404, "This device has no saved push subscription. Turn notifications on and try again.");
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).single();
    if (profileError) throw profileError;

    if (subscription.kind === "fcm") {
      try {
        if (input.kind === "fcm" && input.backgroundTest) {
          await new Promise<void>((resolve) => setTimeout(resolve, 5000));
        }
        const messageId = await sendFcmNotification(subscription.endpoint, {
          title: "Fetcha test",
          body: "Push notifications are reaching this device.",
          url: profile.role === "admin" ? "/admin/account" : profile.role === "vendor" ? "/vendor/account" : profile.role === "driver" ? "/driver/account" : "/account/notifications",
        });
        console.info("Firebase accepted native push test notification.", { userId: user.id, messageId });
      } catch (reason) {
        if (isInvalidFcmToken(reason)) {
          const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
          if (deleteError) throw deleteError;
          console.warn("Expired native Firebase test token removed.", { userId: user.id });
          throw new HttpError(410, "This device's push token expired. Turn notifications off, then on again.");
        }
        const details = getFcmErrorMetadata(reason);
        console.error("Native FCM test delivery failed.", { userId: user.id, errorCode: details.code, error: details.message });
        throw new HttpError(502, "Firebase rejected this device's test notification. Check the Firebase service account configuration.");
      }
      return Response.json({ sent: true });
    }

    const config = getVapidConfig();
    if (!config.publicKey || !config.privateKey) throw new HttpError(503, "Push notifications are not configured on the server.");
    try {
      setVapidDetails(config.subject, config.publicKey, config.privateKey);
    } catch (reason) {
      console.error("Invalid VAPID configuration.", reason);
      throw new HttpError(503, "The VAPID key pair is invalid. Check the Vercel public and private keys.");
    }

    try {
      const delivery = await sendNotification(
        { endpoint: subscription.endpoint, keys: subscription.keys as { p256dh: string; auth: string } },
        JSON.stringify({
          title: "Fetcha test",
          body: "Push notifications are reaching this device.",
          url: profile.role === "admin" ? "/admin/account" : profile.role === "vendor" ? "/vendor/account" : profile.role === "driver" ? "/driver/account" : "/account/notifications",
        }),
      );
      console.info("Web Push test notification delivered.", { userId: user.id, statusCode: delivery.statusCode });
    } catch (reason) {
      const statusCode = reason instanceof Error && "statusCode" in reason ? reason.statusCode : undefined;
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
        if (deleteError) throw deleteError;
        console.warn("Expired Web Push test subscription removed.", { userId: user.id, statusCode });
        throw new HttpError(410, "This device's push subscription expired. Turn notifications off, then turn them on again.");
      }
      console.error("Push test delivery failed.", {
        userId: user.id,
        statusCode,
        error: reason instanceof Error ? reason.message : "Web Push delivery failed with a non-Error value.",
      });
      throw new HttpError(502, `The push service rejected this device's notification${statusCode ? ` (HTTP ${statusCode})` : ""}. Check the VAPID key pair and subscription.`);
    }
    return Response.json({ sent: true });
  } catch (error) {
    return toResponse(error);
  }
}
