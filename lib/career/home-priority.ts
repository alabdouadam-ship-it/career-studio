import { computeProfileCompletion } from "./completion.ts";
import { applicationLabel, hasJobTarget, type ApplicationSummary } from "./applications.ts";
import { localToday, type Tracker } from "./tracker.ts";
import type { CareerData } from "./types.ts";

export type HomePriorityKind =
  | "new_user"
  | "interview_ended"
  | "interview_upcoming"
  | "followup_due"
  | "profile_incomplete"
  | "active_ready";

export type HomePriorityCard = {
  kind: HomePriorityKind;
  eyebrowFr: string;
  eyebrowEn: string;
  titleFr: string;
  titleEn: string;
  detailFr: string;
  detailEn: string;
  ctaFr: string;
  ctaEn: string;
  targetId?: string;
};

export type HomeBookingInput = {
  id: string;
  status: string;
  starts_at: string;
  ends_at: string;
  company: string;
  job_title?: string;
};

const FOLLOWUP_STALE_DAYS = 7;

/**
 * HOME-01: Determines the single highest-priority dynamic action for "Que faire aujourd’hui ?".
 * Priority order:
 * 1. New user (no profile essentials and no saved work) -> Import CV / build profile
 * 2. Confirmed interview that has already ended (unconfirmed attendance) -> Record outcome
 * 3. Upcoming confirmed interview -> Prepare for interview
 * 4. Application needing follow-up (due/overdue reminder or applied >= 7 days ago) -> Send follow-up
 * 5. Incomplete essential profile (< 100%) -> Complete profile
 * 6. Active user with no urgent tasks -> Analyze a new job offer
 */
