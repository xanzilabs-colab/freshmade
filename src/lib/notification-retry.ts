export function outboxRetry(attempt: number, now = Date.now()) {
  if (attempt >= 3) return { status: "failed" as const, nextAttemptAt: null };
  const delayMinutes = attempt === 1 ? 1 : 5;
  return {
    status: "pending" as const,
    nextAttemptAt: new Date(now + delayMinutes * 60_000).toISOString(),
  };
}
