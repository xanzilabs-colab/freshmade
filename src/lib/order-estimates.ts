const MINUTE_MS = 60_000;

export function fallbackDrivingMinutes(distanceMeters: number) {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null;
  return Math.ceil(distanceMeters * 1.3 / 500);
}

export type OrderCompletionEstimateInput = {
  now: number;
  createdAt: string;
  readyEta?: string | null;
  scheduledDeliveryAt?: string | null;
  status: string;
  fulfilment: string;
  prepMinutes?: number | null;
  defaultPrepMinutes?: number | null;
  isImmediate?: boolean;
  routeMinutes?: number | null;
};

export type OrderCompletionEstimate = {
  estimatedAt: string;
  totalMinutes: number;
};

export function estimateOrderCompletion(input: OrderCompletionEstimateInput): OrderCompletionEstimate | null {
  const createdAt = Date.parse(input.createdAt);
  if (!Number.isFinite(createdAt)) return null;

  const scheduledAt = input.scheduledDeliveryAt ? Date.parse(input.scheduledDeliveryAt) : Number.NaN;
  if (Number.isFinite(scheduledAt) && scheduledAt > input.now) {
    return {
      estimatedAt: new Date(scheduledAt).toISOString(),
      totalMinutes: Math.max(0, Math.ceil((scheduledAt - createdAt) / MINUTE_MS)),
    };
  }

  let readyAt = input.now;
  if (input.status !== "ready" && input.status !== "picked_up" && input.status !== "out_for_delivery") {
    const persistedReadyEta = input.readyEta ? Date.parse(input.readyEta) : Number.NaN;
    if (Number.isFinite(persistedReadyEta)) {
      readyAt = Math.max(input.now, persistedReadyEta);
    } else if (!input.isImmediate) {
      const prepMinutes = input.prepMinutes ?? input.defaultPrepMinutes;
      if (typeof prepMinutes !== "number" || !Number.isFinite(prepMinutes) || prepMinutes < 0) return null;
      readyAt = input.now + prepMinutes * MINUTE_MS;
    }
  }

  const routeMinutes = input.fulfilment === "collection" ? 0 : input.routeMinutes;
  if (typeof routeMinutes !== "number" || !Number.isFinite(routeMinutes) || routeMinutes < 0) return null;

  const estimatedAt = readyAt + routeMinutes * MINUTE_MS;
  return {
    estimatedAt: new Date(estimatedAt).toISOString(),
    totalMinutes: Math.max(0, Math.ceil((estimatedAt - createdAt) / MINUTE_MS)),
  };
}

export function elapsedOrderMinutes(createdAt: string, completedAt: string | null | undefined) {
  const start = Date.parse(createdAt);
  const end = completedAt ? Date.parse(completedAt) : Number.NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.round((end - start) / MINUTE_MS));
}

export function formatOrderDuration(minutes: number) {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
}
