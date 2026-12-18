import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOME_SECTION_ORDER,
  missingHomepagePlacementAnchors,
  placementsAtHomepageAnchor,
  resolveHomepageSectionOrder,
  type HomepagePlacementConfig,
} from "@/lib/homepage-layout";

describe("homepage layout", () => {
  it("uses the agreed hero-first section order", () => {
    expect(DEFAULT_HOME_SECTION_ORDER).toEqual([
      "hero", "quick_picks", "popular_near_you", "featured_stores", "current_offers", "mid_banner_anchor",
      "featured_partner", "food_near_you", "kotas_near_you", "sponsored_strip_anchor", "from_local_menus",
      "wings", "sponsored_collection_anchor", "fresh_bakes", "service_cards", "gardens_local_market", "all_stores",
    ]);
  });

  it("keeps paid placements bound to their section anchor as organic content changes", () => {
    const placements: HomepagePlacementConfig[] = [
      { id: "mid", booking_tab: "campaigns", placement_type: "mid_banner", anchor_section_id: "current_offers", anchor_position: "after" },
      { id: "strip", booking_tab: "campaigns", placement_type: "thin_strip", anchor_section_id: "sponsored_strip_anchor", anchor_position: "inside" },
    ];
    const sections = resolveHomepageSectionOrder(null);
    expect(placementsAtHomepageAnchor(placements, sections, "current_offers", "after").map((item) => item.id)).toEqual(["mid"]);
    expect(placementsAtHomepageAnchor(placements, sections, "sponsored_strip_anchor", "inside").map((item) => item.id)).toEqual(["strip"]);
    expect(missingHomepagePlacementAnchors(placements, sections)).toEqual([]);
  });

  it("does not render a placement whose configured anchor is absent", () => {
    const placement: HomepagePlacementConfig = {
      id: "mid",
      booking_tab: "campaigns",
      placement_type: "mid_banner",
      anchor_section_id: "current_offers",
      anchor_position: "after",
    };
    const sections = DEFAULT_HOME_SECTION_ORDER.filter((id) => id !== "current_offers");
    expect(placementsAtHomepageAnchor([placement], sections, "mid_banner_anchor", "after")).toEqual([]);
    expect(missingHomepagePlacementAnchors([placement], sections)).toEqual([placement]);
  });
});
