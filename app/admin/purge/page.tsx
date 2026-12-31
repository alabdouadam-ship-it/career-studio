import { redirect } from "next/navigation";
import { pointsSession } from "@/lib/points/server";
import { PurgePreview } from "@/components/purge-preview";
export default async function Page() {
  const session = await pointsSession().catch(() => null);
  if (!session) redirect("/login"); if (!session.admin) redirect("/");
  return <PurgePreview />;
}
