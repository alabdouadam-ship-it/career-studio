import { redirect } from "next/navigation";
import CareerWorkspace from "@/components/career-workspace";
import { accountFromClaims } from "@/lib/account";
import { loadCareerData } from "@/lib/career/server";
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
  // Career data lives in Supabase; a new account's profile starts with the Google name and email.
  const career = await loadCareerData(supabase, data.claims.sub, { name: account.fullName, email: account.email });
  return <CareerWorkspace key={data.claims.sub} account={account} initialData={career} />;
}
