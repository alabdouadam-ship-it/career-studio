import { pointsDb } from "@/lib/points/server";
import { directoryBody } from "@/lib/directory";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { validateShowcaseAlias } from "@/lib/sharing/status-model";
import { renderShowcaseOgImage, SHOWCASE_OG_SIZE } from "@/lib/sharing/og-image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = SHOWCASE_OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ alias: string }> }) {
  if (!getSharingFeatureFlags().showcaseShortUrlEnabled) {
    return new Response(null, { status: 404 });
  }
  const { alias } = await params;
  const check = validateShowcaseAlias(alias);
  if (!check.ok) return new Response(null, { status: 404 });

  const { data, error } = await pointsDb().rpc("read_public_publication_by_alias", { p_alias: check.alias });
  if (error || !data?.body) return new Response(null, { status: 404 });
  const parsed = directoryBody.safeParse(data.body);
  if (!parsed.success) return new Response(null, { status: 404 });

  return renderShowcaseOgImage(parsed.data);
}
