import { redirect } from "next/navigation";
import { pointsSession } from "@/lib/points/server";
import { AdminPacks } from "@/components/admin-packs";

export const dynamic = "force-dynamic";

export default async function AdminPacksPage() {
  const session = await pointsSession().catch(() => null);
  if (!session) redirect("/login");
  if (!session.admin) redirect("/");
  return <AdminPacks />;
}
