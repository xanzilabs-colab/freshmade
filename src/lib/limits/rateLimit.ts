import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

function getLimiter(kind: "api" | "login" | "checkout") {
  const redis = Redis.fromEnv();
  const config = {
    api: { limiter: Ratelimit.slidingWindow(60, "1 m"), prefix: "rl:api" },
    login: { limiter: Ratelimit.slidingWindow(5, "10 m"), prefix: "rl:login" },
    checkout: { limiter: Ratelimit.slidingWindow(10, "1 m"), prefix: "rl:checkout" },
  }[kind];
  return new Ratelimit({ redis, ...config });
}

export async function enforce(
  kind: "api" | "login" | "checkout",
  id: string,
): Promise<Response | null> {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    return null;
  }
  const result = await getLimiter(kind).limit(id);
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
    },
  );
}
