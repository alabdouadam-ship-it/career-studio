import type { Metadata } from "next";
import { cache } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { notFound } from "next/navigation";
import { JobDocument, PrintJobButton } from "@/components/job-document";
import { LanguageControls } from "@/components/preferences";

export const dynamic = "force-dynamic";

const readSharedJob = cache(async (token: string) => {
  if (!/^[a-f0-9]{64}$/.test(token)) notFound();
  const config = getSupabaseConfig();
  if (!config) notFound();
  const db = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("read_shared_job", { share_token: token });
  if (error || !data) notFound();
  const accepting = await db.rpc("shared_job_accepting", { share_token: token });
  return { job: data, accepting };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const { job } = await readSharedJob(token);
  const title = [job.title, job.company].filter(Boolean).join(" · ") || "Career Studio";
  const description = typeof job.description === "string" ? job.description.slice(0, 160) : undefined;
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function SharedJob({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { job, accepting } = await readSharedJob(token);
  const fr = (await cookies()).get("career-locale")?.value !== "en";
  const text = (a: string, b: string) => (fr ? a : b);

  return (
    <main className="public-job panel">
      <header className="public-publication-bar no-print">
        <Link href="/"><strong>Career Studio</strong></Link>
        <LanguageControls compact />
      </header>
      <JobDocument job={job} />
      <div className="settings-actions no-print" style={{ marginTop: 20 }}>
        <PrintJobButton />
        {accepting.error ? (
          <p role="status">{text("Vérification des candidatures indisponible.", "Application status unavailable.")}</p>
        ) : accepting.data ? (
          <Link className="button button-primary" href={`/exchanges?job=${token}`}>
            {text("Postuler sur Career Studio", "Apply on Career Studio")}
          </Link>
        ) : (
          <p className="exchange-warning">{text("Candidatures closes", "Applications closed")}</p>
        )}
      </div>
    </main>
  );
}
