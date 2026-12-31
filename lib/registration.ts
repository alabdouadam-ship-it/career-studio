import "server-only";
import {createClient} from "@supabase/supabase-js";
import {getSupabaseConfig} from "@/lib/supabase/config";
// Public mode flag only: do not use an un-enrolled user's authenticated session.
export async function registrationIsOpen():Promise<boolean>{
 const config=getSupabaseConfig();if(!config)return false;
 try{const client=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.rpc("registration_is_open");return !error&&data===true;
 }catch{return false;}
}
