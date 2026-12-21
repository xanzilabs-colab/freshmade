import { randomInt } from "node:crypto";
import { HttpError } from "@/lib/errors";

const AUTO_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generatePromoCode() {
  return Array.from({ length: 6 }, () => AUTO_CODE_ALPHABET[randomInt(AUTO_CODE_ALPHABET.length)]).join("");
}

export function normalizePromoCode(code: string) {
  const normalized = code.trim().toUpperCase();
  if (!/^(?=.*[A-Z])[A-Z0-9]{4,8}$/.test(normalized)) {
    throw new HttpError(400, "Codes use 4 to 8 letters or numbers, no spaces or symbols.", "invalid_discount_code_format");
  }
  return normalized;
}
