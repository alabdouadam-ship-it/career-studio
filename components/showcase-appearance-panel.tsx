"use client";
import { RotateCcw } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import {
  DEFAULT_SHOWCASE_APPEARANCE,
  SHOWCASE_ACCENTS,
  SHOWCASE_ACCENT_TOKENS,
  SHOWCASE_TEMPLATES,
  type ShowcaseAppearance,
  type ShowcaseTemplate,
} from "@/lib/sharing/status-model";

const TEMPLATE_LABELS: Record<ShowcaseTemplate, { fr: string; en: string; descFr: string; descEn: string }> = {
  classic: {
    fr: "Classique",
    en: "Classic",
    descFr: "Mise en page structurée avec en-tête éditorial sobre.",
    descEn: "Structured layout with a clean editorial header.",
  },
  modern: {
    fr: "Moderne",
    en: "Modern",
    descFr: "Bandeau d’accent marqué et cartes aérées.",
    descEn: "Distinct accent header and airy section cards.",
  },
  minimal: {
    fr: "Minimal",
    en: "Minimal",
    descFr: "Typographie épurée et bordures discrètes.",
    descEn: "Clean typography and subtle borders.",
  },
};

export function ShowcaseAppearancePanel({
  value,
  onChange,
  disabled = false,
}: {
  value: ShowcaseAppearance;
  onChange: (next: ShowcaseAppearance) => void;
  disabled?: boolean;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const isDefault =
    value.template === DEFAULT_SHOWCASE_APPEARANCE.template &&
    value.accent === DEFAULT_SHOWCASE_APPEARANCE.accent;

  return (
    <div className="showcase-appearance-panel">
      <p className="field-help">
        {t(
          "L’aperçu reflète immédiatement vos choix. Le design reste privé dans votre brouillon jusqu’à la publication et ne modifie jamais le modèle de votre CV.",
          "The preview reflects your choices immediately. Design stays private in your draft until you publish and never alters your CV template.",
        )}
      </p>

      <fieldset disabled={disabled} className="appearance-fieldset">
        <legend>{t("Style de la vitrine", "Showcase style")}</legend>
        <div className="appearance-template-grid">
          {SHOWCASE_TEMPLATES.map((tpl) => {
            const meta = TEMPLATE_LABELS[tpl];
            const selected = value.template === tpl;
            return (
              <button
                key={tpl}
                type="button"
                className={"appearance-template-card" + (selected ? " is-selected" : "")}
                aria-pressed={selected}
                onClick={() => onChange({ ...value, template: tpl })}
              >
                <strong>{fr ? meta.fr : meta.en}</strong>
                <span>{fr ? meta.descFr : meta.descEn}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset disabled={disabled} className="appearance-fieldset">
        <legend>{t("Couleur d’accent", "Accent color")}</legend>
        <div className="appearance-accent-row">
          {SHOWCASE_ACCENTS.map((acc) => {
            const token = SHOWCASE_ACCENT_TOKENS[acc];
            const selected = value.accent === acc;
            return (
              <button
                key={acc}
                type="button"
                className={"appearance-accent-pill" + (selected ? " is-selected" : "")}
                aria-pressed={selected}
                onClick={() => onChange({ ...value, accent: acc })}
              >
                <span className="appearance-swatch" style={{ backgroundColor: token.hex }} aria-hidden="true" />
                <span>{fr ? token.labelFr : token.labelEn}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <button
        type="button"
        className="button button-outline small-button"
        disabled={disabled || isDefault}
        onClick={() => onChange({ ...DEFAULT_SHOWCASE_APPEARANCE })}
      >
        <RotateCcw size={14} aria-hidden="true" />
        {t("Réinitialiser par défaut", "Reset to default")}
      </button>
    </div>
  );
}
