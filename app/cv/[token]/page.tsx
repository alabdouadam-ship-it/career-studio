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
  // With the publication date when its migration is applied; otherwise the snapshot only.
  let snapshot: unknown = null;
  let publishedAt: string | null = null;
  const published = await client.rpc("read_shared_cv_published", { share_token: token });
  if (published.error && ["PGRST202", "42883"].includes(published.error.code ?? "")) {
    const { data, error } = await client.rpc("read_shared_cv", { share_token: token });
    if (error) throw new Error("Shared CV is temporarily unavailable.");
    snapshot = data;
  } else if (published.error) {
    throw new Error("Shared CV is temporarily unavailable.");
  } else if (published.data && typeof published.data === "object") {
    const row = published.data as { snapshot?: unknown; published_at?: unknown };
    snapshot = row.snapshot ?? null;
    publishedAt = typeof row.published_at === "string" ? row.published_at : null;
  }
  const parsed = sharedCvSchema.safeParse(snapshot);
  if (!parsed.success) notFound();
  return <SharedCvPage snapshot={parsed.data} publishedAt={publishedAt} token={token} />;
}
