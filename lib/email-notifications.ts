import "server-only";
import { randomUUID } from "node:crypto";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { buildSiteUrl, notifyAdminEmail, sendEmail } from "./email";
import { renderEmailHtml } from "./email-shared";

export const LOW_BALANCE_SUBJECT_PREFIX = "[SOLDE BAS]";
const LOW_BALANCE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const lowBalanceNotifiedAt = new Map<string, number>();

function serviceDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function getUserEmail(userId: string): Promise<string> {
  const db = serviceDb();
  if (!db) return "";
  try {
    const res = await db.auth.admin.getUserById(userId);
    return res.data?.user?.email?.trim() || "";
  } catch {
    return "";
  }
}

function formatUtcSlot(startsAt?: string, endsAt?: string): string {
  if (!startsAt) return "";
  const s = new Date(startsAt);
  if (!Number.isFinite(s.getTime())) return startsAt;
  const datePart = s.toLocaleString("fr-FR", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (!endsAt) return `${datePart} UTC`;
  const e = new Date(endsAt);
  if (!Number.isFinite(e.getTime())) return `${datePart} UTC`;
  const endTime = e.toLocaleTimeString("fr-FR", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });
  return `${datePart} – ${endTime} UTC`;
}

export async function notifyProfileContactMessage(args: {
  token: string;
  senderName: string;
  company?: string;
  senderEmail?: string;
  message: string;
  kind?: string;
}): Promise<void> {
  try {
    const db = serviceDb();
    if (!db) return;

    let ownerId: string | null = null;
    const dir = await db.from("member_directory").select("user_id").eq("share_token", args.token).maybeSingle();
    if (!dir.error && dir.data?.user_id) {
      ownerId = String(dir.data.user_id);
    } else {
      const shared = await db.from("shared_cvs").select("user_id").eq("token", args.token).maybeSingle();
      if (!shared.error && shared.data?.user_id) ownerId = String(shared.data.user_id);
    }
    if (!ownerId) return;

    const ownerEmail = await getUserEmail(ownerId);
    if (!ownerEmail) return;

    const fromLine = args.company?.trim()
      ? `${args.senderName.trim()} (${args.company.trim()})`
      : args.senderName.trim();
    const subject = `Nouveau message sur votre profil Career Studio — ${fromLine}`.slice(0, 180);
    const snippet = args.message.trim().slice(0, 800);
    const body = [
      `Vous avez reçu un nouveau message sur votre profil public Career Studio de la part de ${fromLine}.`,
      args.senderEmail?.trim() ? `Contact : ${args.senderEmail.trim()}` : "",
      "",
      snippet,
    ]
      .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
      .join("\n");

    const ctaUrl = buildSiteUrl("/?view=profile");
    await sendEmail({
      to: ownerEmail,
      subject,
      text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
      html: renderEmailHtml({
        title: "Nouveau message sur votre profil public",
        body,
        ctaUrl,
        ctaLabel: "Ouvrir ma boîte de réception",
      }),
      replyTo: args.senderEmail?.trim() || undefined,
    });
  } catch {
    // Never interrupt public contact submission.
  }
}

export async function notifyExchangeActivity(args: {
  exchangeId: string;
  actorKind: "candidate" | "recruiter";
  action: string;
  preview?: string;
}): Promise<void> {
  try {
    if (!["invite", "apply", "request", "reply"].includes(args.action)) return;
    const db = serviceDb();
    if (!db) return;

    const ex = await db
      .from("recruitment_exchanges")
      .select("candidate_id,recruiter_id")
      .eq("id", args.exchangeId)
      .maybeSingle();
    if (ex.error || !ex.data) return;

    const recipientId =
      args.actorKind === "recruiter" ? String(ex.data.candidate_id) : String(ex.data.recruiter_id);
    const email = await getUserEmail(recipientId);
    if (!email) return;

    const actionLabels: Record<string, string> = {
      invite: "Un recruteur vous a envoyé une invitation d’échange sur Career Studio.",
      apply: "Un candidat a répondu à votre offre sur Career Studio.",
      request: "Vous avez reçu un nouveau message dans un échange recrutement sur Career Studio.",
      reply: "Vous avez reçu une nouvelle réponse dans votre échange sur Career Studio.",
    };
    const intro = actionLabels[args.action] || "Nouvelle activité dans vos échanges Career Studio.";
    const body = args.preview?.trim()
      ? `${intro}\n\n« ${args.preview.trim().slice(0, 600)} »`
      : intro;
    const ctaUrl = buildSiteUrl("/exchanges");

    await sendEmail({
      to: email,
      subject: "Nouveau message dans vos échanges — Career Studio",
      text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
      html: renderEmailHtml({
        title: "Nouveau message dans vos échanges",
        body,
        ctaUrl,
        ctaLabel: "Consulter mes échanges",
      }),
    });
  } catch {
    // Non-blocking.
  }
}

