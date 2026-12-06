const ZERNIO_API_BASE_URL = "https://zernio.com/api/v1";
const ACCOUNT_CACHE_MS = 5 * 60 * 1000;

let cachedAccount: { id: string; expiresAt: number } | undefined;

type RequestOptions = {
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
  idempotencyKey?: string;
};

export function zernioApiBaseUrl() {
  return ZERNIO_API_BASE_URL;
}

export async function zernioRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const apiKey = process.env.ZERNIO_API_KEY;
  if (!apiKey) throw new Error("ZERNIO_API_KEY must be configured.");

  const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);

  const response = await fetch(`${ZERNIO_API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Zernio returned ${response.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) as unknown : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function getZernioWhatsAppAccountId(): Promise<string> {
  if (cachedAccount && cachedAccount.expiresAt > Date.now()) return cachedAccount.id;

  const result = await zernioRequest("/accounts?platform=whatsapp&status=connected");
  if (!isRecord(result) || !Array.isArray(result.accounts)) {
    throw new Error("Zernio returned an unexpected account-list response.");
  }

  const accounts: Record<string, unknown>[] = [];
  for (const account of result.accounts) {
    if (!isRecord(account) || account.platform !== "whatsapp") {
      throw new Error("Zernio returned an invalid WhatsApp account list.");
    }
    accounts.push(account);
  }
  if (accounts.length === 0) {
    throw new Error("No connected WhatsApp account is available in Zernio. Connect the WhatsApp number in Zernio and try again.");
  }
  if (accounts.length > 1) {
    throw new Error(`Found ${accounts.length} connected WhatsApp accounts in Zernio. This app requires exactly one.`);
  }

  const account = accounts[0];
  if (!isRecord(account)) throw new Error("Zernio returned an invalid WhatsApp account.");
  const id = account._id ?? account.id ?? account.accountId;
  if (typeof id !== "string" || !id) throw new Error("Zernio's connected WhatsApp account did not include an account ID.");

  cachedAccount = { id, expiresAt: Date.now() + ACCOUNT_CACHE_MS };
  return id;
}
