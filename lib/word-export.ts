import { stripInvisibleControlChars } from "./text-safe.ts";

export type WordBlock = {
  text: string;
  kind?: "title" | "subtitle" | "heading" | "subheading" | "bullet";
  cells?: string[];
};

const HAS_RTL = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const STRONG_LTR = /[A-Za-z\u00C0-\u024F\u0370-\u052F]/;

function isRtlParagraph(text: string): boolean {
  for (const ch of text) {
    if (HAS_RTL.test(ch)) return true;
    if (STRONG_LTR.test(ch)) return false;
  }
  return false;
}

/** Read only the rendered document, never the surrounding private workspace. */
export function documentBlocks(element: HTMLElement): WordBlock[] {
  const root = element.cloneNode(true) as HTMLElement;
  root
    .querySelectorAll(
      ".no-print,.visually-hidden,nav,button,svg,.resume-qr,.resume-kicker,.field-help,.resume-empty,.resume-empty-body,.preview-empty-note",
    )
    .forEach((node) => node.remove());
  root.querySelectorAll("a[href]").forEach((link) => {
    const href = link.getAttribute("href") ?? "";
    if (/^https?:\/\//i.test(href) && link.textContent?.trim() !== href) link.append(" (" + href + ")");
  });
  const blocks: WordBlock[] = [];
  const containers = new Set(["ARTICLE", "SECTION", "HEADER", "FOOTER", "ASIDE", "DIV", "UL", "OL"]);
  function walk(node: Element) {
    if (node.matches(".profile-preview-skills,.resume-compact-skills")) {
      const cells = Array.from(node.children)
        .map((item) =>
          Array.from(item.children).length
            ? Array.from(item.children)
                .map((child) => child.textContent?.trim())
                .filter(Boolean)
                .join("\n")
            : item.textContent?.trim() ?? "",
        )
        .filter(Boolean);
      if (cells.length) blocks.push({ text: cells.join(" · "), cells });
      return;
    }
    if (node.matches(".resume-title")) {
      const text = node.textContent?.trim();
      if (text) blocks.push({ text, kind: "subtitle" });
      return;
    }
    if (containers.has(node.tagName)) {
      let inline = "";
      const flush = () => {
        if (inline.trim()) blocks.push({ text: inline.trim() });
        inline = "";
      };
      for (const child of node.childNodes) {
        if (
          child instanceof Element &&
          (containers.has(child.tagName) || /^(H[1-6]|P|LI)$/.test(child.tagName) || child.matches(".resume-title"))
        ) {
          flush();
          walk(child);
        } else {
          inline += (child.textContent ?? "") + " ";
        }
      }
      flush();
    } else {
      const text = node.textContent?.trim();
      if (text) {
        blocks.push({
          text,
          kind:
            node.tagName === "H1"
              ? "title"
              : /^H2$/.test(node.tagName)
                ? "heading"
                : /^H[3456]$/.test(node.tagName)
                  ? "subheading"
                  : node.tagName === "LI"
                    ? "bullet"
                    : undefined,
        });
      }
    }
  }
  walk(root);
  return blocks;
}

const DRAFT_PLACEHOLDER_SPLIT = /(\[(?:à confirmer|a confirmer|to confirm)[^\]]*\])/gi;
const LETTER_LANDMARK_RE =
  /^(?:objet\s*:|subject\s*:|madame\s*,\s*monsieur|madame\s*,|monsieur\s*,|dear\s+|bonjour\s*,|cordialement|bien cordialement|veuillez agréer|sincèrement|sincerely|best regards|kind regards|warm regards)/i;
const INLINE_LANDMARK_RE =
  /(?<=\s)(?=(?:Objet\s*:|Subject\s*:|Madame,\s*Monsieur,|Dear\s+[^,\n]{1,60},|Cordialement,|Bien cordialement,|Sincèrement,|Sincerely,|Best regards,|Kind regards,|Warm regards,))/g;

/**
 * Structures a motivation letter for editable Word (.docx) export:
 * - Never duplicates sender name/email/phone if already embedded at the top of the letter.
 * - Splits into genuine paragraphs (preserving single line breaks inside blocks as <w:br/>).
 * - Segments wall-of-text drafts at standard FR/EN letter landmarks so Word output stays readable.
 */
export type LetterHeaderOptions = {
  includeName?: boolean;
  includeEmail?: boolean;
  includePhone?: boolean;
  includeLocation?: boolean;
};

export type LetterHeaderPresence = {
  hasName: boolean;
  hasEmail: boolean;
  hasPhone: boolean;
  hasLocation: boolean;
  missingContactFields: Array<"email" | "phone" | "location">;
};

