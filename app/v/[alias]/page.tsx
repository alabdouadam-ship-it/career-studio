import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { publicationPreviewMetadata } from "@/lib/publication-preview-metadata";
import { pointsDb } from "@/lib/points/server";
import { directoryBody } from "@/lib/directory";
import { DirectoryPreview } from "@/components/member-directory";
import { LanguageControls } from "@/components/preferences";
import { PublicLinkUnavailable } from "@/components/public-link-unavailable";
import { ShowcaseBeacon } from "@/components/showcase-beacon";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { validateShowcaseAlias } from "@/lib/sharing/status-model";
import { signAudienceTicket } from "@/lib/sharing/analytics-ticket";

export const dynamic = "force-dynamic";

const readByAlias = cache(async (rawAlias: string) => {
  if (!getSharingFeatureFlags().showcaseShortUrlEnabled) return null;
  const check = validateShowcaseAlias(rawAlias);
  if (!check.ok) return null;
  const { data, error } = await pointsDb().rpc("read_public_publication_by_alias", { p_alias: check.alias });
  if (error || !data) return null;
  const parsed = directoryBody.safeParse(data.body);
  if (!parsed.success) return null;
  return { data, body: parsed.data };
});

export async function generateMetadata({ params }: { params: Promise<{ alias: string }> }): Promise<Metadata> {
  const { alias } = await params;
  const result = await readByAlias(alias);
  if (!result) {
    return {
      title: "Lien indisponible · Career Studio",
      robots: { index: false, follow: false },
    };
  }
  return publicationPreviewMetadata(result.body, {
    pagePath: `/v/${alias}`,
    ogImagePath: `/v/${alias}/opengraph-image`,
  });
}

export default async function ShortShowcasePage({ params }: { params: Promise<{ alias: string }> }) {
  const { alias } = await params;
  const result = await readByAlias(alias);
  if (!result) return <PublicLinkUnavailable />;

  const { data, body } = result;
  const flags = getSharingFeatureFlags();
  const profileId = typeof data.id === "string" ? data.id : null;
  const token = typeof data.share_token === "string" ? data.share_token : "";
  const analyticsTicket =
    flags.showcaseAnalyticsEnabled && profileId ? signAudienceTicket("showcase", profileId).ticket : null;

  return (
    <main className="public-publication panel">
      <ShowcaseBeacon ticket={analyticsTicket} />
      <header className="public-publication-bar no-print">
        <Link href="/">
          <strong>Career Studio</strong>
        </Link>
        <LanguageControls compact />
      </header>
      <DirectoryPreview
        body={body}
        kind="profile"
        contact={token ? { token, enabled: !!data.contact?.enabled, booking: !!data.contact?.booking } : undefined}
        actions
      />
      <footer className="no-print">
        <Link href="/privacy#showcase-audience">Confidentialité / Privacy</Link>
      </footer>
    </main>
  );
}
