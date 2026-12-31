import {registrationIsOpen} from "@/lib/registration";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import {cookies} from "next/headers";
import {pointsDb} from "@/lib/points/server";
import {enrollWithCompatibility} from "@/lib/auth-enrollment";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = process.env.SITE_URL || url.origin;
  const code = url.searchParams.get("code");
  // Supabase may reject signup before returning an OAuth code.
  if(url.searchParams.get("error_code")==="signup_disabled"){
    const response=NextResponse.redirect(new URL("/login?error=private#invitation",origin));
    response.cookies.delete("career-signin-kind");
    response.headers.set("Cache-Control","private, no-store");
    return response;
  }
  if (getSupabaseConfig() && code && !url.searchParams.has("error")) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const expected=(await cookies()).get("career-signin-kind")?.value;
      const {data:{user}}=await supabase.auth.getUser();
      if(!user||!expected||!["candidate","recruiter"].includes(expected)){
        await supabase.auth.signOut({scope:"local"});return NextResponse.redirect(new URL("/login?error=kind",origin));
      }
      // Existing members keep access. New members must be explicitly invited.
      const membership=await supabase.rpc("my_account_kind");
      if(membership.error){
        await supabase.auth.signOut({scope:"local"});
        return NextResponse.redirect(new URL("/login?error=configuration",origin));
      }
      if(!membership.data){
        let invited=await registrationIsOpen();
        try{
          if(!invited&&user.email&&user.email_confirmed_at){
            const result=await pointsDb().from("private_signup_invitations").select("email").eq("email",user.email.trim().toLowerCase()).eq("kind",expected).maybeSingle();
            invited=!result.error&&Boolean(result.data);
          }
        }catch{/* Fail closed when invitations cannot be verified. */}
        if(!invited){
          await supabase.auth.signOut({scope:"local"});
          const response=NextResponse.redirect(new URL("/login?error=private#invitation",origin));
          response.cookies.delete("career-signin-kind");
          response.headers.set("Cache-Control","private, no-store");
          return response;
        }
      }
      let enrolled:{data:unknown;error:unknown};
      try{enrolled=await enrollWithCompatibility(
        ()=>supabase.rpc("enroll_my_account_kind",{p_kind:expected}),
        process.env.SUPABASE_SERVICE_ROLE_KEY ? ()=>{
          console.warn("[auth] Session enrollment migration missing; using legacy server enrollment. Apply 20261024090000_session_account_enrollment.sql.");
          return pointsDb().rpc("enroll_account_kind",{p_user:user.id,p_kind:expected});
        } : undefined,
      );}
      catch{
        console.error("[auth] Account enrollment unavailable. Check Supabase connectivity and the session enrollment migration.");
        enrolled={data:null,error:true};
      }
      if(enrolled.error||enrolled.data!==expected){
        if(enrolled.error){
          const failure=enrolled.error as {code?:unknown};
          const code=typeof failure.code==="string"&&/^[A-Z0-9_]{1,30}$/.test(failure.code)?failure.code:"unavailable";
          console.error("[auth] Account enrollment failed", {code, hint:"Check the session enrollment migration and verified account session."});
        }
        await supabase.auth.signOut({scope:"local"});
        const response=NextResponse.redirect(new URL(`/login?error=${enrolled.error?"configuration":"account_kind"}`,origin));response.cookies.delete("career-signin-kind");return response;
      }
      const nextCookie = (await cookies()).get("career-signin-next")?.value;
      const safeNext = nextCookie && nextCookie.startsWith("/exchanges") && !nextCookie.startsWith("//") && !nextCookie.includes("\\") && nextCookie.length <= 500 ? nextCookie : null;
      const response = NextResponse.redirect(new URL(safeNext ?? (expected==="recruiter"?"/recruiter":"/"), origin));
      response.cookies.delete("career-signin-kind");
      response.cookies.delete("career-signin-next");
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
  }
  const response = NextResponse.redirect(new URL("/login?error=callback", origin));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
