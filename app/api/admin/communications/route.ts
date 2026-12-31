import { randomUUID } from "node:crypto";
import { z } from "zod";
import { checkOrigin, pointFailure, pointsDb, PointsError, pointsSession } from "@/lib/points/server";
import { sanitizeBannerLink, type CommunicationTone, type SiteAnnouncement } from "@/lib/communications";
import { buildSiteUrl, sendEmail } from "@/lib/email";
import { renderEmailHtml } from "@/lib/email-shared";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const toneEnum = z.enum(["info", "promo", "warning", "critical"]);
const audienceEnum = z.enum(["all", "visitors", "members"]);

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_announcement"),
    audience: audienceEnum,
    tone: toneEnum,
    message_fr: z.string().trim().min(1).max(500),
    message_en: z.string().trim().max(500).default(""),
    link_url: z.string().trim().max(500).default(""),
    link_label_fr: z.string().trim().max(80).default(""),
    link_label_en: z.string().trim().max(80).default(""),
    dismissible: z.boolean().default(true),
    active: z.boolean().default(true),
    ends_at: z.string().trim().nullable().optional(),
  }),
  z.object({
    action: z.literal("toggle_announcement"),
    id: z.string().uuid(),
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("delete_announcement"),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("send_message"),
    target: z.enum(["users", "all_members", "candidates", "recruiters"]),
    userIds: z.array(z.string().uuid()).max(200).optional(),
    tone: toneEnum,
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(4000),
    delivery: z.enum(["in_app", "email", "both"]).default("in_app"),
  }),
]);

type MessageBatchSummary = {
  batch_id: string;
  subject: string;
  body: string;
  tone: CommunicationTone;
  created_at: string;
  recipientCount: number;
  readCount: number;
};

