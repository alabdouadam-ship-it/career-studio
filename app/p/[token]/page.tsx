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
import { signAudienceTicket } from "@/lib/sharing/analytics-ticket";

export const dynamic = "force-dynamic";

const readPublication = cache(async (token: string) => {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const admin = pointsDb();
  const serverRes = await admin.rpc("read_public_publication_server", { share_token: token });
  if (!serverRes.error && serverRes.data) {
    const parsed = directoryBody.safeParse(serverRes.data.body);
    if (!parsed.success) return null;
    return { data: serverRes.data, body: parsed.data };
  }
  // Fallback for environments where 20270102120000 migration is not yet applied.
  const { data, error } = await admin.rpc("read_public_publication", { share_token: token });
  if (error) throw new Error("Shared publication unavailable");
  if (!data) return null;
  const parsed = directoryBody.safeParse(data.body);
  if (!parsed.success) return null;
  return { data, body: parsed.data };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const result = await readPublication(token);
  if (!result) {
    return {
      title: "Lien indisponible · Career Studio",
      robots: { index: false, follow: false },
    };
  }
  return publicationPreviewMetadata(result.body, {
    pagePath: `/p/${token}`,
    ogImagePath: `/p/${token}/opengraph-image`,
  });
}

export default async function SharedPublication({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await readPublication(token);
  if (!result) return <PublicLinkUnavailable />;

  const { data, body } = result;
  const flags = getSharingFeatureFlags();
  const profileId = typeof data.id === "string" ? data.id : null;
  const analyticsTicket =
    flags.showcaseAnalyticsEnabled && data.kind === "profile" && profileId
      ? signAudienceTicket("showcase", profileId).ticket
      : null;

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
        kind={data.kind}
        contact={data.kind === "profile" ? { token, enabled: !!data.contact?.enabled, booking: !!data.contact?.booking } : undefined}
        actions
      />
      <footer className="no-print">
        <Link href="/privacy#showcase-audience">Confidentialité / Privacy</Link>
      </footer>
    </main>
  );
}
