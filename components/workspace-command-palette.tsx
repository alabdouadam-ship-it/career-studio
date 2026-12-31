"use client";
import { useEffect } from "react";
import {
  BriefcaseBusiness,
  CalendarDays,
  CircleHelp,
  FileText,
  House,
  Link as LinkIcon,
  Plus,
  Settings,
  Sparkles,
  Upload,
  UserRound,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { usePreferences } from "@/components/preferences";
import { applicationLabel, type ApplicationSummary } from "@/lib/career/applications";

export function WorkspaceCommandPalette({
  open,
  onOpenChange,
  applications,
  onNavigate,
  onOpenApplication,
  onNewApplication,
  onNewGeneralCv,
  onImportCv,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applications: ApplicationSummary[];
  onNavigate: (view: string) => void;
  onOpenApplication: (id: string) => void;
  onNewApplication: () => void;
  onNewGeneralCv: () => void;
  onImportCv: () => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const tr = (a: string, b: string) => (fr ? a : b);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tr("Recherche rapide", "Quick command palette")}
      description={tr("Accédez rapidement à une page, une action ou une candidature.", "Jump quickly to any section, action, or application.")}
    >
      <CommandInput placeholder={tr("Rechercher une page, une action ou une offre…", "Search a page, action, or application…")} />
      <CommandList>
        <CommandEmpty>{tr("Aucun résultat trouvé.", "No results found.")}</CommandEmpty>

        <CommandGroup heading={tr("Actions rapides", "Quick actions")}>
          <CommandItem onSelect={() => run(onNewApplication)}>
            <Plus size={16} />
            <span>{tr("Nouvelle candidature / Analyser une offre", "New application / Analyze a job offer")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(onNewGeneralCv)}>
            <FileText size={16} />
            <span>{tr("Créer un CV général (sans offre)", "Create a general CV (without offer)")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(onImportCv)}>
            <Upload size={16} />
            <span>{tr("Importer un CV existant (PDF / Word)", "Import an existing CV (PDF / Word)")}</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading={tr("Navigation", "Navigation")}>
          <CommandItem onSelect={() => run(() => onNavigate("overview"))}>
            <House size={16} />
            <span>{tr("Accueil", "Overview")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("profile"))}>
            <UserRound size={16} />
            <span>{tr("Mon profil (Infos, Expériences, Compétences)", "My profile (Info, Experience, Skills)")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("history"))}>
            <BriefcaseBusiness size={16} />
            <span>{tr("Candidatures & Offres", "Applications & Offers")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("documents"))}>
            <FileText size={16} />
            <span>{tr("Mes documents (CV & Lettres)", "My documents (CVs & Letters)")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("sharing"))}>
            <LinkIcon size={16} />
            <span>{tr("Partage & Vitrine", "Share & Showcase")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("calendar"))}>
            <CalendarDays size={16} />
            <span>{tr("Entretiens & Calendrier", "Interviews & Calendar")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("points"))}>
            <Sparkles size={16} />
            <span>{tr("Points et tarifs", "Points and pricing")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("support"))}>
            <CircleHelp size={16} />
            <span>{tr("Assistance", "Support")}</span>
          </CommandItem>
          <CommandItem onSelect={() => run(() => onNavigate("settings"))}>
            <Settings size={16} />
            <span>{tr("Paramètres & confidentialité", "Settings & privacy")}</span>
          </CommandItem>
        </CommandGroup>

        {applications.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading={tr("Mes candidatures", "My applications")}>
              {applications.slice(0, 12).map((app) => (
                <CommandItem key={app.id} onSelect={() => run(() => onOpenApplication(app.id))}>
                  <BriefcaseBusiness size={16} />
                  <span>{applicationLabel(app) || tr("Dossier sans titre", "Untitled dossier")}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
