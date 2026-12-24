import type { Metadata } from "next";
import Link from "next/link";
import { LogoutButton } from "@/components/logout-button";
import { currentUser } from "@/server/http";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Order food in plain words, from Twiggy or any AI assistant.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col antialiased">
        <header className="border-b border-line bg-white">
          <nav className="mx-auto flex max-w-6xl items-center gap-5 px-4 py-3">
            <Link href="/" className="mr-auto text-lg font-semibold text-brand">Twiggy Genie</Link>
            {user ? (
              <>
                <Link href="/connect" className="hover:text-brand">Connect</Link>
                <Link href="/profile" className="hover:text-brand">Profile</Link>
                <LogoutButton />
              </>
            ) : (
              <>
                <Link href="/login" className="hover:text-brand">Log in</Link>
                <Link href="/signup" className="btn">Sign up</Link>
              </>
            )}
          </nav>
        </header>
        <main className="flex-1">{children}</main>
      </body>
    </html>
  );
}
