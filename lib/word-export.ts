export type WordBlock = {
  text: string;
  kind?: "title" | "subtitle" | "heading" | "subheading" | "bullet";
  cells?: string[];
};

/** Read only the rendered document, never the surrounding private workspace. */
export function documentBlocks(element: HTMLElement): WordBlock[] {
  const root = element.cloneNode(true) as HTMLElement;
  root
    .querySelectorAll(
      ".no-print,nav,button,svg,.resume-qr,.resume-kicker,.field-help,.resume-empty,.resume-empty-body,.preview-empty-note",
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

export async function makeWordDocument(blocks: WordBlock[], language = "fr") {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType } =
    await import("docx");
  const children = blocks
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
                (_, column) =>
                  new TableCell({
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
                        spacing: { after: 0, before: 0 },
                        children: (block.cells![i + column] ?? "").split("\n").map(
                          (text, index) =>
                            new TextRun({
                              text,
                              break: index ? 1 : 0,
                              bold: index === 0,
                              size: 20,
                              color: index === 0 ? "176553" : "334155",
                            }),
                        ),
                      }),
                    ],
                  }),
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

      return new Paragraph({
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
        children: block.text.split(/\r?\n/).map(
          (line, index) =>
            new TextRun({
              text: line,
              break: index ? 1 : 0,
              bold: isTitle || isSubtitle || isHeading || isSubheading ? true : undefined,
              size: isTitle ? 38 : isSubtitle ? 24 : isHeading ? 24 : isSubheading ? 22 : undefined,
              color: isTitle || isSubheading ? "0F172A" : isSubtitle || isHeading ? "176553" : "1E293B",
            }),
        ),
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
