# Copilot Prompt: Rebuild the Shop Page, Category Split, Routing Engine, and Vendor Boost

You are working in the existing Fetcha codebase: customer app, vendor app, admin dashboard, Supabase (Postgres, Auth, Edge Functions), Paystack, and the wallet ledger. Maps use Leaflet with OpenStreetMap. Google Maps is not used.

Companion file: the migrations (run in order), the product card component, and the routing cost function are in **copilot shop boost migrations and snippets**. Use them as the starting point, and match their column names to the existing schema before running them.

Before writing code:
1. Read the current Shop page code, the Home (food) page code, the category and department definitions, the catalogue and listing tables, the cart and checkout code, the wallet, the Paystack integration, and the existing routing or fulfilment code.
2. Do NOT drop or rename existing tables, columns, or policies. Add migrations only.
3. Reuse the existing cart, checkout, receipt, wallet, and audit code. Do not build a second cart or payment path.
4. Commit in small steps: category split, unique-item aggregation, Shop page layout, product card, routing engine, boost data and admin, boost purchase, tests.
5. If anything conflicts with this prompt, stop and ask.

Do not change the Home tab's layout or sections except as stated in section 2. The tab is named "Home" in this prompt. Do not rename it.

---

## 1. What this changes

- The **Shop** page becomes a unified shopping catalogue: one product list, one price per product per zone, one cart, no shop storefronts.
- The **Home** tab shows food only: restaurants, shisanyamas, street food, kotas, quarters, traditional plates, offal, walkways, desserts, and ready-to-go bakery and cafe items.
- The routing engine chooses which partner shop fulfils each item, weighing stops, distance, and stock.
- Vendors who sell shop items (not food) can pay for a **boost**: a routing preference that increases how often the engine chooses their shop, within limits.

---

## 2. Category split (decide by department, not by vendor name)

Every vendor and every product has a department. The department decides which tab shows it. Set it on the vendor and the category, and enforce it in the database.

**Home (food only)**

- Shisanyama and braai stores
- Street food and quarters
- Traditional plates
- Offal and walkways
- Kotas, burgers, wings, chicken meals, and other hot food
- Desserts and ice cream sold ready to eat (cups, cakes by the slice, scoops)
- Cafe items and bakery items sold ready to eat (fresh scones, vetkoek, vetkoek with mince, cakes for eating now)

**Shop (everything else)**

- Groceries, including packaged bread, canned goods, pantry, cooking staples, household, toiletries
- Sealed drinks, including cans, bottles, multipacks, and juice
- Liquor (18+)
- Hubbly and smoking accessories
- Gardens and local market (see below)
- Live chickens (gated)
- Shopping list, Stokvel, and Errands entry cards

**Gardens and local market**

- Rename the old "Home and garden nurseries" department to **Gardens and local market**.
- It is a shop department. Its items are fresh produce (tomatoes, onions, potatoes, morogo, and similar), sold loose.
- It also has its own dedicated section on Home, under the name "Gardens and local market", showing nearby produce sellers. Other shop departments must not appear on Home.

**Rules**

- A vendor belongs to one department. A vendor whose primary department is food appears only on Home. A vendor whose primary department is shop appears only on Shop.
- A product cannot be listed under a department different from its vendor's department.
- Where a bakery sells both packaged bread (Shop, Bakery aisle) and fresh ready-to-eat bakes (Home), split them by product, not by vendor. Enforce this with a `department` field on each product.
- Admin can change a department, and every change is logged with a reason.

**Migration** (`YYYYMMDDHHMMSS_department_split.sql`)

- Add `departments` with values: `food`, `shop`, `gardens_local_market`. Use an enum or check constraint.
- Add `department` to vendors and to catalogue products, not null, with a default backfilled from the current category.
- Add a database constraint that a product's department matches its vendor's department, except where the product sets an override and the override is approved by admin.

---

## 3. Shop page: layout, in order

Use this order. Do not add other sections, and do not add visibility advertising to this page.

