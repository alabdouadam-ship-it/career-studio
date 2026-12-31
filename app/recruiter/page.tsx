import {describeVoice} from "@/lib/voice/transcription";
import {routingEnabled,routingVoiceDescription} from "@/lib/ai/routing-server";
import {VOICE_DISABLED} from "@/lib/voice/settings";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
import {accountKind} from "@/lib/account-kind";
import {accountAccess} from "@/lib/account-access";
import {RecruiterShell} from "@/components/recruiter-shell";
export const dynamic="force-dynamic";
export default async function RecruiterPage({searchParams}:{searchParams:Promise<{view?:string}>}){
 const {view}=await searchParams;const initialView=["support","publication","directory","overview","offers","candidates","calendar","sharing","exchanges","points","identity","settings"].includes(view??"")?view:"overview";
 const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)redirect("/login");
 if(await accountAccess(db)==="account")redirect("/account-suspended");
 if(await accountKind(db)!=="recruiter")redirect("/");
 const voice=routingEnabled()?await routingVoiceDescription().catch(()=>VOICE_DISABLED):describeVoice(process.env);
 return <RecruiterShell initialView={initialView} ownerId={user.id} voice={voice} accountEmail={user.email??""} isAdmin={user.app_metadata?.role==="admin"}/>;
}
