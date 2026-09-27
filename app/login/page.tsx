import { getSupabaseConfig } from "@/lib/supabase/config";
import { LoginContent } from "@/components/login-content";

export const dynamic = "force-dynamic";

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const configured = Boolean(getSupabaseConfig() && process.env.SITE_URL);
  return <LoginContent error={error} configured={configured} />;
}
