import { parseJSONObject } from "../ai/schemas.ts";
import { actionLabel } from "./catalog.ts";

export type FormattedResultBadge = {
  label: string;
  tone?: "good" | "warn" | "neutral";
};

export type FormattedResultItem = {
  title?: string;
  detail?: string;
  badge?: string;
};

export type FormattedResultSection = {
  heading?: string;
  body?: string;
  items?: FormattedResultItem[];
};

export type FormattedOperationResult = {
  title: string;
  subtitle?: string;
  badges: FormattedResultBadge[];
  sections: FormattedResultSection[];
  plainText: string;
  filename: string;
};

type Rec = Record<string, unknown>;

function asRecord(value: unknown): Rec | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => asString(v)).filter(Boolean);
}

function asRecordList(value: unknown): Rec[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => asRecord(v)).filter((v): v is Rec => v !== null);
}

function unwrapPayload(rawResult: unknown): { text: string; obj: Rec | null } {
  if (typeof rawResult === "string") {
    const trimmed = rawResult.trim();
    const parsed = asRecord(parseJSONObject(trimmed));
    return { text: trimmed, obj: parsed };
  }
  const outer = asRecord(rawResult);
  if (!outer) return { text: "", obj: null };
  if (typeof outer.text === "string") {
    const innerText = outer.text.trim();
    const parsed = asRecord(parseJSONObject(innerText));
    return { text: innerText, obj: parsed };
  }
  return { text: "", obj: outer };
}

function buildPlainText(
  title: string,
  subtitle: string | undefined,
  badges: FormattedResultBadge[],
  sections: FormattedResultSection[],
): string {
  const parts: string[] = [title];
  if (subtitle) parts.push(subtitle);
  if (badges.length > 0) parts.push(badges.map((b) => b.label).join(" · "));

  for (const section of sections) {
    const block: string[] = [];
    if (section.heading) block.push(section.heading);
    if (section.body) block.push(section.body);
    if (section.items && section.items.length > 0) {
      for (const item of section.items) {
        const head = [item.title, item.badge ? `[${item.badge}]` : ""].filter(Boolean).join(" ");
        if (head && item.detail) {
          block.push(`• ${head}\n  ${item.detail.replace(/\n/g, "\n  ")}`);
        } else if (head) {
          block.push(`• ${head}`);
        } else if (item.detail) {
          block.push(`• ${item.detail}`);
        }
      }
    }
    if (block.length > 0) parts.push(block.join("\n"));
  }
  return parts.join("\n\n");
}

function filenameFor(action: string | null | undefined, fr: boolean): string {
  const map: Record<string, [string, string]> = {
    analyze_job: ["analyse-offre.txt", "offer-analysis.txt"],
    rewrite_cv: ["cv-genere.txt", "generated-cv.txt"],
    generate_letter: ["lettre-motivation.txt", "cover-letter.txt"],
    prepare_interview: ["preparation-entretien.txt", "interview-prep.txt"],
    interview_report: ["compte-rendu-entretien.txt", "interview-debrief.txt"],
    extract_profile: ["profil-extrait.txt", "extracted-profile.txt"],
    structure_experience: ["experience-structuree.txt", "structured-experience.txt"],
    regenerate_experience: ["experience-structuree.txt", "structured-experience.txt"],
    review_experience: ["revue-experience.txt", "experience-review.txt"],
    contextualize_transcript: ["texte-clarifie.txt", "cleaned-text.txt"],
    transcribe: ["transcription-audio.txt", "audio-transcript.txt"],
    recruiter_match_cv: ["comparaison-cv.txt", "cv-comparison.txt"],
    recruiter_draft_job: ["offre-emploi.txt", "job-draft.txt"],
  };
  const pair = action ? map[action] : undefined;
  return pair ? pair[fr ? 0 : 1] : fr ? "resultat-ia.txt" : "ai-result.txt";
}

