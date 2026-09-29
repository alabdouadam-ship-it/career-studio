"use client";
import { usePreferences } from "@/components/preferences";

export function AiConfirmationNotice({ points }: { points?: string[] }) {
  const { t } = usePreferences();
  return <aside className={points?.length ? "ai-confirmation-notice has-questions" : "ai-confirmation-notice"}>
    <p>{t("AI may reword your facts, but must not invent skills, responsibilities, results or numbers. Review the proposal before using it.")}</p>
    {!!points?.length && <><strong>{t("Information to confirm")}</strong><ul>{points.map((point, index) => <li key={index}>{point}</li>)}</ul><p>{t("Answer only with facts you can confirm. These questions are not established facts.")}</p></>}
  </aside>;
}
