# Fetcha Advertising System: Homepage Spec

Companion files: **fetcha homepage order** (simple order diagram) and **fetcha homepage annotated** (same order, each row labelled with how it is shown).

## 1. The principle

Every section is organic first. Paid placements are added to set positions inside a section, and they are always labelled **Sponsored**. A paid slot never bypasses delivery eligibility, availability, or open status. Merchants buy access to an audience and a placement, not a guarantee that every customer will see them.

## 2. Homepage order (final)

| # | Section | Type | How it is shown |
|---|---|---|---|
| 1 | Header (location, search, cart) | Navigation | Always visible |
| 2 | Category chips | Navigation | Food, Liquor, Hubbly, Groceries, Live chickens, Parcels |
| 3 | Hero carousel | **Slot A, paid shared** | Platform slides always included. Paid slides rotate, one advertiser per slide |
| 4 | Quick picks | Organic | Platform-curated categories |
| 5 | Popular near you | Organic | Ranked by orders, distance and ready-now. 1 sponsored product per 5 cards |
| 6 | Featured stores | Organic + **Slot B** | 2 sponsored store cards per first 6 |
| 7 | Current offers | Organic | Live deals, including merchant promotions |
| 8 | Mid-page banner | **Slot C, paid shared** | Rotating banner between sections. One advertiser per rotation |
| 9 | Featured partner spotlight | **Slot D, paid exclusive** | One merchant, booked for a fixed period. Phase 3 |
| 10 | Food near you | Organic | Nearest open shops. 1 sponsored shop per 5 |
| 11 | Kotas near you | Organic | Nearest in-stock products. 1 sponsored product per 5 |
| 12 | Sponsored strip | **Slot E, paid shared** | Thin strip between category rows |
| 13 | From local menus | Organic | Dishes ranked by popularity and availability |
| 14 | Wings | Organic | Nearest in-stock products. 1 sponsored product per 5 |
| 15 | Sponsored collection | **Slot F, paid shared** | Curated set of 3 to 5 merchants or products. Phase 3 |
| 16 | Fresh bakes | Organic | Nearest open bakers |
| 17 | Service cards (Live chickens, Parcels) | Service | Entry points, not sold |
| 18 | Groceries and garden fresh | Organic | Move to the Shop tab under the Eat and Shop split |
| 19 | All stores | Organic + limited sponsored | Distance first. 2 sponsored shops per first 10 |

Rule of thumb: no two paid slots appear back to back. Keep at least two organic sections between any two paid slots.

## 3. Two ways a paid slot chooses who to show

### 3.1 Shared slots (Slots A, B, C, E, F, and the sponsored product and shop cards)

A shared slot holds a rotation of eligible campaigns.

- **Eligibility filter first.** A merchant is only eligible if their campaign is live, their shop delivers to the customer's location, they are open or available, and the item is in stock.
- **Show 6 to 8 businesses at a time** in a carousel-style slot, or one per slot in a rotating banner.
- **Nearest first among eligible merchants.** The shortest delivery distance to the customer is the first tie-breaker.
- **Then rotate fairly.** Within the nearest group, rotate so that no merchant is shown more often than their booked share. Campaigns are capped by daily impressions so one merchant can't dominate.
- **Then campaign price.** Higher-paying campaigns get more rotation share, but only within the eligible set.

### 3.2 Individual paid spot (a single-merchant slot)

A single-merchant slot, such as Slot D, is shown to customers near the merchant.

- **Targeting radius.** The merchant chooses a radius within their delivery zone, for example 3 km.
- **Nearest customers first.** Customers closest to the merchant see the slot first. Customers further away only see it if the slot has unfilled impressions.
- **Fixed period.** The merchant pays for a defined number of days. The clock starts at approval, as the current vendor screens show.
- **One merchant at a time** for that slot.

## 4. Organic ranking (all non-sponsored sections)

Applied in this order:

1. **Eligibility:** delivers to the customer, is open or available, and has the item in stock.
2. **Section relevance:** the shop or product matches the section's category.
3. **Distance:** closer first.
4. **Quality and demand:** ratings, orders in the last 30 days, and ready-now status.
5. **Customer history:** boost what the customer has ordered before, where the section allows it.

Organic results never include a merchant who has been removed for policy reasons, even if they have paid.

## 5. Shops versus items

Sponsored items and sponsored shops follow the same rules, with one difference:

- **Sponsored shop** (Featured Store Card, Food near you, All stores): the shop card is promoted. Its item thumbnails are its own top-selling items, pulled automatically.
- **Sponsored product** (Popular near you, Kotas, Wings, Groceries): one product card is promoted. It keeps the normal product-card layout and price, with a Sponsored label.

Neither can promote an item that is out of stock, priced differently from the catalogue, or outside the customer's delivery area.

## 6. Labelling and transparency

- Every paid card or banner carries a visible **Sponsored** label.
- Paid slots never look like platform content. Use the platform's own card design only for organic items.
- Keep a record of every campaign, its placement, and its impressions, so any complaint can be checked.
- Have a lawyer confirm the advertising and consumer disclosure wording before launch.

## 7. What the merchant buys

| Product | Who sees it | Booking |
|---|---|---|
| Hero Banner (Slot A) | Customers in the campaign's zone | Shared rotation, daily price |
| Featured Store Card (Slot B) | Customers in the store's delivery area | Shared, daily price |
| Mid-page Banner (Slot C) | Customers in the campaign's zone | Shared rotation, daily price |
| Sponsored Strip (Slot E) | Customers in the campaign's zone | Shared rotation, daily price |
| Featured Partner (Slot D) | Customers near the merchant | Exclusive, fixed period |
| Sponsored Collection (Slot F) | Customers in the collection's zone | Shared, fixed period |
| Sponsored product or shop cards | Customers in the merchant's delivery area | Shared, daily budget |

Prices come from the existing vendor campaign prices and the admin pricing settings. Do not publish the pricing rules to customers.

## 8. What the merchant sees

Merchants see, per campaign:

- Impressions, clicks, orders, and orders per R100 spent.
- Where the campaign appeared (section, slot, and zone).
- Remaining budget and days left.
- Whether the campaign is live, waiting for approval, paused, or ended.

They never see another merchant's data.

## 9. Phases

1. **Organic only.** Ranking, eligibility, and distance. No paid slots live.
2. **Sponsored cards.** Featured Store Card (Slot B), sponsored products and shops, labelled.
3. **Premium slots.** Hero (Slot A), Mid-page (Slot C), Sponsored Strip (Slot E), then Featured Partner (Slot D) and Sponsored Collection (Slot F).
4. **Merchant dashboard.** Full reporting and budget controls.

Start with phase 1 and 2 at launch. Only add exclusive slots once there is enough traffic to fill them, otherwise you're selling space nobody sees.

## 10. Open decisions

1. Confirm whether the Home tab is Food only, or whether it keeps groceries and garden fresh (the current screenshot shows both).
2. Confirm the radius default for individual slots (proposed: 3 km).
3. Confirm the daily impression cap per merchant per slot.