export async function notifyCalendarBooking(args: {
  token: string;
  action: "book" | "move" | "cancel";
  person?: string;
  company?: string;
  guestEmail?: string;
  startsAt?: string;
  endsAt?: string;
  details?: string;
}): Promise<void> {
  try {
    const db = serviceDb();
    if (!db) return;

    const inv = await db
      .from("calendar_invitations")
      .select("user_id,label,host_name,host_email")
      .eq("token", args.token)
      .maybeSingle();
    if (inv.error || !inv.data) return;

    const hostEmail =
      (typeof inv.data.host_email === "string" && inv.data.host_email.trim()) ||
      (await getUserEmail(String(inv.data.user_id)));

    const slotText = formatUtcSlot(args.startsAt, args.endsAt);
    const label = String(inv.data.label || "Entretien");
    const guestLabel = [args.person?.trim(), args.company?.trim()].filter(Boolean).join(" — ");

    if (hostEmail) {
      const subjectMap = {
        book: `Nouveau rendez-vous réservé — ${label}`,
        move: `Rendez-vous déplacé — ${label}`,
        cancel: `Rendez-vous annulé — ${label}`,
      };
      const lines = [
        args.action === "book"
          ? `Un nouveau créneau a été réservé sur votre agenda Career Studio (${label}).`
          : args.action === "move"
            ? `Un créneau a été déplacé sur votre agenda Career Studio (${label}).`
            : `Un créneau a été annulé sur votre agenda Career Studio (${label}).`,
        guestLabel ? `Invité : ${guestLabel}` : "",
        args.guestEmail?.trim() ? `E-mail : ${args.guestEmail.trim()}` : "",
        slotText ? `Créneau : ${slotText}` : "",
        args.details?.trim() ? `Détails : ${args.details.trim().slice(0, 600)}` : "",
      ].filter(Boolean);

      const ctaUrl = buildSiteUrl("/?view=calendar");
      const body = lines.join("\n");
      await sendEmail({
        to: hostEmail,
        subject: subjectMap[args.action].slice(0, 180),
        text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
        html: renderEmailHtml({
          title: subjectMap[args.action],
          body,
          ctaUrl,
          ctaLabel: "Ouvrir mon agenda",
        }),
        replyTo: args.guestEmail?.trim() || undefined,
      });
    }

    if (args.action === "book" && args.guestEmail?.trim()) {
      const hostName = (typeof inv.data.host_name === "string" && inv.data.host_name.trim()) || "Career Studio";
      const guestBody = [
        `Votre demande de rendez-vous (${label}) avec ${hostName} a bien été enregistrée.`,
        slotText ? `Créneau : ${slotText}` : "",
        "Vous pouvez modifier ou annuler ce rendez-vous via le lien d’invitation.",
      ]
        .filter(Boolean)
        .join("\n");
      await sendEmail({
        to: args.guestEmail.trim(),
        subject: `Confirmation de rendez-vous — ${label}`.slice(0, 180),
        text: guestBody,
        html: renderEmailHtml({
          title: "Rendez-vous enregistré",
          body: guestBody,
        }),
      });
    }
  } catch {
    // Non-blocking.
  }
}

