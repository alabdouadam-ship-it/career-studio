/**
 * Builds the single-encoded LinkedIn offsite share URL.
 * Never loads third-party scripts and never claims publication occurred.
 */
export function buildLinkedInShareUrl(publishedUrl: string): string {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(publishedUrl)}`;
}

/**
 * Generates an editable default message for LinkedIn sharing without inventing roles,
 * job-search status, or forced hashtags. Omits work-examples clause when none are present.
 */
export function defaultLinkedInMessage(locale: "fr" | "en", hasWorkExamples: boolean): string {
  if (locale === "fr") {
    return hasWorkExamples
      ? "Découvrez mon parcours et quelques exemples de mon travail sur ma vitrine professionnelle."
      : "Découvrez mon parcours sur ma vitrine professionnelle.";
  }
  return hasWorkExamples
    ? "Explore my professional background and selected work on my profile."
    : "Explore my professional background on my profile.";
}

/**
 * Detects whether a showcase body includes concrete work examples (experiences, projects, or portfolio items).
 */
export function showcaseHasWorkExamples(
  sections: ReadonlyArray<{ heading: string; text: string; items?: ReadonlyArray<{ heading: string; text: string }> }>,
): boolean {
  return sections.some((section) => {
    const heading = section.heading.toLowerCase();
    const isWorkSection = /exp[ée]rience|projet|project|r[ée]alisation|portfolio|travaux|work/i.test(heading);
    if (!isWorkSection) return false;
    if (section.items && section.items.length > 0) return true;
    return section.text.trim().length > 0;
  });
}
