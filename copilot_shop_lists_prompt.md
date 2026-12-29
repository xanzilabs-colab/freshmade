# Copilot Prompt: Shop Lists and Shop Runs

You are working in the existing Deli Eats codebase: customer and driver mobile app, vendor and admin dashboards, Supabase (Postgres, Auth, Storage, Edge Functions), Paystack, WhatsApp Cloud API, wallet ledger, order and receipt code, and the Shops catalogue (Browse). Maps use Leaflet with OpenStreetMap, not Google Maps.

Before writing code:
1. Read the existing Browse/catalogue code, the cart and checkout code, the wallet ledger, the order and driver claim flow, the receipt code, the parcel and Ask-a-Driver migrations, and the stokvel spec if it exists.
2. Do NOT drop or rename existing tables, columns, or policies. Add migrations only.
3. Reuse the existing checkout (same flow as Eat), wallet, receipt, WhatsApp send helpers, and audit log.
4. Commit in small steps: migrations, Gemini functions, customer list builder, checkout hook, driver runs, customer live view, admin.
5. If anything conflicts with this prompt, stop and ask.

---

## 1. Names

- **Feature name (customer):** Shop Lists.
- **Driver job name:** Shop Run.
- **Group version:** Stokvel, as a Shop List with a host and members (see the stokvel spec). Do not build the group pot here, only the shared list hook.
- Use these names in all UI text, notifications and receipts. Never say "driver" to customers. Use "Your shopper has started your list" or "A shopper has started your Shop Run".

---

## 2. Entry point (decided placement)

Browse layout, top to bottom: header (logo, address, cart) → search row → shop-type grid → Shop Lists card row → sticky menu (appears after the grid).

**Placement:** the Shop Lists button sits at the right end of the search row, 44 px round, the same height as the search field. Also add "Shop lists" to the "+" sheet on the sticky menu. Do not use a floating button.

**Snippet: search row (in `viewAisles`, replace the plain `searchBar` call):**

```js
// inside viewAisles(), in place of ${searchBar('Search shops…')}
`<div class="sl-row">${searchBar('Search shops…')}
  <button class="sl-btn" data-a="nav" data-to="shoplists" aria-label="Shop Lists">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/></svg>
    <span class="sl-badge" id="slBadge" hidden></span>
  </button>
</div>`
```

**Snippet: CSS (add before `</style>`):**

```css
.sl-row{display:flex;gap:10px;align-items:center;padding:0 16px}
.sl-row>*:first-child{flex:1;min-width:0}
.sl-btn{position:relative;width:44px;height:44px;border-radius:50%;border:none;background:#13231A;color:#fff;display:grid;place-items:center;flex:0 0 44px;cursor:pointer}
.sl-badge{position:absolute;top:-3px;right:-3px;min-width:18px;height:18px;border-radius:9px;background:#C9552B;color:#fff;font-size:11px;font-weight:700;display:grid;place-items:center;padding:0 4px}
.sl-badge[hidden]{display:none}
```

If `searchBar()` already adds its own horizontal padding, remove the `padding:0 16px` from `.sl-row` so the gutter isn't doubled.

**Snippet: "+" sheet entry (in `openMore`, add to the items array):**

```js
['Shop lists','Build a list and shop it',"nav","shoplists"],
```

**Snippet: route (in the router, add with the other routes):**

```js
if (r === 'shoplists') return viewShopLists();
```

`viewShopLists()` is the Shop Lists screen (Active, Drafts, Completed tabs). Build it as its own view, not inside Browse.

**Badge count:** set `#slBadge` from the active list count returned by the `shop-lists-summary` read on Browse load. Hide it when zero.

**Card row:** in Browse, add three cards side by side: Shopping list, Stokvel, Errands. Each one navigates to its own view. Shopping list and Shop Lists are the same feature.

## 3. Create a list

