"use client";

import { useState } from "react";
import { api } from "./api";
import type { Cart } from "./types";

export function CartPanel({ cart, onChange, busy }: { cart: Cart; onChange: (cart: Cart) => void; busy: boolean }) {
  const [error, setError] = useState<string>();
  const setQuantity = (dishId: string, quantity: number) => {
    setError(undefined);
    api<Cart>(`/api/cart/items/${dishId}`, "PATCH", { quantity }).then(onChange, (e: Error) => setError(e.message));
  };

  return (
    <section aria-label="Cart" className="card space-y-4 p-4 lg:p-5">
      <h2 className="font-semibold">Your cart</h2>
      {cart.items.length === 0 ? <p className="text-muted">Nothing here yet.</p> : (
        <>
          <p className="text-sm text-muted">{cart.restaurant?.name}, about {cart.eta_minutes} min</p>
          <ul className="space-y-3">
            {cart.items.map((item) => (
              <li key={item.dish_id} className="flex items-start justify-between gap-3">
                <div>
                  <p>{item.name}</p>
                  <div className="mt-1 flex items-center gap-2 text-sm">
                    <button className="size-7 rounded-md border border-line" disabled={busy} aria-label={`One less ${item.name}`} onClick={() => setQuantity(item.dish_id, item.quantity - 1)}>−</button>
                    <span>{item.quantity}</span>
                    <button className="size-7 rounded-md border border-line" disabled={busy} aria-label={`One more ${item.name}`} onClick={() => setQuantity(item.dish_id, item.quantity + 1)}>+</button>
                  </div>
                </div>
                <span>₹{item.line_total}</span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between border-t border-line pt-3 font-semibold"><span>Total</span><span>₹{cart.total}</span></p>
          {cart.problems.map((p) => <p key={p} className="text-sm text-red-700">{p}</p>)}
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}
