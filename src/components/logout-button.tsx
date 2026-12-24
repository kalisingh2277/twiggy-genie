"use client";

import { useRouter } from "next/navigation";
import { api } from "./api";

export function LogoutButton() {
  const router = useRouter();
  async function logOut() {
    await api("/api/auth/logout", "POST");
    router.push("/");
    router.refresh();
  }
  return (
    <button className="hover:text-brand" onClick={logOut}>
      Log out
    </button>
  );
}
