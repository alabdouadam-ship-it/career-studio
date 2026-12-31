import {registrationIsOpen} from "@/lib/registration";
import {getPublicLaunchPromo} from "@/lib/points/launch-promo";
import {getPublicFullCycleCost, listPublicActivePacks} from "@/lib/points/packs";
import { getSupabaseConfig } from "@/lib/supabase/config";
import "../landing.css";
import { LoginContent } from "@/components/login-content";

export const dynamic = "force-dynamic";

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { error } = await searchParams;
  const configured = Boolean(getSupabaseConfig() && process.env.SITE_URL);
  const [registration, launchPromo, packs, fullCycleCost] = await Promise.all([
    registrationIsOpen(),
    getPublicLaunchPromo(),
    listPublicActivePacks(),
    getPublicFullCycleCost(),
  ]);
  return <LoginContent registrationOpen={registration} launchPromo={launchPromo} packs={packs} fullCycleCost={fullCycleCost} error={error} configured={configured} />;
}
