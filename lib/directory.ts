import {z} from "zod";
import type {CareerData} from "./career/types.ts";
export const compensationSchema=z.discriminatedUnion("mode",[
 z.object({mode:z.literal("fixed"),amount:z.number().positive().max(1e9),currency:z.enum(["EUR","USD","GBP","CHF","CAD"]),period:z.enum(["year","month","day","hour"]),basis:z.enum(["gross","net"])}).strict(),
 z.object({mode:z.literal("range"),amount:z.number().positive().max(1e9),maximum:z.number().positive().max(1e9),currency:z.enum(["EUR","USD","GBP","CHF","CAD"]),period:z.enum(["year","month","day","hour"]),basis:z.enum(["gross","net"])}).strict()
]).refine(v=>v.mode!=="range"||v.maximum>=v.amount,{message:"Maximum must be at least the minimum"});
export function compensationText(v:z.infer<typeof compensationSchema>|null|undefined,fr=true){if(!v)return "";const period=fr?{year:"an",month:"mois",day:"jour",hour:"heure"}:{year:"year",month:"month",day:"day",hour:"hour"};return `${v.amount}${v.mode==="range"?" – "+v.maximum:""} ${v.currency} / ${period[v.period]} · ${v.basis==="gross"?(fr?"brut":"gross"):"net"}`;}
export const showcaseAppearanceSchema=z.object({
 template:z.enum(["classic","modern","minimal"]),
 accent:z.enum(["forest","cobalt","slate","burgundy","amber"]),
}).strict();
export const directoryBody=z.object({
 drivingLicense:z.string().trim().max(80).optional(),
 title:z.string().trim().min(2).max(200),displayName:z.string().trim().min(1).max(200),
 location:z.string().trim().max(200),summary:z.string().trim().max(4000),
 compensation:compensationSchema.nullable().optional(),
 attachment:z.object({kind:z.enum(["cv","job"]),token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().nullable().default(null),
 sections:z.array(z.object({heading:z.string().trim().min(1).max(300),text:z.string().trim().max(8000),items:z.array(z.object({heading:z.string().max(300),text:z.string().max(8000),company:z.string().max(200).optional(),location:z.string().max(200).optional(),startDate:z.string().max(60).optional(),endDate:z.string().max(60).optional(),skills:z.array(z.string().max(120)).max(500).optional()}).strict()).max(500).optional()}).strict()).max(100),
 contactEmail:z.union([z.literal(""),z.string().email().max(200)]),
 contactPhone:z.string().trim().max(40).refine(v=>v===""||(/^[+0-9(). \-]+$/.test(v)&&v.replace(/\D/g,"").length>=5)).optional(),
 linkedin:z.union([z.literal(""),z.string().url().max(500).refine(v=>/^https:\/\/([a-z0-9-]+\.)*linkedin\.com([/?#]|$)/i.test(v))]).optional(),
 website:z.union([z.literal(""),z.string().url().max(500).refine(v=>/^https?:\/\//i.test(v))]),
 appearance:showcaseAppearanceSchema.optional(),
 neutralSocialPreview:z.boolean().optional(),
}).strict();
export type DirectoryBody=z.infer<typeof directoryBody>;
export type DirectoryEntry={id:string;kind:"profile"|"job";job_id:string|null;body:DirectoryBody;active:boolean;external_enabled?:boolean;share_token?:string;revision:number;updated_at:string};
export const emptyDirectoryBody:DirectoryBody={title:"",displayName:"",location:"",summary:"",sections:[],attachment:null,contactEmail:"",contactPhone:"",linkedin:"",website:""};
export const directoryMutation=z.discriminatedUnion("action",[
 z.object({action:z.literal("publish"),id:z.string().uuid(),revision:z.number().int().min(0),jobId:z.string().uuid().nullable(),body:directoryBody,consent:z.literal(true),externalConsent:z.literal(true)}).strict(),
 z.object({action:z.literal("withdraw"),id:z.string().uuid(),revision:z.number().int().positive()}).strict(),
]);
// Explicit projection: source imports, notes, contact fields and metadata never enter suggestions.
export function profileSuggestions(data:CareerData){
 return [
 ...data.experiences.filter(e=>e.showOnCv!==false).map(e=>({heading:e.role,text:[e.company,e.location,[e.startDate,e.current?"â€¦":e.endDate].filter(Boolean).join(" â€” "),e.description].filter(Boolean).join("\n")})),
 ...data.education.map(e=>({heading:e.qualification,text:[e.institution,e.location,[e.startDate,e.endDate].filter(Boolean).join(" â€” "),e.details].filter(Boolean).join("\n")})),
 ...data.skills.map(e=>({heading:e.name,text:e.category||e.name})),
 ...data.credentials.map(e=>({heading:e.name,text:[e.issuer,e.issueDate].filter(Boolean).join(" Â· ")||e.name})),
 ...data.hobbies.filter(e=>e.showOnCv).map(e=>({heading:e.name,text:e.details||e.name})),
 ].filter(e=>e.heading.trim()&&e.text.trim()).map(e=>({heading:e.heading.slice(0,300),text:e.text.slice(0,8000)}));
}
export function directoryText(body:DirectoryBody){return [body.title,body.displayName,body.location,body.drivingLicense?"Permis de conduire : "+body.drivingLicense:"",body.summary,compensationText(body.compensation),...body.sections.map(s=>s.heading+"\n"+s.text+(s.items?"\n"+s.items.map(i=>i.heading+"\n"+directoryItemText(i)).join("\n\n"):""))].filter(Boolean).join("\n\n");}

/** Prepare a reviewable copy, never a publication. Contact details stay opt-in. */
export function prepareDirectoryProfile(data:CareerData):DirectoryBody {
 const section=(heading:string,items:NonNullable<DirectoryBody["sections"][number]["items"]>)=>({heading,text:"",items});
 const sections=[
 section("Expériences",data.experiences.filter(e=>e.showOnCv!==false).map(e=>({heading:e.role,text:e.description,company:e.company,location:e.location,startDate:e.startDate,endDate:e.current?"Aujourd’hui":e.endDate,skills:e.skills??[]}))),
 section("Formations",data.education.map(e=>({heading:e.qualification,text:[e.institution,e.location,[e.startDate,e.endDate].filter(Boolean).join(" — "),e.details].filter(Boolean).join("\n")}))),
 section("Compétences",data.skills.map(e=>({heading:e.name,text:e.category}))),
 section("Certifications",data.credentials.map(e=>({heading:e.name,text:[e.issuer,e.issueDate].filter(Boolean).join(" · ")}))),
 section("Loisirs et centres d’intérêt",data.hobbies.map(e=>({heading:e.name,text:e.details}))),
 ].filter(s=>s.items.length);

 return {...emptyDirectoryBody,drivingLicense:data.profile.drivingLicense??"",title:data.profile.title.slice(0,200),displayName:data.profile.name.slice(0,200),location:data.profile.location.slice(0,200),summary:data.profile.summary.slice(0,4000),sections:sections.slice(0,100)};
}

export function directoryItemText(item:{text:string;company?:string;location?:string;startDate?:string;endDate?:string;skills?:string[]}){return [item.company,item.location,[item.startDate,item.endDate].filter(Boolean).join(" — "),item.text,item.skills?.join(" · ")].filter(Boolean).join("\n");}
