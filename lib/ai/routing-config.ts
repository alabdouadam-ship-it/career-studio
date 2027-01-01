import { z } from "zod";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/);
const provider = z.enum(["gemini","openai","anthropic","openrouter","mistral","compatible"]);
export const textTasks = ["interview_report","recruiter_draft_job","recruiter_match_cv","prepare_interview","generate_letter","rewrite_cv","analyze_job","extract_profile","name_application","structure_experience","contextualize_transcript","review_experience"] as const;
const tasks = z.enum(["*", ...textTasks]);
export const routingSchema = z.object({
  attempts: z.number().int().min(1).max(5).default(3),
  deadlineMs: z.number().int().min(5000).max(180000).default(90000),
  groups: z.array(z.object({id, name:z.string().min(1).max(100), rpm:z.number().int().min(1).max(100000), tpm:z.number().int().min(1).max(1000000000), rpd:z.number().int().min(1).max(10000000), concurrency:z.number().int().min(1).max(1000)}).strict()).max(50),
  keys: z.array(z.object({id, name:z.string().min(1).max(100), provider, secretEnv:z.string().regex(/^AI_KEY_[A-Z0-9_]{1,70}$/), groups:z.array(id).min(1).max(10), enabled:z.boolean()}).strict()).max(30),
  targets:z.array(z.object({id, provider, model:z.string().min(1).max(150), kind:z.enum(["text","audio"]), tasks:z.array(tasks).min(1).default(["*"]), keyIds:z.array(id).min(1).max(30), groups:z.array(id).max(10), priority:z.number().int().min(0).max(100), weight:z.number().int().min(1).max(100), timeoutMs:z.number().int().min(1000).max(120000), enabled:z.boolean(), maxOutputTokens:z.number().int().min(256).max(32768).optional(), baseUrl:z.string().url().optional(), label:z.string().min(1).max(100).optional()}).strict()).max(40),
}).strict().superRefine((config,ctx)=>{
  for(const list of [config.groups,config.keys,config.targets]) if(new Set(list.map(x=>x.id)).size!==list.length)ctx.addIssue({code:"custom",message:"Duplicate identifier"});
  if(new Set(config.keys.map(k=>k.secretEnv)).size!==config.keys.length)ctx.addIssue({code:"custom",message:"Each secret reference must identify one credential"});
  const groups=new Set(config.groups.map(g=>g.id));
  for(const item of [...config.keys,...config.targets])for(const group of item.groups)if(!groups.has(group))ctx.addIssue({code:"custom",message:`Unknown quota group: ${group}`});
  for(const target of config.targets){
    for(const key of target.keyIds)if(!config.keys.some(k=>k.id===key&&k.provider===target.provider))ctx.addIssue({code:"custom",message:`Invalid key for target: ${target.id}`});
    if(target.kind==="audio"&&!["gemini","openai","compatible"].includes(target.provider))ctx.addIssue({code:"custom",message:"Unsupported audio provider"});
    if(target.provider==="compatible"){
      try{const url=new URL(target.baseUrl??"");if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||!target.label)throw new Error();}
      catch{ctx.addIssue({code:"custom",message:"Compatible providers need an HTTPS base URL and a public label"});}
    }else if(target.provider==="mistral"&&target.baseUrl){
      try{const url=new URL(target.baseUrl);if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash)throw new Error();}
      catch{ctx.addIssue({code:"custom",message:"Mistral custom endpoints must be valid HTTPS URLs"});}
    }else if(target.baseUrl)ctx.addIssue({code:"custom",message:"Custom endpoints are only supported for compatible providers"});
  }
});
export type RoutingConfig = z.infer<typeof routingSchema>;
export type Target = RoutingConfig["targets"][number];
/** A target ceiling can lower a task's allowance, never increase it. */
export function targetOutputLimit(taskLimit:number,target:Target):number {
  return Math.min(taskLimit,target.maxOutputTokens??taskLimit);
}