export async function notifyLowPointsBalance(userId: string): Promise<void> {
  try {
    const threshold = Number(process.env.POINTS_LOW_BALANCE_THRESHOLD ?? 20);
    if (!Number.isFinite(threshold) || threshold <= 0) return;

    const db = serviceDb();
    if (!db) return;

    const nowIso = new Date().toISOString();
    const lots = await db
      .from("points_lots")
      .select("remaining")
      .eq("user_id", userId)
      .gt("expires_at", nowIso)
      .gt("remaining", 0);
    if (lots.error || !Array.isArray(lots.data)) return;

    const balance = (lots.data as Array<{ remaining: number }>).reduce(
      (sum, row) => sum + Number(row.remaining || 0),
      0,
    );

    if (balance > threshold) {
      lowBalanceNotifiedAt.delete(userId);
      return;
    }

    const nowMs = Date.now();
    const lastLocal = lowBalanceNotifiedAt.get(userId) ?? 0;
    if (nowMs - lastLocal < LOW_BALANCE_COOLDOWN_MS) return;

    const sevenDaysAgo = new Date(nowMs - LOW_BALANCE_COOLDOWN_MS).toISOString();
    const recent = await db
      .from("direct_messages")
      .select("id")
      .eq("recipient_id", userId)
      .ilike("subject", `${LOW_BALANCE_SUBJECT_PREFIX}%`)
      .gte("created_at", sevenDaysAgo)
      .limit(1);
    if (!recent.error && (recent.data?.length ?? 0) > 0) {
      lowBalanceNotifiedAt.set(userId, nowMs);
      return;
    }

    lowBalanceNotifiedAt.set(userId, nowMs);
    const email = await getUserEmail(userId);
    const subject = `${LOW_BALANCE_SUBJECT_PREFIX} Il vous reste ${balance} point${balance > 1 ? "s" : ""} sur Career Studio`;
    const body = [
      `Votre solde de points Career Studio atteint ${balance} point${balance > 1 ? "s" : ""} (seuil d’alerte : ${threshold} points).`,
      "",
      "Vos documents, votre profil public, votre agenda et vos exports PDF/Word restent toujours gratuits.",
      "Pour continuer à utiliser les analyses d’offres, CV sur mesure et préparations d’entretien IA, consultez vos options sur la page Mes points.",
    ].join("\n");

    // Record lightweight in-app reminder (also enforces cross-instance 7-day deduplication).
    await db.from("direct_messages").insert({
      batch_id: randomUUID(),
      recipient_id: userId,
      sender_id: null,
      subject,
      body,
      tone: "warning",
    });

    if (email) {
      const ctaUrl = buildSiteUrl("/points");
      await sendEmail({
        to: email,
        subject: `Votre solde Career Studio est bas (${balance} pts)`,
        text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
        html: renderEmailHtml({
          title: `Solde bas : ${balance} point${balance > 1 ? "s" : ""} restant${balance > 1 ? "s" : ""}`,
          body,
          ctaUrl,
          ctaLabel: "Voir mes points et packs",
        }),
      });
    }
  } catch {
    // Never interrupt paid AI operations.
  }
}

export async function notifySupportActivity(args: {
  kind: "created" | "user_reply";
  userEmail: string;
  subject?: string;
  snippet: string;
}): Promise<void> {
  try {
    const title =
      args.kind === "created"
        ? `[Support] Nouvelle demande — ${args.subject?.trim() || "Assistance"}`
        : `[Support] Nouvelle réponse utilisateur`;
    const body = [
      `Utilisateur : ${args.userEmail || "inconnu"}`,
      args.subject?.trim() ? `Objet : ${args.subject.trim()}` : "",
      "",
      args.snippet.trim().slice(0, 1200),
    ]
      .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
      .join("\n");

    await notifyAdminEmail({
      subject: title.slice(0, 180),
      body,
      ctaPath: "/admin/requests",
      ctaLabel: "Ouvrir Assistance et RGPD",
    });
  } catch {
    // Non-blocking.
  }
}

export async function notifySupportAdminReply(args: {
  requestId: string;
  replyBody: string;
}): Promise<void> {
  try {
    const db = serviceDb();
    if (!db) return;

    const req = await db
      .from("privacy_requests")
      .select("user_id,subject")
      .eq("id", args.requestId)
      .maybeSingle();
    if (req.error || !req.data?.user_id) return;

    const email = await getUserEmail(String(req.data.user_id));
    if (!email) return;

    const reqSubject = String(req.data.subject || "Votre demande").trim();
    const subject = `Réponse de l’équipe Career Studio — ${reqSubject}`.slice(0, 180);
    const body = [
      `L’équipe Career Studio a répondu à votre demande « ${reqSubject} » :`,
      "",
      args.replyBody.trim().slice(0, 1500),
    ].join("\n");
    const ctaUrl = buildSiteUrl("/support");

    await sendEmail({
      to: email,
      subject,
      text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
      html: renderEmailHtml({
        title: "Nouvelle réponse à votre demande",
        body,
        ctaUrl,
        ctaLabel: "Consulter la réponse dans Assistance",
      }),
    });
  } catch {
    // Non-blocking.
  }
}
