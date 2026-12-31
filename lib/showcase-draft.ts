import {z} from "zod";
import {prepareDirectoryProfile,directoryBody} from "./directory.ts";
const section=directoryBody.shape.sections.element;
export const draftSection=section.extend({visible:z.boolean(),items:z.array(section.shape.items.unwrap().element.extend({visible:z.boolean()})).max(500).optional()});
export type DraftSection=z.infer<typeof draftSection>;
export const showcaseDraftSchema=z.object({revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),body:directoryBody.extend({title:z.string().max(200),displayName:z.string().max(200),contactEmail:z.string().max(200),contactPhone:z.string().max(40).optional(),linkedin:z.string().max(500).optional(),website:z.string().max(500)}),sections:z.array(draftSection).max(100)}).strict();
export function visibleDraftSections(sections:DraftSection[]){return sections.filter(s=>s.visible).map(s=>({heading:s.heading,text:s.text,...(s.items?{items:s.items.filter(i=>i.visible).map(i=>({heading:i.heading,text:i.text,...(i.company!==undefined?{company:i.company}:{}),...(i.location!==undefined?{location:i.location}:{}),...(i.startDate!==undefined?{startDate:i.startDate}:{}),...(i.endDate!==undefined?{endDate:i.endDate}:{}),...(i.skills?{skills:i.skills}:{})}))}:{})}));}

// CV visibility does not determine which records can be edited in the showcase.
export function prepareShowcaseDraft(data:Parameters<typeof prepareDirectoryProfile>[0]){
 const body=prepareDirectoryProfile({...data,experiences:data.experiences.map(e=>({...e,showOnCv:true}))});
 const sections:DraftSection[]=body.sections.map(s=>({...s,visible:true,items:s.items?.map((item,index)=>({...item,visible:s.heading!=="Expériences"||data.experiences[index]?.showOnCv!==false}))}));
 return {body:{...body,sections:visibleDraftSections(sections)},sections};
}
export function addShowcaseExperience(sections:DraftSection[],heading:string){
 const item={heading,text:"",company:"",location:"",startDate:"",endDate:"",skills:[] as string[],visible:true};
 const index=sections.findIndex(s=>s.heading==="Expériences");
 if(index<0)return [{heading:"Expériences",text:"",visible:true,items:[item]},...sections];
 return sections.map((s,i)=>i===index?{...s,visible:true,items:[item,...(s.items??[])]}:s);
}
