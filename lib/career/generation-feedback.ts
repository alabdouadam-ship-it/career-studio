import type { PointAction } from "../points/catalog.ts";

export type GenerationFailureNoticeInfo = {
  doc: "cv" | "letter";
  headline: string;
  detail: string;
  retryAction: PointAction;
  retryLabel: string;
  partial: boolean;
};

/**
 * Formats an honest, state-aware failure notice for CV / cover letter generation:
 * - Never promises "your existing document is kept" when none existed beforehand.
 * - Clearly distinguishes partial creation ("CV saved. Cover letter not generated.")
 *   from full failure and from updating an existing document.
 */
export function formatGenerationFailureNotice(args: {
  doc: "cv" | "letter";
  hadExisting: boolean;
  otherDocSucceeded: boolean;
  rawReason: string;
  locale: "fr" | "en";
}): GenerationFailureNoticeInfo {
  const fr = args.locale === "fr";
  const isLetter = args.doc === "letter";
  const retryAction: PointAction = isLetter ? "generate_letter" : "rewrite_cv";
  const retryLabel = isLetter
    ? fr ? "Réessayer la lettre uniquement" : "Retry letter only"
    : fr ? "Réessayer le CV uniquement" : "Retry CV only";

  if (args.hadExisting) {
    return {
      doc: args.doc,
      headline: isLetter
        ? fr
          ? "Impossible de mettre à jour la lettre ; votre version existante est conservée."
          : "Could not update the letter; your existing version was kept."
        : fr
          ? "Impossible de mettre à jour le CV ; votre version existante est conservée."
          : "Could not update the CV; your existing version was kept.",
      detail: args.rawReason,
      retryAction,
      retryLabel,
      partial: args.otherDocSucceeded,
    };
  }

  if (args.otherDocSucceeded) {
    return {
      doc: args.doc,
      headline: isLetter
        ? fr
          ? "CV enregistré. Lettre non générée."
          : "CV saved. Cover letter not generated."
        : fr
          ? "Lettre enregistrée. CV non généré."
          : "Cover letter saved. CV not generated.",
      detail: args.rawReason,
      retryAction,
      retryLabel,
      partial: true,
    };
  }

  return {
    doc: args.doc,
    headline: isLetter
      ? fr
        ? "La lettre n’a pas pu être générée."
        : "The cover letter could not be generated."
      : fr
        ? "Le CV n’a pas pu être généré."
        : "The CV could not be generated.",
    detail: args.rawReason,
    retryAction,
    retryLabel,
    partial: false,
  };
}
