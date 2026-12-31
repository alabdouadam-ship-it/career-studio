import type {ReactNode} from "react";
import {redirect} from "next/navigation";
import {pointsSession} from "@/lib/points/server";
import {AdminShell} from "@/components/admin-shell";
import "../admin.css";
export default async function AdminLayout({children}:{children:ReactNode}){
 const session=await pointsSession().catch(()=>null);
 if(!session)redirect("/login");if(!session.admin)redirect("/");
 return <AdminShell email={session.user.email}>{children}</AdminShell>;
}
