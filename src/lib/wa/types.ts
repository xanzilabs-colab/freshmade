export type WaButton = { id: string; title: string };
export type WaOut =
  | { type: "text"; body: string }
  | { type: "buttons"; body: string; buttons: WaButton[]; headerImageUrl?: string }
  | { type: "list"; body: string; button: string; sections: { title: string; rows: { id: string; title: string; description?: string }[] }[] }
  | { type: "image"; url: string; caption?: string };
export type WaIn = { messageId: string; from: string; conversationId?: string; timestamp: number; kind: "text" | "button" | "list" | "image" | "document" | "location" | "other"; text?: string; replyId?: string; mediaUrl?: string; mime?: string; caption?: string; location?: { lat: number; lng: number; address?: string } };
export interface WaProvider {
  send(to: string, message: WaOut, idempotencyKey?: string): Promise<{ id: string }>;
  sendTemplate(to: string, template: { name: string; lang: string; vars: string[] }, idempotencyKey?: string): Promise<{ id: string }>;
  verifySignature(raw: string, headers: Headers): boolean;
  parseWebhook(raw: string): WaIn[];
  downloadMedia(message: WaIn): Promise<{ buffer: Buffer; mime: string }>;
}
