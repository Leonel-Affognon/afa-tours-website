import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const allowedOrigins = new Set(["https://afatoursinnovant.com", "https://www.afatoursinnovant.com", "https://leonel-affognon.github.io"]);
const ADMIN_URL = "https://afatoursinnovant.com/admin.html";
const corsFor = (origin:string|null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://afatoursinnovant.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
});
const reply = (status:number, body:Record<string,unknown>, origin:string|null) =>
  new Response(JSON.stringify(body), {status, headers:corsFor(origin)});
Deno.serve(async (req:Request) => {
  const origin=req.headers.get("Origin");
  if(origin && !allowedOrigins.has(origin)) return reply(403,{error:"Origine non autorisée."},origin);
  if(req.method==="OPTIONS") return new Response("ok",{headers:corsFor(origin)});
  if(req.method!=="POST") return reply(405,{error:"Method not allowed"},origin);
  const authorization=req.headers.get("Authorization")||"";
  const token=authorization.startsWith("Bearer ")?authorization.slice(7).trim():authorization.trim();
  if(!token) return reply(401,{error:"Session requise."},origin);
  const url=Deno.env.get("SUPABASE_URL")!;
  const publishable=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}").default;
  const secret=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default;
  if(!url||!publishable||!secret) return reply(500,{error:"Configuration serveur indisponible."},origin);
  const userClient=createClient(url,publishable,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await userClient.auth.getUser(token);
  if(userError||!user) return reply(401,{error:"Session invalide."},origin);
  let claims:any;
  try { claims=JSON.parse(atob(token.split(".")[1])); } catch { return reply(401,{error:"Jeton invalide."},origin); }
  if(claims.aal!=="aal2") return reply(403,{error:"Une vérification MFA est obligatoire."},origin);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:owner,error:ownerError}=await admin.from("admin_users").select("role").eq("user_id",user.id).maybeSingle();
  if(ownerError||owner?.role!=="owner") return reply(403,{error:"Réservé au propriétaire."},origin);
  const contentType=req.headers.get("Content-Type")||"";
  if(!contentType.toLowerCase().includes("application/json")) return reply(415,{error:"Format de requête non accepté."},origin);
  const declaredLength=Number(req.headers.get("Content-Length")||"0");
  if(declaredLength>8192) return reply(413,{error:"Requête trop volumineuse."},origin);
  const rawBody=await req.text();
  if(rawBody.length>8192) return reply(413,{error:"Requête trop volumineuse."},origin);
  let body:any;
  try { body=JSON.parse(rawBody); } catch { return reply(400,{error:"Corps JSON invalide."},origin); }
  if(!body || typeof body!=="object" || Array.isArray(body)) return reply(400,{error:"Requête invalide."},origin);
  const action=body?.action;
  if(action==="list"){
    const {data:members,error}=await admin.from("admin_users").select("user_id,role,created_at").order("created_at");
    if(error) return reply(500,{error:"Impossible de charger l'équipe."},origin);
    const {data:users,error:userListError}=await admin.auth.admin.listUsers({page:1,perPage:1000});
    if(userListError) return reply(500,{error:"Impossible de lire les comptes."},origin);
    const byId=new Map((users.users||[]).map((u:any)=>[u.id,u.email||""]));
    return reply(200,{success:true,members:(members||[]).map((m:any)=>({...m,email:byId.get(m.user_id)||"Email indisponible"}))},origin);
  }
  if(action==="invite"){
    const email=String(body.email||"").trim().toLowerCase();
    const role=String(body.role||"");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!["admin","editor"].includes(role))
      return reply(400,{error:"Adresse email ou rôle invalide."},origin);
    const {data:invited,error:inviteError}=await admin.auth.admin.inviteUserByEmail(email,{redirectTo:ADMIN_URL});
    if(inviteError||!invited.user) return reply(400,{error:"Invitation impossible."},origin);
    const {error:insertError}=await admin.from("admin_users").insert({user_id:invited.user.id,role});
    if(insertError){await admin.auth.admin.deleteUser(invited.user.id);return reply(500,{error:"Invitation créée mais attribution du rôle impossible."},origin);}
    return reply(200,{success:true,message:"Invitation envoyée."},origin);
  }
  const target=String(body.user_id||"");
  if(!target||target===user.id) return reply(400,{error:"Action impossible sur ce compte."},origin);
  const {data:targetRole}=await admin.from("admin_users").select("role").eq("user_id",target).maybeSingle();
  if(!targetRole) return reply(404,{error:"Membre introuvable."},origin);
  if(action==="role"){
    const role=String(body.role||"");
    if(!["admin","editor"].includes(role)) return reply(400,{error:"Rôle invalide."},origin);
    const {error}=await admin.from("admin_users").update({role}).eq("user_id",target);
    if(error) return reply(500,{error:"Modification du rôle impossible."},origin);
    return reply(200,{success:true},origin);
  }
  if(action==="remove"){
    if(targetRole.role==="owner"){
      const {count,error}=await admin.from("admin_users").select("user_id",{count:"exact",head:true}).eq("role","owner");
      if(error||!count||count<=1) return reply(409,{error:"Le dernier propriétaire ne peut pas être retiré."},origin);
    }
    const {error}=await admin.from("admin_users").delete().eq("user_id",target);
    if(error) return reply(500,{error:"Révocation impossible."},origin);
    return reply(200,{success:true},origin);
  }
  return reply(400,{error:"Action inconnue."},origin);
});
