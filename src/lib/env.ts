import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url(),
  NEXT_PUBLIC_APP_NAME: z.string().default("Fetcha"),
  DEMO_VENDORS: z.enum(["true", "false"]).default("false"),
  CRON_SECRET: z.string().min(32),
  BANK_DETAILS_ENCRYPTION_KEY: z.string().min(1),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  ZERNIO_API_KEY: z.string().optional(),
  ZERNIO_WEBHOOK_SECRET: z.string().optional(),
  PAYMENT_PROVIDER: z.string().default("mock"),
  ONLY_PAYSHARP: z.enum(["true", "false"]).default("false"),
});

export type AppEnv = z.infer<typeof schema>;

export function getEnv(): AppEnv {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Missing or invalid environment variables: ${missing}`);
  }
  return parsed.data;
}

export function hasSupabaseEnv() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function demoVendorsEnabled(value = process.env.DEMO_VENDORS) {
  return value === "true";
}

export function orderAppEnabled(value = process.env.ORDER_APP_ENABLED) {
  return value !== "false";
}

export function onlyPayShapEnabled(value = process.env.ONLY_PAYSHARP) {
  return value?.trim().toLowerCase() === "true";
}