1. **Header:** logo, current location pill, cart button with count. The location pill must show "Set your location" when no location is set, never "Finding address…" for more than 5 seconds.
2. **Page title:** "Shop" and one line of text, for example "Everyday groceries and drinks, delivered."
3. **Search field,** full width, with the search button to its right. Use the same search row design as the Browse search row from the earlier spec. One search row only.
4. **Category strip,** one row of shop categories: All, Groceries, Drinks, Liquor (18+), Hubbly, Gardens and local market, Live chickens (gated). Each chip is a pill. Only one category strip exists on this page. Do not show a second strip for the same categories.
5. **Entry cards,** one row of three: Shopping list, Stokvel, Errands. Each card has an icon, a title, and one line of text.
6. **Sections,** one per department and aisle, in this order:
   - Groceries (aisles: Bakery, Canned and dry goods, Cooking and pantry, Household, Toiletries)
   - Drinks (sealed drinks, juice, water)
   - Liquor (18+) — hidden until the liquor category is enabled
   - Hubbly and smoking accessories — hidden until enabled
   - Gardens and local market — loose produce, shown with a per-kg or per-bunch unit
   - Live chickens — hidden until enabled
7. **Footer** with the standard footer component.

Each section has a heading, a one-line subtitle, and a horizontal row or a grid of product cards. A "See all" link opens the category as a grid.

**Do not show:** shop storefront cards, restaurant cards, kotas, wings, fresh bakes, "From local menus", or any food section on this page. Do not show a "Sponsored" label on this page, because boost is routing preference, not visibility.

**No shortcuts:** the Shop page has one search row, one category strip, one set of entry cards, and one set of sections. Remove any duplicate navigation, repeated chips, or repeated headings.

---

## 4. Product card design

Use this design for every Shop product card. It replaces the current card.

- **Size:** a fixed square image area with rounded corners, then the text below. All cards in a row are the same width.
- **Image:** a clean product photograph on a plain light background. No packaging is shown for loose produce, so the picture matches what the customer receives. Use a consistent placeholder for missing images, with the department's icon and no text saying "Not checked in" or "Shop closed".
- **Plus button:** a circular avatar, 40 px, in the bottom-right corner of the image, overlapping the edge. It is the primary teal colour with a white plus icon. Tapping it adds one unit to the cart. Once an item is in the cart, the plus button becomes a stepper with minus, the quantity, and plus, in the same circle.
- **Name:** one line, bold, truncated with an ellipsis.
- **Size:** one line, regular, grey, for example "700g" or "per kg".
- **Price:** one line, bold teal, the platform's zone price. Never show a per-shop price.
- **Stock:** one small chip under the price. Show "N in stock nearby" when the combined stock is above 10. Show "Only N left" when it is 10 or fewer. Do not show a chip when stock is zero, because the product is hidden.
- **Availability note:** one small line, grey: "Available from N nearby partners." Do not list the partner names on the card.

Loose produce uses the same card with the unit label "per kg" or "per bunch". The price shown is the price per unit, and the cart shows an estimated weight, with the final price confirmed on the receipt.

---

## 5. Unique items and combined stock

Each product is shown once, however many vendors stock it.

**Identity:** group listings into one product by barcode, or where no barcode exists, by normalised brand, name, and size. Admin can merge duplicates in the catalogue.

**Visibility rule:**
- If no eligible vendor in the customer's zone has the product in stock above the buffer, the product is hidden.
- If at least one eligible vendor has it, the product is shown once.
- If several vendors have it, show one card with the combined stock, the sum of stock across eligible vendors above their buffer.

**Eligible vendor:** open or available, delivers to the customer's zone, claims the product, and has stock above the buffer. The buffer stays at 2 units, as in the vendor rules.

**Price:** one zone price from the catalogue. Vendors do not change the customer price. Their agreed payout is handled in the ledger.

**Example:** Brand X bread is stocked by Shop A (8 units) and Shop B (3 units) inside the zone. The customer sees one card, "Brand X bread, 11 in stock nearby". If Shop C also stocks it but is outside the zone, it does not count.

---

## 6. Routing engine

The routing engine decides which vendor fulfils each item in an order. It runs for every paid Shop order and again if a vendor cannot fulfil an item. Keep this module deterministic and tested. Do not use AI in it.

### 6.1 Inputs

- Customer delivery point (lat, lng), and the zone.
- The basket: product IDs and quantities.
- Candidate vendors in the zone: open or available, stocking at least one basket item above the buffer.
- For each candidate: location, stock per product, average prep time, and whether it has an active boost.
- Distance and travel-time estimates between each candidate and the customer, and between candidates. Use a straight-line distance with a road factor (1.3) if no routing service is available, and log that it was used.
- Pricing settings: per-stop fee, cost per kilometre (for the fuel and driver estimate), and the maximum number of stops.

