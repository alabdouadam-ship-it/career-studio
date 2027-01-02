import type { Metadata } from "next";
import "./globals.css";
import "./workflow.css";
import "./points.css";
import "./privacy.css";
import "./sharing.css";
import "./interviews.css";
import "./applications.css";
import { PrivacyLinks } from "@/components/privacy-links";
import { PointsInsufficient } from "@/components/points-insufficient";
import { SiteCommunications } from "@/components/site-communications";
import { cookies } from "next/headers";
import { PreferencesProvider, type UITheme } from "@/components/preferences";
import { translate } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await cookies()).get("career-locale")?.value === "en" ? "en" : "fr";
  return {
  title: translate(locale, "Career Studio — CV & application workspace"),
  description:
    translate(locale, "Keep your career history organized and create tailored CVs and motivation letters."),
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const saved = await cookies();
  const locale = saved.get("career-locale")?.value === "en" ? "en" : "fr";
  const rawTheme = saved.get("career-theme")?.value;
  const theme: UITheme = ["classic", "light", "blue", "green", "dark"].includes(rawTheme || "") ? rawTheme as UITheme : "green";
  return (
    <html lang={locale} data-ui-theme={theme}>
      <body className="antialiased"><PreferencesProvider initialLocale={locale} initialTheme={theme}><SiteCommunications />{children}<PointsInsufficient /><PrivacyLinks /></PreferencesProvider></body>
    </html>
  );
}
