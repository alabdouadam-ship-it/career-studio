// Browser-side text extraction for imported CVs. Only selectable text is read;
// images (photos, scanned pages, logos) are never analyzed or sent anywhere.

export const NOT_ADAPTED_MESSAGE =
  "This file is not suited to Career Studio: not enough selectable text was found. CVs made of images (scanned or photographed) are not analyzed. Upload a text-based PDF or a DOCX file, or enter your details manually. Tip: you can also export your LinkedIn profile as a PDF and import it here.";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PDF_PAGES = 100;
// A usable CV contains far more text than this; below it the file is rejected.
const MIN_CV_CHARACTERS = 150;
// Pages with less text than this are checked for images.
const MIN_PAGE_CHARACTERS = 30;

export class DocumentReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentReadError";
  }
}

export type ExtractedDocument = {
  text: string;
  /** PDF pages made only of images; their content was ignored. */
  imageOnlyPages: number;
};

function visibleLength(text: string) {
  return text.replace(/\s/g, "").length;
}

function tidy(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type PositionedText = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean };

// Rebuilds lines from positioned text items so section headings and entries stay separate.
export function pageItemsToText(items: PositionedText[]) {
  let text = "";
  let lastY: number | undefined;
  let lastEnd = 0;
  for (const item of items) {
    if (item.str) {
      const x = item.transform[4] ?? 0;
      const y = item.transform[5] ?? 0;
      const size = Math.abs(item.height) || 10;
      if (lastY !== undefined && !text.endsWith("\n")) {
        if (Math.abs(y - lastY) > size * 0.4) text = text.trimEnd() + "\n";
        else if (x - lastEnd > size * 0.15 && !/\s$/.test(text) && !/^\s/.test(item.str)) text += " ";
      }
      text += item.str;
      lastY = y;
      lastEnd = x + item.width;
    }
    if (item.hasEOL && text && !text.endsWith("\n")) text = text.trimEnd() + "\n";
  }
  return text;
}

async function readPdf(file: File): Promise<ExtractedDocument> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  return withDocumentTask(task, async (pdf) => {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new DocumentReadError("This PDF has more than 100 pages. Please upload a shorter CV.");
    }
    const imageOps = new Set<number>([
      pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintImageXObjectRepeat,
      pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintInlineImageXObjectGroup,
      pdfjs.OPS.paintImageMaskXObject, pdfjs.OPS.paintImageMaskXObjectGroup,
      pdfjs.OPS.paintImageMaskXObjectRepeat,
    ]);
    const pages: string[] = [];
    let imageOnlyPages = 0;
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const pageText = pageItemsToText(content.items.flatMap((item) => ("str" in item ? [item as PositionedText] : [])));
      if (visibleLength(pageText) < MIN_PAGE_CHARACTERS) {
        // Only near-empty pages are inspected; images there are counted, never read.
        const operators = await page.getOperatorList();
        if (operators.fnArray.some((fn) => imageOps.has(fn))) imageOnlyPages += 1;
      }
      pages.push(pageText);
      page.cleanup();
    }
    return { text: pages.join("\n\n"), imageOnlyPages };
  });
}

/** Release the worker even if loading fails before a document is available. */
export async function withDocumentTask<T, R>(task: { promise: Promise<T>; destroy: () => Promise<void> }, read: (document: T) => Promise<R>): Promise<R> {
  try { return await read(await task.promise); }
  finally { await task.destroy().catch(() => undefined); }
}

export async function extractDocumentText(file: File): Promise<ExtractedDocument> {
  if (file.size > MAX_FILE_BYTES) throw new DocumentReadError("Choose a file smaller than 20 MB.");
  const name = file.name.toLocaleLowerCase();
  let result: ExtractedDocument;
  if (name.endsWith(".pdf")) {
    result = await readPdf(file);
  } else if (name.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    // Raw text extraction skips embedded images.
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    result = { text: value, imageOnlyPages: 0 };
  } else if (name.endsWith(".txt")) {
    result = { text: await file.text(), imageOnlyPages: 0 };
  } else {
    throw new DocumentReadError("Use a PDF, DOCX, or TXT file.");
  }
  const text = tidy(result.text);
  if (visibleLength(text) < MIN_CV_CHARACTERS) throw new DocumentReadError(NOT_ADAPTED_MESSAGE);
  return { text, imageOnlyPages: result.imageOnlyPages };
}
