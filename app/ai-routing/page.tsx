import {AdminShell} from "@/components/admin-shell";
import "../admin.css";
import { redirect } from "next/navigation";
import { pointsSession } from "@/lib/points/server";
import { AIRoutingAdmin } from "@/components/ai-routing-admin";
export const dynamic="force-dynamic";
export default async function RoutingPage(){
  const session=await pointsSession().catch(()=>null);
  if(!session)redirect("/login");
  if(!session.admin)redirect("/");
  return <AdminShell email={session.user.email}><AIRoutingAdmin/></AdminShell>;
}