export async function GET() {
  try {
    const session = await pointsSession();
    if (!session.admin) throw new PointsError("forbidden", 403);

    const db = pointsDb();
    const [annRes, msgRes] = await Promise.all([
      db
        .from("site_announcements")
        .select("id,audience,tone,message_fr,message_en,link_url,link_label_fr,link_label_en,dismissible,active,starts_at,ends_at,created_at")
        .order("created_at", { ascending: false })
        .limit(30),
      db
        .from("direct_messages")
        .select("batch_id,subject,body,tone,read_at,created_at")
        .order("created_at", { ascending: false })
        .limit(600),
    ]);

    if (annRes.error || msgRes.error) {
      throw new PointsError("communications_unavailable", 503);
    }

    const batchMap = new Map<string, MessageBatchSummary>();
    for (const row of (msgRes.data ?? []) as Array<{
      batch_id: string;
      subject: string;
      body: string;
      tone: CommunicationTone;
      read_at: string | null;
      created_at: string;
    }>) {
      const existing = batchMap.get(row.batch_id);
      if (existing) {
        existing.recipientCount += 1;
        if (row.read_at) existing.readCount += 1;
      } else if (batchMap.size < 30) {
        batchMap.set(row.batch_id, {
          batch_id: row.batch_id,
          subject: row.subject,
          body: row.body,
          tone: row.tone,
          created_at: row.created_at,
          recipientCount: 1,
          readCount: row.read_at ? 1 : 0,
        });
      }
    }

    return Response.json(
      {
        announcements: (annRes.data ?? []) as SiteAnnouncement[],
        batches: Array.from(batchMap.values()),
      },
      { headers },
    );
  } catch (e) {
    return pointFailure(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const session = await pointsSession();
    if (!session.admin) throw new PointsError("forbidden", 403);

    const parsed = actionSchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const db = pointsDb();
    const payload = parsed.data;

    if (payload.action === "create_announcement") {
      const rawLink = payload.link_url.trim();
      const safeLink = sanitizeBannerLink(rawLink);
      if (rawLink && !safeLink) {
        throw new PointsError("invalid_link_url", 400);
      }

      let endsAt: string | null = null;
      if (payload.ends_at && payload.ends_at.trim()) {
        const ms = Date.parse(payload.ends_at.trim());
        if (!Number.isFinite(ms)) throw new PointsError("invalid_ends_at", 400);
        endsAt = new Date(ms).toISOString();
      }

      const { data, error } = await db
        .from("site_announcements")
        .insert({
          audience: payload.audience,
          tone: payload.tone,
          message_fr: payload.message_fr,
          message_en: payload.message_en,
          link_url: safeLink,
          link_label_fr: payload.link_label_fr,
          link_label_en: payload.link_label_en,
          dismissible: payload.dismissible,
          active: payload.active,
          ends_at: endsAt,
          created_by: session.user.id,
        })
        .select("id,audience,tone,message_fr,message_en,link_url,link_label_fr,link_label_en,dismissible,active,starts_at,ends_at,created_at")
        .single();

      if (error || !data) throw new PointsError("communications_unavailable", 503);
      return Response.json({ ok: true, announcement: data }, { headers });
    }

    if (payload.action === "toggle_announcement") {
      const { data, error } = await db
        .from("site_announcements")
        .update({ active: payload.active, updated_at: new Date().toISOString() })
        .eq("id", payload.id)
        .select("id,audience,tone,message_fr,message_en,link_url,link_label_fr,link_label_en,dismissible,active,starts_at,ends_at,created_at")
        .single();

      if (error || !data) throw new PointsError("communications_unavailable", 503);
      return Response.json({ ok: true, announcement: data }, { headers });
    }

    if (payload.action === "delete_announcement") {
      const { error } = await db.from("site_announcements").delete().eq("id", payload.id);
      if (error) throw new PointsError("communications_unavailable", 503);
      return Response.json({ ok: true }, { headers });
    }

    // send_message
    const recipientSet = new Set<string>();
    if (payload.target === "users") {
      for (const id of payload.userIds ?? []) recipientSet.add(id);
    } else if (payload.target === "candidates" || payload.target === "recruiters") {
      const kind = payload.target === "candidates" ? "candidate" : "recruiter";
      const { data, error } = await db.from("account_kinds").select("user_id").eq("kind", kind);
      if (error) throw new PointsError("communications_unavailable", 503);
      for (const row of (data ?? []) as Array<{ user_id: string }>) {
        if (row.user_id) recipientSet.add(row.user_id);
      }
    } else {
      // all_members: combine account_kinds + auth.admin.listUsers
      const { data, error } = await db.from("account_kinds").select("user_id");
      if (!error) {
        for (const row of (data ?? []) as Array<{ user_id: string }>) {
          if (row.user_id) recipientSet.add(row.user_id);
        }
      }
      for (let page = 1; page <= 5; page += 1) {
        const listed = await db.auth.admin.listUsers({ page, perPage: 1000 });
        if (listed.error) break;
        const users = listed.data?.users ?? [];
        for (const u of users) {
          if (u.id) recipientSet.add(u.id);
        }
        if (users.length < 1000) break;
      }
    }

    const recipientIds = Array.from(recipientSet);
    if (recipientIds.length === 0) {
      throw new PointsError("no_recipients", 400);
    }

    const batchId = randomUUID();
    if (payload.delivery === "in_app" || payload.delivery === "both") {
      const rows = recipientIds.map((recipient_id) => ({
        batch_id: batchId,
        recipient_id,
        sender_id: session.user.id,
        subject: payload.subject,
        body: payload.body,
        tone: payload.tone,
      }));

      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        const { error } = await db.from("direct_messages").insert(chunk);
        if (error) throw new PointsError("communications_unavailable", 503);
      }
    }

    let emailedCount = 0;
    if (payload.delivery === "email" || payload.delivery === "both") {
      const emailById = new Map<string, string>();
      if (recipientIds.length <= 20) {
        const lookups = await Promise.all(
          recipientIds.map((id) => db.auth.admin.getUserById(id).catch(() => null)),
        );
        for (const res of lookups) {
          const u = res?.data?.user;
          if (u?.id && u.email) emailById.set(u.id, u.email);
        }
      } else {
        for (let page = 1; page <= 5; page += 1) {
          const listed = await db.auth.admin.listUsers({ page, perPage: 1000 });
          if (listed.error) break;
          for (const u of listed.data?.users ?? []) {
            if (u.id && u.email) emailById.set(u.id, u.email);
          }
          if ((listed.data?.users?.length ?? 0) < 1000) break;
        }
      }

      const ctaUrl = buildSiteUrl("/");
      const html = renderEmailHtml({
        title: payload.subject,
        body: payload.body,
        ctaUrl,
        ctaLabel: "Ouvrir Career Studio",
      });
      const textBody = ctaUrl ? `${payload.body}\n\n${ctaUrl}` : payload.body;

      // Send individual private emails (capped at 100 per batch) so recipients never see each other's emails.
      const toEmail = recipientIds
        .map((id) => emailById.get(id))
        .filter((e): e is string => Boolean(e))
        .slice(0, 100);

      for (const email of toEmail) {
        const res = await sendEmail({
          to: email,
          subject: payload.subject,
          text: textBody,
          html,
        });
        if (res.ok) emailedCount += 1;
      }
    }

    return Response.json(
      { ok: true, batchId, recipientCount: recipientIds.length, emailedCount },
      { headers },
    );
  } catch (e) {
    return pointFailure(e);
  }
}
