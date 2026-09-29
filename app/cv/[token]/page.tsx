import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { sharedCvSchema } from "@/lib/career/sharing";
import { SharedCvPage } from "@/components/shared-cv-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Documents partagés · Shared documents", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) notFound();
  const config = getSupabaseConfig();
  if (!config) notFound();
  const client = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }) } });
  const { data, error } = await client.rpc("read_shared_cv", { share_token: token });
  if (error) throw new Error("Shared CV is temporarily unavailable.");
  const parsed = sharedCvSchema.safeParse(data);
  if (!parsed.success) notFound();
  return <SharedCvPage snapshot={parsed.data} />;
}
