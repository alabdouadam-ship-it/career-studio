import {redirect} from "next/navigation";
import {pointsSession} from "@/lib/points/server";
import {AdminBudget} from "@/components/admin-budget";
export const dynamic="force-dynamic";
export default async function BudgetPage(){
  const session=await pointsSession().catch(()=>null);
  if(!session)redirect("/login");if(!session.admin)redirect("/");
  return <AdminBudget/>;
}
