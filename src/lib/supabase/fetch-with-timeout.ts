const SUPABASE_FETCH_TIMEOUT_MS = 10_000;

export function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit, operationSignal?: AbortSignal) {
  const timeoutSignal = AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS);
  const signals = [operationSignal, init?.signal, timeoutSignal]
    .filter((signal): signal is AbortSignal => signal !== undefined);
  return fetch(input, { ...init, signal: AbortSignal.any(signals) });
}
