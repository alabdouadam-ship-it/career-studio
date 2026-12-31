import "server-only";
import type { createClient } from "@/lib/supabase/server";
export async function accountAccess(client: Awaited<ReturnType<typeof createClient>>): Promise<"active"|"ai"|"account"> {
 const {data,error}=await client.rpc("account_access_status");
 if(error||!data||!["active","ai","account"].includes(data.mode)){
   console.error("[auth] Account access status failed", {code:error?.code ?? "invalid_response", message:error?.message ?? "Missing or invalid access mode"});
   throw new Error("Account access check unavailable");
 }
 return data.mode;
}

export async function aiServiceAvailable(client: Awaited<ReturnType<typeof createClient>>): Promise<boolean> {
 const {data,error}=await client.rpc("ai_service_available");
 if(error||typeof data!=="boolean")throw new Error("AI service check unavailable");
 return data;
}
