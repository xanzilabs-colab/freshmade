import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveWhatsAppDriverDocument } from "@/lib/wa/bot/accounts";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  upload: vi.fn(),
  downloadMedia: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/wa/zernio", () => ({ zernioProvider: { downloadMedia: mocks.downloadMedia } }));
vi.mock("@/lib/whatsapp-notification-preferences", () => ({ setWhatsAppNotificationPreference: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.supabaseAdmin.mockReturnValue({
    storage: { from: () => ({ upload: mocks.upload }) },
  });
  mocks.downloadMedia.mockResolvedValue({
    buffer: Buffer.from("%PDF-1.7\nDriver document"),
    mime: "application/pdf",
  });
  mocks.upload.mockResolvedValue({ error: null });
});

describe("WhatsApp driver application documents", () => {
  it("stores ID and licence uploads in separate private application paths", async () => {
    const input = {
      messageId: "message-1",
      from: "+27821234567",
      timestamp: Date.now() / 1000,
      kind: "document" as const,
      mediaUrl: "/v1/whatsapp/media/file-1",
      mime: "application/pdf",
    };

    const idPath = await saveWhatsAppDriverDocument("driver-user", "id_document", input);
    const licensePath = await saveWhatsAppDriverDocument("driver-user", "driver_license", input);

    expect(idPath).toMatch(/^driver-user\/driver-applications\/id\/.+\.pdf$/);
    expect(licensePath).toMatch(/^driver-user\/driver-applications\/license\/.+\.pdf$/);
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(mocks.upload).toHaveBeenNthCalledWith(1, idPath, expect.any(Buffer), {
      contentType: "application/pdf",
      upsert: false,
    });
  });

  it("rejects a document whose content does not match its MIME type", async () => {
    mocks.downloadMedia.mockResolvedValue({ buffer: Buffer.from("not a PDF"), mime: "application/pdf" });

    await expect(saveWhatsAppDriverDocument("driver-user", "id_document", {
      messageId: "message-2",
      from: "+27821234567",
      timestamp: Date.now() / 1000,
      kind: "document",
      mediaUrl: "/v1/whatsapp/media/file-2",
      mime: "application/pdf",
    })).rejects.toThrow("contents do not match");
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});
