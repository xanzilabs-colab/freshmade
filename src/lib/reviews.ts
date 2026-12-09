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