/**
 * Checks each sender header field independently against the top lines of a letter draft
 * so a partial header (e.g. name only) never silently drops missing email/phone/location.
 */
export function detectLetterHeaderPresence(
  letterText: string,
  profile: { name?: string; email?: string; phone?: string; location?: string },
): LetterHeaderPresence {
  const normalized = letterText.replace(/\r\n?/g, "\n").trim();
  const firstLines = normalized.split("\n").slice(0, 6).join("\n");
  const headLower = firstLines.slice(0, 400).toLowerCase();
  const shortHeadLower = normalized.split("\n").slice(0, 3).join("\n").slice(0, 220).toLowerCase();
  const headDigits = firstLines.slice(0, 400).replace(/\D+/g, "");

  const nameClean = (profile.name ?? "").trim();
  const emailClean = (profile.email ?? "").trim();
  const phoneClean = (profile.phone ?? "").trim();
  const phoneDigits = phoneClean.replace(/\D+/g, "");
  const locationClean = (profile.location ?? "").trim();

  const hasName = Boolean(nameClean.length >= 3 && shortHeadLower.includes(nameClean.toLowerCase()));
  const hasEmail = Boolean(emailClean.length >= 5 && headLower.includes(emailClean.toLowerCase()));
  const hasPhone = Boolean(phoneDigits.length >= 6 && headDigits.includes(phoneDigits));
  const hasLocation = Boolean(locationClean.length >= 2 && headLower.includes(locationClean.toLowerCase()));

  const missingContactFields: Array<"email" | "phone" | "location"> = [];
  if (emailClean && !hasEmail) missingContactFields.push("email");
  if (phoneClean && !hasPhone) missingContactFields.push("phone");
  if (locationClean && !hasLocation) missingContactFields.push("location");

  return { hasName, hasEmail, hasPhone, hasLocation, missingContactFields };
}

