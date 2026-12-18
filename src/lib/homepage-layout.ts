export type HomepageSectionId = "hero" | "quick_picks" | "popular_near_you" | "featured_stores" | "current_offers"
  | "mid_banner_anchor" | "featured_partner" | "food_near_you" | "kotas_near_you" | "sponsored_strip_anchor"
  | "from_local_menus" | "wings" | "sponsored_collection_anchor" | "fresh_bakes" | "service_cards"
  | "gardens_local_market" | "all_stores";

export type HomepageSectionConfig = { id: HomepageSectionId; display_order: number; is_enabled: boolean };
export type HomepagePlacementConfig = {
  id: string;
  booking_tab: string;
  placement_type: string;
  anchor_section_id: HomepageSectionId;
  anchor_position: "inside" | "after";
};

export const DEFAULT_HOME_SECTION_ORDER: HomepageSectionId[] = [
  "hero", "quick_picks", "popular_near_you", "featured_stores", "current_offers", "mid_banner_anchor",
  "featured_partner", "food_near_you", "kotas_near_you", "sponsored_strip_anchor", "from_local_menus",
  "wings", "sponsored_collection_anchor", "fresh_bakes", "service_cards", "gardens_local_market", "all_stores",
];

export function resolveHomepageSectionOrder(sections: readonly HomepageSectionConfig[] | null) {
  return sections
    ? sections.filter((section) => section.is_enabled).slice().sort((a, b) => a.display_order - b.display_order).map((section) => section.id)
    : [...DEFAULT_HOME_SECTION_ORDER];
}

export function homepageCampaignPlacements(placements: readonly HomepagePlacementConfig[]) {
  return placements.filter((placement) => placement.booking_tab === "campaigns"
    && ["mid_banner", "thin_strip", "featured_partner_spotlight"].includes(placement.placement_type));
}

export function placementsAtHomepageAnchor(
  placements: readonly HomepagePlacementConfig[],
  sectionOrder: readonly HomepageSectionId[],
  sectionId: HomepageSectionId,
  position: "inside" | "after",
) {
  return placements.filter((placement) => sectionOrder.includes(placement.anchor_section_id)
    && placement.anchor_section_id === sectionId
    && placement.anchor_position === position);
}

export function missingHomepagePlacementAnchors(
  placements: readonly HomepagePlacementConfig[],
  sectionOrder: readonly HomepageSectionId[],
) {
  return placements.filter((placement) => !sectionOrder.includes(placement.anchor_section_id));
}
