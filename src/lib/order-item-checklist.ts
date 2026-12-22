type DatabaseError = { code?: string; message?: string };

export function isMissingOrderItemChecklistSchema(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const dbError = error as DatabaseError;
  return dbError.code === "42703"
    && Boolean(dbError.message && /fulfillment_status|found_qty|checked_at/.test(dbError.message));
}
