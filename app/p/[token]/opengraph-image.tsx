import { pointsDb } from "@/lib/points/server";
import { directoryBody } from "@/lib/directory";
import { renderShowcaseOgImage, SHOWCASE_OG_SIZE } from "@/lib/sharing/og-image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = SHOWCASE_OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response(null, { status: 404 });

  const admin = pointsDb();
  const serverRes = await admin.rpc("read_public_publication_server", { share_token: token });
  const raw = !serverRes.error && serverRes.data
    ? serverRes.data
    : (await admin.rpc("read_public_publication", { share_token: token })).data;

  if (!raw?.body) return new Response(null, { status: 404 });
  const parsed = directoryBody.safeParse(raw.body);
  if (!parsed.success) return new Response(null, { status: 404 });

  return renderShowcaseOgImage(parsed.data);
}
