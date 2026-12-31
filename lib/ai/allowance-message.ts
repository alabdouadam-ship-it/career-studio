export function allowanceMessage(details:string|undefined,language="fr"){
 const fr=language!=="en";
 const fallback=fr?"Votre limite interne Career Studio sur 24 heures est atteinte, indépendamment de vos points et du crédit fournisseur. Réessayez plus tard ou contactez l’assistance. Les modifications manuelles et exports restent disponibles.":"Your internal Career Studio 24-hour limit was reached, independently of points and provider credit. Retry later or contact Support. Manual edits and exports remain available.";
 try{const d=JSON.parse(details??"");if(![d.attempts,d.attempt_limit,d.tokens,d.token_limit,d.requested].every(v=>Number.isSafeInteger(v)&&v>=0))return fallback;
 const attempts=d.attempts>=d.attempt_limit;const tokens=d.tokens+d.requested>d.token_limit;
 const reason=fr?(attempts&&tokens?"Limites de tentatives et de tokens atteintes":attempts?"Limite de tentatives atteinte":"Limite de tokens réservés atteinte"):(attempts&&tokens?"Attempt and token limits reached":attempts?"Attempt limit reached":"Reserved token limit reached");
 const date=typeof d.retry_at==="string"?new Date(d.retry_at):null;
 const when=date&&Number.isFinite(date.getTime())?(fr?" Reprise estimée : ":" Estimated availability: ")+date.toLocaleString(fr?"fr-FR":"en-GB",{timeZone:"Europe/Paris"})+(fr?" (heure de Paris), sans nouvelle consommation ni changement des limites.":" (Paris time), assuming no further usage or limit changes."):"";
 return `${reason} — ${d.attempts}/${d.attempt_limit} ${fr?"tentatives":"attempts"}, ${d.tokens}/${d.token_limit} ${fr?"tokens réservés sur 24 h":"tokens reserved over 24h"}. ${fr?"Cette action demande":"This action requests"} ${d.requested} tokens.${when} ${fr?"Votre solde de points et le crédit Gemini sont indépendants. Vous pouvez modifier et exporter sans IA, ou contacter l’assistance.":"Your points and Gemini credit are separate. You can edit and export without AI, or contact Support."}`;
 }catch{return fallback;}
}
