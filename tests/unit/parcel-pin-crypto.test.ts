import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  decryptParcelDropoffPin,
  decryptParcelPickupPin,
  encryptParcelDropoffPin,
  encryptParcelPickupPin,
} from "@/lib/crypto";

const originalKey = process.env.BANK_DETAILS_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.BANK_DETAILS_ENCRYPTION_KEY;
  else process.env.BANK_DETAILS_ENCRYPTION_KEY = originalKey;
});

describe("parcel drop-off PIN encryption", () => {
  it("round-trips PINs without storing them in plaintext", () => {
    process.env.BANK_DETAILS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const encrypted = encryptParcelDropoffPin("284619");

    expect(encrypted).not.toContain("284619");
    expect(decryptParcelDropoffPin(encrypted)).toBe("284619");
  });

  it("rejects a modified encrypted PIN", () => {
    process.env.BANK_DETAILS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const encrypted = encryptParcelDropoffPin("284619");
    const [version, iv, tag] = encrypted.split(":");
    const modified = `${version}:${iv}:${tag}:${Buffer.from("284610").toString("base64")}`;

    expect(() => decryptParcelDropoffPin(modified)).toThrow();
  });
});

describe("parcel pickup PIN encryption", () => {
  it("round-trips PINs with a key separate from the delivery PIN", () => {
    process.env.BANK_DETAILS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const encrypted = encryptParcelPickupPin("284619");

    expect(encrypted).not.toContain("284619");
    expect(decryptParcelPickupPin(encrypted)).toBe("284619");
    expect(() => decryptParcelDropoffPin(encrypted)).toThrow();
  });
});
