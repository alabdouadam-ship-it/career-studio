import {z} from "zod";
export const jobSchema=z.object({id:z.string().uuid(),revision:z.number().int().min(0),title:z.string().trim().min(2).max(200),company:z.string().trim().min(2).max(200),location:z.string().trim().max(200),description:z.string().trim().max(20000),criteria:z.string().trim().max(10000),status:z.enum(["draft","open","closed"])}).strict();
export const matchSchema=z.object({score:z.number().int().min(0).max(100),summary:z.string().min(1).max(3000),criteria:z.array(z.object({criterion:z.string().min(1).max(500),status:z.enum(["supported","gap","unknown"]),evidence:z.string().max(1500),explanation:z.string().max(1500)})).min(1).max(30),questions:z.array(z.string().max(500)).max(15)}).strict();
export const jobDraftSchema=z.object({description:z.string().min(1).max(20000),criteria:z.string().max(10000),confirmations:z.array(z.string().max(500)).max(15)}).strict();
export const dossierStatuses=["new","reviewing","interview","offer","hired","rejected","withdrawn"] as const;
const dossierFields=z.object({id:z.string().uuid(),revision:z.number().int().min(0),job_id:z.string().uuid(),name:z.string().trim().min(1).max(200),email:z.union([z.literal(""),z.string().email().max(320)]),cv_text:z.string().trim().min(30).max(40000),notes:z.string().max(5000),next_action:z.string().max(500).default(""),reminder_at:z.string().datetime({offset:true}).nullable().default(null),reminder_done:z.boolean().default(false),status:z.enum(dossierStatuses),authorized:z.literal(true),interview_start:z.string().datetime({offset:true}).nullable(),interview_end:z.string().datetime({offset:true}).nullable(),report:z.object({data:matchSchema,fingerprint:z.string().max(100)}).nullable()}).strict();
export const recruiterRecoverySchema=z.object({job:jobSchema.extend({title:z.string().max(200),company:z.string().max(200)}).nullable(),candidate:dossierFields.extend({name:z.string().max(200),email:z.string().max(320),cv_text:z.string().max(40000)}).nullable()}).refine(v=>!v.candidate||v.candidate.job_id===v.job?.id);
export const dossierSchema=dossierFields.refine(v=>(v.interview_start===null&&v.interview_end===null)||(v.interview_start!==null&&v.interview_end!==null&&Date.parse(v.interview_end)>Date.parse(v.interview_start)),"Invalid interview interval");
export type RecruiterJob=z.infer<typeof jobSchema>;
export type RecruiterDossier=z.infer<typeof dossierSchema>;
export async function matchFingerprint(job:RecruiterJob,cv:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([job.title,job.company,job.description,job.criteria,cv])));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}

export function emptyRecruiterDossier(jobId:string):RecruiterDossier {
 return {id:crypto.randomUUID(),revision:0,job_id:jobId,name:"",email:"",cv_text:"",notes:"",next_action:"",reminder_at:null,reminder_done:false,status:"new",authorized:true,interview_start:null,interview_end:null,report:null};
}

export function recruiterJobAIContext(job:RecruiterJob){
 if(!job.title.trim()||(!job.description.trim()&&!job.criteria.trim()))return null;
 return JSON.stringify({title:job.title,company:job.company,location:job.location,description:job.description,criteria:job.criteria});
}

export const candidateDirectoryQuery=z.object({
 search:z.string().trim().max(200).default(''),
 status:z.union([z.literal('all'),z.enum(dossierStatuses)]).default('all'),
 job:z.union([z.literal('all'),z.string().uuid()]).default('all'),
 offset:z.coerce.number().int().min(0).max(1000000).default(0),
});
export function literalCandidateSearch(value:string){return '%'+value.replace(/[\\%_]/g,c=>'\\'+c)+'%';}

export function jobPublicationChanged(snapshot:Pick<RecruiterJob,'title'|'company'|'location'|'description'|'criteria'>,current:RecruiterJob){
 return (['title','company','location','description','criteria'] as const).some(key=>(snapshot[key]??'')!==(current[key]??''));
}
