import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { currentUser } from "@/server/http";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return <LoginForm />;
}
