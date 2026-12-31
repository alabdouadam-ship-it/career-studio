"use server";
import {createClient} from "@/lib/supabase/server";
import {loadHistory,loadCvImports} from "@/lib/career/server";

/** Secondary lists fail explicitly, never masquerading as a successful empty result. */
export async function loadSecondaryData(kind:"history"|"imports") {
  if(kind!=="history"&&kind!=="imports")return {ok:false as const};
  try {
    const client=await createClient();
    const {data,error}=await client.auth.getClaims();
    if(error||!data?.claims?.sub)return {ok:false as const};
    const id=data.claims.sub;
    if(kind==="history")return {ok:true as const,kind,items:await loadHistory(client,id,true)};
    return {ok:true as const,kind,items:await loadCvImports(client,id,true)};
  } catch {return {ok:false as const};}
}
