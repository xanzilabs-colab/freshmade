# Copilot Prompt: Fix Realtime, Cron, Middleware, Catalogue Queries, and Sign-in (Production Stability)

You are working in the existing Fetcha codebase: Next.js App Router (TypeScript, React), Supabase (Postgres, Auth, Realtime, Edge Functions), Vercel hosting, Paystack, WhatsApp. This prompt fixes the architecture that caused the production outage. It must not add features.

## 0. Ground rules (read first)

1. **Do not guess.** If a table name, column name, route, or env var in this prompt doesn't match the codebase, stop and ask. Do not invent new ones.
2. **Never create a cron job, webhook, or external URL without asking first.** Show the exact SQL or code, the real domain it will call, and wait for approval. A previous cron job was created with the placeholder `YOUR-PRODUCTION-DOMAIN`, ran every minute for days, and silently failed. That must not happen again.
3. **Migrations are additive.** Do not drop or rename existing tables, columns, policies, or functions.
4. **One change per commit.** Each section below is one commit. Run the tests for that section before moving on.
5. **Report after every section:** files changed, what was verified, anything that didn't match.

## 1. Current state (facts from the logs, do not re-investigate)

- Supabase project on the Free plan, Nano compute, eu-west-1 (Ireland).
- Root cause of the outage, from `pg_stat_statements`: the Realtime change reader (`SELECT wal->>...`) used 62% of database time, 961,080 calls. A cron job (`freshamade-sweep`, every minute) posted to `https://YOUR-PRODUCTION-DOMAIN/...` and wrote 17,000+ rows into `cron.job_run_details`.
- Current state: the sweep job is disabled. Four tables were removed from the `supabase_realtime` publication: `products`, `product_images`, `pending_logins`, `shop_list_items`. CPU is now about 26% to 81% depending on activity. Sign-in session restore works.
- Realtime publication still includes: `vendors`, `orders`, `parcel_deliveries`, `shop_lists`, `shop_runs`, `tickets`, `ticket_messages`, `ad_campaigns`, `marketplace_promotion_banners`.

## 2. Acceptance criteria

- Database CPU stays below 60% during normal use, and the success rate in the Supabase dashboard stays above 95%.
- Every screen that uses Realtime is listed in a table, with its filter, and is approved by the founder.
- No cron job points at a placeholder or unapproved URL.
- Sign-in via WhatsApp and Google works from a fresh session.
- The Shop and Eats pages load without any Realtime subscription.
- Every Supabase query from the app has a timeout.

## 3. Realtime policy (section A)

Realtime is for data a person is watching change right now. Everything else loads on open, and where freshness matters, it polls.

Step 1: find every Realtime subscription.

```bash
grep -rn "postgres_changes\|\.channel(\|removeChannel" --include=*.ts --include=*.tsx . | grep -v node_modules
```

Step 2: produce a table in your reply with one row per subscription:
`file | screen | table | event | filter | keep / replace with polling / remove`

Use this policy to decide:

| Table | Policy | Why |
|---|---|---|
| `pending_logins` | Keep. Filter by the login request id. | Sign-in completion. Currently removed; re-enable only after this section is approved. |
| `orders` | Keep. Filter by `customer_id` (customer), or by `vendor_id` (vendor). | Live order status. |
| `shop_runs` | Keep. Filter by the driver's id. | Driver job updates. |
| `parcel_deliveries` | Keep. Filter by `customer_id`. | Parcel tracking. |
| `tickets`, `ticket_messages` | Keep only if the support chat is open on screen. Otherwise poll every 30 s while the chat is visible. | Support chat. |
| `products`, `product_images` | Replace with a fetch on open. No subscription. | Catalogue changes are not urgent. |
| `shop_list_items` | Replace with polling every 10 s while the shared list is open. | Shared list. Low volume, but changes often. |
| `shop_lists` | Replace with polling every 30 s while the list is open. | Shared list metadata. |
| `vendors` | Remove. Fetch on open. | Rarely changes. |
| `ad_campaigns`, `marketplace_promotion_banners` | Remove. Fetch on open, and cache for 60 s. | Campaign content changes rarely. |

Stop and wait for approval after the table is produced. Do not change the publication yourself.

Step 3: write the hooks below, then replace each subscription the founder approved.

### 3.1 `lib/realtime/useRealtimeRow.ts`

Use this for the kept subscriptions only. `onChange` must be stable (wrap it in `useCallback` at the call site), otherwise the channel re-subscribes on every render.

