# Copilot Prompt: Load Protection, Graceful Degradation, and Safe Background Work (Supabase Pro, $25 tier)

You are working in the Fetcha codebase: Next.js App Router (TypeScript), Supabase (Postgres, Auth, Realtime), Vercel, Paystack, WhatsApp Business API.

## Goal

The app must stay usable and must never fail silently, even when the database is near its limit on the Supabase Pro plan with Micro compute. Three things:

1. **Limit** how much work each user and each route can push at the database.
2. **Degrade** gracefully: keep browsing, orders, and sign-in working in a reduced mode, and tell the user in plain, calm language when things are slower than normal.
3. **Move** background work out of the database's way: no per-minute cron jobs, no polling every few seconds from many clients.

## 0. Ground rules

- Do not guess table or column names. Check the schema first and stop if something doesn't match.
- Do not create cron jobs, webhooks, or external URLs without asking.
- Do not change Realtime publications. The founder controls those.
- One section per commit. Run its tests before the next.
- Report after each section: files changed, tests run, and anything that didn't match.

## 1. Connection pooling (section A)

Serverless functions must go through Supabase's transaction pooler (port 6543), not direct connections (port 5432). Direct connections exhaust the 60-connection limit under load.

- Set `DATABASE_URL` in Vercel and `.env.local` to the pooler URL (Supabase dashboard, Connect, Transaction pooler). Keep `SUPABASE_URL` and the anon key as they are.
- If the app uses a Postgres client directly (for example `pg`), set `max: 1` per function instance and close the client when the request ends.
- Add `?pgbouncer=true` only if the client library requires it. Check the client's documentation first.

Test: open 30 concurrent requests to `/api/health` and confirm the connection count in Reports stays below 30.

## 2. Server-side timeouts and statement limits (section B)

A runaway query must be killed by the database, not left to run for minutes. Check the current values first:

```sql
select rolname, rolconfig from pg_roles where rolname in ('anon', 'authenticated', 'service_role');
```

If `statement_timeout` is not set for `anon` and `authenticated`, ask the founder before setting it, then set it to 8 seconds:

```sql
alter role authenticated set statement_timeout = '8s';
alter role anon set statement_timeout = '5s';
```

Keep `service_role` as it is, because Edge Functions and admin jobs legitimately run longer. Use `withTimeout` (8 s) around every client-side call as well, as described in the earlier architecture prompt.

## 3. Rate limiting per user and per route (section C)

Use Upstash Ratelimit (serverless Redis, free tier available). Add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to Vercel and `.env.local`.

`lib/limits/rateLimit.ts`:

```ts
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();

export const limiters = {
  // General API: 60 requests per minute per user or IP.
  api: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, "1 m"),
    prefix: "rl:api",
  }),
  // Sign-in requests: 5 per 10 minutes per phone number or IP.
  login: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "10 m"),
    prefix: "rl:login",
  }),
  // Checkout and payments: 10 per minute per user.
  checkout: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "1 m"),
    prefix: "rl:checkout",
  }),
};

export async function enforce(
  kind: keyof typeof limiters,
  id: string
): Promise<Response | null> {
  const result = await limiters[kind].limit(id);
  if (result.success) return null;

  const retryAfter = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
  return new Response(
    JSON.stringify({
      error: "busy",
      message: "We're getting a lot of requests right now. Please try again in a moment.",
      retryAfter,
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfter),
      },
    }
  );
}
```

Use it at the top of each route handler:

```ts
const blocked = await enforce("checkout", user.id);
if (blocked) return blocked;
```

Apply `login` to the WhatsApp and Google sign-in request routes, keyed by phone number or IP, not by user id. Apply `api` to everything else that touches the database.

## 4. Catalogue caching (section D)

The catalogue is public and changes slowly. Cache it on the server, keyed by zone and page, with tags so stock changes can invalidate it.

```ts
import { unstable_cache } from "next/cache";
import { getZoneProducts } from "@/lib/catalogue/getZoneProducts";

export function getCachedZoneProducts(zoneId: string, page = 0) {
  return unstable_cache(
    () => getZoneProducts({ zoneId, page }),
    ["zone-products", zoneId, String(page)],
    { revalidate: 60, tags: [`zone:${zoneId}`] }
  )();
}
```

Invalidate the tag from the admin or vendor stock update route with `revalidateTag(\`zone:${zoneId}\`)`. Do not cache anything that includes a user id, a cart, a wallet balance, or an order.

## 5. Degraded mode: health check and a calm banner (section E)

### 5.1 Health route

`app/api/health/route.ts`:

```ts
import { createClient } from "@/lib/supabase/server";
import { withTimeout } from "@/lib/net/withTimeout";

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    const supabase = await createClient();
    const { error } = await withTimeout(
      supabase.from("app_settings").select("key").limit(1),
      3000,
      "health"
    );
    const latency = Date.now() - started;
    const status = error ? "degraded" : latency > 1500 ? "slow" : "ok";
    return Response.json({ status, latency }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "degraded", latency: Date.now() - started }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
```