export function resolveHomePriorityCard(input: {
  workspace: CareerData;
  hasSavedWork: boolean;
  applications: ReadonlyArray<ApplicationSummary>;
  trackers: Record<string, Tracker>;
  bookings: ReadonlyArray<HomeBookingInput>;
  now?: number;
  today?: string;
}): HomePriorityCard {
  const now = input.now ?? Date.now();
  const today = input.today ?? localToday();
  const completion = computeProfileCompletion(input.workspace);
  const hasProfileContent =
    input.workspace.experiences.length > 0 ||
    input.workspace.skills.length > 0 ||
    Boolean(input.workspace.profile.summary.trim());

  // 1. New user
  if (!hasProfileContent && !input.hasSavedWork) {
    return {
      kind: "new_user",
      eyebrowFr: "QUE FAIRE AUJOURD’HUI ?",
      eyebrowEn: "WHAT TO DO TODAY",
      titleFr: "Construisez votre profil en 1 minute",
      titleEn: "Build your profile in 1 minute",
      detailFr: "Importez votre CV existant ou complétez vos informations essentielles gratuitement.",
      detailEn: "Import your existing CV or fill in your essential details for free.",
      ctaFr: "Importer mon CV",
      ctaEn: "Import my CV",
    };
  }

  // 2. Confirmed interview that ended without recorded attendance/outcome
  const endedUnconfirmed = input.bookings
    .filter((b) => b.status === "confirmed" && Date.parse(b.ends_at) <= now)
    .sort((a, b) => Date.parse(b.ends_at) - Date.parse(a.ends_at))[0];

  if (endedUnconfirmed) {
    const label = [endedUnconfirmed.job_title?.trim(), endedUnconfirmed.company.trim()].filter(Boolean).join(" · ") || "Entretien";
    return {
      kind: "interview_ended",
      eyebrowFr: "ENTRETIEN TERMINÉ",
      eyebrowEn: "INTERVIEW FINISHED",
      titleFr: `Notez le résultat de votre entretien · ${label}`,
      titleEn: `Record the outcome of your interview · ${label}`,
      detailFr: "Confirmez la tenue de l’échange, enregistrez vos notes à chaud et mettez à jour la suite.",
      detailEn: "Confirm attendance, capture your fresh notes, and update the next step.",
      ctaFr: "Noter le résultat",
      ctaEn: "Record outcome",
      targetId: endedUnconfirmed.id,
    };
  }

  // 3. Closest upcoming confirmed interview
  const upcoming = input.bookings
    .filter((b) => b.status === "confirmed" && Date.parse(b.ends_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];

  if (upcoming) {
    const label = [upcoming.job_title?.trim(), upcoming.company.trim()].filter(Boolean).join(" · ") || "Entretien";
    const startDate = new Date(upcoming.starts_at);
    const frDate = Number.isFinite(startDate.getTime())
      ? startDate.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : "";
    const enDate = Number.isFinite(startDate.getTime())
      ? startDate.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : "";
    return {
      kind: "interview_upcoming",
      eyebrowFr: "ENTRETIEN À VENIR",
      eyebrowEn: "UPCOMING INTERVIEW",
      titleFr: `Préparez votre entretien · ${label}`,
      titleEn: `Prepare for your interview · ${label}`,
      detailFr: frDate ? `Prévu le ${frDate}. Révisez vos arguments et vos questions clés.` : "Révisez vos arguments et vos questions clés.",
      detailEn: enDate ? `Scheduled for ${enDate}. Review your talking points and key questions.` : "Review your talking points and key questions.",
      ctaFr: "Préparer l’entretien",
      ctaEn: "Prepare for interview",
      targetId: upcoming.id,
    };
  }

  // 4. Applications needing follow-up (due/overdue reminder OR applied >= 7 days ago)
  const jobApps = input.applications.filter(hasJobTarget);
  const dueReminderApp = jobApps.find((app) => {
    const r = input.trackers[app.id]?.reminder;
    return Boolean(r && !r.done && r.date <= today);
  });
  const staleAppliedApp =
    dueReminderApp ??
    jobApps.find((app) => {
      const tr = input.trackers[app.id];
      if (tr?.status !== "applied") return false;
      const ms = Date.parse(app.updatedAt || "");
      return Number.isFinite(ms) && now - ms >= FOLLOWUP_STALE_DAYS * 86_400_000;
    });

  if (staleAppliedApp) {
    const label = applicationLabel(staleAppliedApp) || "Candidature";
    const reminder = input.trackers[staleAppliedApp.id]?.reminder;
    return {
      kind: "followup_due",
      eyebrowFr: "RELANCE RECOMMANDÉE",
      eyebrowEn: "FOLLOW-UP DUE",
      titleFr: `Relancez votre candidature · ${label}`,
      titleEn: `Follow up on your application · ${label}`,
      detailFr: reminder && !reminder.done
        ? reminder.action
        : "Envoyée depuis plus de 7 jours sans réponse enregistrée. Un court message de relance augmente vos chances.",
      detailEn: reminder && !reminder.done
        ? reminder.action
        : "Sent over 7 days ago with no recorded reply yet. A brief follow-up increases your response rate.",
      ctaFr: "Ouvrir le suivi",
      ctaEn: "Open tracker",
      targetId: staleAppliedApp.id,
    };
  }

  // 5. Incomplete profile (< 100%)
  if (completion.percent < 100) {
    const nextItem = completion.items.find((item) => !item.done);
    return {
      kind: "profile_incomplete",
      eyebrowFr: "QUE FAIRE AUJOURD’HUI ?",
      eyebrowEn: "WHAT TO DO TODAY",
      titleFr: `Votre profil est complété à ${completion.percent} %`,
      titleEn: `Your profile is ${completion.percent}% complete`,
      detailFr: nextItem
        ? `Prochaine étape : compléter « ${nextItem.labelFr} » pour générer des CV plus précis.`
        : "Finalisez les informations essentielles de votre profil pour postuler efficacement.",
      detailEn: nextItem
        ? `Next step: complete “${nextItem.labelEn}” to generate sharper CVs.`
        : "Finish your essential profile details to apply effectively.",
      ctaFr: "Compléter mon profil",
      ctaEn: "Complete my profile",
    };
  }

  // 6. Active user with everything up to date
  return {
    kind: "active_ready",
    eyebrowFr: "QUE FAIRE AUJOURD’HUI ?",
    eyebrowEn: "WHAT TO DO TODAY",
    titleFr: "Votre profil est prêt — ciblez une nouvelle offre",
    titleEn: "Your profile is ready — target a new job offer",
    detailFr: "Collez une offre d’emploi pour obtenir un score de compatibilité, un CV adapté et une lettre ciblée.",
    detailEn: "Paste a job offer to get a fit score, tailored CV, and targeted cover letter.",
    ctaFr: "Analyser une offre",
    ctaEn: "Analyze an offer",
  };
}
