"use client";

import { useId } from "react";
import { usePreferences } from "@/components/preferences";
import type { ExperienceOrder } from "@/lib/ai/schemas";

// Lets the user choose how a tailored CV lists experiences, and says why the
// AI order may put an older role before a newer one.
export function ExperienceOrderChoice({ value, onChange }: { value: ExperienceOrder; onChange: (value: ExperienceOrder) => void }) {
  const { t } = usePreferences();
  const name = useId();
  const options: Array<{ id: ExperienceOrder; label: string }> = [
    { id: "relevance", label: "Most relevant first" },
    { id: "recent", label: "Most recent first" },
  ];
  return (
    <fieldset className="experience-order">
      <legend>{t("Experience order")}</legend>
      <div className="experience-order-options">
        {options.map((option) => (
          <label className={"experience-order-option" + (value === option.id ? " selected" : "")} key={option.id}>
            <input checked={value === option.id} name={name} onChange={() => onChange(option.id)} type="radio" />
            <span>{t(option.label)}</span>
          </label>
        ))}
      </div>
      <small className="field-help">
        {value === "recent"
          ? t("Experiences are listed by date, the most recent first.")
          : t("The AI put the experiences closest to this offer first, so an older role can come before a newer one. You can also move them by hand.")}
      </small>
    </fieldset>
  );
}
