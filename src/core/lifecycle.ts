/**
 * The order simulator. Serverless hosting has no always-on worker, so an order's status is
 * a pure function of time: given when it was placed, we can say where it is now.
 */
export const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type LiveStatus = (typeof LIFECYCLE)[number];
export type OrderStatus = LiveStatus | "CANCELLED";

/** The kitchen has not started cooking yet. */
export const CANCELLABLE: readonly OrderStatus[] = ["PLACED", "ACCEPTED"];

const ACCEPT_AFTER = 20;
const COOK_AFTER = 90; // leaves people time to change their mind

type Timing = { placedAt: Date; prepMinutes: number; travelMinutes: number };

export function timeline(order: Timing, secondsPerMinute = Number(process.env.SIM_SECONDS_PER_MINUTE) || 4) {
  const leaves = COOK_AFTER + order.prepMinutes * secondsPerMinute;
  const offsets: Record<LiveStatus, number> = {
    PLACED: 0, ACCEPTED: ACCEPT_AFTER, PREPARING: COOK_AFTER, OUT_FOR_DELIVERY: leaves,
    DELIVERED: leaves + order.travelMinutes * secondsPerMinute,
  };
  return LIFECYCLE.map((status) => ({ status, at: new Date(order.placedAt.getTime() + offsets[status] * 1000) }));
}

/** Every step reached by `now`, oldest first. */
export const reachedSteps = (order: Timing, now: Date) => timeline(order).filter((s, i) => i === 0 || s.at <= now);
