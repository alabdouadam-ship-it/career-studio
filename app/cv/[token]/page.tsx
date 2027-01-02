import type { Metadata } from "next";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { pointsDb } from "@/lib/points/server";
import { sharedCvSchema } from "@/lib/career/sharing";
import { SharedCvPage } from "@/components/shared-cv-page";
import { SharedCvPasscodeGate } from "@/components/shared-cv-passcode-gate";
import { PublicLinkUnavailable } from "@/components/public-link-unavailable";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { passcodeCookieName, verifyPasscodeSession } from "@/lib/sharing/passcode";
import { signAudienceTicket } from "@/lib/sharing/analytics-ticket";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Documents partagés · Shared documents",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) return <PublicLinkUnavailable />;
  const config = getSupabaseConfig();
  if (!config) return <PublicLinkUnavailable />;

  const client = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }) },
  });

  let snapshot: unknown = null;
  let publishedAt: string | null = null;
  let shareId: string | null = null;

  const published = await client.rpc("read_shared_cv_published", { share_token: token });
  if (published.error && ["PGRST202", "42883"].includes(published.error.code ?? "")) {
    const { data, error } = await client.rpc("read_shared_cv", { share_token: token });
    if (error) throw new Error("Shared CV is temporarily unavailable.");
    snapshot = data;
  } else if (published.error) {
    throw new Error("Shared CV is temporarily unavailable.");
  } else if (published.data && typeof published.data === "object") {
    const row = published.data as {
      locked?: boolean;
      share_id?: string;
      passcode_version?: number;
      snapshot?: unknown;
      published_at?: unknown;
    };

    if (row.locked && row.share_id) {
      const cookieStore = await cookies();
      const cookieVal = cookieStore.get(passcodeCookieName(token))?.value;
      const unlocked = verifyPasscodeSession(cookieVal, row.share_id, row.passcode_version ?? 0);
      if (!unlocked) {
        // Zero snapshot data is ever rendered or serialized before passcode verification.
        return <SharedCvPasscodeGate token={token} />;
      }
      const admin = pointsDb();
      const full = await admin.rpc("read_shared_cv_unlocked", { share_token: token });
      if (full.error || !full.data || typeof full.data !== "object") {
        return <PublicLinkUnavailable />;
      }
      const fullRow = full.data as { snapshot?: unknown; published_at?: unknown; share_id?: string };
      snapshot = fullRow.snapshot ?? null;
      publishedAt = typeof fullRow.published_at === "string" ? fullRow.published_at : null;
      shareId = typeof fullRow.share_id === "string" ? fullRow.share_id : row.share_id;
    } else {
      snapshot = row.snapshot ?? null;
      publishedAt = typeof row.published_at === "string" ? row.published_at : null;
      shareId = typeof row.share_id === "string" ? row.share_id : null;
    }
  }

  const parsed = sharedCvSchema.safeParse(snapshot);
  if (!parsed.success) return <PublicLinkUnavailable />;

  const flags = getSharingFeatureFlags();
  const analyticsTicket =
    flags.showcaseAnalyticsEnabled && shareId ? signAudienceTicket("shared_cv", shareId).ticket : null;

  return <SharedCvPage snapshot={parsed.data} publishedAt={publishedAt} token={token} analyticsTicket={analyticsTicket} />;
}
