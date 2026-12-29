# Copilot Prompt: Vendor Campaign Flow and Homepage Order

You are working in the existing Fetcha codebase: customer app (Home and Shop tabs), vendor app (campaign wizard), admin dashboard, Supabase (Postgres, Edge Functions), Paystack, and the wallet. Maps use Leaflet with OpenStreetMap.

Before writing code:
1. Read the vendor campaign wizard, the placement list, the template and pricing code, the homepage section code, the anchoring code for paid slots, and the wallet and Paystack checkout.
2. Do NOT drop or rename existing tables, columns, or policies. Add migrations only.
3. Reuse the existing wizard steps, payment, and wallet code. Do not create a second checkout.
4. Commit in small steps: migrations, placement and pricing config, vendor wizard, shop visibility flow, homepage ordering, open and closed behaviour, admin, tests.
5. If anything conflicts with this prompt, stop and ask before changing it.

---

## Phase 1 — Stop here until confirmed

Implement phase 1 first: the vendor wizard (sections 1 to 3) and the anchored placement fix. Run the tests, then report back before starting the homepage order (section 4 onward).

---

## 1. Vendor campaign wizard: two tabs

The first screen of "New campaign" has two tabs at the top, **Campaigns** and **Shop visibility**. Each tab is a separate product, with its own types, prices, and templates.

### 1.1 Campaigns tab (banner and strip placements on the homepage)

These four placement types. Each shows the placement, what it looks like, and the price per day.

| Placement | What it is | Price (admin-set, starting point) |
|---|---|---|
| Top hero carousel | Large banner in the hero carousel at the top of Home | from R90 per day |
| Mid-page banner | Banner between two homepage sections | from R60 per day |
| Sponsored strip (thin hook strip) | One-line message between category rows | from R35 per day |
| Featured partner spotlight | Exclusive block for one merchant, booked for a fixed period | Set in admin, exclusive pricing |

Rules for this tab:
- Every placement card has a preview that matches the real placement: same width, height, corner radius, and the Sponsored label.
- A placement is only offered if it is enabled in admin.
- The sponsored strip must render with its own design: a coloured strip with headline, a short line, and a button. No plain white outline cards.

### 1.2 Shop visibility tab (product and store cards inside shop and food sections)

These types. The merchant picks a type, sees its price, then picks a duration. They never configure artwork or text.

| Type | Where it appears | Price model |
|---|---|---|
| Featured store card | Featured stores, Food near you, All stores | Per day, duration bundles |
| Sponsored product | Popular near you, Kotas near you, Wings, Groceries, Fresh bakes, Gardens and local market | Per day, duration bundles |
| Sponsored collection | Sponsored collection block on Home | Per day, duration bundles |

The fourth option that used to be called "Sponsored store pin" becomes the **Featured store card** here, with its own card design.

**What the merchant does in this tab:**
1. Choose the type. The price per day shows on the card.
2. Choose the duration (section 3).
3. Review, then pay (section 4).

**What the merchant does NOT do:** choose a cover image, write a headline, pick products, or set text. Fetcha uses what already exists.

**Product content for each type** comes from the shop's own profile and listings:
- **Featured store card:** the shop's existing cover image, logo, name, and cuisine line, plus up to 3 of its top-selling items, taken automatically from the listings.
- **Sponsored product:** the product's existing image, name, size, and price, from the catalogue.
- **Sponsored collection:** the platform curates the collection. The merchant's products are added only if they meet the collection's theme and are in stock.

**Card design:** the same card as the shop card or product card on the homepage, with a visible **Sponsored** label. These are not separate banners. Do not show a paid card in a different style from the organic card it sits beside.

Show a live preview on the type screen, using the real card with the merchant's actual cover and items. If the shop has no cover image or fewer than 3 listed items, show the preview with the platform's placeholder and say so, so the merchant knows.

---

## 2. Anchoring paid placements (the root-cause fix)

Paid slots are currently inserted by numeric position in the homepage list, so they land above or below the hero depending on what else is rendered. Replace that with anchors.

- Every homepage section has a fixed id: `quick_picks`, `hero`, `popular_near_you`, `featured_stores`, `current_offers`, `mid_banner_anchor`, `featured_partner`, `food_near_you`, `kotas_near_you`, `sponsored_strip_anchor`, `from_local_menus`, `wings`, `sponsored_collection_anchor`, `fresh_bakes`, `service_cards`, `gardens_local_market`, `all_stores`.
- Each paid placement has an anchor: "after section X" or "inside section X". The campaign's placement type stores its anchor id. It never stores a numeric index.
- Render the organic sections in the fixed order first. Then insert each paid slot at its anchor.
- A paid slot whose anchor is missing is not shown, and an error is logged for admin.
- Add a layout test that renders the homepage with every slot filled and asserts the exact section order in section 4.

