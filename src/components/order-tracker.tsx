"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import type { Order } from "./types";

const STEPS = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"]] as const;

/** Live status, pushed by the server. */
export function OrderTracker({ initial }: { initial: Order }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const source = new EventSource(`/api/orders/${initial.order_id}/events`);
    source.onmessage = (event) => {
      const next: Order = JSON.parse(event.data);
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") source.close();
    };
    return () => source.close();
  }, [initial.order_id]);

  const current = STEPS.findIndex(([id]) => id === order.status);
  return (
    <div className="space-y-3 rounded-xl border border-line p-4" aria-live="polite">
      <p className="font-medium">{order.restaurant}, ₹{order.total}</p>
      {order.status === "CANCELLED" ? <p>This order was cancelled.</p> : (
        <ol className="grid grid-cols-5 gap-1 text-center text-xs">
          {STEPS.map(([id, label], i) => (
            <li key={id} aria-current={i === current ? "step" : undefined} className={i <= current ? "font-medium text-brand" : "text-muted"}>
              <div className={`mb-1 h-1.5 rounded-full ${i <= current ? "bg-brand" : "bg-line"}`} />{label}
            </li>
          ))}
        </ol>
      )}
      {order.can_cancel && (
        <button className="text-sm text-brand underline"
          onClick={() => api<Order>(`/api/orders/${order.order_id}/cancel`, "POST").then(setOrder, (e: Error) => setError(e.message))}>
          Cancel order
        </button>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