**Start.** Two options on the create screen:
- **Start from scratch.**
- **Upload a list.** Accept a photo of a handwritten or printed list, or a screenshot. Also accept a PDF or a pasted text list.

**Fields at the top:**
- **List name / nickname.** Required. Default "My list". Appears on the receipt, for example "Stokvel - Mokgadi family".
- **Budget.** Optional, in rand. Used to flag items that won't fit.
- **Delivery address** (current location or pin, reuse the existing location component).

**Each item has:**
- Name (required)
- Quantity (required, default 1)
- Brand choice (optional): first choice brand, and optional second choice brand.
- Priority (optional): a checkbox "Priority". Priority items show a badge and can sit higher than their group.
- Note (optional).

Do not capture prices in the list. Prices come from the catalogue at checkout, and from receipt photos at shopping time.

---

## 4. Upload and parsing with Gemini

When a photo, screenshot, PDF, or pasted text is submitted:

1. The app uploads the image to the private Storage bucket `shop-list-uploads/{user_id}/{list_id}/{uuid}.jpg`.
2. Edge Function `shop-list-parse` is called. It sends the image to Gemini and receives JSON. It never returns prices.
3. Edge Function output: `[{ "name": "...", "quantity": 2, "brand_hint": "...", "note": "...", "confidence": 0.0-1.0 }]`.
4. The app shows the parsed items in the editor, with low-confidence items highlighted. The customer edits, removes, or adds items.

**Gemini prompt for parsing** (store in `supabase/functions/shop-list-parse/prompt.ts`):

> You read a handwritten or printed shopping list from South Africa. Return only JSON, no prose. Each item: name (as written, cleaned of obvious spelling slips, keep brand names as written), quantity (integer, default 1 if unclear), brand_hint (a brand if written, else null), note (anything extra, else null), confidence (0 to 1). Ignore prices, totals, and headings. If a line is unreadable, return it with confidence below 0.4 and the best reading in name. Return a JSON array only.

Validate the JSON. If it fails to parse, retry once, then return an error and let the customer type the list manually.

---

## 5. Grouping

Grouping runs when the customer taps **Done** in the editor (not on every keystroke).

1. Send the item names to Edge Function `shop-list-group`, which calls Gemini and returns a group for each item, drawn from this fixed list of sections:
   - Fresh and bakery
   - Cold drinks and juices
   - Canned and dry goods
   - Cooking and pantry
   - Household and cleaning
   - Toiletries and personal care
   - Snacks and sweets
   - Hubbly and smoking accessories
   - Liquor (18+)
   - Live poultry
   - Other
