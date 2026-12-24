"use client";

import { useRouter } from "next/navigation";
import { api } from "./api";
import { useSubmit } from "./use-submit";

export function LoginForm() {
  const router = useRouter();
  const { onSubmit, pending, error } = useSubmit(async (form) => {
    await api("/api/auth/login", "POST", { email: form.get("email"), password: form.get("password") });
    router.push("/");
    router.refresh();
  });
  return (
    <form onSubmit={onSubmit} className="card mx-auto max-w-sm space-y-4">
      <h1 className="text-2xl font-semibold">Log in</h1>
      <label className="block space-y-1"><span>Email</span>
        <input className="field" name="email" type="email" autoComplete="email" required /></label>
      <label className="block space-y-1"><span>Password</span>
        <input className="field" name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Logging in" : "Log in"}</button>
    </form>
  );
}
