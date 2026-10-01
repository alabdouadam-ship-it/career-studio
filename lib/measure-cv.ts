import { estimatedA4Pages } from "./career/pre-export";

/** Measure a copy of the export DOM at A4 width with the application's print styles.
 * This is a length estimate: browser page fragmentation and user print settings
 * can still change the final number of pages.
 */
export async function measureCvPages(source: HTMLElement): Promise<number | null> {
  const frame = document.createElement("iframe");
  frame.title = "Document measurement";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;pointer-events:none;visibility:hidden";
  document.body.append(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) return null;
    const base = doc.createElement("base"); base.href = document.baseURI; doc.head.append(base);
    const loads: Promise<unknown>[] = [];
    document.querySelectorAll('style,link[rel="stylesheet"]').forEach((node) => {
      const copy = node.cloneNode(true) as HTMLElement;
      if (copy instanceof HTMLLinkElement) loads.push(new Promise<void>((resolve, reject) => { copy.onload = () => resolve(); copy.onerror = () => reject(new Error("Styles unavailable")); }));
      doc.head.append(copy);
    });
    // Apply print overrides last, without duplicating their values in code.
    const printRules: string[] = [];
    function collect(rules: CSSRuleList) {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSMediaRule && /\bprint\b/.test(rule.conditionText)) printRules.push(Array.from(rule.cssRules).map((child) => child.cssText).join("\n"));
        else if ("cssRules" in rule) collect((rule as CSSGroupingRule).cssRules);
      }
    }
    for (const sheet of Array.from(document.styleSheets)) {
      // A cross-origin stylesheet (e.g. a browser extension's) cannot be read; skip it rather than give up.
      try { collect(sheet.cssRules); } catch { /* unreadable sheet */ }
    }
    if (!printRules.length) return null;
    const style = doc.createElement("style"); style.textContent = printRules.join("\n"); doc.head.append(style);
    doc.documentElement.lang = document.documentElement.lang;
    // The isolated measurement copy must render pages even before export approval.
    // This does not authorize printing in the actual workspace.
    const copy = source.cloneNode(true) as HTMLElement;
    copy.setAttribute("data-export-approved", "true");
    doc.body.append(copy);
    const ruler = doc.createElement("div"); ruler.style.height = "297mm"; doc.body.append(ruler);
    await Promise.race([Promise.all(loads).then(async () => { doc.body.getBoundingClientRect(); await doc.fonts.ready; }), new Promise((_, reject) => setTimeout(() => reject(new Error("Measurement timed out")), 5000))]);
    const paper = doc.querySelector<HTMLElement>(".resume-paper");
    return paper ? estimatedA4Pages(Math.max(paper.scrollHeight, paper.getBoundingClientRect().height), ruler.getBoundingClientRect().height) : null;
  } catch { return null; }
  finally { frame.remove(); }
}
