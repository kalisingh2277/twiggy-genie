import Link from "next/link";
import { Chat } from "@/components/chat";
import { viewCart } from "@/core/cart";
import { mealIdea } from "@/core/mealtime";
import { pastFavourites } from "@/core/orders";
import { getDb } from "@/db/client";
import { currentUser } from "@/server/http";

export default async function Home() {
  const user = await currentUser();
  if (!user) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-16">
        <div className="max-w-xl space-y-5">
          <h1 className="text-4xl font-semibold tracking-tight">Say what you feel like eating.</h1>
          <p className="text-lg text-muted">
            Genie finds dishes that fit your diet, allergies and budget, then shows you the full order before anything is placed.
          </p>
          <Link href="/signup" className="btn inline-block">Create an account</Link>
        </div>
      </section>
    );
  }
  const db = await getDb();
  const [cart, favourites] = await Promise.all([viewCart(db, user), pastFavourites(db, user, 1)]);
  const { diet, allergens, city } = user.profile;
  return <Chat name={user.name} profile={{ diet, allergens, city }} initialCart={cart} usual={favourites[0]} idea={mealIdea(new Date())} />;
}