### 6.2 Objective

Minimise a total cost for the order, computed as:

**Total cost = driver travel minutes + stop penalty × number of stops + distance penalty + stock-risk penalty − boost bonus**

- **Driver travel minutes:** route time from the rider's start point, through the chosen shops in order, to the customer.
- **Stop penalty:** a fixed minutes value per stop, set in admin (proposed: 6 minutes). This makes many small stops expensive.
- **Distance penalty:** cost per kilometre travelled, converted to minutes-equivalent. Set in admin.
- **Stock-risk penalty:** a penalty for a vendor whose stock is at or near the buffer for an item in the basket, or whose recent cancellation rate is high. This is a penalty only. It never removes a vendor from the candidate list on its own.
- **Boost bonus:** a bonus subtracted from the cost, described in section 7. It is capped.

### 6.3 Choosing the set of shops

1. Enumerate candidate sets of 1, 2, or 3 shops (never more than the maximum stops in admin). Stop at 3 even if more stops would be cheaper.
2. For each set, check that together the shops can cover every basket line at the required quantity. If a line cannot be covered, the set is invalid.
3. For each valid set, choose the best order of stops from the rider's start point, through the shops, to the customer.
4. Compute the total cost. Pick the lowest.
5. Ties go to: fewer stops, then higher combined stock buffer, then shorter total distance.

**Practical behaviour, as an example:**

- Five nearby shops each have one item of a basket, and no shop has more than that. The engine compares five stops with a slightly further shop that has four of the five items. The further shop wins if its extra distance costs less than the four extra stops.
- A nearby shop has all items except one. The engine compares two stops, with the second shop supplying the remaining item, against a further shop that has everything. It chooses whichever is cheaper overall, using the stop penalty and distance.
- A further shop is only chosen if the extra travel is justified by fewer stops. Cap the detour: a shop is not considered if adding it increases the trip beyond the maximum total distance in admin (proposed: 12 km).

### 6.4 Outputs and logging

- The chosen shop or shops, the stop order, and the items assigned to each.
- Estimated travel time and distance per stop.
- Log every candidate set considered: its stop count, total distance, total cost, whether it was valid, and why any were rejected.
- Store the decision on the order, so admin can see why it was made.

### 6.5 Fallback

- If a chosen shop rejects or cannot fulfil an item, re-run the engine for that item only, excluding the failed vendor. Do not cancel the order.
- If no valid set exists, tell the customer which items are unavailable, remove them with a message, and let the customer confirm the new total before payment.

---

## 7. Vendor boost (paid routing preference)

Boost lets a shop pay for a routing preference. It does not change what customers see, what they pay, or which products appear.

**Who can buy it**

- Shop-department vendors only. Food-department vendors cannot buy boost, because they already have their own promotions and campaigns on Home.

**What it does**

- It adds a capped bonus to the routing cost in section 6.2, so the engine picks this vendor more often when they are a reasonable choice.
- It applies only when the vendor is within a boost radius of the customer (set in admin, proposed: 5 km). Beyond that radius, the boost bonus is zero.
- It never overrides stock availability, the maximum number of stops, the maximum detour, or the customer's zone. A boosted vendor that cannot cover the basket is never chosen.
- The bonus is capped at a fixed share of the cost (set in admin, proposed: 10%), so boost can never dominate the choice.

**Transparency**

- The boost terms are in the vendor agreement: what boost is, that it is a routing preference, and that it is capped and distance-limited.
- Customers are not shown boost. Do not label shop products as sponsored.

### 7.1 Boost pricing

Create a boost purchase screen, reached from the vendor app's account page or the bottom menu, labelled "Boost your store". It shows these options:

| Option | Duration | Price (admin-set) |
|---|---|---|
| 1 | 24 hours | base flat fee |
| 2 | 2 days (48 hours) | set in admin |
| 3 | 3 days (72 hours) | bundle, priced below 3 × the 24-hour fee |
| 4 | 5 days | bundle, priced below 5 × the 24-hour fee |
| 5 | 7 days | bundle, priced below 7 × the 24-hour fee |
| Custom | Any number of days, from 8 days | per-day price, with a discount that applies from 7 days |

