"use client";
import { useEffect } from "react";
import Link from "next/link";
import { PrivateSignupNotice } from "./private-signup-notice";
import { LandingPresentation } from "./landing-presentation";
import type { PublicLaunchPromo } from "@/lib/points/launch-promo-shared";
import type { PointPack } from "@/lib/points/packs-shared";
import { RECRUITER_SIGNUP_VISIBLE } from "@/lib/launch";
import { BriefcaseBusiness, Check, Sprout, ShieldCheck } from "lucide-react";
import { signInWithGoogle, signOut } from "@/app/auth/actions";
import { LanguageControls, usePreferences } from "./preferences";

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export function LoginContent({
  error,
  configured,
  registrationOpen = false,
  launchPromo,
  packs,
  fullCycleCost = 30,
  next,
}: {
  error?: string;
  configured: boolean;
  registrationOpen?: boolean;
  launchPromo?: PublicLaunchPromo;
  packs?: PointPack[];
  fullCycleCost?: number;
  next?: string;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";

  useEffect(() => {
    try {
      if (sessionStorage.getItem("cs_landing_viewed")) return;
      sessionStorage.setItem("cs_landing_viewed", "1");
    } catch {
      // Proceed without sessionStorage when unavailable.
    }
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "landing_viewed" }),
      keepalive: true,
    }).catch(() => {});
  }, []);

  function trackSignupStarted() {
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "signup_started" }),
      keepalive: true,
    }).catch(() => {});
  }

  const spaces = [
    {
      kind: "candidate",
      Icon: Sprout,
      title: fr ? "Nouveau ou déjà inscrit" : "New or returning",
      description: registrationOpen
        ? fr
          ? "Créez votre compte ou retrouvez votre espace avec Google. Profil et exports PDF/Word toujours gratuits ; seuls les outils IA utilisent des points."
          : "Create your account or sign in with Google. Profile and PDF/Word exports are always free; only AI tools use points."
        : fr
          ? "Connexion réservée aux comptes existants et aux personnes invitées."
          : "Sign-in is reserved for existing accounts and invited people.",
      benefits: fr
        ? [
            "Mettez en valeur vos expériences et vos compétences.",
            "Préparez un CV et une lettre qui vous ressemblent.",
            "Analysez des offres et suivez vos candidatures.",
            "Choisissez les éléments de votre profil visibles aux recruteurs.",
          ]
        : [
            "Showcase your experience and skills.",
            "Create a CV and cover letter that reflect you.",
            "Analyze jobs and track your applications.",
            "Choose which profile details recruiters can see.",
          ],
      label: fr ? "chercheur d’emploi" : "job seeker",
    },
    {
      kind: "recruiter",
      Icon: BriefcaseBusiness,
      title: fr ? "Vous recrutez ?" : "Hiring for your team?",
      description: fr ? "Avancez sereinement dans vos recrutements." : "Move forward with a clearer view of your hiring.",
      benefits: fr
        ? [
            "Précisez votre besoin et rédigez vos offres avec l’IA.",
            "Comparez les CV à vos critères professionnels.",
            "Organisez vos dossiers candidats et vos entretiens.",
            "Partagez vos offres par lien avec les candidats.",
          ]
        : [
            "Define your requirements and draft jobs with AI.",
            "Compare CVs against your professional criteria.",
            "Organize candidate records and interviews.",
            "Share your jobs with candidates through a link.",
          ],
      label: fr ? "recruteur" : "recruiter",
    },
  ];

  return (
    <main className="auth-page auth-welcome landing-page">
      <div className="auth-welcome-inner">
        <div className="auth-welcome-top">
          <p className="auth-brand">Career Studio</p>
          <div className="landing-top-actions">
            <nav className="landing-nav-links" aria-label={fr ? "Navigation" : "Navigation"}>
              <a href="#decouvrir">{fr ? "Fonctionnalités" : "Features"}</a>
              <a href="#comparatif">{fr ? "Comparatif" : "Compare"}</a>
              <a href="#tarifs">{fr ? "Tarifs" : "Pricing"}</a>
              <a href="/support">{fr ? "Aide" : "Help"}</a>
            </nav>
            <LanguageControls />
            {registrationOpen && (
              <a href="#connexion" className="button button-outline landing-signin-link">
                {fr ? "Se connecter" : "Sign in"}
              </a>
            )}
            <a href={registrationOpen ? "#connexion" : "#invitation"} className="button button-primary">
              {registrationOpen
                ? fr
                  ? "Créer mon CV gratuitement"
                  : "Create my CV for free"
                : fr
                  ? "Demander une invitation"
                  : "Request an invitation"}
            </a>
          </div>
        </div>

        {error && error !== "private" && (
          <p className="auth-login-alert" role="alert">
            {error === "kind" || error === "account_kind"
              ? fr
                ? "Cette adresse est déjà associée à un espace. Utilisez le bouton correspondant à votre compte."
                : "This email already belongs to a workspace. Use the button for your account."
              : error === "configuration"
                  ? fr
                    ? "La connexion est temporairement indisponible : la configuration du serveur doit être complétée. Contactez l’assistance si le problème persiste."
                    : "Sign-in is temporarily unavailable: server setup needs to be completed. Contact support if the problem persists."
                  : t(
                      error === "signout"
                        ? "We couldn’t sign you out. Please try again."
                        : error === "session"
                          ? "Your session is no longer accepted. Please sign in again."
                          : "Sign-in couldn’t be completed. Please try again.",
                    )}
          </p>
        )}

        {!configured && <p role="status">{t("Google sign-in is being set up. Please check back soon.")}</p>}
        {error === "private" && <PrivateSignupNotice refused />}

        <LandingPresentation registrationOpen={registrationOpen} launchPromo={launchPromo} packs={packs} fullCycleCost={fullCycleCost} />

        {!registrationOpen && error !== "private" && <PrivateSignupNotice />}

        <div id="connexion" className={"auth-spaces landing-signin" + (RECRUITER_SIGNUP_VISIBLE ? "" : " candidate-only")}>
          {spaces
            .filter((space) => space.kind === "candidate" || RECRUITER_SIGNUP_VISIBLE)
            .map(({ kind, Icon, title, description, benefits, label }) => {
              return (
                <section key={kind} className={`auth-card auth-space auth-space-${kind}`} aria-labelledby={`auth-${kind}-title`}>
                  <div className="auth-space-icon">
                    <Icon size={26} aria-hidden="true" />
                  </div>
                  <h2 id={`auth-${kind}-title`}>{title}</h2>
                  <p className="auth-space-description">{description}</p>
                  <ul hidden={!RECRUITER_SIGNUP_VISIBLE} className="auth-benefits">
                    {benefits.map((benefit) => (
                      <li key={benefit}>
                        <Check size={18} aria-hidden="true" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                  <form action={signInWithGoogle} onSubmit={trackSignupStarted}>
                    <input type="hidden" name="accountKind" value={kind} />
                    {next && <input type="hidden" name="next" value={next} />}
                    {!configured && (
                      <p className="auth-login-alert" role="status" id={`auth-${kind}-unavailable`}>
                        {fr
                          ? "Connexion indisponible pour le moment : la configuration serveur n’est pas terminée. Réessayez une fois la configuration rétablie."
                          : "Sign-in is currently unavailable: server setup is incomplete. Please retry once setup is restored."}
                      </p>
                    )}
                    <button
                      className="button button-outline auth-button"
                      type="submit"
                      disabled={!configured}
                      aria-describedby={!configured ? `auth-${kind}-unavailable` : undefined}
                      aria-label={RECRUITER_SIGNUP_VISIBLE ? `${t("Continue with Google")} — ${label}` : t("Continue with Google")}
                    >
                      <GoogleIcon />
                      {t("Continue with Google")}
                    </button>
                    <p className="auth-privacy-reassurance">
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>
                        {fr
                          ? "Nous ne lisons ni vos e-mails ni vos contacts. Connexion uniquement."
                          : "We never read your emails or contacts. Sign-in only."}
                      </span>
                    </p>
                    <p className="auth-legal-note">
                      {fr ? (
                        <>
                          En continuant, vous confirmez avoir au moins 18 ans et acceptez nos{" "}
                          <Link href="/terms">Conditions d’utilisation</Link> et notre{" "}
                          <Link href="/privacy">Politique de confidentialité</Link>.
                        </>
                      ) : (
                        <>
                          By continuing, you confirm you are at least 18 and agree to our{" "}
                          <Link href="/terms">Terms of Use</Link> and{" "}
                          <Link href="/privacy">Privacy Policy</Link>.
                        </>
                      )}
                    </p>
                  </form>
                </section>
              );
            })}
        </div>

        <section className="panel directory-welcome">
          <ShieldCheck size={24} aria-hidden="true" />
          <p>
            {fr
              ? "Votre compte démarre en privé. Vous choisissez ce que vous partagez par lien externe. Chaque publication nécessite votre accord ; vous pouvez la retirer à tout moment."
              : "Your account starts private. You choose what to share through external links. Each publication requires your consent; you can withdraw it at any time."}
          </p>
        </section>

        <div className="auth-welcome-notes">
          <p>
            {fr
              ? "Déjà inscrit ? Retrouvez votre espace avec le même bouton Google. Votre identité Google sécurise votre connexion."
              : "Already registered? Return to your workspace with the same Google button. Your Google identity secures your sign-in."}
          </p>
        </div>

        {error === "signout" && (
          <form action={signOut}>
            <button className="button button-outline" type="submit">
              {t("Retry sign out")}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
