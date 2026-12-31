import { checkOrigin, pointsDb, pointsSession, PointsError, pointFailure } from "@/lib/points/server";
import { runPurge } from "@/lib/purge-runner";
import { z } from "zod";
export async function POST(request: Request) {
 try {
  checkOrigin(request); if (!(await pointsSession()).admin) throw new PointsError("forbidden",403);
  if (process.env.ACCOUNT_PURGE_ENABLED !== "true") return Response.json({ mode:"disabled" },{status:409});
  const raw=await request.text(); if(raw.length>1000)throw new PointsError("invalid",400);
  const body=z.object({ ids:z.array(z.string().uuid()).max(10), confirm:z.literal("DELETE") }).strict().parse(JSON.parse(raw));
  const db=pointsDb();
  const result=await runPurge(true,body.ids,{
   async claim(id){const r=await db.rpc("claim_account_purge",{p_user:id});if(r.error)throw Error();return r.data;},
   async deleteUser(id){const r=await db.auth.admin.deleteUser(id,false);if(r.error)throw Error();},
   async completed(id){const r=await db.from("purge_jobs").select("state").eq("user_id",id).maybeSingle();if(r.error)throw Error();return r.data?.state==="completed";},
   async fail(id,claim){const r=await db.rpc("fail_account_purge",{p_user:id,p_claim:claim,p_code:"auth_delete_failed"});if(r.error)throw Error();},
   async expire(){const r=await db.rpc("expire_purge_archives");if(r.error)throw Error();return r.data;}
  });
  return Response.json(result,{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return pointFailure(e instanceof z.ZodError||e instanceof SyntaxError?new PointsError("invalid",400):e);}
}
