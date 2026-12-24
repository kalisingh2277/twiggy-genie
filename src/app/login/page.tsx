import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { currentUser } from "@/server/http";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return <div className="px-4 py-10"><LoginForm /></div>;
}
