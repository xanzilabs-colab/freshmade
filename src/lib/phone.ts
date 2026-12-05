import { parsePhoneNumberFromString } from "libphonenumber-js";

export function normalizePhone(input: string): string | null {
  const number = parsePhoneNumberFromString(input.trim(), "ZA");
  return number?.isValid() ? number.number : null;
}

export const e164ToWaDigits = (phone: string) => phone.replace(/^\+/, "");
export const waDigitsToE164 = (phone: string) => phone.startsWith("+") ? phone : `+${phone}`;
