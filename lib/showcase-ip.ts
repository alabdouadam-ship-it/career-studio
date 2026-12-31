import {isIP} from "node:net";
export function trustedShowcaseIp(headers:Headers,env:Record<string,string|undefined>){
 const header=env.SHOWCASE_GEOIP_HEADER;const raw=env.SHOWCASE_GEOIP_INDEX;
 if(!header||!raw||!/^\d+$/.test(raw))return null;
 const ip=headers.get(header)?.split(",")[Number(raw)]?.trim();
 return ip&&isIP(ip)?ip:null;
}
export function ipCaptureEnabled(env:Record<string,string|undefined>,now=Date.now()){
 const until=env.SHOWCASE_IP_CAPTURE_UNTIL;
 return env.SHOWCASE_ANALYTICS_ENABLED==="true"&&env.SHOWCASE_IP_CAPTURE_ENABLED==="true"&&(!until||(/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(until)&&Number.isFinite(Date.parse(until))&&Date.parse(until)>now));
}