Migration: add `anchor_section_id text not null` to `campaign_placements`, backfilled from the placement type.

---

## 3. Durations and pricing

**Campaigns tab** keeps the existing durations: 24 hours, 48 hours, 72 hours, and 7 days, with the current prices shown in the wizard. The clock starts when Fetcha approves the campaign, not when the merchant pays. Keep that rule.

**Shop visibility tab** uses days, with bundles and discounts. Use these starting prices. Every figure is stored in admin, not in code.

| Duration | Pricing rule | Starting price per type (featured store card, sponsored product, sponsored collection) |
|---|---|---|
| 1 day | Per-day rate | R35 |
| 2 days | Per-day rate | R65 |
| 3 days | Per-day rate | R90 |
| 5 days | Bundle, priced below 5 × the 1-day rate | R150 |
| 7 days | Bundle, priced below 7 × the 1-day rate | R200 |
| 8 days and more (custom) | Per-day rate, with a discount that starts at 7 days | R25 per day, minus a discount: 10% at 14 days, 20% at 30 days |

Rules:
- Custom days are typed by the merchant. Show the total before payment.
- Discounts are stored in `boost_pricing`-style tiers in admin (`shop_visibility_pricing`), with `discount_from_days` and `discount_percent`.
- The price shown on the type card is the 1-day price, with "from" in front of it.

---

## 4. Homepage order (from Quick picks, top to bottom)

Apply this order exactly. Reorder the existing sections to match. Add the sections that are missing.

**Anchor ids are in section 2.** Paid slots are marked **[PAID]**. Everything else is organic.

| # | Section | Type | Rule |
|---|---|---|---|
| 1 | **Quick picks** | Organic | Platform-curated category tiles (Kotas, Wings, Desserts, Drinks, Chips, Frozen). Not sold. |
| 2 | **Hero carousel** | [PAID] Top hero carousel | Platform slides always included. One reserved slot for a Fetcha promotion. The other slots are paid. If no platform slide is live, the reserved slot goes to a paid advertiser. If no paid campaign is live, every slot shows Fetcha promotions. Up to 5 slides, one visible at a time, changing every 5 seconds, with swipe. |
| 3 | **Popular near you** | Organic | Products ordered most by customers within the delivery radius in the last 7 days, sorted by order count, then distance. "Ready now" is a badge, not a filter. Items without the badge still show. Up to 10 cards in a carousel. 1 sponsored product per 5 cards, labelled Sponsored. |
| 4 | **Featured stores** | Organic, with [PAID] Featured store card | Shop cards ranked by distance, open status, and rating. Among the first 6 cards, up to 2 may be paid, labelled Sponsored. |
| 5 | **Current offers** | Organic | Live promotions and discounts created by shops, up to 10, sorted by discount size, then distance. Not sold. |
| 6 | **Mid-page banner** | [PAID] Mid-page banner, anchored after Current offers | One banner between sections. It rotates through up to 4 advertisers, each shown for about 6 seconds. Each turn shows one advertiser's banner. |
| 7 | **Featured partner spotlight** | [PAID] Exclusive | One merchant holds the block for the booked period, with a banner and 3 or 4 products. Only one shows at a time. No rotation inside it. |
| 8 | **Food near you** | Organic, with [PAID] Featured store card | Nearest open food shops. 1 sponsored shop per 5 cards, labelled Sponsored. |
| 9 | **Kotas near you** | Organic, with [PAID] Sponsored product | Nearest in-stock kota products. 1 sponsored product per 5 cards. |
| 10 | **Sponsored strip** | [PAID] Thin hook strip, anchored after Kotas near you | One message at a time. Rotates through up to 4 advertisers, changing every 5 seconds. Labelled Sponsored. |
| 11 | **From local menus** | Organic | Dishes ranked by popularity and availability. |
| 12 | **Wings** | Organic, with [PAID] Sponsored product | Nearest in-stock wing products. 1 sponsored product per 5 cards. |
| 13 | **Sponsored collection** | [PAID] Shared collection | One collection at a time, with 3 to 5 products from several merchants, grouped by a theme such as "Weekend braai picks". Paid collections rotate. |
| 14 | **Fresh bakes** | Organic | Nearest open bakers, ready-to-eat items only. |
| 15 | **Service cards** | Service | Live chickens and Parcels entry points. Not sold. |
| 16 | **Gardens and local market** | Organic, with [PAID] Sponsored product | Nearest produce sellers. Loose produce only. 1 sponsored product per 5 cards. |
| 17 | **All stores** | Organic, with [PAID] Featured store card | Full list sorted by distance. Up to 2 of the first 10 cards may be paid, labelled Sponsored. |

