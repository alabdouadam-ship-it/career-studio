import {createHmac,randomUUID,timingSafeEqual} from "node:crypto";
import {z} from "zod";
import {analyticsEvent,type AnalyticsEvent} from "./showcase-analytics.ts";
const schema=z.object({id:z.string().uuid(),profile:z.string().uuid(),event:analyticsEvent,expires:z.number().int()}).strict();
export function issueAudienceTicket(profile:string,event:AnalyticsEvent,key:string,now=Date.now()){
 const body=Buffer.from(JSON.stringify({id:randomUUID(),profile,event,expires:now+15*60*1000})).toString("base64url");return body+"."+createHmac("sha256",key).update("showcase-audience:"+body).digest("base64url");
}
export function readAudienceTicket(ticket:string,key:string,now=Date.now()){
 try{if(ticket.length>1000)return null;const [body,signature,extra]=ticket.split(".");if(extra||!body||!signature)return null;const expected=createHmac("sha256",key).update("showcase-audience:"+body).digest();const actual=Buffer.from(signature,"base64url");if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;const value=schema.parse(JSON.parse(Buffer.from(body,"base64url").toString()));return value.expires>now&&value.expires<=now+15*60*1000?value:null;}catch{return null;}
}
