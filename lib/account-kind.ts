import "server-only";
import {createClient} from "@/lib/supabase/server";
export async function accountKind(client:Awaited<ReturnType<typeof createClient>>):Promise<"candidate"|"recruiter">{
 const {data,error}=await client.rpc("my_account_kind");
 if(error||!["candidate","recruiter"].includes(data))throw new Error("Account type unavailable. Apply the recruiter migration.");
 return data;
}
