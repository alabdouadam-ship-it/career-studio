"use client";
import Image from "next/image";
import { signInWithGoogle, signOut } from "@/app/auth/actions";
import { PreferenceControls, usePreferences } from "./preferences";

export function LoginContent({ error, configured }: { error?: string; configured: boolean }) {
  const { t } = usePreferences();
  return <main className="auth-page"><section className="auth-card" aria-labelledby="auth-title">
    <PreferenceControls />
    <p className="auth-brand">Career Studio</p>
    <h1 id="auth-title">{t("Your next chapter starts here.")}</h1>
    <p>{t("Build your career profile and prepare your next application.")}</p>
    {error && <p role="alert">{t(error === "signout" ? "We couldn’t sign you out. Please try again." : error === "session" ? "Your session is no longer accepted. Please sign in again." : "Sign-in couldn’t be completed. Please try again.")}</p>}
    {!configured && <p role="status">{t("Google sign-in is being set up. Please check back soon.")}</p>}
    <form action={signInWithGoogle}><button className="button button-outline auth-button" type="submit" disabled={!configured}>
      <Image src="/google-logo.png" width={20} height={20} alt="" aria-hidden="true" />{t("Continue with Google")}
    </button></form>
    {error === "signout" && <form action={signOut}><button className="button button-outline" type="submit">{t("Retry sign out")}</button></form>}
    <p className="auth-caption">{t("New here? Your first Google sign-in creates your account.")}</p>
  </section></main>;
}
