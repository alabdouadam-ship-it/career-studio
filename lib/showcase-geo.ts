import "server-only";
import {open,type CityResponse,type Reader} from "maxmind";
import {trustedShowcaseIp} from "./showcase-ip";
let reader:Promise<Reader<CityResponse>>|undefined;
export async function showcaseGeo(headers:Headers){
 const empty={country:"",region:"",city:""};const path=process.env.SHOWCASE_GEOIP_PATH;
 // Explicit proxy configuration only: never trust an arbitrary client header by default.
 if(!path)return empty;
 const ip=trustedShowcaseIp(headers,process.env);if(!ip)return empty;
 try{reader??=open<CityResponse>(path,{cache:{max:0}});const record=(await reader).get(ip);return {country:(record?.country?.iso_code??"").slice(0,2),region:(record?.subdivisions?.[0]?.names?.fr??record?.subdivisions?.[0]?.names?.en??"").slice(0,100),city:(record?.city?.names?.fr??record?.city?.names?.en??"").slice(0,100)};}catch{reader=undefined;return empty;}
}
