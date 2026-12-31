const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
function fail(message) {
  console.error(`Configuration Supabase : ${message} (clé non affichée)`);
  process.exit(1);
}
if (!url || !key) fail("URL ou clé publique absente.");
try {
  if (new URL(url).protocol !== "https:") fail("L’URL doit commencer par https://.");
} catch { fail("L’URL est invalide."); }
if (key !== key.trim()) fail("La clé contient des espaces en début ou en fin. Recopiez uniquement sa valeur.");
if (key.startsWith("sb_secret_")) fail("Clé secrète détectée. Utilisez la clé publishable ou anon.");
if (!key.startsWith("sb_publishable_")) {
  const parts = key.split(".");
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) {
    fail("Format de clé invalide : valeur incomplète ou caractères ajoutés lors de la copie.");
  }
  let role;
  try { role = JSON.parse(Buffer.from(parts[1], "base64url").toString()).role; }
  catch { fail("Contenu de clé illisible : recopiez la valeur complète depuis Supabase."); }
  if (role === "service_role") fail("Rôle service_role détecté. Cette valeur est une clé serveur, pas la clé anon.");
  if (role !== "anon") fail("Le rôle de cette clé n’est pas anon. Recopiez la clé publique du projet.");
}
console.log("Public build configuration validated (values omitted).");
