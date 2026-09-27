import { redirect } from "next/navigation";
import CareerWorkspace from "@/components/career-workspace";
import { accountFromClaims } from "@/lib/account";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!getSupabaseConfig()) redirect("/login");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect("/login");
  // Name, email, and picture come from the verified session token (Google via Supabase).
  const account = accountFromClaims(data.claims);
  return <CareerWorkspace key={data.claims.sub} userId={data.claims.sub} account={account} />;
}
