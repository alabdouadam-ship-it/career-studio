import Link from "next/link";

/**
 * Neutral unavailable screen for expired, disabled, or invalid links.
 * Never reveals candidate name, photo, or link history.
 */
export function PublicLinkUnavailable() {
  return (
    <main className="public-link-unavailable">
      <div className="public-link-unavailable-card">
        <p className="public-link-brand">Career Studio</p>
        <h1>Ce lien n’est plus disponible</h1>
        <p>
          Ce lien n’est plus disponible. Demandez un nouveau lien à la personne qui vous l’a envoyé.
        </p>
        <p lang="en" className="public-link-en">
          This link is no longer available. Ask the person who sent it to you for a new link.
        </p>
        <Link href="/" className="button button-outline">
          Career Studio
        </Link>
      </div>
    </main>
  );
}