### 5.2 Client hook and banner

The app checks health once a minute, only while the tab is visible. It never blocks a page.

`lib/health/useServiceStatus.ts`:

```ts
"use client";

import { useCallback, useState } from "react";
import { usePolling } from "@/lib/polling/usePolling";

export function useServiceStatus() {
  const [status, setStatus] = useState<"ok" | "slow" | "degraded">("ok");

  const check = useCallback(async (signal: AbortSignal) => {
    const res = await fetch("/api/health", { signal, cache: "no-store" });
    const body = await res.json();
    setStatus(body.status);
  }, []);

  usePolling(check, 60_000);
  return status;
}
```

Banner copy. Keep it calm and specific, not alarming:

- `slow`: "Things are running a little slower than usual. Your orders and payments are safe."
- `degraded`: "We're having trouble loading some pages right now. You can still browse saved items. Please try again shortly."

Show the banner at the top of the page, dismissible for the session. Never show the word "database", "error", or "timeout" to customers.

### 5.3 What degrades, and what never does

When status is `degraded`:
- Keep serving the cached catalogue.
- Keep order placement and payment working, but retry failed writes once after 2 seconds with the same idempotency key.
- Pause non-essential Realtime (ad banners, campaign data, catalogue refresh) and fetch on open instead.
- Disable the "Schedule delivery" and "Add to shopping list" buttons with a short explanation, rather than letting them fail.

Never degrade:
- Payment confirmation (the Paystack webhook is the source of truth).
- Order status for the customer who owns the order.
- Driver job claims.

## 6. Idempotent writes for orders and payments (section F)

Every order or payment write from the client must carry an `Idempotency-Key` header, generated once per checkout attempt and stored on the client. The server stores the key with the order and returns the existing order if the same key arrives again. This makes retries safe.

Migration `YYYYMMDDHHMMSS_idempotency.sql` (check the real `orders` columns first):

```sql
alter table public.orders add column if not exists idempotency_key text;
create unique index if not exists orders_idempotency_key_uniq
  on public.orders (customer_id, idempotency_key)
  where idempotency_key is not null;
```

## 7. Background work without a per-minute cron (section G)

Do not schedule anything in the database that calls the app. Use Vercel Cron to call a real route, which runs in bounded batches.

`app/api/cron/sweep/route.ts`:

```ts
import { createClient } from "@/lib/supabase/server";
import { withTimeout } from "@/lib/net/withTimeout";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = await createClient();
  // Bounded: never process more than 200 rows per run.
  const { data, error } = await withTimeout(
    supabase.rpc("sweep_stale_orders", { batch_size: 200 }),
    20000,
    "sweep"
  );

  if (error) return Response.json({ ok: false }, { status: 500 });
  return Response.json({ ok: true, processed: data ?? 0 });
}
```

`vercel.json`:

```json
{
  "crons": [{ "path": "/api/cron/sweep", "schedule": "0 * * * *" }]
}
```

Hourly, not every minute. Check your Vercel plan's cron limits before changing the schedule. Set `CRON_SECRET` in Vercel.

Before this runs, confirm with the founder what the old sweep was meant to do, and write `sweep_stale_orders` as a bounded function that does only that. Do not move the old job's logic into the route without reviewing it.

## 8. Spend and usage limits (section H)

- In the Supabase dashboard, check Project Settings, Billing, and the spend cap. Keep the spend cap on so the project cannot bill beyond the Pro plan without the founder's approval. Report the current setting.
- In Vercel, set a spend limit or alert for the account, if the plan offers one.
- Add a weekly check to the founder's routine: Supabase Reports (CPU, connections, success rate) and Vercel function errors.

## 9. Tests

- Pooler: 30 concurrent `/api/health` calls keep connections below 30.
- Timeouts: a deliberately slow query returns a timeout within 8 seconds and the page shows the calm banner, not a spinner.
- Rate limits: the 6th sign-in request in 10 minutes from one number returns 429 with `Retry-After`.
- Cache: two requests for the same zone within 60 seconds produce one database query (check the logs).
- Banner: forcing `/api/health` to return `degraded` shows the degraded message, and the page still lets the user browse.
- Idempotency: sending the same checkout request twice creates one order.
- Sweep: calling `/api/cron/sweep` without the secret returns 401.
- Realtime: Shop and Eats open no websocket channel (Network tab).

## 10. Do not

- Do not put any database or network call in `middleware.ts`.
- Do not add a cron job that calls a URL from inside the database.
- Do not show customers technical words like database, timeout, or error.
- Do not disable Row Level Security to save load.
- Do not store the service-role key in client code or any `NEXT_PUBLIC_` variable.
- Do not add features in this pass.

## 11. Report format

For each section: files changed, environment variables added (names only, never values), tests run, and questions for the founder.
