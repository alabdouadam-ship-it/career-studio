import { timingSafeEqual } from "node:crypto";
import { pointsDb } from "@/lib/points/server";
// Intended for a daily authenticated scheduler. It only expires closed archives.
export async function POST(request: Request) {
 const secret=process.env.PURGE_SCHEDULER_SECRET;
 const supplied=Buffer.from(request.headers.get("authorization")??"");
 const expected=Buffer.from(`Bearer ${secret??""}`);
 if(!secret||secret.length<32||supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return new Response(null,{status:401});
 if(process.env.ACCOUNT_PURGE_ENABLED!=="true")return Response.json({mode:"disabled"},{status:409});
 try { const {data,error}=await pointsDb().rpc("expire_purge_archives");if(error)throw Error();return Response.json({expired:data},{headers:{"Cache-Control":"no-store"}}); }
 catch{return Response.json({error:"unavailable"},{status:503});}
}
