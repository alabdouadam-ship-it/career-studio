// Calendar month, clamped at month end; indicative deadline, not business-day rules.
export function requestDeadline(createdAt:string,kind:string):string {
 const date=new Date(createdAt);
 if(kind==='support'){date.setUTCDate(date.getUTCDate()+7);return date.toISOString();}
 const day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+1);
 const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(day,last));return date.toISOString();
}
