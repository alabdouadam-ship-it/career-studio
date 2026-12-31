import { loadSecondaryData } from "@/app/actions/workspace-secondary";
import { loadCleanupDismissals } from "@/app/actions/cleanup";
import { loadTrackers } from "@/app/actions/tracker";
import { describeVoice } from "@/lib/voice/transcription";
import { routingEnabled, routingVoiceDescription } from "@/lib/ai/routing-server";
import { VOICE_DISABLED } from "@/lib/voice/settings";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { emptyApplication } from "@/lib/career/applications";
import CareerWorkspace from "@/components/career-workspace";
import { LoginContent } from "@/components/login-content";
import { accountFromClaims } from "@/lib/account";
import { loadApplications, loadCareerData, SessionRejectedError } from "@/lib/career/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { registrationIsOpen } from "@/lib/registration";
import { getPublicLaunchPromo } from "@/lib/points/launch-promo";
import { getPublicFullCycleCost, listPublicActivePacks } from "@/lib/points/packs";
import "./landing.css";

export const dynamic = "force-dynamic";

async function renderPublicLanding() {
  const configured = Boolean(getSupabaseConfig() && process.env.SITE_URL);
  const [registration, launchPromo, packs, fullCycleCost] = await Promise.all([
    registrationIsOpen().catch(() => false),
    getPublicLaunchPromo().catch(() => undefined),
    listPublicActivePacks().catch(() => []),
    getPublicFullCycleCost().catch(() => 40),
  ]);
  return (
    <LoginContent
      registrationOpen={registration}
      launchPromo={launchPromo}
      packs={packs}
      fullCycleCost={fullCycleCost}
      configured={configured}
    />
  );
}

export default async function Home() {
  if (!getSupabaseConfig()) return renderPublicLanding();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return renderPublicLanding();
  if (await accountAccess(supabase) === "account") redirect("/account-suspended");
  // Name, email, and picture come from the verified session token (Google via Supabase).
  const account = accountFromClaims(data.claims);
  // Career data lives in Supabase; a new account's profile starts with the Google name and email.
  let loaded;
  try {
    loaded = await Promise.all([
      loadCareerData(supabase, data.claims.sub, { name: account.fullName, email: account.email }),
      loadApplications(supabase, data.claims.sub),
      loadSecondaryData("history"),
      loadSecondaryData("imports"),
      loadTrackers().catch(() => ({ok:false as const,error:"Application tracking data could not be read."})),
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
      isAdmin={data.claims.app_metadata?.role === "admin"}
      initialData={career}
      initialApplications={applications.summaries}
      initialHistory={history.ok && history.kind === "history" ? history.items : []}
      initialImports={imports.ok && imports.kind === "imports" ? imports.items : []}
      secondaryFailures={[...(!history.ok ? ["history" as const] : []), ...(!imports.ok ? ["imports" as const] : [])]}
      initialTracking={tracking}
      initialCleanup={cleanup}
      // Interrupted work is kept per account in the browser.
      ownerId={data.claims.sub}
      // Whether voice entry is available and which provider receives the audio (no secrets).
      voice={routingEnabled() ? await routingVoiceDescription().catch(()=>VOICE_DISABLED) : describeVoice(process.env)}
      // Without saved applications, a new one starts; it is stored once it has content.
      initialApplication={applications.latest ?? emptyApplication(randomUUID(), locale)}
    />
  );
}
