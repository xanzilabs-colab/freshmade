const SUPABASE_FETCH_TIMEOUT_MS = 10_000;
const SUPABASE_STORAGE_UPLOAD_TIMEOUT_MS = 120_000;

export function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit, operationSignal?: AbortSignal) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const isSignedStorageUpload = url.includes("/storage/v1/object/upload/sign/");
  const timeoutSignal = AbortSignal.timeout(
    isSignedStorageUpload ? SUPABASE_STORAGE_UPLOAD_TIMEOUT_MS : SUPABASE_FETCH_TIMEOUT_MS,
  );
  const signals = [operationSignal, init?.signal, timeoutSignal]
    .filter((signal): signal is AbortSignal => signal !== undefined);
  return fetch(input, { ...init, signal: AbortSignal.any(signals) });
}
