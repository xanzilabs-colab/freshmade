# Deli Eats: Shop Lists and Shop Runs, Feature Spec v1

## 1. What it is

**Shop Lists** let a customer write (or upload) a shopping list, group it, mark priorities, and pay once. A shopper then buys the list and delivers it.

**Shop Run** is the shopper's job. It's the driver's side of a Shop List. Drivers see Shop Runs in their own tab, separate from orders and parcels.

A **Stokvel** is a group version of a Shop List. One person pays, and members approve the list and track it. The stokvel spec covers the group pot. This spec covers the list and the run.

---

## 2. Where it lives in the app

Browse is the shop side of the app. Its layout, top to bottom:

1. Header: logo, delivery address, cart.
2. **Search row:** search field (full width) and the new **Shop Lists** button.
3. Shop-type grid: Groceries, Liquor, Hubbly, Live chickens.
4. Shop Lists card row: Shopping list, Errands, and Stokvel (see section 3).
5. Sticky menu: appears after the grid and sticks to the top as you scroll. It carries the search icon and the "+" button.

### Placement decision: the search row

The **Shop Lists button** sits at the right end of the search row, the same height as the field and 44 px round. It's always visible at the top of Browse, which is where people start.

Why not a floating button: a floating button covers the shop grid and the sticky menu, and it competes with the active-orders bar at the bottom. The search row is the first thing a customer looks at, and it's already the place where shop tasks start.

Also add **Shop Lists** to the "+" sheet on the sticky menu, so it's reachable after scrolling.

### Button details

- Icon: a list with a check mark.
- Badge: a count of active lists (drafts excluded). Hidden when zero.
- Tap: opens the Shop Lists screen.
- Long press: nothing. Keep it simple.

---

## 3. Shop Lists card row (Browse)

Three cards side by side, each a clear entry point:

| Card | What it does |
|---|---|
| Shopping list | A personal list with budget and priorities, for planning your own shop |
| Stokvel | A group list with a host, members, and a shared pot |
| Errands | Anything the catalogue doesn't have. A driver finds it and buys it. |

Shopping list and Shop Lists are the same feature. The card is the shortcut on the Browse page. The button in the search row is the same destination.

---

## 4. Shop Lists screen

### Home of the screen
- Tabs: **Active**, **Drafts**, **Completed**.
- Floating **New list** button at the bottom right.

### Creating a list
1. Tap **New list**. Choose **Start from scratch** or **Upload a list**.
2. **Upload:** take a photo, pick a screenshot, pick a PDF, or paste text. The app shows a progress message: "Reading your list…". Gemini returns items, which open in the editor. Low-confidence items are highlighted.
3. **Header fields:** list name (required, shown on the receipt), budget (optional), delivery address.
4. **Items:** each row has name, quantity, first brand choice, second brand choice (both optional), note, and priority.
5. Tap **Done**. Items are grouped into sections (Fresh and bakery, Cold drinks, Canned and dry goods, Cooking and pantry, Household, Toiletries, Snacks, Hubbly, Liquor 18+, Live poultry, Other).
6. In the grouped view, sections can be reordered (the order is the priority), and items can be moved between sections or marked priority. Priority items also appear in a Priority strip at the top.
7. Matched items show a catalogue photo beside them. Unmatched items show a neutral icon and the label "Not in catalogue". Customers can tap "Not this" on any photo.
8. Tap **Continue**. This opens the normal checkout, the same as Eat.

### Checkout
- Payment options: card or online (Paystack), EFT, wallet, and cash only if admin has switched cash on.
- A holding amount is charged for items not yet priced. Items in the catalogue are priced at the platform price.
- After payment, a Shop Run is created, and the customer gets a receipt with the list name.

---

## 5. Shop Run, driver side

### Tabs
The driver's Active screen has three tabs: **Orders**, **Parcels**, and **Shop Runs**. Shop Runs are never mixed with orders.

