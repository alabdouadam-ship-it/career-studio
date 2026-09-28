// A starter catalog, not a restriction on professions or user-entered text.
export type Suggestion = { en: string; fr: string; aliases?: string };
const entries = (rows: string[]): Suggestion[] => rows.map((row) => {
  const [en, fr, aliases] = row.split("|");
  return { en, fr, aliases };
});

export const skillSuggestions = entries([
  "Project management|Gestion de projet|planning gestion",
  "Team leadership|Animation d’équipe|management leadership",
  "Communication|Communication", "Problem solving|Résolution de problèmes",
  "Teamwork|Travail en équipe", "Time management|Gestion du temps",
  "Customer service|Service client", "Sales|Vente", "Negotiation|Négociation",
  "Budget management|Gestion budgétaire", "Accounting|Comptabilité",
  "Recruitment|Recrutement", "Training|Formation", "Teaching|Enseignement",
  "Python programming|Programmation Python|development développement",
  "C# programming|Programmation C#|csharp dotnet .net",
  "C++ programming|Programmation C++", "Java programming|Programmation Java",
  "JavaScript programming|Programmation JavaScript", "SQL|SQL|database base de données",
  "Excel|Excel|spreadsheet tableur", "Data analysis|Analyse de données",
  "Cybersecurity|Cybersécurité", "Cloud computing|Informatique cloud",
  "Graphic design|Conception graphique", "Writing|Rédaction",
  "Digital marketing|Marketing numérique", "Translation|Traduction",
  "Patient care|Soins aux patients", "First aid|Premiers secours",
  "Active listening|Écoute active", "Childcare|Garde d’enfants",
  "Food preparation|Préparation culinaire", "Food safety|Hygiène alimentaire",
  "Inventory management|Gestion des stocks", "Logistics|Logistique",
  "Driving|Conduite", "Equipment maintenance|Maintenance des équipements",
  "Electrical installation|Installation électrique", "Plumbing|Plomberie",
  "Carpentry|Menuiserie", "Welding|Soudage", "Quality control|Contrôle qualité",
  "Workplace safety|Sécurité au travail", "Gardening|Jardinage",
  "Research|Recherche", "Laboratory techniques|Techniques de laboratoire",
]);

export const hobbySuggestions = entries([
  "Reading|Lecture", "Hiking|Randonnée", "Photography|Photographie",
  "Cooking|Cuisine", "Music|Musique", "Guitar|Guitare", "Piano|Piano",
  "Singing|Chant", "Dancing|Danse", "Drawing|Dessin", "Painting|Peinture",
  "Gardening|Jardinage", "Volunteering|Bénévolat", "Travel|Voyages",
  "Running|Course à pied", "Cycling|Cyclisme", "Swimming|Natation",
  "Football|Football", "Yoga|Yoga", "Chess|Échecs", "Board games|Jeux de société",
  "Learning languages|Apprentissage des langues", "DIY|Bricolage",
  "Programming|Programmation", "Astronomy|Astronomie", "Meditation|Méditation",
]);

export const suggestionKey = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

export function findSuggestions(catalog: Suggestion[], locale: "fr" | "en", query: string, existing: string[] = [], selected: string[] = []) {
  const key = suggestionKey(query);
  const chosen = new Set(selected.map(suggestionKey));
  const seen = new Set<string>();
  const results: string[] = [];
  const add = (name: string, searchable: string) => {
    const id = suggestionKey(name);
    if (!seen.has(id) && !chosen.has(id) && suggestionKey(searchable).includes(key)) {
      seen.add(id);
      results.push(name);
    }
  };
  existing.forEach((name) => add(name, name));
  for (const entry of catalog) {
    // Reuse saved wording rather than create a translation duplicate.
    const labels = [suggestionKey(entry.en), suggestionKey(entry.fr)];
    if (entry.en.endsWith(" programming")) labels.push(suggestionKey(entry.en.replace(/ programming$/, "")));
    const name = existing.find((value) => labels.includes(suggestionKey(value))) ?? entry[locale];
    if (labels.some((label) => chosen.has(label))) continue;
    add(name, `${entry.en} ${entry.fr} ${entry.aliases ?? ""}`);
  }
  return results.slice(0, 10);
}
