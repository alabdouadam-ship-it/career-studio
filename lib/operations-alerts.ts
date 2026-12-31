export type Capacity={id:string;name:string;rpm:number;tpm:number;rpd:number;concurrency:number;limits:{rpm:number;tpm:number;rpd:number;concurrency:number}};
export function capacityWarnings(groups:Capacity[],threshold:number){
 return groups.flatMap(g=>(['rpm','tpm','rpd','concurrency'] as const).filter(metric=>g.limits[metric]>0&&g[metric]/g.limits[metric]*100>=threshold).map(metric=>({group:g.id,name:g.name,metric,used:g[metric],limit:g.limits[metric]})));
}
export function highErrorRate(success:number,failed:number,threshold:number){const finished=success+failed;return finished>=5&&failed/finished*100>=threshold;}
