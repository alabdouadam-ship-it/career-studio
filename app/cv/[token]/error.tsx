"use client";

export default function SharedCvError({ retry }: { retry: () => void }) {
  return <main className="public-cv-unavailable">
    <h1>Documents temporairement indisponibles</h1>
    <p>Les documents ne peuvent pas être chargés pour le moment. Réessayez dans quelques instants.</p>
    <p lang="en">These documents cannot be loaded right now. Please try again shortly.</p>
    <button className="button button-primary" onClick={() => retry()}>Réessayer / Try again</button>
  </main>;
}
