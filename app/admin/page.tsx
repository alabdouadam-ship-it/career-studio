import { redirect } from "next/navigation";
import { pointsSession } from "@/lib/points/server";
import { AdminUsers } from "@/components/admin-users";
export const dynamic = "force-dynamic";
export default async function AdminPage({searchParams}:{searchParams:Promise<{email?:string}>}) {
 const session = await pointsSession().catch(() => null);
 if (!session) redirect("/login");
 if (!session.admin) redirect("/");
 const {email}=await searchParams;
 return <AdminUsers key={email??"all"} initialSearch={typeof email==="string"?email.slice(0,200):""} />;
}
