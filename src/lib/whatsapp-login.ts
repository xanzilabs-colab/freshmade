export type PendingLoginState = {
  codeHash: string;
  status: string;
  expiresAt: string;
};

export async function hmacSha256Hex(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyZernioWebhookSignature(raw: string, signature: string, secret: string | null | undefined) {
  if (!secret || !/^[\da-f]{64}$/i.test(signature)) return false;
  const expected = await hmacSha256Hex(raw, secret);
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= expected.charCodeAt(index) ^ signature.toLowerCase().charCodeAt(index);
  }
  return mismatch === 0;
}

export function pendingLoginCodeState(
  row: PendingLoginState | null,
  submittedCodeHash: string,
  now = Date.now(),
): "valid" | "unknown" | "expired" | "used" {
  if (!row || row.codeHash !== submittedCodeHash) return "unknown";
  if (Date.parse(row.expiresAt) <= now) return "expired";
  if (row.status !== "waiting") return "used";
  return "valid";
}

export function matchWhatsAppLoginCode(text: string) {
  return text.trim().match(/^(?:login\s+code\s*:\s*)?(\d{8})$/i)?.[1] ?? null;
}

export function isWhatsAppBotCommand(text: string) {
  const command = text.trim().toLowerCase().replace(/[.!?]+$/, "");
  return [
    "hello",
    "hi",
    "hey",
    "menu",
    "help",
    "register",
    "login",
    "orders",
    "waiting",
    "open",
    "closed",
    "more",
    "share",
    "stop",
    "exit",
  ].includes(command) || /^(?:accept|decline|ready|collected)\s+\S+/i.test(command);
}

export function normalizeSouthAfricanWhatsAppNumber(value: string) {
  const raw = value.trim().replace(/[^\d+]/g, "");
  const digits = raw.startsWith("+") ? raw.slice(1) : raw;
  const e164 = digits.startsWith("0") ? `27${digits.slice(1)}` : digits;
  return /^27[1-9]\d{8}$/.test(e164) ? `+${e164}` : null;
}
