import { describe, expect, it } from "vitest";
import { isManualDriverAuthEmail, manualDriverAuthEmail, manualDriverInputSchema, manualDriverOnboardingMessage } from "@/lib/manual-driver-auth";

describe("manual driver WhatsApp sign-in", () => {
  it("creates a private auth email alias from a normalized phone number", () => {
    expect(manualDriverAuthEmail("+27821234567")).toBe("d27821234567@drivers.freshamade.co.za");
    expect(isManualDriverAuthEmail("d27821234567@drivers.freshamade.co.za")).toBe(true);
    expect(isManualDriverAuthEmail("driver@example.com")).toBe(false);
  });

  it("rejects phone numbers that are not normalized South African numbers", () => {
    expect(() => manualDriverAuthEmail("082 123 4567")).toThrow("normalized South African phone number");
  });

  it("formats a plain Utility invite with the driver profile URL and no authentication wording", () => {
    const message = manualDriverOnboardingMessage("Amahle Mokoena", "https://driver.getfetcha.co.za/driver/account");
    expect(message).toBe("Hi Amahle Mokoena, Fetcha has invited you to complete your driver profile. Use the page at https://driver.getfetcha.co.za/driver/account to continue. Contact Fetcha support if you need help.");
    expect(message).not.toMatch(/login|code|password|welcome/i);
  });

  it("allows WhatsApp-only driver creation but requires email and password together when provided", () => {
    const input = {
      firstName: "Amahle",
      lastName: "Mokoena",
      address: "12 Main Road",
      phone: "0821234567",
      email: "",
      password: "",
      vehicleType: "car",
    };

    expect(manualDriverInputSchema.parse(input)).toMatchObject({ email: "", password: "" });
    expect(() => manualDriverInputSchema.parse({ ...input, email: "driver@example.com" })).toThrow();
    expect(() => manualDriverInputSchema.parse({ ...input, password: "long-password-123" })).toThrow();
  });
});
