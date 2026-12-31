import type {Metadata} from "next";
import {cache} from "react";
import {publicationPreviewMetadata} from "@/lib/publication-preview-metadata";
import {ShowcaseAudienceRecorder} from "@/components/showcase-audience-recorder";
import Link from "next/link";
import {notFound} from "next/navigation";
import {pointsDb} from "@/lib/points/server";
import {directoryBody} from "@/lib/directory";
import {DirectoryPreview} from "@/components/member-directory";
import {LanguageControls} from "@/components/preferences";
export const dynamic="force-dynamic";
// Share metadata and visible content use the same public, access-checked snapshot.
const readPublication=cache(async(token:string)=>{
 if(!/^[a-f0-9]{64}$/.test(token))notFound();
 const {data,error}=await pointsDb().rpc("read_public_publication",{share_token:token});
 if(error)throw new Error("Shared publication unavailable");
 if(!data)notFound();const body=directoryBody.safeParse(data.body);if(!body.success)notFound();
 return {data,body};
});
export async function generateMetadata({params}:{params:Promise<{token:string}>}):Promise<Metadata>{
 const {token}=await params;const {body}=await readPublication(token);
 return publicationPreviewMetadata(body.data);
}
export default async function SharedPublication({params}:{params:Promise<{token:string}>}){
 const {token}=await params;const {data,body}=await readPublication(token);
 return <main className="public-publication panel">{data.kind==="profile"&&<ShowcaseAudienceRecorder token={token}/>}<header className="public-publication-bar"><Link href="/"><strong>Career Studio</strong></Link><LanguageControls compact/></header><DirectoryPreview body={body.data} kind={data.kind} contact={data.kind==="profile"?{token,enabled:!!data.contact?.enabled,booking:!!data.contact?.booking}:undefined} actions/><footer className="no-print"><Link href="/privacy#showcase-audience">Confidentialité / Privacy</Link></footer></main>;
}
