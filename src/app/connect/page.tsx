import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { McpToken } from "@/components/mcp-token";
import { currentUser } from "@/server/http";

export default async function ConnectPage() {
  if (!(await currentUser())) redirect("/login");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const protocol = h.get("x-forwarded-proto")?.split(",")[0] ?? "http";
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <McpToken endpoint={`${protocol}://${host}/mcp`} />
    </div>
  );
}