function finalize(
  action: string | null | undefined,
  locale: "fr" | "en",
  data: {
    title?: string;
    subtitle?: string;
    badges?: FormattedResultBadge[];
    sections: FormattedResultSection[];
  },
): FormattedOperationResult {
  const fr = locale === "fr";
  const title = data.title || (action ? actionLabel(action, locale) : fr ? "Résultat conservé" : "Saved result");
  const badges = data.badges ?? [];
  const sections = data.sections.filter(
    (s) => Boolean(s.body?.trim()) || (Array.isArray(s.items) && s.items.length > 0),
  );
  const finalSections =
    sections.length > 0
      ? sections
      : [{ body: fr ? "Résultat enregistré pour cette opération." : "Result recorded for this operation." }];
  return {
    title,
    subtitle: data.subtitle || undefined,
    badges,
    sections: finalSections,
    plainText: buildPlainText(title, data.subtitle, badges, finalSections),
    filename: filenameFor(action, fr),
  };
}

function collectSafeStrings(obj: Rec): string[] {
  const skipKeys = new Set(["id", "claim", "hash", "request_hash", "token", "revision", "sourceQuote"]);
  const out: string[] = [];
  for (const [key, val] of Object.entries(obj)) {
    if (skipKeys.has(key)) continue;
    if (typeof val === "string" && val.trim() && !val.trim().startsWith("{")) {
      out.push(val.trim());
    }
  }
  return out;
}

