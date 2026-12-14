import type { SupabaseClient } from "@supabase/supabase-js";

export type ReviewStats = {
  averageRating: number;
  reviewCount: number;
};

type ReviewStatsRow = {
  average_rating: number | string | null;
  review_count: number | string | null;
};

export async function getReviewStats(
  admin: SupabaseClient,
  type: "shop" | "product",
  id: string,
): Promise<ReviewStats> {
  const { data, error } = await admin.rpc("review_stats", { p_type: type, p_id: id });
  if (error) throw error;
  const row = (data as ReviewStatsRow[] | null)?.[0];
  return {
    averageRating: Number(row?.average_rating ?? 0),
    reviewCount: Number(row?.review_count ?? 0),
  };
}

export async function getReviewAuthorNames(
  admin: SupabaseClient,
  customerIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(customerIds)];
  if (!ids.length) return new Map();

  const { data, error } = await admin.from("profiles").select("id,full_name").in("id", ids);
  if (error) throw error;

  const names = new Map<string, string>();
  for (const profile of data ?? []) {
    const firstName = profile.full_name?.trim().split(/\s+/)[0];
    if (firstName) names.set(profile.id, firstName);
  }
  return names;
}
