import { loadCleanupDismissals } from "@/app/actions/cleanup";
import { loadTrackers } from "@/app/actions/tracker";
import { describeVoice } from "@/lib/voice/transcription";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { emptyApplication } from "@/lib/career/applications";
import CareerWorkspace from "@/components/career-workspace";
import { accountFromClaims } from "@/lib/account";
import { loadApplications, loadCareerData, loadCvImports, loadHistory, SessionRejectedError } from "@/lib/career/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!getSupabaseConfig()) redirect("/login");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect("/login");
  // Name, email, and picture come from the verified session token (Google via Supabase).
  const account = accountFromClaims(data.claims);
  // Career data lives in Supabase; a new account's profile starts with the Google name and email.
  let loaded;
  try {
    loaded = await Promise.all([
      loadCareerData(supabase, data.claims.sub, { name: account.fullName, email: account.email }),
      loadApplications(supabase, data.claims.sub),
      loadHistory(supabase, data.claims.sub),
      loadCvImports(supabase, data.claims.sub),
      loadTrackers(),
      loadCleanupDismissals(),
    ]);
  } catch (loadError) {
    // A session the database refuses cannot be fixed by reloading: sign in again.
    if (loadError instanceof SessionRejectedError) redirect("/auth/session-expired");
    throw loadError;
  }
  const [career, applications, history, imports, tracking, cleanup] = loaded;
  // A new application's documents start in the interface language; the user can change it per application.
  const locale = (await cookies()).get("career-locale")?.value === "en" ? "en" : "fr";
  return (
    <CareerWorkspace
      key={data.claims.sub}
      account={account}
      initialData={career}
      initialApplications={applications.summaries}
      initialHistory={history}
      initialImports={imports}
      initialTracking={tracking}
      initialCleanup={cleanup}
      // Interrupted work is kept per account in the browser.
      ownerId={data.claims.sub}
      // Whether voice entry is available and which provider receives the audio (no secrets).
      voice={describeVoice(process.env)}
      // Without saved applications, a new one starts; it is stored once it has content.
      initialApplication={applications.latest ?? emptyApplication(randomUUID(), locale)}
    />
  );
}