2. Return JSON: `[{ "item_id": "...", "group": "..." }]`. Validate every group name against the fixed list. Anything unknown goes to Other.
3. The customer sees the list as sections. Sections can be reordered by drag or up and down buttons. Items can be moved between sections.
4. Priority is set in two ways:
   - Reorder sections (the section's priority is its position).
   - Mark individual items as priority. A priority item shows at the top of its section and in a "Priority" strip at the top of the list, even if its section is low down.

---

## 6. Product matching and images

Once the list is grouped, run matching:

1. For each item, search the master catalogue by normalised name, brand, and size using fuzzy matching (trigram in Postgres).
2. If a match scores above 0.8, attach it. Show its standard catalogue image beside the item.
3. If no good match, call Edge Function `shop-list-match` with the item name and the catalogue candidates (top 5, names and IDs only). Gemini picks the best candidate or returns "none". Store the decision and its confidence in the item.
4. Items with no catalogue match show a neutral placeholder icon and are marked **Not in catalogue**. The customer can keep them as typed. They become Errands-style requests in the shopper's list, with the typed name as the description.
5. The customer's typed text always wins. A matched image is a visual aid, never a replacement. If the customer says the image is wrong, they can tap **Not this** and the item stays as typed.

---

## 7. Pricing and checkout

- Items matched to the catalogue are priced at the platform price in the customer's zone.
- Unmatched items show "Price confirmed by shopper from receipt". The customer pays a holding amount for them, based on the budget if set, or a fixed holding amount set in admin.
- The customer taps **Continue**, which goes to the existing checkout page, the same flow as Eat. Payment options: card or online (Paystack), EFT, wallet, and cash only if the cash setting is enabled in admin.
- After payment, a **Shop Run** is created, linked to the list. The customer gets a receipt in the app and on WhatsApp, which includes the list name.
- Unused holding amounts are refunded to the wallet after the run closes.

---

## 8. Shop Run: driver side

**Tabs.** On the driver Active screen, add tabs: Orders, Parcels, Shop Runs. Each tab is separate. Shop Runs are never mixed into order cards.

**Claiming.** A Shop Run appears in the **Shop Runs** tab with its name, the number of items, the sections, the budget, and the distance. Claiming works the same way as orders: conditional update, first driver wins, 409 for others.

**Starting.** After claiming, the driver taps **Start shopping**. A sheet asks for the mode:
- **Partner pickup:** the platform's partner shops collect and pack the items. The driver browses on the customer's behalf through the Shops tab, which opens inside the Shop Run. The partner prepares the items and the driver collects.
- **In-store:** the driver goes into a supermarket or shop, buys the items, and packs them into brown bags. The driver pays with the company float (see the earlier float spec).

Choosing a mode creates a Run cart for that Shop Run. The cart persists, so the driver can leave and return from the Shop Run card, where a **Cart** button reopens the shop with the cart intact.

**Suggested partner routing.** The app shows, for each partner shop, how many items on the list it stocks and the estimated total. Sort partners by items covered, then price. Prefer one partner if it covers most items, and show a "Split across 2 shops" option if not.

Status shown to the customer on start: "A shopper has started your Shop Run."

---

## 9. Full-screen list view for shopping

- On a Shop Run, a full-screen button (expand icon, top right of the run card) opens the list full screen.
- Full screen shows sections in order, priority items at the top, and a progress bar: found, not found, skipped, remaining.
- Each item row has:
  - **Left:** a circle checkbox. Tapping it marks the item **Found** and records the quantity found.
  - **Right:** an actions button (three dots). Press and hold the row also opens the actions menu.
  - Product image (from the catalogue, or placeholder) at the left of the row, beside the checkbox.

**Actions menu (small popup):**
1. **Add note**
2. **Mark not found**
3. **Request alternative**

**Request alternative:**
- Required note: what was found instead.
- Optional photo of the alternative (camera icon, same as the receipt photo button).
- Sends an alternative request to the customer with the note and photo.
- Customer sees Approve or Decline. Approve marks the item **Substituted** with the price. Decline marks it **Skipped**.

**Skip:** the driver can skip an item they've decided not to buy. A skipped item becomes read-only after 60 seconds. Within 60 seconds, an Undo button is available. The customer sees skipped items in the summary.

**Quantity:** if the found quantity differs from the requested quantity, the row shows amber for partial and red for missing. In Cart mode, the quantity colour updates as items are added.

---

## 10. Cart mode (partner pickup)

- The driver scans each item's barcode with the phone camera, or searches the catalogue. Scanning adds the item to the Run cart and ticks the checklist automatically.
- The Run cart shows the items, quantities, and the difference from the list (amber or red). The driver fixes quantities in the cart.
- Checkout from the cart confirms the Run. The partner prepares it. The driver collects.
- If a partner has no barcode data, the driver ticks items manually.

---

## 11. Receipts, collection and packing

- In-store mode: the driver photographs each till slip for each shop. The photos are stored against the Run. Receipts for partner pickups come from the partner, or the platform's partner receipt.
- Packing: the driver packs in brown bags and seals them. Bag count is recorded at completion.
- The customer gets a summary receipt, in the app and on WhatsApp, with the list name, sections, found items, not-found items, substituted items, skipped items, and the total.

---

## 12. Live updates for the customer

- The customer sees the list with status per item (pending, found, not found, substituted, skipped), updated in real time.
- The customer gets WhatsApp template messages at: run started, alternative request (with note and photo), run completed, and items not found.
- Items not found and skipped are listed in the completed summary, and their holding amounts are refunded.

---

## 13. Statuses

Shop List: `draft` → `submitted` → `paid` → `claimed` → `shopping` → `packed` → `out_for_delivery` → `delivered` → `closed`. Also `cancelled`.

Item: `pending` → `found` | `not_found` | `substituted` | `skipped`. Alternative request: `requested` → `approved` | `declined`.

---

## 14. Migrations

File naming: `YYYYMMDDHHMMSS_name.sql`. Check the existing `profiles`, `vendors`, `orders`, `wallet_entries`, and the master product table names, and adjust the references.

### Migration 1: shop lists

`20270101000001_shop_lists.sql`

```sql
create type shop_list_status as enum (
  'draft','submitted','paid','claimed','shopping','packed',
  'out_for_delivery','delivered','closed','cancelled'
);

create type shop_list_item_status as enum ('pending','found','not_found','substituted','skipped');
create type alternative_status as enum ('none','requested','approved','declined');

create table shop_lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  name text not null check (length(trim(name)) between 1 and 60),
  budget_cents bigint check (budget_cents is null or budget_cents >= 0),
  status shop_list_status not null default 'draft',
  source text not null default 'manual' check (source in ('manual','upload','paste')),
  upload_path text,
  delivery_lat double precision,
  delivery_lng double precision,
  delivery_address_text text,
  holding_cents bigint not null default 0,
  subtotal_cents bigint not null default 0,
  fee_cents bigint not null default 0,
  total_cents bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table shop_list_groups (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references shop_lists(id) on delete cascade,
  name text not null,
  sort_order int not null default 0,
  is_priority boolean not null default false,
  unique (list_id, name)
);

create table shop_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references shop_lists(id) on delete cascade,
  group_id uuid references shop_list_groups(id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  quantity int not null default 1 check (quantity > 0),
  brand_first text,
  brand_second text,
  note text,
  is_priority boolean not null default false,
  sort_order int not null default 0,
  parse_confidence numeric(3,2),
  product_id uuid,                              -- master catalogue product, if matched
  match_method text check (match_method in ('fuzzy','gemini','none','customer_rejected')),
  match_confidence numeric(3,2),
  image_path text,                              -- catalogue image or placeholder path
  status shop_list_item_status not null default 'pending',
  found_qty int check (found_qty is null or found_qty >= 0),
  found_price_cents bigint check (found_price_cents is null or found_price_cents >= 0),
  found_brand text,
  shopper_note text,
  alternative_status alternative_status not null default 'none',
  alternative_text text,
  alternative_image_path text,
  skipped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shop_list_items_list_idx on shop_list_items (list_id, sort_order);
create index shop_list_items_name_trgm_idx on shop_list_items using gin (name gin_trgm_ops);

create extension if not exists pg_trgm;

alter table shop_lists enable row level security;
alter table shop_list_groups enable row level security;
alter table shop_list_items enable row level security;

create policy "owner manages own lists"
on shop_lists for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "owner manages own list groups"
on shop_list_groups for all using (
  exists (select 1 from shop_lists l where l.id = list_id and l.owner_id = auth.uid())
) with check (
  exists (select 1 from shop_lists l where l.id = list_id and l.owner_id = auth.uid())
);

create policy "owner manages own list items"
on shop_list_items for all using (
  exists (select 1 from shop_lists l where l.id = list_id and l.owner_id = auth.uid())
) with check (
  exists (select 1 from shop_lists l where l.id = list_id and l.owner_id = auth.uid())
);

create policy "admins read shop lists"
on shop_lists for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
```

Note: the `pg_trgm` extension must be created before the GIN index. Move `create extension` above the index in the final file.

### Migration 2: shop runs

`20270101000002_shop_runs.sql`

```sql
create type shop_run_mode as enum ('partner_pickup','in_store');
create type shop_run_status as enum (
  'open','claimed','shopping','packed','out_for_delivery','delivered','closed','cancelled'
);

create table shop_runs (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null unique references shop_lists(id) on delete restrict,
  driver_id uuid references profiles(id),
  mode shop_run_mode,
  status shop_run_status not null default 'open',
  partner_id uuid references vendors(id),        -- partner shop for partner_pickup; adjust if needed
  bag_count int check (bag_count is null or bag_count >= 0),
  claimed_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index shop_runs_status_idx on shop_runs (status, created_at);
create index shop_runs_driver_idx on shop_runs (driver_id);

create table shop_run_cart_lines (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references shop_runs(id) on delete cascade,
  list_item_id uuid references shop_list_items(id) on delete set null,
  product_id uuid,
  barcode text,
  qty int not null check (qty > 0),
  added_by uuid not null references profiles(id),
  added_at timestamptz not null default now()
);

create table shop_run_receipts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references shop_runs(id) on delete cascade,
  shop_name text not null,
  total_cents bigint not null check (total_cents >= 0),
  photo_path text not null,
  uploaded_by uuid not null references profiles(id),
  uploaded_at timestamptz not null default now()
);

create table shop_run_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references shop_runs(id) on delete cascade,
  event_type text not null,
  actor_id uuid references profiles(id),
  list_item_id uuid references shop_list_items(id) on delete set null,
  payload jsonb,
  created_at timestamptz not null default now()
);

alter table shop_runs enable row level security;
alter table shop_run_cart_lines enable row level security;
alter table shop_run_receipts enable row level security;
alter table shop_run_events enable row level security;

create policy "customer sees own run"
on shop_runs for select using (
  exists (select 1 from shop_lists l where l.id = list_id and l.owner_id = auth.uid())
);

create policy "driver sees open runs and own claimed runs"
on shop_runs for select using (
  status = 'open' and exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'driver')
  or driver_id = auth.uid()
);

create policy "admin sees all runs"
on shop_runs for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));

create policy "run children follow run visibility"
on shop_run_events for select using (
  exists (select 1 from shop_runs r where r.id = run_id and (
    r.driver_id = auth.uid()
    or exists (select 1 from shop_lists l where l.id = r.list_id and l.owner_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  ))
);

-- Cart lines and receipts: driver of the run, owner of the list, admin.
create policy "run cart visible to driver owner admin"
on shop_run_cart_lines for select using (
  exists (select 1 from shop_runs r where r.id = run_id and (
    r.driver_id = auth.uid()
    or exists (select 1 from shop_lists l where l.id = r.list_id and l.owner_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  ))
);

create policy "run receipts visible to driver owner admin"
on shop_run_receipts for select using (
  exists (select 1 from shop_runs r where r.id = run_id and (
    r.driver_id = auth.uid()
    or exists (select 1 from shop_lists l where l.id = r.list_id and l.owner_id = auth.uid())
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
  ))
);
```

### Migration 3: orders and receipts link

`20270101000003_shop_list_orders.sql`

```sql
-- Add the kind of order if the orders table doesn't already have one. Adjust the name to the existing column.
alter table orders add column if not exists shop_list_id uuid references shop_lists(id);

-- Receipts show the list name for shop list orders.
alter table receipts add column if not exists list_name text;
```

### Migration 4: claim and item status guard

`20270101000004_shop_run_guards.sql`

```sql
-- Item status can only change while the run is shopping. Items can't change after the run is packed.
create or replace function guard_shop_item_update()
returns trigger language plpgsql as $$
declare run_status shop_run_status;
begin
  select r.status into run_status
  from shop_runs r join shop_lists l on l.id = r.list_id
  where l.id = new.list_id;

  if run_status is not null and run_status not in ('claimed','shopping') and old.status is distinct from new.status then
    raise exception 'Items can only be changed while the run is being shopped';
  end if;

  -- Skipped items are read-only after 60 seconds, except for an undo within the window.
  if old.status = 'skipped' and new.status <> 'skipped' and old.skipped_at < now() - interval '60 seconds' then
    raise exception 'Skipped items are locked';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists shop_list_items_guard on shop_list_items;
create trigger shop_list_items_guard
before update on shop_list_items
for each row execute function guard_shop_item_update();
```

### Migration 5: storage buckets

`20270101000005_shop_list_storage.sql`

```sql
insert into storage.buckets (id, name, public)
values
  ('shop-list-uploads', 'shop-list-uploads', false),
  ('shop-run-photos', 'shop-run-photos', false)
on conflict (id) do nothing;

create policy "owner uploads own list images"
on storage.objects for insert with check (
  bucket_id = 'shop-list-uploads' and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "owner reads own list images"
on storage.objects for select using (
  bucket_id = 'shop-list-uploads' and (storage.foldername(name))[1] = auth.uid()::text
);
```

Run photos are written only by Edge Functions using signed upload URLs, and read by the driver of the run, the list owner, and admin.

---

## 15. Edge Functions

All functions validate the JWT and the caller's role. Writes use the service role.

1. `shop-list-parse`: Gemini, image or text to items. Returns JSON only, never prices.
2. `shop-list-group`: Gemini, items to sections from the fixed list.
3. `shop-list-match`: fuzzy match first, then Gemini on the top 5 candidates.
4. `shop-list-submit`: validates the list, computes the holding amount, creates the checkout, and moves status to `submitted`.
5. `shop-run-claim`: conditional update, first driver wins.
6. `shop-run-start`: sets mode and status, creates the cart.
7. `shop-run-item-update`: found, not found, note, and skip. Writes an event.
8. `shop-run-alternative-request`: stores the note and photo, sends the template to the customer.
9. `shop-run-alternative-decide`: customer approves or declines.
10. `shop-run-cart-scan`: barcode to product, adds a cart line, ticks the item.
11. `shop-run-complete`: sets packed, bag count, and receipts, then calculates refunds for not-found and skipped items.

---

## 16. Environment variables

- Name: `GEMINI_API_KEY`.
- Local: put it in `.env.local` (server-only, do not prefix with `NEXT_PUBLIC_`).
- Vercel: add the same name in Project Settings, Environment Variables, for Production, Preview, and Development.
- Supabase Edge Functions do not read Vercel variables. Also run `supabase secrets set GEMINI_API_KEY=...`, or the Gemini functions will fail in production.
- Never expose the key to the mobile app or the browser.

---

## 17. Tests

- Parse: malformed Gemini JSON retries once, then falls back to manual entry.
- Group: any group name not in the fixed list becomes Other.
- Match: a customer-rejected image is kept as typed and never replaced.
- Two drivers claim the same run: one succeeds.
- Items cannot change status once the run is packed.
- Skipped items lock after 60 seconds.
- Customer sees only their own lists and runs.
- Not-found items are refunded to the holding amount.
- Cash is not offered unless the admin setting is on.

---

## 18. Definition of done

- A customer can create a list manually or from an upload, edit it, group it, set priority, and pay through the normal checkout.
- A driver sees Shop Runs in their own tab, claims one, chooses partner pickup or in-store mode, and works the list full screen.
- Items can be found, not found, skipped, or substituted with a note and optional photo, and the customer is notified.
- Cart mode ticks items by barcode and shows quantity differences in colour.
- The customer sees live status and a final summary, and the receipt shows the list name.
- Gemini is only called from Edge Functions, with the key set in both `.env.local`/Vercel and Supabase secrets.

Report back: files changed, migrations added, Edge Functions added, the environment variable setup, and any conflicts with the existing order, checkout, or receipt code.