export function formatOperationResult(
  action: string | null | undefined,
  rawResult: unknown,
  locale: "fr" | "en",
): FormattedOperationResult {
  const fr = locale === "fr";
  const { text, obj } = unwrapPayload(rawResult);

  if (action === "analyze_job" && obj) {
    const score = typeof obj.score === "number" && Number.isFinite(obj.score) ? Math.round(obj.score) : null;
    const verdict = asString(obj.verdict).toLowerCase();
    const badges: FormattedResultBadge[] = [];
    if (score !== null) {
      badges.push({
        label: fr ? `Score : ${score} / 100` : `Score: ${score} / 100`,
        tone: score >= 75 ? "good" : score >= 50 ? "warn" : "neutral",
      });
    }
    if (verdict === "apply") {
      badges.push({ label: fr ? "Postuler" : "Apply", tone: "good" });
    } else if (verdict === "prepare_then_apply") {
      badges.push({ label: fr ? "Préparer puis postuler" : "Prepare then apply", tone: "warn" });
    } else if (verdict === "not_recommended") {
      badges.push({ label: fr ? "Déconseillé" : "Not recommended", tone: "neutral" });
    }

    const strengths = asRecordList(obj.strengths).map((s) => ({
      title: asString(s.point),
      detail: asString(s.evidence),
    }));
    const gaps = asRecordList(obj.gaps).map((g) => ({
      title: asString(g.point),
      badge:
        asString(g.importance) === "required"
          ? fr
            ? "Obligatoire"
            : "Required"
          : fr
            ? "Souhaité"
            : "Preferred",
      detail: asString(g.advice),
    }));
    const checks = asRecordList(obj.checks).map((c) => ({
      title: asString(c.point),
      badge: asString(c.importance) === "required" ? (fr ? "Obligatoire" : "Required") : undefined,
      detail: asString(c.question),
    }));

    return finalize(action, locale, {
      badges,
      sections: [
        { heading: fr ? "Synthèse" : "Summary", body: asString(obj.summary) },
        { heading: fr ? "Points forts" : "Strengths", items: strengths },
        { heading: fr ? "Écarts identifiés" : "Gaps", items: gaps },
        { heading: fr ? "Points à vérifier" : "Points to verify", items: checks },
        { heading: fr ? "Recommandation" : "Recommendation", body: asString(obj.recommendation) },
        { heading: fr ? "Explication du score" : "Score explanation", body: asString(obj.scoreExplanation) },
      ],
    });
  }

  if (action === "rewrite_cv" && obj) {
    const experiences = asRecordList(obj.experiences).map((e) => ({
      title: asString(e.role) || undefined,
      detail: asString(e.description),
    }));
    const skills = asStringList(obj.skills);
    const confirmations = asStringList(obj.confirmations).map((c) => ({ title: c }));

    return finalize(action, locale, {
      subtitle: asString(obj.title),
      sections: [
        { heading: fr ? "Profil" : "Summary", body: asString(obj.summary) },
        { heading: fr ? "Expériences adaptées" : "Tailored experiences", items: experiences },
        { heading: fr ? "Compétences retenues" : "Selected skills", body: skills.join(", ") },
        { heading: fr ? "Points à confirmer" : "Points to confirm", items: confirmations },
      ],
    });
  }

  if (action === "generate_letter") {
    const letterText = obj ? asString(obj.letterText) : text;
    const confirmations = obj ? asStringList(obj.confirmations).map((c) => ({ title: c })) : [];
    return finalize(action, locale, {
      sections: [
        { heading: fr ? "Lettre de motivation" : "Cover letter", body: letterText },
        { heading: fr ? "Points à confirmer" : "Points to confirm", items: confirmations },
      ],
    });
  }

  if (action === "prepare_interview" && obj) {
    const questions = asRecordList(obj.questions).map((q, idx) => ({
      title: `${idx + 1}. ${asString(q.question)}`,
      detail: [asString(q.guidance), asString(q.evidence)].filter(Boolean).join("\n"),
    }));
    const askRecruiter = asStringList(obj.askRecruiter).map((q) => ({ title: q }));
    const confirmations = asStringList(obj.confirmations).map((c) => ({ title: c }));

    return finalize(action, locale, {
      sections: [
        { heading: "Introduction", body: asString(obj.introduction) },
        { heading: fr ? "Questions clés" : "Key questions", items: questions },
        { heading: fr ? "Questions à poser au recruteur" : "Questions for the recruiter", items: askRecruiter },
        { heading: fr ? "Points à confirmer" : "Points to confirm", items: confirmations },
      ],
    });
  }

  if (action === "interview_report") {
    const reportText = obj ? asString(obj.text) : text;
    return finalize(action, locale, {
      sections: [{ heading: fr ? "Compte rendu d’entretien" : "Interview debrief", body: reportText }],
    });
  }

  if (action === "extract_profile" && obj) {
    const profile = asRecord(obj.profile) ?? {};
    const experiences = asRecordList(obj.experiences);
    const education = asRecordList(obj.education);
    const skills = asRecordList(obj.skills)
      .map((s) => asString(s.name))
      .filter(Boolean);

    const badges: FormattedResultBadge[] = [];
    if (experiences.length > 0) {
      badges.push({
        label: fr ? `${experiences.length} expériences` : `${experiences.length} experiences`,
        tone: "neutral",
      });
    }
    if (education.length > 0) {
      badges.push({
        label: fr ? `${education.length} formations` : `${education.length} education`,
        tone: "neutral",
      });
    }
    if (skills.length > 0) {
      badges.push({
        label: fr ? `${skills.length} compétences` : `${skills.length} skills`,
        tone: "neutral",
      });
    }

    return finalize(action, locale, {
      subtitle: [asString(profile.name), asString(profile.title)].filter(Boolean).join(" — "),
      badges,
      sections: [
        { heading: fr ? "Résumé" : "Summary", body: asString(profile.summary) },
        {
          heading: fr ? "Expériences extraites" : "Extracted experiences",
          items: experiences.map((e) => ({
            title: [asString(e.role), asString(e.company)].filter(Boolean).join(" — "),
            badge:
              [asString(e.startDate), e.current === true ? (fr ? "En cours" : "Present") : asString(e.endDate)]
                .filter(Boolean)
                .join(" – ") || undefined,
            detail: asString(e.description),
          })),
        },
        {
          heading: fr ? "Formations" : "Education",
          items: education.map((ed) => ({
            title: [asString(ed.qualification), asString(ed.institution)].filter(Boolean).join(" — "),
            detail: asString(ed.details),
          })),
        },
        { heading: fr ? "Compétences" : "Skills", body: skills.join(", ") },
      ],
    });
  }

  if ((action === "structure_experience" || action === "regenerate_experience") && obj) {
    const dates = [
      asString(obj.startDate),
      obj.current === true ? (fr ? "En cours" : "Present") : asString(obj.endDate),
    ]
      .filter(Boolean)
      .join(" – ");
    const location = asString(obj.location);
    const badges: FormattedResultBadge[] = [];
    if (dates) badges.push({ label: dates, tone: "neutral" });
    if (location) badges.push({ label: location, tone: "neutral" });

    return finalize(action, locale, {
      subtitle: [asString(obj.role), asString(obj.company)].filter(Boolean).join(" — "),
      badges,
      sections: [
        { heading: "Description", body: asString(obj.description) },
        { heading: fr ? "Compétences" : "Skills", body: asStringList(obj.skills).join(", ") },
        { heading: "Notes", body: asString(obj.notes) },
        {
          heading: fr ? "Points à confirmer" : "Points to confirm",
          items: asStringList(obj.confirmations).map((c) => ({ title: c })),
        },
      ],
    });
  }

  if (action === "review_experience" && obj) {
    const assessment = asString(obj.assessment);
    const badges: FormattedResultBadge[] = [];
    if (assessment === "well_detailed") {
      badges.push({ label: fr ? "Bien détaillée" : "Well detailed", tone: "good" });
    } else if (assessment === "needs_detail") {
      badges.push({ label: fr ? "À préciser" : "Needs detail", tone: "warn" });
    } else if (assessment === "too_general") {
      badges.push({ label: fr ? "Trop générale" : "Too general", tone: "neutral" });
    }

    return finalize(action, locale, {
      badges,
      sections: [
        { heading: fr ? "Évaluation" : "Assessment", body: asString(obj.explanation) },
        {
          heading: fr ? "Points forts" : "Strengths",
          items: asStringList(obj.strengths).map((s) => ({ title: s })),
        },
        {
          heading: fr ? "Pistes d’amélioration" : "Improvements",
          items: asStringList(obj.improvements).map((s) => ({ title: s })),
        },
        {
          heading: fr ? "Questions à préciser" : "Questions",
          items: asStringList(obj.questions).map((s) => ({ title: s })),
        },
        { heading: fr ? "Version suggérée" : "Suggested version", body: asString(obj.description) },
      ],
    });
  }

  if (action === "contextualize_transcript" && obj) {
    const uncertainties = asRecordList(obj.uncertainties).map((u) => ({
      title: asString(u.question),
      detail: asString(u.text),
    }));
    return finalize(action, locale, {
      sections: [
        { heading: fr ? "Texte clarifié" : "Cleaned text", body: asString(obj.text) },
        { heading: fr ? "Points à vérifier" : "Uncertainties", items: uncertainties },
      ],
    });
  }

  if (action === "transcribe") {
    const transcript = obj ? asString(obj.text) : text;
    return finalize(action, locale, {
      sections: [{ heading: "Transcription", body: transcript }],
    });
  }

  if (action === "recruiter_match_cv" && obj) {
    const score = typeof obj.score === "number" && Number.isFinite(obj.score) ? Math.round(obj.score) : null;
    const badges: FormattedResultBadge[] =
      score !== null
        ? [{ label: fr ? `Score : ${score} / 100` : `Score: ${score} / 100`, tone: score >= 75 ? "good" : "warn" }]
        : [];
    const criteria = asRecordList(obj.criteria).map((c) => {
      const status = asString(c.status);
      const badge =
        status === "supported"
          ? fr
            ? "Confirmé"
            : "Supported"
          : status === "gap"
            ? fr
              ? "Écart"
              : "Gap"
            : fr
              ? "À vérifier"
              : "Unknown";
      return {
        title: asString(c.criterion),
        badge,
        detail: [asString(c.explanation), asString(c.evidence)].filter(Boolean).join("\n"),
      };
    });
    return finalize(action, locale, {
      badges,
      sections: [
        { heading: fr ? "Synthèse" : "Summary", body: asString(obj.summary) },
        { heading: fr ? "Critères" : "Criteria", items: criteria },
        {
          heading: fr ? "Questions d’entretien" : "Interview questions",
          items: asStringList(obj.questions).map((q) => ({ title: q })),
        },
      ],
    });
  }

  if (action === "recruiter_draft_job" && obj) {
    return finalize(action, locale, {
      sections: [
        { heading: fr ? "Description du poste" : "Job description", body: asString(obj.description) },
        { heading: fr ? "Critères" : "Criteria", body: asString(obj.criteria) },
        {
          heading: fr ? "Points à confirmer" : "Points to confirm",
          items: asStringList(obj.confirmations).map((c) => ({ title: c })),
        },
      ],
    });
  }

  if (obj) {
    const safeStrings = collectSafeStrings(obj);
    return finalize(action, locale, {
      sections:
        safeStrings.length > 0
          ? [{ body: safeStrings.join("\n\n") }]
          : [
              {
                body: fr
                  ? "Résultat enregistré pour cette opération."
                  : "Result recorded for this operation.",
              },
            ],
    });
  }

  if (text && !text.startsWith("{") && !text.startsWith("[")) {
    return finalize(action, locale, { sections: [{ body: text }] });
  }

  return finalize(action, locale, {
    sections: [
      {
        body: fr ? "Résultat enregistré pour cette opération." : "Result recorded for this operation.",
      },
    ],
  });
}
