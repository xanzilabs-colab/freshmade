import { describe, expect, it } from "vitest";
import { isManualDriverAuthEmail, manualDriverAuthEmail, manualDriverInputSchema, manualDriverWelcomeMessage } from "@/lib/manual-driver-auth";

describe("manual driver WhatsApp sign-in", () => {
  it("creates a private auth email alias from a normalized phone number", () => {
    expect(manualDriverAuthEmail("+27821234567")).toBe("d27821234567@drivers.freshamade.co.za");
    expect(isManualDriverAuthEmail("d27821234567@drivers.freshamade.co.za")).toBe(true);
    expect(isManualDriverAuthEmail("driver@example.com")).toBe(false);
  });

  it("rejects phone numbers that are not normalized South African numbers", () => {
    expect(() => manualDriverAuthEmail("082 123 4567")).toThrow("normalized South African phone number");
  });

  it("formats a personalized welcome with the driver login link", () => {
    const message = manualDriverWelcomeMessage("Amahle Mokoena", "https://getfetcha.co.za/driver/login");
    expect(message).toContain("Hello Amahle Mokoena, welcome to Fetcha!");
    expect(message).toContain("https://getfetcha.co.za/driver/login");
    expect(message).toContain("WhatsApp code sent to you");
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
