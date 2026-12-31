import {DIRECTORY_DISCOVERY_ENABLED} from "@/lib/discovery";
import {notFound,redirect} from "next/navigation";
import {cookies} from "next/headers";
import Link from "next/link";
import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {accountKind} from "@/lib/account-kind";
import {accountAccess} from "@/lib/account-access";
import {pointsDb} from "@/lib/points/server";
import {directoryBody} from "@/lib/directory";
import {RecruiterShell} from "@/components/recruiter-shell";
import {DirectoryPreview} from "@/components/member-directory";
import {describeVoice} from "@/lib/voice/transcription";
import {routingEnabled,routingVoiceDescription} from "@/lib/ai/routing-server";
import {VOICE_DISABLED} from "@/lib/voice/settings";
export const dynamic="force-dynamic";
export const metadata={title:"Profil professionnel | Career Studio",robots:{index:false,follow:false}};
export default async function ProfilePage({params}:{params:Promise<{id:string}>}){
 if(!DIRECTORY_DISCOVERY_ENABLED)notFound();
 const {id}=await params;if(!z.string().uuid().safeParse(id).success)notFound();
 const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)redirect("/login");
 if(await accountAccess(db)==="account")redirect("/account-suspended");if(await accountKind(db)!=="recruiter")redirect("/");
 const {data,error}=await pointsDb().rpc("directory_read",{who:user.id,own:false,target:id});
 const fr=(await cookies()).get("career-locale")?.value!=="en";
 const row=data?.items?.[0];const parsed=directoryBody.safeParse(row?.body);
 const voice=routingEnabled()?await routingVoiceDescription().catch(()=>VOICE_DISABLED):describeVoice(process.env);
 return <RecruiterShell initialView="directory" ownerId={user.id} accountEmail={user.email??""} isAdmin={user.app_metadata?.role==="admin"} voice={voice} directoryContent={<section className="candidate-profile-reading"><nav><Link className="button button-outline" href="/recruiter?view=directory">{fr?"← Retour aux profils":"← Back to profiles"}</Link></nav><h1>{fr?"Profil professionnel":"Professional profile"}</h1>{error?<p role="alert">{fr?"Le profil ne peut pas être chargé. Réessayez dans un instant.":"This profile could not be loaded. Please try again shortly."}</p>:!row||row.kind!=="profile"||!parsed.success?<p role="status">{fr?"Ce profil n’est plus disponible ou vous n’avez pas accès à sa publication.":"This profile is no longer available or you cannot access this publication."}</p>:<DirectoryPreview body={parsed.data} kind="profile" actions/>}</section>}/>;
}
