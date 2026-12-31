import {z} from "zod";
import {pointsSession,pointsDb,PointsError,pointFailure,checkOrigin} from "@/lib/points/server";
const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("mode"),open:z.boolean()}),
 z.object({action:z.literal("invite"),email:z.string().trim().toLowerCase().email().max(254)}),
 z.object({action:z.literal("remove"),email:z.string().trim().toLowerCase().email().max(254)})
]);
export async function GET(request:Request){try{
 if(!(await pointsSession()).admin)throw new PointsError("forbidden",403);
 const params=new URL(request.url).searchParams;
 const page=z.coerce.number().int().min(1).max(100000).parse(params.get("page")??1);
 const search=z.string().max(200).parse(params.get("q")??"");
 const {data,error}=await pointsDb().rpc("admin_registration_directory",{p_search:search,p_page:page});
 if(error)throw new PointsError("registration_unavailable",503);
 return Response.json(data,{headers:{"Cache-Control":"private, no-store"}});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);if(!(await pointsSession()).admin)throw new PointsError("forbidden",403);
 const parsed=input.safeParse(await request.json());if(!parsed.success)throw new PointsError("invalid_request",400);
 const item=parsed.data,db=pointsDb();
 const result=item.action==="mode"?await db.from("registration_settings").update({public_open:item.open,updated_at:new Date().toISOString()}).eq("id",true).select("id").single():item.action==="invite"?await db.from("private_signup_invitations").upsert({email:item.email,kind:"candidate"}):await db.from("private_signup_invitations").delete().eq("email",item.email);
 if(result.error)throw new PointsError("registration_unavailable",503);
 return Response.json({ok:true},{headers:{"Cache-Control":"no-store"}});
}catch(e){return pointFailure(e);}}
