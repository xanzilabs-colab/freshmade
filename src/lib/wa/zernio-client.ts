const ZERNIO_API_BASE_URL = "https://zernio.com/api/v1";
const ACCOUNT_CACHE_MS = 5 * 60 * 1000;

let cachedAccount: { id: string; expiresAt: number } | undefined;

type RequestOptions = {
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
  idempotencyKey?: string;
  logResponseBody?: boolean;
  redactValues?: string[];
};

export type ZernioResponseLogOptions = Pick<RequestOptions, "logResponseBody" | "redactValues">;

export function zernioApiBaseUrl() {
  return ZERNIO_API_BASE_URL;
}

function redactValues(text: string, values: Array<string | undefined>): string {
  return [...new Set(values.filter((value): value is string => Boolean(value)))]
    .reduce((result, value) => result.split(value).join("[REDACTED]"), text);
}

function safeLogPath(path: string): string {
  return path.replace(/(\/inbox\/conversations\/)[^/?]+(\/messages(?:\?.*)?$)/, "$1[redacted]$2");
}

export async function zernioRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const apiKey = process.env.ZERNIO_API_KEY;
  if (!apiKey) throw new Error("ZERNIO_API_KEY must be configured.");

  const method = options.method ?? "GET";
  const logPath = safeLogPath(path);
  const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);

  let response: Response;
  try {
    response = await fetch(`${ZERNIO_API_BASE_URL}${path}`, {
      method,
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (reason) {
    const detail = redactValues(reason instanceof Error ? reason.message : String(reason), [apiKey, ...(options.redactValues ?? [])]);
    if (options.logResponseBody) {
      console.error("Zernio HTTP attempt failed before a response.", {
        method,
        path: logPath,
        status: null,
        responseBody: null,
        error: detail,
      });
    }
    throw new Error(`Zernio request failed before an HTTP response: ${detail}`);
  }

  let text: string;
  try {
    text = await response.text();
  } catch (reason) {
    const detail = redactValues(reason instanceof Error ? reason.message : String(reason), [apiKey, ...(options.redactValues ?? [])]);
    if (options.logResponseBody) {
      console.error("Zernio HTTP response body could not be read.", {
        method,
        path: logPath,
        status: response.status,
        responseBody: null,
        error: detail,
      });
    }
    throw new Error(`Zernio returned ${response.status}, but its response body could not be read: ${detail}`);
  }

  const responseBody = redactValues(text, [apiKey, ...(options.redactValues ?? [])]);
  if (options.logResponseBody) {
    const log = response.ok ? console.info : console.error;
    log("Zernio HTTP response", { method, path: logPath, status: response.status, responseBody });
  }
  if (!response.ok) throw new Error(`Zernio returned ${response.status}: ${responseBody}`);
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch (reason) {
    const detail = redactValues(reason instanceof Error ? reason.message : String(reason), [apiKey, ...(options.redactValues ?? [])]);
    throw new Error(`Zernio returned invalid JSON: ${detail}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function getZernioWhatsAppAccountId(logOptions: ZernioResponseLogOptions = {}): Promise<string> {
  if (cachedAccount && cachedAccount.expiresAt > Date.now()) return cachedAccount.id;

  const result = await zernioRequest("/accounts?platform=whatsapp&status=connected", logOptions);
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