### Claiming
- A Shop Run card shows the list name, number of items, sections, budget, and distance.
- Claiming works like orders: the first driver wins, and others see "Already claimed".

### Starting: choose a mode
Tap **Start shopping**. A sheet asks for the mode:

- **Partner pickup.** A partner shop (for example Score One, a cash-and-carry, or a local spaza) collects and packs the items. The driver browses on the customer's behalf inside the Run cart. The partner prepares the order and the driver collects it.
- **In-store.** The driver goes into a supermarket (Spar, Pick n Pay, Game, Shoprite), buys the items, and packs them into brown bags. The driver pays with the company float.

**Routing for partner pickup:** the app shows each partner by how many list items it stocks and the estimated total. Sort by items covered, then price. If no single partner covers most items, offer "Split across 2 shops".

**Customer message on start:** "A shopper has started your Shop Run."

### Working the list
- Full-screen button (expand icon on the run card) opens the list full screen.
- Progress bar at the top: found, not found, skipped, remaining.
- Each row: a circle checkbox on the left, the product photo beside it, and a menu button on the right. Press and hold the row also opens the menu.

**Row menu:**
1. **Add note**
2. **Mark not found**
3. **Request alternative**

**Request alternative**
- Note is required: what was found instead.
- Photo is optional, with a camera icon.
- The customer gets the note and photo, and taps **Approve** or **Decline**.
- Approve: the item is Substituted at the price the driver enters.
- Decline: the item is Skipped.

**Skip**
- The driver can skip an item. There's an **Undo** for 60 seconds. After that the row is locked.

**Quantity colours**
- Green: quantity met.
- Amber: partial.
- Red: missing.

### Cart mode (partner pickup)
- Scan each item's barcode with the phone camera, or search the catalogue. Scanning adds it to the Run cart and ticks the row.
- The cart shows differences from the list in colour. Fix quantities in the cart.
- Checkout from the cart confirms the Run. The partner prepares it.
- If a partner doesn't have barcodes, the driver ticks rows manually.

### Collection and packing
- In-store: photograph each till slip. Photos are attached to the Run.
- Pack in brown bags and seal them. Record the bag count when completing.

---

## 6. Customer view

- Live status per item: pending, found, not found, substituted, skipped.
- WhatsApp messages at: run started, alternative request (with note and photo), run completed, and items not found.
- Completed summary: found, not found, substituted, skipped, total, and refunds for not-found and skipped items.
- Refunds go to the customer's wallet.

---

## 7. Statuses

**Shop List:** draft → submitted → paid → claimed → shopping → packed → out for delivery → delivered → closed. Also cancelled.

**Item:** pending → found, not found, substituted, or skipped.

**Alternative request:** requested → approved or declined.

---

## 8. Rules

1. The customer's typed text always wins. A matched image never replaces what the customer wrote.
2. Gemini suggests. The customer confirms the list before paying.
3. Prices come from the catalogue or from receipts. Never from the list.
4. Items can't change once the run is packed.
5. Only one driver can claim a run.
6. Not-found and skipped items are refunded.
7. Cash is off unless admin switches it on.
8. Supermarket names appear as text only. Do not use their logos without permission.

---

## 9. Decisions to confirm

1. **Cash.** Switch on for the full order, or only for topping up the holding amount?
2. **Partner agreements.** Score One, Spar, and the spazas need signed terms before partner pickup goes live. Start with in-store only if not ready.
3. **Alternatives.** Should the customer pre-approve "any brand, same size" to skip the request step?
4. **Holding amount.** Based on the budget, or a fixed amount set in admin?
5. **Errands.** Keep as a separate card (agreed), or fold into Shop Lists as an "Can't find it?" item?

---

## 10. Build pieces

- Full build instructions, migrations, Edge Functions, and environment setup: see **copilot shop lists prompt**.
- Code snippets for the Browse placement are in section 2 of that prompt.