```ts
"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

type Options = {
  table: string;
  filter?: string; // for example "customer_id=eq.<uuid>"
  event?: "INSERT" | "UPDATE" | "DELETE" | "*";
  onChange: (payload: unknown) => void;
  enabled?: boolean;
};

export function useRealtimeRow({
  table,
  filter,
  event = "*",
  onChange,
  enabled = true,
}: Options) {
  useEffect(() => {
    if (!enabled) return;

    const supabase = createClient();
    const channel = supabase
      .channel(`rt:${table}:${filter ?? "all"}`)
      .on(
        "postgres_changes",
        {
          event,
          schema: "public",
          table,
          ...(filter ? { filter } : {}),
        },
        onChange
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [table, filter, event, enabled, onChange]);
}
```

### 3.2 `lib/polling/usePolling.ts`

Use this instead of a subscription where the founder chose polling. It pauses when the tab is hidden, and it stops when the component unmounts. `fn` must be stable (wrap it in `useCallback`).

```ts
"use client";

import { useEffect } from "react";

export function usePolling(
  fn: (signal: AbortSignal) => Promise<void>,
  intervalMs: number,
  enabled = true
) {
  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (controller.signal.aborted) return;
      if (typeof document !== "undefined" && document.hidden) {
        timer = setTimeout(tick, intervalMs);
        return;
      }
      try {
        await fn(controller.signal);
      } catch {
        // Swallow and retry on the next tick. Errors are reported by fn itself.
      }
      if (!controller.signal.aborted) {
        timer = setTimeout(tick, intervalMs);
      }
    };

    tick();

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [intervalMs, enabled, fn]);
}
```

## 4. Timeouts on every Supabase call (section B)

Every database call from the app must have a timeout, so a slow database shows a message instead of spinning forever.

### 4.1 `lib/net/withTimeout.ts`

```ts
export async function withTimeout<T>(
  promise: PromiseLike<T>,
  ms = 8000,
  label = "request"
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms} ms`)),
      ms
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
```

Usage:

```ts
const { data, error } = await withTimeout(
  supabase.from("orders").select("id,status").eq("customer_id", userId),
  8000,
  "orders"
);
if (error) throw error;
```

Find every `supabase.from(`, `supabase.rpc(`, and `supabase.auth.` call in the app. Wrap each one. Do not wrap calls inside Edge Functions in this step.

## 5. Middleware: no network calls on every request (section C)

The middleware must never call Supabase or any database. It only checks whether a session cookie exists for protected routes. Real verification happens in the route handler or server component that needs the user.

### 5.1 `middleware.ts` (project root)

```ts
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/profile",
  "/orders",
  "/checkout",
  "/wallet",
  "/vendor/dashboard",
  "/driver",
];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some((p) => pathname.startsWith(p));
  if (!isProtected) return NextResponse.next();

  // Presence check only. No network call, no database call.
  const hasSessionCookie = req.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.endsWith("-auth-token"));

  if (!hasSessionCookie) {
    const url = req.nextUrl.clone();
    url.pathname = "/sign-in";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|gif|ico|css|js|woff2?)$).*)",
  ],
};
```

Also check: remove any `supabase.auth.getUser()` or `createServerClient` call from `middleware.ts`. Verify the user in the route handler instead, wrapped in `withTimeout`. Confirm the cookie name matches the project's `sb-<ref>-auth-token` pattern. If it doesn't, stop and ask.

## 6. Public catalogue: paginated, selective, cached (section D)

The Shop and Eats pages must never fetch the whole catalogue.

### 6.1 Query helper

```ts
import { createClient } from "@/lib/supabase/server";
import { withTimeout } from "@/lib/net/withTimeout";

export async function getZoneProducts({
  zoneId,
  page = 0,
  pageSize = 24,
}: {
  zoneId: string;
  page?: number;
  pageSize?: number;
}) {
  const supabase = await createClient();
  const from = page * pageSize;
  const to = from + pageSize - 1;

  const { data, error } = await withTimeout(
    supabase
      .from("shop_products_in_zone")
      .select("product_id,name,brand,size_label,image_path,combined_stock,partner_count")
      .eq("zone_id", zoneId)
      .order("name", { ascending: true })
      .range(from, to),
    8000,
    "shop catalogue"
  );

  if (error) throw error;
  return data ?? [];
}
```

Note: the view does not currently include a price. Add `price_cents` to the view in a new migration (do not change the existing view in place without asking). Confirm with the founder which price applies, the zone price or the partner price, before writing the migration.

### 6.2 Cache the public route

On the server route that returns public catalogue data, cache it for 60 seconds:

```ts
export const revalidate = 60;
```

Or, for a fetch call:

```ts
fetch(url, { next: { revalidate: 60 } });
```

Do not cache anything that includes a user id, a cart, or a wallet balance.

## 7. Indexes for the hot joins (section E)

Before writing this migration, check the real column names:

```sql
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and table_name in ('shop_catalogue_partner_products', 'shop_run_partners', 'orders', 'vendor_product_listings')
order by table_name, column_name;
```

Then write the migration `YYYYMMDDHHMMSS_hot_path_indexes.sql` with only the indexes whose columns exist:

```sql
create index if not exists idx_scpp_product_id
  on public.shop_catalogue_partner_products (product_id);