export function buildLetterWordBlocks(
  letterText: string,
  profile: { name?: string; email?: string; phone?: string; location?: string },
  options?: LetterHeaderOptions,
): WordBlock[] {
  const normalized = letterText.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const nameClean = (profile.name ?? "").trim();
  const emailClean = (profile.email ?? "").trim();
  const phoneClean = (profile.phone ?? "").trim();
  const locationClean = (profile.location ?? "").trim();

  const presence = detectLetterHeaderPresence(normalized, profile);
  const wantName = (options?.includeName ?? true) && Boolean(nameClean) && !presence.hasName;
  const wantEmail = (options?.includeEmail ?? true) && Boolean(emailClean) && !presence.hasEmail;
  const wantPhone = (options?.includePhone ?? true) && Boolean(phoneClean) && !presence.hasPhone;
  const wantLocation = (options?.includeLocation ?? true) && Boolean(locationClean) && !presence.hasLocation;

  let paragraphs = normalized
    .split(/\n[ \t]*\n+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (paragraphs.length === 1 && normalized.length > 180) {
    if (normalized.includes("\n")) {
      const grouped: string[] = [];
      let current: string[] = [];
      for (const rawLine of normalized.split("\n")) {
        const line = rawLine.trim();
        if (!line) {
          if (current.length) {
            grouped.push(current.join("\n"));
            current = [];
          }
          continue;
        }
        if (current.length && LETTER_LANDMARK_RE.test(line)) {
          grouped.push(current.join("\n"));
          current = [line];
        } else {
          current.push(line);
        }
      }
      if (current.length) grouped.push(current.join("\n"));
      if (grouped.length > 1) paragraphs = grouped;
    } else {
      const segmented = normalized
        .split(INLINE_LANDMARK_RE)
        .map((part) => part.trim())
        .filter(Boolean);
      if (segmented.length > 1) paragraphs = segmented;
    }
  }

  const missingContactLine = [
    wantEmail ? emailClean : "",
    wantPhone ? phoneClean : "",
    wantLocation ? locationClean : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const blocks: WordBlock[] = [];
  if (wantName) {
    blocks.push({ text: nameClean, kind: "title" });
  }

  const firstParaIsSenderHeader =
    presence.hasName &&
    paragraphs.length > 0 &&
    paragraphs[0].length <= 240 &&
    !LETTER_LANDMARK_RE.test(paragraphs[0]);

  if (firstParaIsSenderHeader) {
    blocks.push({ text: paragraphs[0] });
    if (missingContactLine) {
      blocks.push({ text: missingContactLine, kind: "subtitle" });
    }
    for (const para of paragraphs.slice(1)) {
      blocks.push({ text: para });
    }
  } else {
    if (missingContactLine) {
      blocks.push({ text: missingContactLine, kind: "subtitle" });
    }
    for (const para of paragraphs) {
      blocks.push({ text: para });
    }
  }

  return blocks;
}

export async function makeWordDocument(blocks: WordBlock[], language = "fr") {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType } =
    await import("docx");
  const children = blocks
    .map((block) => ({
      ...block,
      text: stripInvisibleControlChars(block.text),
      cells: block.cells?.map((cell) => stripInvisibleControlChars(cell)),
    }))
    .filter((block) => block.text.trim())
    .map((block) => {
      if (block.cells?.length) {
        const rows = [];
        for (let i = 0; i < block.cells.length; i += 3) {
          rows.push(
            new TableRow({
              cantSplit: true,
              children: Array.from(
                { length: 3 },
                (_, column) => {
                  const cellText = block.cells![i + column] ?? "";
                  const cellRtl = isRtlParagraph(cellText);
                  return new TableCell({
                    width: { size: 100 / 3, type: WidthType.PERCENTAGE },
                    shading: { type: ShadingType.CLEAR, fill: "F4F8F6" },
                    borders: {
                      top: { style: BorderStyle.SINGLE, size: 4, color: "D5E3DF" },
                      bottom: { style: BorderStyle.SINGLE, size: 4, color: "D5E3DF" },
                      left: { style: BorderStyle.SINGLE, size: 4, color: "D5E3DF" },
                      right: { style: BorderStyle.SINGLE, size: 4, color: "D5E3DF" },
                    },
                    margins: { top: 70, bottom: 70, left: 100, right: 100 },
                    children: [
                      new Paragraph({
                        bidirectional: cellRtl || undefined,
                        spacing: { after: 0, before: 0 },
                        children: cellText.split("\n").map(
                          (text, index) =>
                            new TextRun({
                              text,
                              rightToLeft: HAS_RTL.test(text) || undefined,
                              break: index ? 1 : 0,
                              bold: index === 0,
                              size: 20,
                              color: index === 0 ? "176553" : "334155",
                            }),
                        ),
                      }),
                    ],
                  });
                },
              ),
            }),
          );
        }
        return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows });
      }

      const isTitle = block.kind === "title";
      const isSubtitle = block.kind === "subtitle";
      const isHeading = block.kind === "heading";
      const isSubheading = block.kind === "subheading";
      const paragraphRtl = isRtlParagraph(block.text);

      return new Paragraph({
        bidirectional: paragraphRtl || undefined,
        heading: isTitle
          ? HeadingLevel.TITLE
          : isHeading
            ? HeadingLevel.HEADING_1
            : isSubheading
              ? HeadingLevel.HEADING_2
              : undefined,
        bullet: block.kind === "bullet" ? { level: 0 } : undefined,
        border: isHeading
          ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: "D5E3DF", space: 3 } }
          : undefined,
        spacing: {
          before: isHeading ? 180 : isSubheading ? 100 : 0,
          after: isTitle ? 60 : isSubtitle ? 140 : isHeading ? 100 : 100,
        },
        keepNext: isTitle || isSubtitle || isHeading || isSubheading,
        children: block.text.split(/\r?\n/).flatMap((line, lineIndex) => {
          const baseBold = isTitle || isSubtitle || isHeading || isSubheading ? true : undefined;
          const baseSize = isTitle ? 38 : isSubtitle ? 24 : isHeading ? 24 : isSubheading ? 22 : undefined;
          const baseColor = isTitle || isSubheading ? "0F172A" : isSubtitle || isHeading ? "176553" : "1E293B";
          const segments = line.split(DRAFT_PLACEHOLDER_SPLIT).filter((part) => part.length > 0);
          if (!segments.length) {
            return [new TextRun({ text: "", break: lineIndex ? 1 : 0, bold: baseBold, size: baseSize, color: baseColor })];
          }
          return segments.map((part, segIndex) => {
            const isPlaceholder = /^\[(?:à confirmer|a confirmer|to confirm)[^\]]*\]$/i.test(part);
            return new TextRun({
              text: part,
              rightToLeft: HAS_RTL.test(part) || undefined,
              break: lineIndex && segIndex === 0 ? 1 : 0,
              bold: isPlaceholder ? true : baseBold,
              highlight: isPlaceholder ? "yellow" : undefined,
              size: baseSize,
              color: isPlaceholder ? "92400E" : baseColor,
            });
          });
        }),
      });
    });

  if (!children.length) throw Error("EMPTY_DOCUMENT");

  return Packer.toBlob(
    new Document({
      styles: {
        default: {
          document: {
            run: { font: "Arial", size: 21, color: "1E293B", language: { value: language === "fr" ? "fr-FR" : "en-GB" } },
            paragraph: { spacing: { line: 270 } },
          },
        },
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 960, bottom: 960, left: 960, right: 960 },
            },
          },
          children,
        },
      ],
    }),
  );
}