export function routingReadiness(config:RoutingConfig,env:Record<string,string|undefined>){
  return [...textTasks,"transcribe" as const].map(task=>{
    const available=candidates(config,env,task==="transcribe"?"audio":"text",task,0);
    const targets=config.targets.filter(t=>available.some(c=>c.targetId===t.id)).sort((a,b)=>a.priority-b.priority);
    // Different models or sibling keys are not independent providers.
    const providers=new Set(targets.map(t=>t.provider==="compatible"?new URL(t.baseUrl!).origin:t.provider));
    return {task,targets:targets.map(t=>({id:t.id,label:t.label??t.provider,model:t.model,priority:t.priority,maxOutputTokens:t.maxOutputTokens??null})),
      status:targets.length===0?"missing" as const:providers.size>1&&config.attempts>1?"configured_with_alternative" as const:"configured" as const};
  });
}
export type Candidate = { id:string;keyId:string;targetId:string;provider:string;groupIds:string[];priority:number;weight:number;tokens:number;leaseSeconds:number };
export function candidates(config:RoutingConfig,env:Record<string,string|undefined>,kind:"text"|"audio",task:string,tokens:number): Candidate[]{
  return config.targets.filter(t=>t.enabled&&t.kind===kind&&(kind==="audio"||t.tasks.includes("*")||t.tasks.includes(task as "*"))).flatMap(target=>target.keyIds.flatMap(id=>{
    const key=config.keys.find(k=>k.id===id)!;
    if(!key.enabled||!env[key.secretEnv]?.trim())return [];
    return [{id:`${target.id}:${id}`,keyId:id,targetId:target.id,provider:target.provider,groupIds:[...new Set([...target.groups,...key.groups])],priority:target.priority,weight:target.weight,tokens,leaseSeconds:Math.ceil(target.timeoutMs/1000)+15}];
  }));
}
export function retrySeconds(value:string|null,now=Date.now()):number{
  const seconds=value&&/^\d+(\.\d+)?$/.test(value)?Number(value):value?(Date.parse(value)-now)/1000:NaN;
  return Number.isFinite(seconds)?Math.max(1,Math.min(86400,Math.ceil(seconds))):60;
}
export const routingExample:RoutingConfig={attempts:3,deadlineMs:90000,groups:[
  {id:"gemini-project",name:"Gemini — projet commun",rpm:15,tpm:250000,rpd:500,concurrency:3},
  {id:"openai-project",name:"OpenAI — à ajuster aux quotas réels",rpm:15,tpm:250000,rpd:500,concurrency:3},
],keys:[
  {id:"gemini-a",name:"Gemini A",provider:"gemini",secretEnv:"AI_KEY_GEMINI_A",groups:["gemini-project"],enabled:true},
  {id:"gemini-b",name:"Gemini B",provider:"gemini",secretEnv:"AI_KEY_GEMINI_B",groups:["gemini-project"],enabled:true},
  {id:"openai-a",name:"OpenAI A",provider:"openai",secretEnv:"AI_KEY_OPENAI_A",groups:["openai-project"],enabled:true},
],targets:[
  {id:"gemini-text",provider:"gemini",model:"gemini-3.1-flash-lite",kind:"text",tasks:["*"],keyIds:["gemini-a","gemini-b"],groups:[],priority:0,weight:1,timeoutMs:45000,enabled:true},
  {id:"openai-text",provider:"openai",model:"gpt-5.4-mini",kind:"text",tasks:["*"],keyIds:["openai-a"],groups:[],priority:1,weight:1,timeoutMs:45000,enabled:true},
  {id:"gemini-audio",provider:"gemini",model:"gemini-3.5-flash-lite",kind:"audio",tasks:["*"],keyIds:["gemini-a","gemini-b"],groups:[],priority:0,weight:1,timeoutMs:60000,enabled:true},
  {id:"openai-audio",provider:"openai",model:"gpt-4o-mini-transcribe",kind:"audio",tasks:["*"],keyIds:["openai-a"],groups:[],priority:1,weight:1,timeoutMs:60000,enabled:true},
]};
