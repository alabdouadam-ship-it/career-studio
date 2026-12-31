"use client";
import { usePreferences } from "./preferences";
export function PrivacyLinks() {
 const { locale } = usePreferences();
 return <footer className="privacy-footer"><a href="/privacy">{locale === "fr" ? "Confidentialité et cookies" : "Privacy and cookies"}</a><a href="/terms">{locale === "fr" ? "Conditions d’utilisation" : "Terms of use"}</a><a href="/privacy/rights">{locale === "fr" ? "Mes données et mes droits" : "My data and rights"}</a><a href="/support">{locale === "fr" ? "Assistance et réponses" : "Support and replies"}</a></footer>;
}
