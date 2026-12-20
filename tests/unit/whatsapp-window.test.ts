import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/errors";
import { toWhatsAppWindowResponse } from "@/lib/whatsapp-window";

const mocks = vi.hoisted(() => ({ getSettings: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/settings", () => ({ getSettings: mocks.getSettings }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("WhatsApp window recovery link", () => {
  it("uses the configured business number and URL-encodes the requested command", async () => {
    vi.stubEnv("WHATSAPP_BUSINESS_NUMBER", "27821234567");

    const response = await toWhatsAppWindowResponse(
      new HttpError(409, "Window closed.", "whatsapp_window_closed"),
      "LOGIN",
    );
    const result = await response.json() as { whatsappUrl: string };

    expect(response.status).toBe(409);
    expect(result.whatsappUrl).toBe("https://wa.me/27821234567?text=LOGIN");
    expect(mocks.getSettings).not.toHaveBeenCalled();
  });

  it("uses the configured support number when no business number is set", async () => {
    mocks.getSettings.mockResolvedValue({ support_whatsapp_e164: "+27820000000" });

    const response = await toWhatsAppWindowResponse(
      new HttpError(409, "Window closed.", "whatsapp_window_closed"),
      "REGISTER",
    );
    const result = await response.json() as { whatsappUrl: string };

    expect(result.whatsappUrl).toBe("https://wa.me/27820000000?text=REGISTER");
  });
});
