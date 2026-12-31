import {z} from "zod";
import {checkOrigin,pointsDb,pointsSession,PointsError,pointFailure} from "@/lib/points/server";
import {budgetSettingsSchema} from "@/lib/ai/budget-config";
const json=(body:unknown)=>Response.json(body,{headers:{"Cache-Control":"private, no-store"}});
export async function GET(){try{
  if(!(await pointsSession()).admin)throw new PointsError("forbidden",403);
  const db=pointsDb();const month=new Date().toISOString().slice(0,7)+"-01";
  const [policy,months,overrides,unpriced,audit]=await Promise.all([
    db.from("ai_financial_policy").select("settings,updated_at").eq("id",true).single(),
    db.from("ai_budget_months").select("*").order("month",{ascending:false}).limit(12),
    db.from("ai_budget_overrides").select("*").order("updated_at",{ascending:false}),
    db.from("ai_budget_unpriced").select("*").eq("month",month),
    db.from("admin_settings_actions").select("id,kind,summary,created_at").in("kind",["ai_budget","ai_budget_automatic","ai_allowance"]).order("id",{ascending:false}).limit(50),
  ]);
  if([policy,months,overrides,unpriced,audit].some(r=>r.error))throw new PointsError("budget_unavailable");
  return json({policy:{settings:budgetSettingsSchema.parse(policy.data!.settings),version:policy.data!.updated_at},month,months:months.data,overrides:overrides.data,unpriced:unpriced.data,audit:audit.data});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
  checkOrigin(request);const session=await pointsSession();if(!session.admin)throw new PointsError("forbidden",403);
  const raw=await request.text();if(raw.length>64000)throw new PointsError("invalid_request",400);
  const common={version:z.string().datetime({offset:true}),reason:z.string().trim().min(3).max(300)};
  const parsed=z.discriminatedUnion("kind",[
    z.object({...common,kind:z.literal("settings"),settings:budgetSettingsSchema,confirmAutomatic:z.boolean()}),
    z.object({...common,kind:z.literal("user"),userId:z.string().uuid(),mode:z.enum(["allow","deny","inherit"])}),
  ]).safeParse(JSON.parse(raw));
  if(!parsed.success)throw new PointsError("invalid_request",400);const p=parsed.data;
  if(p.kind==="settings"&&p.settings.mode==="automatic"&&!p.confirmAutomatic)throw new PointsError("confirmation_required",400);
  const {error}=await pointsDb().rpc("admin_budget_update",{p_actor:session.user.id,p_version:p.version,p_reason:p.reason,
    p_settings:p.kind==="settings"?p.settings:null,p_user:p.kind==="user"?p.userId:null,p_override:p.kind==="user"?p.mode:null});
  if(error)throw new PointsError(error.code==="40001"?"settings_changed":"budget_unavailable",409);
  return json({ok:true});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