- Use days for every option from 2 days upwards. The 24-hour option is the only hours-based option.
- Every price, discount, and bundle is stored in `boost_pricing` in admin, not in code.
- Custom days: the price is the number of days multiplied by the per-day rate, minus the discount for the tier. The discount starts at 7 days and grows with length. Set the tiers in admin. Show the total before payment.
- The boost starts immediately after payment and runs until it ends. Show the start and end dates in the vendor app.
- A boost cannot be stacked. Buying a new boost while one is active extends it from its end date.

### 7.2 Checkout for boost

- Two payment options: **Earnings** (the vendor's wallet balance) and **Online**.
- If the earnings balance covers the total, Earnings is enabled. If not, disable Earnings, show the shortfall, and leave Online enabled.
- Online uses Paystack and offers card, Apple Pay, and Google Pay, through the existing Paystack integration.
- Use the existing wallet ledger for the earnings payment, with an entry of type `boost_purchase`.
- On a successful payment, activate the boost. A failed or cancelled payment does not activate it.

### 7.3 Data

- `boost_pricing`: id, option_type (`hours`, `days`, `bundle`, `custom_per_day`), duration_hours, duration_days, price_cents, discount_from_days, discount_percent, is_active, updated_by, updated_at.
- `vendor_boosts`: id, vendor_id, starts_at, ends_at, duration_days, price_cents, payment_method (`earnings` or `paystack`), status (`active`, `ended`, `cancelled`), created_at.
- `routing_settings`: stop_penalty_minutes, cost_per_km, max_stops (3), max_detour_km (12), boost_radius_km (5), boost_bonus_cap_percent (10), road_factor (1.3). Admin-editable and logged.

---

## 8. Admin

- **Departments:** change a vendor's or product's department, with a reason. The change is logged.
- **Boost pricing:** edit the options and tiers in `boost_pricing`. Each change is logged with before and after values.
- **Routing settings:** edit `routing_settings`. Each change is logged.
- **Routing monitor:** show each order's chosen shops, stop order, total cost, and the rejected candidates with reasons.
- **Boosts:** list active and ended boosts per vendor, with start and end dates and payment method.

---

## 9. Tests

- Department: a food vendor's products never appear on Shop; a shop vendor's products never appear on Home, except the Gardens and local market section on Home, which shows only produce sellers.
- Unique items: one card per product; combined stock equals the sum over eligible vendors above their buffer; a product with no eligible stock is hidden.
- Routing: never returns a shop outside the zone; never returns a set that does not cover the basket; never returns more than 3 stops; respects the maximum detour; picks fewer stops when the extra distance costs less; falls back without cancelling the order.
- Boost: a food vendor cannot buy boost; boost bonus is zero beyond the boost radius; boost bonus never exceeds the cap; boost never selects a vendor that cannot cover the basket.
- Boost checkout: Earnings is disabled when the balance is insufficient; a successful Paystack payment activates the boost; a failed payment does not; buying a boost while one is active extends it.
- Pricing: custom-day totals match the admin tiers, and the discount starts at 7 days.
- Card: the plus button adds one unit; the stepper appears after the first add; the stock chip shows the correct text at 10 and below.

---

## 10. Definition of done

- The Shop page shows only shop departments, in the order in section 3, with the search row, one category strip, the entry cards, and the sections.
- The Home tab shows only food, plus the Gardens and local market section.
- Each product appears once, with combined stock from eligible vendors, a zone price, and a circular plus button.
- The routing engine chooses shops by total cost, with the stop limit, detour limit, and logging in place.
- Vendors who sell shop items can buy boost by days, with bundles and custom days, and pay from earnings or online through Paystack, including Apple Pay and Google Pay.
- Boost influences routing only within its radius, and never changes what customers see or pay.

Report back with: files changed, migrations added, Edge Functions added, the admin screens added, the settings created, and any conflicts with the existing Shop, Home, cart, or wallet code.


---

## 11. Confirmed decisions (apply these exactly)

1. **Bakeries and cafes:** ready-to-eat bakes and cafe items go on **Home**. Packaged bread and other sealed bakery goods go on **Shop**, under Groceries, Bakery.
2. **Boost radius:** 5 km by default. It is calculated automatically from the vendor's shop location, which is captured at onboarding. The vendor can change the shop location in their settings, and the radius follows it. Do not ask the vendor to enter a radius separately.
3. **Boost bonus cap:** 10%, as in section 7.
4. **Detour limit:** 12 km, as in section 6.3.
5. **Boost visibility:** boost is never shown to customers and never labelled. It is a routing preference only, disclosed in the vendor agreement.
