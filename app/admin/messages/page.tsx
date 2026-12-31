import { redirect } from "next/navigation";
import { pointsSession } from "@/lib/points/server";
import { AdminCommunications } from "@/components/admin-communications";

export const dynamic = "force-dynamic";

export default async function AdminMessagesPage() {
  const session = await pointsSession().catch(() => null);
  if (!session) redirect("/login");
  if (!session.admin) redirect("/");
  return <AdminCommunications />;
}
