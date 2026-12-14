import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { HttpError } from "./errors";

function bankKey() {
  const encoded = process.env.BANK_DETAILS_ENCRYPTION_KEY;
  if (!encoded) throw new HttpError(503, "Bank account storage is not configured. Please contact support.", "bank_encryption_unavailable");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new HttpError(503, "Bank account storage is not configured. Please contact support.", "bank_encryption_unavailable");
  return key;
}

function parcelPinKey() {
  return Buffer.from(hkdfSync("sha256", bankKey(), "freshmade-v1", "parcel-dropoff-pin", 32));
}

function parcelPickupPinKey() {
  return Buffer.from(hkdfSync("sha256", bankKey(), "freshmade-v1", "parcel-pickup-pin", 32));
}

function encryptParcelPin(pin: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${ciphertext.toString("base64")}`;
}

function decryptParcelPin(value: string, key: Buffer) {
  const [version, encodedIv, encodedTag, encodedData, ...extra] = value.split(":");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedData || extra.length) throw new Error("Stored parcel PIN has an unsupported format.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encodedIv, "base64"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64"));
  const pin = Buffer.concat([decipher.update(Buffer.from(encodedData, "base64")), decipher.final()]).toString("utf8");
  if (!/^\d{6}$/.test(pin)) throw new Error("Stored parcel PIN is invalid.");
  return pin;
}

export function encryptBankAccount(accountNumber: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", bankKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(accountNumber, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${ciphertext.toString("base64")}`;
}

export function encryptParcelDropoffPin(pin: string) {
  return encryptParcelPin(pin, parcelPinKey());
}

export function decryptParcelDropoffPin(value: string) {
  return decryptParcelPin(value, parcelPinKey());
}

export function encryptParcelPickupPin(pin: string) {
  return encryptParcelPin(pin, parcelPickupPinKey());
}

export function decryptParcelPickupPin(value: string) {
  return decryptParcelPin(value, parcelPickupPinKey());
}

export function decryptBankAccount(value: string) {
  const [version, encodedIv, encodedTag, encodedData, ...extra] = value.split(":");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedData || extra.length) throw new Error("Stored bank account details have an unsupported format.");
  const decipher = createDecipheriv("aes-256-gcm", bankKey(), Buffer.from(encodedIv, "base64"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(encodedData, "base64")), decipher.final()]).toString("utf8");
}
