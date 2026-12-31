import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkOrigin, pointFailure, pointsDb, PointsError } from "@/lib/points/server";
import { isAnnouncementVisible, type DirectMessage, type SiteAnnouncement } from "@/lib/communications";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    let userId: string | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      userId = data.user?.id ?? null;
    } catch {
      userId = null;
    }

    const db = pointsDb();
    const nowMs = Date.now();

    const annRes = await db
      .from("site_announcements")
      .select("id,audience,tone,message_fr,message_en,link_url,link_label_fr,link_label_en,dismissible,active,starts_at,ends_at,created_at")
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(10);

    const announcements = annRes.error
      ? []
      : ((annRes.data ?? []) as SiteAnnouncement[])
          .filter((item) => isAnnouncementVisible(item, Boolean(userId), nowMs))
          .slice(0, 3);

    let messages: DirectMessage[] = [];
    if (userId) {
      const msgRes = await db
        .from("direct_messages")
        .select("id,subject,body,tone,read_at,created_at")
        .eq("recipient_id", userId)
        .order("created_at", { ascending: false })
        .limit(25);
      if (!msgRes.error && Array.isArray(msgRes.data)) {
        messages = msgRes.data as DirectMessage[];
      }
    }

    const unreadCount = messages.filter((m) => !m.read_at).length;
    return Response.json({ announcements, messages, unreadCount }, { headers });
  } catch {
    return Response.json({ announcements: [], messages: [], unreadCount: 0 }, { headers });
  }
}

const markSchema = z.union([
  z.object({ id: z.string().uuid() }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw new PointsError("unauthorized", 401);

    const parsed = markSchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const db = pointsDb();
    const query = db
      .from("direct_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("recipient_id", data.user.id)
      .is("read_at", null);

    const res = "id" in parsed.data ? await query.eq("id", parsed.data.id) : await query;
    if (res.error) throw new PointsError("communications_unavailable", 503);
    return Response.json({ ok: true }, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}
