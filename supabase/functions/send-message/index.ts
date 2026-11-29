import { ORIGIN } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { readSafeImage } from "../_shared/image.ts";
import { pushToUser } from "../_shared/push.ts";


const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const MAX_TOTAL = 1_048_576, MAX_FILES = 2, MAX_PIXELS = 64_000_000;
const BLOCKED = ["kill yourself", "kys", "http://", "https://", "www."];
const db = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function sha(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2,"0")).join(""); }
async function sanitized(file: File) {
  const image = await readSafeImage(file, MAX_TOTAL, MAX_PIXELS);
  return { bytes: image.bytes, type: image.type };
}
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors}); if(req.method!=="POST")return json({error:"Method not allowed."},405);
  const cl=Number(req.headers.get("content-length")||0);if(cl>1_200_000)return json({error:"Both pictures must fit within 1 MB combined."},413);
  const ct=req.headers.get("content-type")||"";let slug="",body="",files:File[]=[];
  try { if(ct.includes("multipart/form-data")){const f=await req.formData();slug=String(f.get("slug")||"").toLowerCase();body=String(f.get("body")||"").trim();files=f.getAll("attachments[]").filter((x):x is File=>x instanceof File);}else{const b=await req.json();slug=String(b.slug||"").toLowerCase();body=String(b.body||"").trim();} } catch {return json({error:"Bad request."},400);}
  if(!/^[a-z0-9_-]{1,32}$/.test(slug)||!body||body.length>500)return json({error:"Message must be 1-500 characters."},400);
  if(files.length>MAX_FILES)return json({error:"You can attach up to 2 pictures."},400);
  const low=body.toLowerCase();if(BLOCKED.some(w=>low.includes(w)))return json({error:"Message not allowed."},403);
  let total=0;const prepared:{bytes:Uint8Array,type:string}[]=[];try{for(const f of files){total+=f.size;if(total>MAX_TOTAL)return json({error:"Both pictures must fit within 1 MB combined."},413);prepared.push(await sanitized(f));}}catch(e){return json({error:e instanceof Error?e.message:"Unsupported picture."},415);}
  const salt=Deno.env.get("IP_SALT");
  if(!salt||salt.length<32)return json({error:"Message protection is not configured. Please try again later."},503);
  const ip=req.headers.get("cf-connecting-ip")||(req.headers.get("x-forwarded-for")||"").split(",")[0].trim()||"unknown";const admin=db();
  const {data:p,error:pe}=await admin.from("profiles").select("id,accepting").eq("slug",slug).maybeSingle();if(pe)return json({error:"Could not look up this profile."},500);if(!p)return json({error:"User not found."},404);if(!p.accepting)return json({error:"This user is not accepting messages."},403);
  const ipk="ip:"+await sha(salt+ip),rk="rc:"+p.id,t10=new Date(Date.now()-600000).toISOString();
  const {data:dups,error:de}=await admin.from("messages").select("id").eq("recipient_id",p.id).eq("body",body).gte("created_at",t10).limit(1);
  if(de)return json({error:"Could not validate this message. Please try again."},503);
  if(dups?.length)return json({error:"Duplicate message."},409);
  const {data:limitResult,error:limitError}=await admin.rpc("consume_message_limits",{p_ip_key:ipk,p_recipient_key:rk,p_bytes:total});
  if(limitError){console.error("consume_message_limits",limitError);return json({error:"Message protection is temporarily unavailable. Please try again."},503);}
  if(!limitResult?.allowed){return json({error:limitResult?.reason==="bytes"?"Picture upload limit reached. Try again later.":"Too many messages. Try later."},429);}
  const {data:msg,error:ie}=await admin.from("messages").insert({recipient_id:p.id,body,attachments:[]}).select("id").single();if(ie||!msg)return json({error:"Could not send."},500);
  const paths:string[]=[];const items=[];try{
    for(const x of prepared){const ext=x.type==="image/jpeg"?"jpg":x.type==="image/png"?"png":"webp",path=`${p.id}/${msg.id}/${crypto.randomUUID()}.${ext}`;const {error}=await admin.storage.from("message-attachments").upload(path,x.bytes,{contentType:x.type,upsert:false});if(error)throw error;paths.push(path);items.push({path,type:x.type,size:x.bytes.length});}
    if(items.length){const {error}=await admin.from("messages").update({attachments:items}).eq("id",msg.id);if(error)throw error;}
  }catch(e){if(paths.length)await admin.storage.from("message-attachments").remove(paths);await admin.from("messages").delete().eq("id",msg.id);console.error("send-message rollback",e);return json({error:"Could not send your message. Please try again."},500);}
  // Notification history + Web Push. The payload NEVER contains message text. Failures never affect the sender.
  const notify=(async()=>{try{
    await admin.from("notifications").insert({user_id:p.id,kind:"message",title:"New anonymous message",body:"Someone sent you a message on ME2U.",url:"/dashboard.html#inbox",pushed_at:new Date().toISOString()});
    await pushToUser(admin,p.id,{kind:"message",title:"New anonymous message",body:"Someone sent you a message on ME2U.",url:"/dashboard.html#inbox",tag:"new-message"});
  }catch(e){console.error("send-message notify",e);}})();
  // deno-lint-ignore no-explicit-any
  const rt=(globalThis as any).EdgeRuntime; if(rt&&typeof rt.waitUntil==="function")rt.waitUntil(notify); else await notify;
  if(Math.random()<0.05){const old=new Date(Date.now()-24*3600_000).toISOString();await admin.from("rate_limits").delete().lt("created_at",old);await admin.from("message_upload_limits").delete().lt("created_at",old);}
  return json({ok:true});
});
