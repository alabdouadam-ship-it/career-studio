# Career Studio Extension — Store Submission Kit (v1.4.0)

Ready-to-paste metadata for **Chrome Web Store**, **Microsoft Edge Add-ons**, and **Firefox Add-ons (AMO)**.

## Distributable ZIP Files
- **Chrome & Edge:** `E:\career-studio\extension\dist\career-studio-chrome-edge-v1.4.0.zip`
- **Firefox (AMO):** `E:\career-studio\extension\dist\career-studio-firefox-v1.4.0.zip`

## Official URLs
- **Homepage / Website:** `https://careerstudio.botsify.app`
- **Privacy Policy:** `https://careerstudio.botsify.app/privacy`
- **Support URL:** `https://careerstudio.botsify.app/support`
- **Terms of Use:** `https://careerstudio.botsify.app/terms`
- **Category:** Productivity / Job Search

## Store Listing Copy

### English
- **Name:** `Career Studio — Job Fit & CV Assistant`
- **Short description (<= 132 chars):**
  `Analyze any job offer in 1 click against your Career Studio profile — instant fit score, honest gaps, and tailored CV launch.`
- **Detailed description:**
  `Career Studio helps you evaluate job offers directly on LinkedIn, Indeed, APEC, Welcome to the Jungle, Free-Work, Bayt, or any company career page without leaving the tab.

  Key features:
  • Automatic job extraction: detects job title, company, and full offer description (or uses your selected text).
  • Honest AI fit analysis: compares the offer against your confirmed Career Studio profile — never fabricating skills or experience.
  • Clear strengths, gaps & verification checks: explains exactly why you received your score and what to emphasize.
  • Instant CV & Cover Letter handoff: open the job directly in Career Studio to generate an ATS-ready CV, cover letter, and interview prep sheet.
  • Privacy-first: only reads the active tab when you click the extension icon; zero background tracking, zero ads.`

### Français
- **Nom :** `Career Studio — Analyse d’offres IA & Assistant CV`
- **Description courte :**
  `Analysez toute offre d’emploi en 1 clic par rapport à votre profil Career Studio : score d’adéquation, écarts réels et CV ciblé.`
- **Description détaillée :**
  `Career Studio vous permet d’évaluer instantanément n’importe quelle offre d’emploi sur LinkedIn, Indeed, APEC, Welcome to the Jungle, Free-Work, Bayt ou tout site carrière directement depuis votre navigateur.

  Fonctionnalités clés :
  • Capture intelligente de l’offre : extrait automatiquement le titre du poste, l’entreprise et la description (ou le texte que vous avez sélectionné).
  • Analyse d’adéquation honnête par IA : compare l’offre à votre profil confirmé sans jamais inventer de compétences.
  • Points forts, écarts et points à confirmer : explique clairement votre score et ce qu’il faut mettre en avant.
  • Passage direct vers CV & Lettre : ouvrez l’offre en un clic dans Career Studio pour générer votre CV ATS, lettre de motivation et préparation d’entretien.
  • Respect de la vie privée : ne lit l’onglet actif qu’au clic sur l’icône, sans suivi en arrière-plan ni publicité.`

## Reviewer Justifications (Chrome Web Store / Edge / AMO)

- **Single Purpose:**
  `Captures the job posting currently viewed by the user and sends it, on explicit user click, to their authenticated Career Studio account to compute a job-fit analysis and optionally open a tailored CV workflow.`
- **`activeTab`:**
  `Reads the title, URL, and job description text of the active browser tab only when the user clicks the extension icon.`
- **`scripting`:**
  `Executes a one-time read-only extraction function inside the active tab upon user click to extract the visible job posting text (or selected text).`
- **`storage`:**
  `Stores the user's interface language (FR/EN), Career Studio URL preference, and their most recent analysis result locally for quick reopening.`
- **`host_permissions` (`https://careerstudio.botsify.app/*`, `https://career-studio-364332242158.europe-west1.run.app/*`):**
  `Authenticates with the user's existing Career Studio session and sends the job posting text to the Career Studio API to return the job-fit report.`
- **Remote Code:** `No remote code is loaded or executed.`
- **Data Usage / Privacy:** `Data is transmitted exclusively to the user's own Career Studio account when they click Analyze. No browsing history is collected, no analytics/advertising trackers are used, and no data is sold to third parties.`
