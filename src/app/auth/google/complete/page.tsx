import { NativeOAuthCallbackClient } from "../../native-oauth-callback-client";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function GoogleOAuthCompletePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <NativeOAuthCallbackClient
      app={first(params.app)}
      code={first(params.code)}
      intent={first(params.intent)}
      error={first(params.error)}
    />
  );
}
