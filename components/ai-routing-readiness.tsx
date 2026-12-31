"use client";
import type { routingReadiness } from "@/lib/ai/routing-config";

export function AIRoutingReadiness({rows,fr}:{rows:ReturnType<typeof routingReadiness>;fr:boolean}) {
  const labels:Record<string,[string,string]>={interview_report:["Compte rendu d’entretien","Interview debrief"],recruiter_draft_job:["Rédaction d’offre","Job drafting"],recruiter_match_cv:["Comparaison de CV","CV matching"],
    prepare_interview:["Préparation d’entretien","Interview preparation"],generate_letter:["Lettre de motivation","Cover letter"],
    rewrite_cv:["Création de CV","CV generation"],analyze_job:["Analyse d’offre","Job analysis"],extract_profile:["Import du profil","Profile extraction"],
    name_application:["Nom de candidature","Application naming"],structure_experience:["Structuration d’expérience","Experience structuring"],
    contextualize_transcript:["Contextualisation","Contextualization"],review_experience:["Revue d’expérience","Experience review"],transcribe:["Transcription audio","Audio transcription"],
  };
  return <section className="panel"><h2>{fr?"Couverture des fonctions IA":"AI feature coverage"}</h2>
    <p>{fr?"Diagnostic de la configuration enregistrée, sans appel payant. Il vérifie les modèles activés et la présence des clés, pas leur validité, les crédits fournisseurs ou la qualité des résultats. Les suspensions temporaires sont affichées plus bas.":"Saved configuration check, with no paid calls. Checks enabled models and key presence, not credential validity, provider credit or result quality. Temporary suspensions appear below."}</p>
    <ul className="points-history">{rows.map(row=><li key={row.task}>
      <span><strong>{labels[row.task]?.[fr?0:1]??row.task}</strong><small>{row.targets.length?row.targets.map(t=>`${t.label} · ${t.model} (P${t.priority}${t.maxOutputTokens?`, ≤ ${t.maxOutputTokens} tokens`:""})`).join(" → "):(fr?"Activer un modèle et renseigner sa clé serveur.":"Enable a model and configure its server credential.")}</small></span>
      <span style={{color:row.status==="missing"?"#b45309":"var(--foreground)"}}>{row.status==="missing"?(fr?"Non configurée":"Not configured"):row.status==="configured_with_alternative"?(fr?"Alternative configurée":"Alternative configured"):(fr?"Un fournisseur":"One provider")}</span>
    </li>)}</ul>
    <p>{fr?"Une priorité plus basse passe en premier ; à priorité égale, les modèles se partagent les appels. Une alternative n’est pas une garantie de disponibilité.":"Lower priorities run first; equal priorities share traffic. An alternative does not guarantee availability."}</p>
  </section>;
}
