import {z} from "zod";
export const analyticsEvent=z.enum(["view","pdf","message","booking"]);
export type AnalyticsEvent=z.infer<typeof analyticsEvent>;
export type AudienceRow={day:string;event:AnalyticsEvent;country:string;region:string;city:string;count:number};
export function audienceReport(rows:AudienceRow[]){
 const totals={view:0,pdf:0,message:0,booking:0};const days=new Map<string,number>();const locations=new Map<string,number>();
 for(const row of rows){totals[row.event]+=Number(row.count);if(row.event!=="view")continue;days.set(row.day,(days.get(row.day)??0)+Number(row.count));}
 // Suppress sparse locations, including their labels, before returning any data to the owner.
 const cityTotals=new Map<string,number>();for(const r of rows.filter(r=>r.event==="view")){const k=JSON.stringify([r.country,r.region,r.city]);cityTotals.set(k,(cityTotals.get(k)??0)+Number(r.count));}
 for(const [key,count] of cityTotals){const [country,region,city]=JSON.parse(key) as string[];const label=count>=5&&city?[city,region,country].filter(Boolean).join(" · "):country||"unknown";locations.set(label,(locations.get(label)??0)+count);}
 const safeLocations=new Map<string,number>();for(const [label,count] of locations){const safe=count>=5?label:"unknown";safeLocations.set(safe,(safeLocations.get(safe)??0)+count);}
 return {totals,days:[...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,views])=>({day,views})),locations:[...safeLocations].map(([label,views])=>({label,views})).sort((a,b)=>b.views-a.views)};
}
export function ignoreAudience(headers:Headers){return headers.get("dnt")==="1"||headers.get("sec-gpc")==="1"||/bot|crawler|spider|preview|facebookexternalhit|slack|whatsapp|headless/i.test(headers.get("user-agent")??"");}

const audienceCount=z.number().int().nonnegative().finite();
export const audienceResponseSchema=z.object({
 totals:z.object({view:audienceCount,pdf:audienceCount,message:audienceCount,booking:audienceCount}),
 days:z.array(z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),views:audienceCount})).max(90),
 locations:z.array(z.object({label:z.string(),views:audienceCount})),
 enabled:z.boolean(),geoConfigured:z.boolean(),periodDays:z.union([z.literal(7),z.literal(30),z.literal(90)])
});
export type AudienceResponse=z.infer<typeof audienceResponseSchema>;
export function buildAudienceResponse(rows:AudienceRow[],options:{enabled:boolean;geoConfigured:boolean;periodDays:number}):AudienceResponse{
 return audienceResponseSchema.parse({...audienceReport(rows),...options});
}
