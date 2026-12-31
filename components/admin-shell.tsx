/* Native navigation preserves beforeunload protection for unsaved admin forms. */
/* eslint-disable @next/next/no-html-link-for-pages */
"use client";
import { AccountActivity } from "./account-activity";
import { AdminPresence } from "./admin-presence";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ShieldCheck, Users, UserPlus, LifeBuoy, Activity, Coins, SlidersHorizontal, Database, ArrowLeft, Megaphone, Package, BarChart3 } from "lucide-react";
import { LanguageControls, usePreferences } from "./preferences";

export function AdminShell({ children, email }: { children: ReactNode; email?: string }) {
  const path = usePathname();
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const links = [
    { href: "/admin/operations", fr: "État du service", en: "Service health", icon: Activity },
    { href: "/admin/analytics", fr: "Mesures et marges", en: "Analytics & margins", icon: BarChart3 },
    { href: "/admin/registration", fr: "Inscriptions et invitations", en: "Registration & invites", icon: UserPlus },
    { href: "/admin", fr: "Comptes et points", en: "Accounts & points", icon: Users },
    { href: "/admin/packs", fr: "Packs et promotions", en: "Packs & promos", icon: Package },
    { href: "/admin/requests", fr: "Assistance et RGPD", en: "Support & GDPR", icon: LifeBuoy },
    { href: "/admin/messages", fr: "Annonces et messages", en: "Banners & messages", icon: Megaphone },
    { href: "/admin/budget", fr: "Budget et accès IA", en: "AI budget & access", icon: Coins },
    { href: "/ai-routing", fr: "Fournisseurs et modèles", en: "Providers & models", icon: SlidersHorizontal },
    { href: "/admin/purge", fr: "Conservation et purge", en: "Retention & purge", icon: Database },
  ];

  return (
    <div className="admin-shell">
      <AccountActivity />
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/admin/operations">
          <ShieldCheck size={24} />
          <span>Career Studio<strong>Administration</strong></span>
        </a>
        <nav aria-label={fr ? "Navigation administrateur" : "Admin navigation"}>
          {links.map(({ href, fr: label, en, icon: Icon }) => (
            <a key={href} href={href} aria-current={path === href ? "page" : undefined}>
              <Icon size={18} aria-hidden="true" />
              <span>{fr ? label : en}</span>
            </a>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <a className="admin-workspace-link" href="/">
            <ArrowLeft size={16} />
            {fr ? "Retour à mon espace" : "Back to workspace"}
          </a>
          <a className="admin-prices-link" href="/points">
            {fr ? "Consulter les tarifs en points" : "View point prices"}
          </a>
        </div>
      </aside>
      <div className="admin-body">
        <header className="admin-topbar">
          <span className="admin-role">
            <ShieldCheck size={17} />
            {fr ? "Administration" : "Administration"}
          </span>
          <div className="admin-topbar-meta">
            <AdminPresence compact />
            <LanguageControls />
            {email && <span className="admin-account-email">{email}</span>}
          </div>
        </header>
        <div className="admin-content">{children}</div>
      </div>
    </div>
  );
}
