"use client";
import { ResumeDocument } from "@/components/resume-document";
import { LetterDocument } from "@/components/letter-document";
import type { SharedCv } from "@/lib/career/sharing";

/** The public page and owner preview render exactly the same frozen documents, in the language they were published in. */
export function SharedDocuments({ snapshot }: { snapshot: SharedCv }) {
  return <>
    {snapshot.documentMode !== "letter" && <div className="print-page print-cv"><ResumeDocument {...snapshot} formatDescriptions={false}
      credentials={snapshot.credentials.map((item) => ({ ...item, type: "", expiryDate: "", credentialId: "", url: "" }))}
      includeImportedText={false} importedText="" language={snapshot.locale} /></div>}
    {snapshot.documentMode !== "cv" && <div className={"print-page" + (snapshot.documentMode === "both" ? " print-letter-page" : "")}>
      <LetterDocument profile={snapshot.profile} text={snapshot.letter} theme={"document-theme-" + snapshot.theme} className="shared-letter" language={snapshot.locale} />
    </div>}
  </>;
}
