import {z} from "zod";
const token=z.string().regex(/^[a-f0-9]{64}$/);
export const interactionInput=z.object({
 action:z.enum(["apply","invite","status","decline","withdraw","request","reply","cv_update","cv_accept","cv_decline","calendar","block","unblock"]),
 id:z.string().uuid().optional(),revision:z.number().int().positive().optional(),job_token:token.optional(),cv_token:token.optional(),
 preview:z.boolean().optional(),fingerprint:z.string().length(64).optional(),consent:z.boolean().optional(),include_letter:z.boolean().optional(),
 status:z.enum(["received","reviewing","interview","closed"]).optional(),text:z.string().trim().min(1).max(4000).optional(),request:z.string().uuid().optional(),version:z.string().uuid().optional(),dossier_revision:z.number().int().positive().optional()
}).strict().superRefine((v,c)=>{
 const required=(ok:boolean,key:string)=>{if(!ok)c.addIssue({code:z.ZodIssueCode.custom,path:[key],message:"Required"});};
 if(v.action==="apply"||v.action==="invite"){required(!!v.job_token,"job_token");required(!!v.cv_token,"cv_token");}
 else{required(!!v.id,"id");required(!!v.revision,"revision");}
 if(v.action==="cv_update")required(!!v.cv_token,"cv_token");
 if(["apply","cv_update"].includes(v.action)&&!v.preview)required(v.consent===true,"consent");
 if(["apply","invite","cv_update"].includes(v.action)&&!v.preview)required(!!v.fingerprint,"fingerprint");
 if(v.action==="status")required(!!v.status,"status");
 if(v.action==="request"||v.action==="reply")required(!!v.text&&(v.action!=="request"||v.text.length<=2000),"text");
 if(v.action==="reply")required(!!v.request,"request");
 if(v.action==="cv_accept"||v.action==="cv_decline")required(!!v.version,"version");
 if(v.action==="cv_accept")required(!!v.dossier_revision,"dossier_revision");
});
export type InteractionInput=z.infer<typeof interactionInput>;
export const interactionErrors:Record<string,[string,string]>={
 INVALID_DOCUMENT:["Le CV doit contenir entre 30 et 40 000 caractères lisibles. Publiez une version adaptée.","The CV must contain 30 to 40,000 readable characters. Publish a suitable version."],
 MISSING_EXCHANGE:["Ce dossier a été ajouté manuellement : aucun échange interne n’y est lié. Invitez le candidat depuis son CV partagé.","This record was added manually: no internal exchange is linked. Invite the candidate from their shared CV."],
 STALE:["Le dossier a changé. Actualisez avant de réessayer.","This record changed. Refresh before retrying."],
 PUBLICATION_CHANGED:["La version publiée a changé. Rechargez son aperçu.","The publication changed. Reload its preview."],
 LINK_UNAVAILABLE:["Lien indisponible ou offre fermée. Vérifiez les liens partagés.","Link unavailable or job closed. Check the shared links."],
 ALREADY_EXISTS:["Cette candidature, invitation ou lien existe déjà. Retrouvez-le dans Mes échanges.","This application, invitation or link already exists. Find it in My exchanges."],
 BLOCKED:["Les échanges avec cet interlocuteur sont bloqués.","Interactions with this person are blocked."],
 UPDATE_PENDING:["Une nouvelle version attend déjà une décision du recruteur.","A CV update already awaits the recruiter's decision."],
 TOO_MANY_REQUESTS:["Trois demandes attendent déjà une réponse.","Three requests are already awaiting a response."],
 CLOSED:["Cette candidature n’est pas active.","This application is not active."],
 UNAVAILABLE:["Service indisponible. Vérifiez les migrations et actualisez. Votre saisie est conservée.","Service unavailable. Check migrations and refresh. Your input is preserved."]
};
