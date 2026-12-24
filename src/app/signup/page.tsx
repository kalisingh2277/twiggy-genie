import { redirect } from "next/navigation";
import { AccountForm } from "@/components/account-form";
import { currentUser } from "@/server/http";

export default async function SignupPage() {
  if (await currentUser()) redirect("/");
  return <div className="px-4 py-10"><AccountForm /></div>;
}
