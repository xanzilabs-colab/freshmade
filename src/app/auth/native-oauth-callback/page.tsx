import { redirect } from "next/navigation";
import { NativeOAuthCallbackClient } from "../native-oauth-callback-client";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function NativeOAuthCallbackPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const oauthCode = first(params.oauth_code);
  const legacyCode = first(params.code);
  if (!oauthCode && legacyCode) {
    const callbackParams = new URLSearchParams();
    callbackParams.set("app", first(params.app));
    callbackParams.set("oauth_code", legacyCode);
    if (first(params.intent)) callbackParams.set("intent", first(params.intent));
    if (first(params.error)) callbackParams.set("error", first(params.error));
    redirect(`/auth/native-oauth-callback?${callbackParams.toString()}`);
  }
  return (
    <NativeOAuthCallbackClient
      app={first(params.app)}
      code={oauthCode}
      intent={first(params.intent)}
      error={first(params.error)}
    />
  );
}
