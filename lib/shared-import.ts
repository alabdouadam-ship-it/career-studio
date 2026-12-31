import {z} from "zod";
import {sharedCvSchema} from "./career/sharing.ts";
export function sharedToken(value:string,kind:"cv"|"job",origin:string){
 const url=new URL(value);if(url.origin!==new URL(origin).origin||url.username||url.password||url.search||url.hash)throw Error("invalid_link");
 const match=url.pathname.match(new RegExp("^/"+(kind==="cv"?"cv":"jobs")+"/([a-f0-9]{64})/?$"));if(!match)throw Error("invalid_link");return match[1];
}
export function importCv(value:unknown){
 const cv=sharedCvSchema.parse(value);if(cv.documentMode==="letter")throw Error("not_cv");
 const parts=[...Object.values(cv.profile),...cv.experiences.map(e=>[e.role,e.company,e.location,e.startDate,e.current?"Présent / Present":e.endDate,e.description].filter(Boolean).join(" · ")),...cv.education.map(e=>[e.qualification,e.institution,e.location,e.startDate,e.endDate,e.details].filter(Boolean).join(" · ")),...cv.skills.map(e=>[e.name,e.category].filter(Boolean).join(" · ")),...cv.credentials.map(e=>[e.name,e.issuer,e.issueDate].filter(Boolean).join(" · ")),...cv.hobbies.map(e=>[e.name,e.details].filter(Boolean).join(" · "))];
 return {title:cv.profile.name,company:"",name:cv.profile.name,email:cv.profile.email,text:parts.filter(Boolean).join("\n\n")};
}
export function importJob(value:unknown){
 const job=z.object({title:z.string().max(200),company:z.string().max(200),location:z.string().max(200),description:z.string().max(20000),criteria:z.string().max(10000),published_at:z.string().optional()}).parse(value);
 return {title:job.title,company:job.company,name:"",email:"",text:[job.title,job.company,job.location,job.description,job.criteria].filter(Boolean).join("\n\n"),publishedAt:job.published_at??null};
}
export type SharedImportPreview={title:string;company:string;name:string;email:string;text:string;publishedAt:string|null;fingerprint:string};
