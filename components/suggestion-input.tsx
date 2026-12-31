"use client";

import { useId, useState } from "react";
import { usePreferences } from "@/components/preferences";
import { findSuggestions, suggestionKey, type Suggestion } from "@/lib/suggestions";
import { parseExperienceSkills } from "@/lib/experience-skills";

const SUGGESTIONS_SHOWN = 4;
const MATCHES_SHOWN = 6;

export function SuggestionInput({ name, label, initial = "", catalog, existing = [], multiple = false, required = false, help, maxLength = 120 }: {
  name: string; label: string; initial?: string | string[]; catalog: Suggestion[]; existing?: string[];
  multiple?: boolean; required?: boolean; help?: string; maxLength?: number;
}) {
  const { t, locale } = usePreferences();
  const id = useId();
  const [query, setQuery] = useState(multiple ? "" : typeof initial === "string" ? initial : initial.join(", "));
  const [selected, setSelected] = useState<string[]>(multiple ? parseExperienceSkills(initial) : []);
  const excluded = multiple ? selected : existing.filter((value) => suggestionKey(value) !== suggestionKey(typeof initial === "string" ? initial : ""));
  const suggestions = findSuggestions(catalog, locale, query, existing, excluded);
  // A few suggestions at first so they do not push the other fields far down (on phones especially).
  const [expanded, setExpanded] = useState(false);
  const limit = expanded ? suggestions.length : query.trim() ? MATCHES_SHOWN : SUGGESTIONS_SHOWN;
  const visible = suggestions.slice(0, limit);
  function choose(value: string, custom = false) {
    if (multiple) {
      setSelected((current) => parseExperienceSkills([...current, ...(custom ? parseExperienceSkills(value) : [value])]));
      setQuery("");
    } else setQuery(value);
  }
  return <div className="suggestion-field">
    <label className="field-label" htmlFor={id}>{label}{required ? " *" : ""}</label>
    {multiple && selected.length > 0 && <ul className="suggestion-tags">
      {selected.map((value) => <li key={suggestionKey(value)}>
        <span>{value}</span><button type="button" aria-label={`${t("Remove")}: ${value}`} onClick={() => setSelected(selected.filter((item) => item !== value))}>×</button>
      </li>)}
    </ul>}
    <input id={id} name={multiple ? undefined : name} value={query} maxLength={maxLength} required={required}
      data-pending-input={multiple && query.trim() ? "" : undefined}
      aria-describedby={`${id}-help${multiple && query.trim() ? ` ${id}-pending` : ""}`} autoComplete="off" placeholder={t("Search suggestions or write your own")}
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => {
        if (multiple && event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (query.trim()) choose(query, true);
        }
      }} />
    {/* Only added tags are saved. Text still being typed is sent as "pending" so the form asks to add or discard it. */}
    {multiple && selected.map((value) => <input key={value} type="hidden" name={name} value={value} />)}
    {multiple && <input type="hidden" name={`${name}:pending`} value={query.trim()} />}
    {multiple && query.trim() && <p className="suggestion-pending" id={`${id}-pending`} role="status">
      <span>{t("Not added yet:")} <strong>{query.trim()}</strong></span>
      <button className="text-button" type="button" onClick={() => choose(query, true)}>{t("Add")}</button>
      <button className="text-button" type="button" onClick={() => setQuery("")}>{t("Discard")}</button>
    </p>}
    <small id={`${id}-help`} className="field-help">{help ?? t("Pick a suggestion or keep your own wording.")}</small>
    <div className="suggestion-options" role="group" aria-label={t("Suggestions")}>
      {visible.map((value) => <button className="suggestion-option" key={value} type="button" onClick={() => choose(value)}>+ {value}</button>)}
      {suggestions.length > limit && <button className="text-button suggestion-more" type="button" onClick={() => setExpanded(true)}>
        {t("More suggestions")} ({suggestions.length - limit})
      </button>}
    </div>
    {suggestions.length === 0 && <small className="field-help">{t("No matching suggestions. Your own entry is welcome.")}</small>}
  </div>;
}
