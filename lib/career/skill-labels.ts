/**
 * Deterministic bilingual dictionary for generic (non-proper-noun) skill labels
 * rendered in CVs so French profile skills like "Comptabilité" or "Conduite de projet"
 * render cleanly in English CVs (and vice versa) without ever altering proper names,
 * technologies, institutions, or official certifications.
 */
const FR_TO_EN_SKILLS: Array<[string, string]> = [
  ["comptabilité", "Accounting"],
  ["comptabilite", "Accounting"],
  ["conduite de projet", "Project Management"],
  ["gestion de projet", "Project Management"],
  ["estimation des charges", "Effort Estimation"],
  ["chiffrage", "Effort Estimation"],
  ["tests unitaires", "Unit Testing"],
  ["test unitaire", "Unit Testing"],
  ["tests d'intégration", "Integration Testing"],
  ["tests d’intégration", "Integration Testing"],
  ["tests fonctionnels", "Functional Testing"],
  ["tests de régression", "Regression Testing"],
  ["validation fonctionnelle", "Functional Validation"],
  ["validation fiscale", "Tax Validation"],
  ["analyse fonctionnelle", "Functional Analysis"],
  ["analyse de données", "Data Analysis"],
  ["analyse des données", "Data Analysis"],
  ["analyse d'anomalies", "Defect Analysis"],
  ["analyse d’anomalies", "Defect Analysis"],
  ["qualité logicielle", "Software Quality"],
  ["assurance qualité", "Quality Assurance"],
  ["rédaction technique", "Technical Writing"],
  ["documentation technique", "Technical Documentation"],
  ["support client", "Customer Support"],
  ["support technique", "Technical Support"],
  ["assistance utilisateurs", "User Support"],
  ["relation client", "Client Relations"],
  ["travail d'équipe", "Teamwork"],
  ["travail d’équipe", "Teamwork"],
  ["base de données", "Databases"],
  ["bases de données", "Databases"],
  ["développement logiciel", "Software Development"],
  ["développement web", "Web Development"],
  ["sécurité informatique", "IT Security"],
  ["résolution de problèmes", "Problem Solving"],
  ["amélioration continue", "Continuous Improvement"],
  ["veille technologique", "Technology Watch"],
  ["méthodes agiles", "Agile Methodologies"],
  ["maintenance applicative", "Application Maintenance"],
  ["maintenance évolutive", "Feature Enhancements & Maintenance"],
  ["formation utilisateurs", "User Training"],
  ["encadrement d'équipe", "Team Leadership"],
  ["encadrement d’équipe", "Team Leadership"],
];

const EN_TO_FR_SKILLS: Array<[string, string]> = [
  ["accounting", "Comptabilité"],
  ["project management", "Gestion de projet"],
  ["effort estimation", "Estimation des charges"],
  ["unit testing", "Tests unitaires"],
  ["integration testing", "Tests d’intégration"],
  ["functional testing", "Tests fonctionnels"],
  ["regression testing", "Tests de régression"],
  ["functional validation", "Validation fonctionnelle"],
  ["functional analysis", "Analyse fonctionnelle"],
  ["data analysis", "Analyse de données"],
  ["software quality", "Qualité logicielle"],
  ["quality assurance", "Assurance qualité"],
  ["technical writing", "Rédaction technique"],
  ["technical documentation", "Documentation technique"],
  ["customer support", "Support client"],
  ["technical support", "Support technique"],
  ["client relations", "Relation client"],
  ["teamwork", "Travail d’équipe"],
  ["databases", "Bases de données"],
  ["software development", "Développement logiciel"],
  ["web development", "Développement web"],
  ["it security", "Sécurité informatique"],
  ["problem solving", "Résolution de problèmes"],
  ["continuous improvement", "Amélioration continue"],
  ["agile methodologies", "Méthodes agiles"],
  ["application maintenance", "Maintenance applicative"],
];

const FR_TO_EN_MAP = new Map(FR_TO_EN_SKILLS);
const EN_TO_FR_MAP = new Map(EN_TO_FR_SKILLS);

export function translateGeneralSkillLabel(name: string, targetLanguage: "fr" | "en"): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  const key = trimmed.toLocaleLowerCase("fr").replace(/\s+/g, " ");
  if (targetLanguage === "en") {
    return FR_TO_EN_MAP.get(key) ?? trimmed;
  }
  return EN_TO_FR_MAP.get(key) ?? trimmed;
}