create index if not exists idx_scpp_partner_id
  on public.shop_catalogue_partner_products (partner_id);

create index if not exists idx_srp_vendor_id
  on public.shop_run_partners (vendor_id);

create index if not exists idx_orders_customer_id
  on public.orders (customer_id);
```

Adjust the names to match the real schema. Do not add an index whose column does not exist.

## 8. Cron: approved jobs only, with history retention (section F)

### 8.1 Guard function, so a placeholder can never be scheduled

Migration `YYYYMMDDHHMMSS_cron_guard.sql`:

```sql
create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create or replace function public.assert_real_domain(url text)
returns void
language plpgsql
as $$
begin
  if url is null
     or url ilike '%YOUR-%'
     or url ilike '%placeholder%'
     or url not like 'https://%' then
    raise exception 'Refusing to schedule: placeholder or invalid URL: %', url;
  end if;
end;
$$;
```

Any future cron job that calls an app URL must read the base URL from `app_settings` and call `assert_real_domain` first. Do not hard-code URLs in SQL.

### 8.2 Retention for cron history (ask before running)

This is the only cron job to schedule, and only after approval:

```sql
select cron.schedule(
  'cron-history-retention',
  '0 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$
);
```

It runs once a day, calls no URL, and only deletes old history rows.

### 8.3 Remove the sweep job

Ask the founder first. If approved, remove it with a migration:

```sql
do $$
begin
  if exists (select 1 from cron.job where jobname = 'freshamade-sweep') then
    perform cron.unschedule('freshamade-sweep');
  end if;
end $$;
```

Also check whether the sweep's purpose (cleaning up stale orders, releasing holds, or closing abandoned requests) still needs doing. If it does, create a real endpoint for it and schedule it through the guard in 8.1, after approval.

## 9. Sign-in: poll for completion, do not depend on Realtime (section G)

Sign-in must work whether or not Realtime is enabled on `pending_logins`.

1. Keep the existing login-request endpoint.
2. While the app is waiting for WhatsApp or Google confirmation, poll the status endpoint every 2 seconds with `usePolling`.
3. Stop polling after 2 minutes and show "Sign-in timed out. Try again." with a retry button.
4. On success, redirect to `next` from the URL, or to `/`.

```ts
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { usePolling } from "@/lib/polling/usePolling";

export function useLoginWait(requestId: string | null) {
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);

  const check = useCallback(
    async (signal: AbortSignal) => {
      if (!requestId) return;
      const res = await fetch(`/api/auth/login-status?id=${requestId}`, { signal });
      if (!res.ok) return;
      const { status, next } = await res.json();
      if (status === "verified") {
        router.replace(next ?? "/");
      }
    },
    [requestId, router]
  );

  usePolling(check, 2000, !!requestId && !timedOut);

  // Stop after 2 minutes.
  // (Use a useEffect with setTimeout(() => setTimedOut(true), 120000) keyed on requestId.)

  return { timedOut };
}
```

Do not re-add `pending_logins` to Realtime until this polling path has been tested end to end.

## 10. Test plan (run after each section)

- Realtime table produced and approved before any change to the publication.
- Each kept subscription filters by the signed-in user's id and unsubscribes on unmount. Verify with React DevTools that navigating away removes the channel.
- No database call in `middleware.ts`. Confirm with a grep: `grep -n "supabase\|fetch(" middleware.ts` returns nothing.
- Shop and Eats load with no Realtime channel open. Check the Network tab for websocket connections.
- Catalogue returns at most 24 rows per page.
- Sign-in from a fresh browser session: WhatsApp and Google. Both must succeed, and polling must stop on success.
- Dashboard after 30 minutes of normal use: CPU below 60%, success rate above 95%.

## 11. Do not

- Do not re-enable `products`, `product_images`, or `shop_list_items` in Realtime before section A is approved.
- Do not create a cron job, webhook, or external URL without approval.
- Do not put any database or network call in `middleware.ts`.
- Do not disable Row Level Security to speed anything up.
- Do not store service-role keys in client code or in any `NEXT_PUBLIC_` variable.
- Do not add features in this pass.

## 12. Report format

For each section: files changed, commands run, test results, anything that didn't match this prompt, and a question list if you stopped for approval.
