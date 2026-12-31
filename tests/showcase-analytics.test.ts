import test from "node:test";
import assert from "node:assert/strict";
import {audienceReport,ignoreAudience,type AudienceRow} from "../lib/showcase-analytics.ts";
import {issueAudienceTicket,readAudienceTicket} from "../lib/showcase-analytics-ticket.ts";
const profile="11111111-1111-4111-8111-111111111111";
test("tickets cannot be modified, replayed after expiry or reused for another event",()=>{
 const ticket=issueAudienceTicket(profile,"view","test-secret",1000);
 assert.equal(readAudienceTicket(ticket,"test-secret",1001)?.event,"view");
 assert.equal(readAudienceTicket(ticket,"other-secret",1001),null);
 assert.equal(readAudienceTicket(ticket,"test-secret",901000),null);
 const [body,signature]=ticket.split(".");const payload=JSON.parse(Buffer.from(body,"base64url").toString());payload.event="pdf";
 assert.equal(readAudienceTicket(Buffer.from(JSON.stringify(payload)).toString("base64url")+"."+signature,"test-secret",1001),null);
 assert.equal(readAudienceTicket(ticket+".extra","test-secret",1001),null);
 assert.notEqual(issueAudienceTicket(profile,"view","test-secret"),issueAudienceTicket(profile,"view","test-secret"));
});
test("aggregates hide sparse locations before returning to the browser",()=>{
 const row=(city:string,count:number,extra:Partial<AudienceRow>={}):AudienceRow=>({day:"2026-10-15",event:"view",country:"FR",region:"Centre",city,count,...extra});
 const report=audienceReport([row("Tours",5),row("Small town",1),row("Small town 2",1,{country:"BE"}),row("",3,{event:"pdf"})]);
 assert.equal(report.totals.view,7);assert.equal(report.totals.pdf,3);assert.equal(report.days[0].views,7);
 assert.ok(report.locations.some(l=>l.label.includes("Tours")));
 assert.doesNotMatch(JSON.stringify(report),/Small town|BE/);
 assert.ok(report.locations.some(l=>l.label==="unknown"&&l.views===2));
});
test("empty statistics and bot/privacy signals are handled without user identifiers",()=>{
 assert.deepEqual(audienceReport([]).totals,{view:0,pdf:0,message:0,booking:0});
 for(const headers of [new Headers({dnt:"1"}),new Headers({"sec-gpc":"1"}),new Headers({"user-agent":"Googlebot"}),new Headers({"user-agent":"WhatsApp preview"})])assert.equal(ignoreAudience(headers),true);
 assert.equal(ignoreAudience(new Headers({"user-agent":"Mozilla/5.0"})),false);
});


import {audienceResponseSchema,buildAudienceResponse} from "../lib/showcase-analytics.ts";
test("API response retains daily series separately from the selected period with recorded visits",()=>{
 for(const periodDays of [7,30,90]){
  const response=buildAudienceResponse([{day:"2026-10-15",event:"view",country:"",region:"",city:"",count:2}],{enabled:true,geoConfigured:false,periodDays});
  const received=audienceResponseSchema.parse(JSON.parse(JSON.stringify(response)));
  assert.equal(received.periodDays,periodDays);
  assert.deepEqual(received.days.map(day=>day.views),[2]);
  assert.equal(received.totals.view,2);
 }
});
test("malformed or old API responses are rejected before they reach the chart",()=>{
 const valid=buildAudienceResponse([],{enabled:false,geoConfigured:false,periodDays:30});
 assert.deepEqual(valid.days,[]);
 for(const bad of [{...valid,days:30},{...valid,totals:null},{...valid,days:null},{...valid,locations:{}},{error:"unavailable"}]){
  assert.equal(audienceResponseSchema.safeParse(bad).success,false);
 }
});


import {trustedShowcaseIp,ipCaptureEnabled} from "../lib/showcase-ip.ts";
test("IP collection needs both flags and respects an optional end date",()=>{
 const now=Date.parse("2026-10-15T12:00:00Z");
 const env={SHOWCASE_ANALYTICS_ENABLED:"true",SHOWCASE_IP_CAPTURE_ENABLED:"true",SHOWCASE_IP_CAPTURE_UNTIL:"2026-10-16T12:00:00Z"};
 assert.equal(ipCaptureEnabled(env,now),true);
 assert.equal(ipCaptureEnabled({...env,SHOWCASE_IP_CAPTURE_UNTIL:""},now),true);
 for(const override of [{SHOWCASE_ANALYTICS_ENABLED:"false"},{SHOWCASE_IP_CAPTURE_ENABLED:"false"},{SHOWCASE_IP_CAPTURE_UNTIL:"2026-10-15T12:00:00Z"},{SHOWCASE_IP_CAPTURE_UNTIL:"invalid"},{SHOWCASE_IP_CAPTURE_UNTIL:"2026-10-16"}])assert.equal(ipCaptureEnabled({...env,...override},now),false);
});
test("IP extraction never falls back to arbitrary headers and validates IPv4 and IPv6",()=>{
 const h=new Headers({"x-forwarded-for":"spoofed, 203.0.113.10", "x-real-ip":"198.51.100.1"});
 assert.equal(trustedShowcaseIp(h,{}),null);
 const env={SHOWCASE_GEOIP_HEADER:"x-forwarded-for",SHOWCASE_GEOIP_INDEX:"1"};
 assert.equal(trustedShowcaseIp(h,env),"203.0.113.10");
 for(const index of ["","-1","3","1.5","wrong"])assert.equal(trustedShowcaseIp(h,{...env,SHOWCASE_GEOIP_INDEX:index}),null);
 for(const ip of ["invalid","203.0.113.1:80","203.0.113.0/24"]){assert.equal(trustedShowcaseIp(new Headers({"x-forwarded-for":ip}),{...env,SHOWCASE_GEOIP_INDEX:"0"}),null);}
 assert.equal(trustedShowcaseIp(new Headers({"x-forwarded-for":"2001:db8::1"}),{...env,SHOWCASE_GEOIP_INDEX:"0"}),"2001:db8::1");
});
