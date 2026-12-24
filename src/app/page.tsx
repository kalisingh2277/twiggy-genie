import Link from "next/link";
import { McpToken } from "@/components/mcp-token";
import { currentUser } from "@/server/http";

export default async function Home() {
  const user = await currentUser();
  if (!user) {
    return (
      <section className="max-w-xl space-y-5 py-10">
        <h1 className="text-4xl font-semibold tracking-tight">Say what you feel like eating.</h1>
        <p className="text-lg text-muted">
          Genie finds dishes that fit your diet, allergies and budget, then shows you the full order before anything is placed.
        </p>
        <Link href="/signup" className="btn inline-block">Create an account</Link>
      </section>
    );
  }
  const { profile } = user;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Hello, {user.name}</h1>
      <section className="card space-y-2">
        <h2 className="font-semibold">What Genie keeps to</h2>
        <p>Diet: {profile.diet}</p>
        <p>Never includes: {profile.allergens.join(", ").replaceAll("_", " ") || "no allergens saved"}</p>
        <p>Delivers to: {profile.address}, {profile.city}</p>
        <Link href="/profile" className="text-brand underline">Change these</Link>
      </section>
      <McpToken />
    </div>
  );
}
