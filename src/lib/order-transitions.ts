export type OrderActorRole = "vendor" | "driver" | "customer" | "admin" | "system";

const transitions: Record<string, Record<string, OrderActorRole[]>> = {
  confirmed: { preparing: ["vendor", "admin"], ready: ["vendor", "admin"], declined: ["vendor", "admin"], cancelled: ["customer", "admin"], expired: ["system"] },
  pending_payment: { awaiting_vendor: ["system"], cancelled: ["customer", "admin"], expired: ["system"] },
  awaiting_payment_confirmation: { awaiting_vendor: ["system", "vendor", "admin"], cancelled: ["customer", "admin", "system"], expired: ["system"] },
  scheduled: { awaiting_vendor: ["system"], cancelled: ["customer", "admin"] },
  awaiting_vendor: { preparing: ["vendor", "admin"], ready: ["vendor", "admin"], declined: ["vendor", "admin"], cancelled: ["customer", "admin"], expired: ["system"] },
  preparing: { ready: ["vendor", "admin"], cancelled: ["vendor", "admin"] },
  ready: { picked_up: ["driver", "admin"], collected: ["vendor", "admin"], no_show: ["vendor", "admin"], cancelled: ["admin"] },
  picked_up: { out_for_delivery: ["driver", "admin"] },
  out_for_delivery: { delivered: ["driver", "admin"] },
};

export function canTransition(from: string, to: string, actor: OrderActorRole) {
  return transitions[from]?.[to]?.includes(actor) ?? false;
}
