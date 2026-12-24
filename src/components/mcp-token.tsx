"use client";

import { useState } from "react";
import { api } from "./api";

export function McpToken({ endpoint }: { endpoint: string }) {
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();
  const config = JSON.stringify({ mcpServers: { twiggy: { url: endpoint, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);

  return (
    <section className="card space-y-4">
      <h1 className="text-2xl font-semibold">Order from another AI assistant</h1>
      <p className="text-muted">
        Twiggy works in any assistant that supports MCP. Create a personal token to connect one. It can order as you, so treat it like a password.
        It is shown once and works for 90 days.
      </p>
      <p>Server address: <code className="break-all">{endpoint}</code></p>
      {token ? (
        <>
          <p>Paste this into your assistant&apos;s MCP settings, for example <code>.cursor/mcp.json</code>:</p>
          <pre className="overflow-x-auto rounded-lg bg-paper p-3 text-sm">{config}</pre>
          <button className="btn-quiet" onClick={() => navigator.clipboard.writeText(config)}>Copy</button>
        </>
      ) : (
        <button className="btn" onClick={() => api<{ token: string }>("/api/tokens", "POST").then((r) => setToken(r.token), (e: Error) => setError(e.message))}>
          Create token
        </button>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}
