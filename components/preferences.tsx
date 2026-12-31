"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { translate, type Locale } from "@/lib/i18n";

export type UITheme = "classic" | "light" | "blue" | "green" | "dark";
type PreferencesValue = { locale: Locale; theme: UITheme; t: (text: string) => string; setLocale: (value: Locale) => void; setTheme: (value: UITheme) => void };
const Preferences = createContext<PreferencesValue>({ locale: "fr", theme: "green", t: text => text, setLocale: () => {}, setTheme: () => {} });

export function PreferencesProvider({ children, initialLocale, initialTheme }: { children: ReactNode; initialLocale: Locale; initialTheme: UITheme }) {
  const [locale, changeLocale] = useState(initialLocale);
  const [theme, changeTheme] = useState(initialTheme);
  function save(name: string, value: string) {
    document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  }
  function setLocale(value: Locale) {
    changeLocale(value);
    document.documentElement.lang = value;
    document.title = translate(value, "Career Studio — CV & application workspace");
    save("career-locale", value);
  }
  function setTheme(value: UITheme) { changeTheme(value); document.documentElement.dataset.uiTheme = value; save("career-theme", value); }
  return <Preferences.Provider value={{ locale, theme, t: text => translate(locale, text), setLocale, setTheme }}>{children}</Preferences.Provider>;
}

export function usePreferences() { return useContext(Preferences); }

function Flag({ country }: { country: "fr" | "gb" }) {
  return country === "fr" ? (
    <svg width="22" height="16" viewBox="0 0 30 20" aria-hidden="true"><path fill="#002395" d="M0 0h10v20H0z"/><path fill="#fff" d="M10 0h10v20H10z"/><path fill="#ed2939" d="M20 0h10v20H20z"/></svg>
  ) : (
    <svg width="22" height="16" viewBox="0 0 60 40" aria-hidden="true"><path fill="#012169" d="M0 0h60v40H0z"/><path stroke="#fff" strokeWidth="8" d="m0 0 60 40M60 0 0 40"/><path stroke="#c8102e" strokeWidth="3" d="m0 0 60 40M60 0 0 40"/><path stroke="#fff" strokeWidth="13" d="M30 0v40M0 20h60"/><path stroke="#c8102e" strokeWidth="7" d="M30 0v40M0 20h60"/></svg>
  );
}

export function LanguageControls({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = usePreferences();
  return <div className={"language-options" + (compact ? " language-compact" : "")} role="group" aria-label={t("Language")}>
    <button type="button" lang="fr" aria-label="Français" title="Français" aria-pressed={locale === "fr"} onClick={() => setLocale("fr")}><Flag country="fr" /> {compact ? "FR" : "Français"}</button>
    <button type="button" lang="en" aria-label="English" title="English" aria-pressed={locale === "en"} onClick={() => setLocale("en")}><Flag country="gb" /> {compact ? "EN" : "English"}</button>
  </div>;
}

export function PreferenceControls() {
  const { theme, setTheme, t } = usePreferences();
  return <div className="preference-controls">
    <LanguageControls />
    <div className="interface-theme"><span aria-hidden="true">{t("Appearance")}</span>
      <div className="theme-options" role="group" aria-label={t("Interface theme")}>
        {THEME_OPTIONS.map(({ value, name, swatch }) => swatch
          // Themes with one defining colour are shown as a swatch; the name stays available to assistive technology and as a tooltip.
          ? <button key={value} type="button" className="theme-swatch" aria-pressed={theme === value} aria-label={t(name)} title={t(name)} style={{ background: swatch }} onClick={() => setTheme(value)} />
          // Themes without a single representative colour keep their name.
          : <button key={value} type="button" className="theme-name" aria-pressed={theme === value} onClick={() => setTheme(value)}>{t(name)}</button>)}
      </div>
    </div>
  </div>;
}

// Swatch colours mirror each palette's defining colour in app/globals.css.
// Classic combines a navy sidebar with a light page, so no single colour represents it.
const THEME_OPTIONS: { value: UITheme; name: string; swatch?: string }[] = [
  { value: "classic", name: "Classic" },
  { value: "light", name: "Light", swatch: "#ffffff" },
  { value: "blue", name: "Blue", swatch: "#2459cf" },
  { value: "green", name: "Green", swatch: "#14765b" },
  { value: "dark", name: "Dark", swatch: "#101a2c" },
];