**Spacing rule:** no two paid slots appear back to back. Keep at least two organic sections between any two paid slots.

**Home shows food only**, plus the Gardens and local market section. Shop departments (groceries, liquor, hubbly, sealed drinks) do not appear on Home.

---

## 5. Open, closed, and night behaviour

This is the rule for every section that shows shops or products.

**Keep the last open set visible.** When a shop closes, its cards stay in their section and show a closed state. They are not removed.

- **Closed card:** the same card, with a grey overlay, a "Closed" badge, and "Opens at [time]". Tapping it opens the shop page with browsing allowed but ordering disabled.
- **Next opening:** the section refreshes at the shop's next opening time. A shop that has not opened for 24 hours drops out of organic sections.
- **Sections never go blank at night.** If every shop in a section is closed, the section shows the closed cards from the last open window. It does not show an empty state.
- **Empty state only when no shop has ever been open in the zone.** Show a single message: "No shops here yet. We'll let you know when they open."
- **Paid campaigns on closed shops:** a paid card for a closed shop keeps serving in its closed state, so the merchant is not charged for an empty slot. The campaign clock keeps running.
- **Ordering:** no order can be placed from a closed card. The cart shows "This shop is closed until [time]".

Store the snapshot in `section_snapshots` (section id, zone id, ordered card ids, captured_at), refreshed whenever a shop's open status changes. Serve the last snapshot when the live query returns nothing.

---

## 6. Data and migrations

Names are examples; match the existing schema first.

- `campaign_placements`: add `anchor_section_id`, `booking_tab` (`campaigns` or `shop_visibility`), `placement_type`, `max_advertisers`, `rotation_seconds`, `is_enabled`.
- `shop_visibility_pricing`: id, type (`featured_store_card`, `sponsored_product`, `sponsored_collection`), duration_days, price_cents, is_bundle, discount_from_days, discount_percent, is_active, updated_by, updated_at. Seeded inactive, admin sets the prices.
- `shop_visibility_bookings`: id, vendor_id, type, starts_at, ends_at, duration_days, price_cents, payment_method (`earnings` or `paystack`), status, created_at. Vendors read their own. Customers have no policy.
- `section_snapshots`: id, section_id, zone_id, card_ids (uuid array), captured_at. Written by a scheduled job and on open-status changes.
- `homepage_sections`: id (the anchor id), display_order, is_enabled. Admin can reorder. Changes are logged.

---

## 7. Admin

- **Campaign placements:** enable or disable each placement, set the anchor, the advertiser cap, and the rotation time. Every change is logged with a reason.
- **Shop visibility pricing:** set the type prices, bundles, and discount tiers.
- **Homepage sections:** reorder, enable, or disable sections. Log every change.
- **Snapshot monitor:** see which sections are serving from a snapshot and since when.

---

## 8. Tests

- Anchoring: each paid slot appears after or inside its anchor, regardless of how many organic sections are rendered before it.
- Layout: the homepage order matches section 4 exactly.
- Hero: one reserved slot for a platform promotion; paid fills the rest; if no paid campaign, all slots show platform promotions; never blank.
- Caps: Popular near you never shows more than 1 sponsored product in 5 cards; Featured stores never shows more than 2 paid in the first 6; All stores never more than 2 paid in the first 10.
- Mid-page banner and sponsored strip: rotation never shows more than 4 advertisers; one advertiser per turn.
- Shop visibility: the merchant's cover and listed items are used automatically; no free-text fields are present; the Sponsored label is always shown.
- Pricing: 1 to 3 day prices use the per-day rate; 5 and 7 day prices use bundles; custom discounts start at 7 days.
- Night: a section whose shops are all closed shows snapshot cards, not an empty state; a shop closed for 24 hours drops out of organic sections; ordering is blocked on closed cards.
- Privacy: no vendor identity is exposed in the customer's view of a paid collection beyond the sponsored shop's own card.

---

## 9. Definition of done

- The vendor wizard has Campaigns and Shop visibility tabs, with the placements and types in sections 1 and 3.
- Every paid slot renders at its anchor, never at a numeric position.
- The homepage order matches section 4, starting from Quick picks.
- Sections never go blank at night; closed shops show a closed state, and snapshots fill the gap.
- Caps, rotation limits, and labels match section 4 exactly.
- Prices and discounts are set in admin, not in code.

Report back with: files changed, migrations added, the anchor map, the snapshot job, the admin screens added, and any conflicts with the existing wizard, homepage, or payment code.
