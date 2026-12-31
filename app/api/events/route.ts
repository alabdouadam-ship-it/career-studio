import { createClient } from "@/lib/supabase/server";
import { clientProductEventSchema, PUBLIC_PRODUCT_EVENTS } from "@/lib/telemetry-shared";
import { recordProductEvent } from "@/lib/telemetry";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl || request.headers.get("origin") !== new URL(siteUrl).origin) {
    return Response.json({ ok: false }, { status: 403, headers });
  }
  try {
    const raw = await request.text();
    if (!raw || raw.length > 1024) {
      return Response.json({ ok: false }, { status: 400, headers });
    }
    const parsed = clientProductEventSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return Response.json({ ok: false }, { status: 400, headers });
    }
    const isPublicEvent = (PUBLIC_PRODUCT_EVENTS as readonly string[]).includes(parsed.data.event);
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (!isPublicEvent && (error || !data.user)) {
      return Response.json({ ok: false }, { status: 401, headers });
    }
    await recordProductEvent(data.user?.id ?? null, parsed.data.event, parsed.data.meta);
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 400, headers });
  }
}
