"use client";

import { useState } from "react";
import { api } from "./api";

export function McpToken() {
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Use Twiggy from another AI assistant</h2>
      <p className="text-muted">Create a personal token. Treat it like a password. It is shown once and works for 90 days.</p>
      {token
        ? <code className="block break-all rounded-lg bg-paper p-3 text-sm">{token}</code>
        : <button className="btn-quiet" onClick={() => api<{ token: string }>("/api/tokens", "POST").then((r) => setToken(r.token), (e: Error) => setError(e.message))}>Create token</button>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}
