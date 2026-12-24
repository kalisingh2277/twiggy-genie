import { redirect } from "next/navigation";
import { AccountForm } from "@/components/account-form";
import { currentUser } from "@/server/http";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <div className="px-4 py-10"><AccountForm profile={user.profile} /></div>;
}
