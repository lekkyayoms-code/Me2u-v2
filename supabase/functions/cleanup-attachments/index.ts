import { ORIGIN } from "../_shared/cors.ts";
import { safeEqual } from "../_shared/auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed."},405);
 const secret=Deno.env.get("CRON_SECRET");if(!secret||!safeEqual(req.headers.get("x-cron-secret"),secret))return json({error:"Unauthorized."},401);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),cutoff=new Date(Date.now()-30*864e5).toISOString();let queued=0,expired=0,failed=0;
 // Expired message pictures only; message text and profile pictures are never removed here.
 const {data:old,error:oe}=await db.from("messages").select("id,attachments").lt("created_at",cutoff).neq("attachments","[]").limit(500);
 if(oe)return json({error:"Could not load expired attachments."},500);
 for(const m of old||[]){const paths=(Array.isArray(m.attachments)?m.attachments:[]).map((x:any)=>x?.path).filter((x:any)=>typeof x==="string");if(!paths.length){await db.from("messages").update({attachments:[]}).eq("id",m.id);continue;}
  const {error:re}=await db.storage.from("message-attachments").remove(paths);if(re){failed++;console.error("expired attachment remove",re);continue;}const {error:ue}=await db.from("messages").update({attachments:[]}).eq("id",m.id);if(ue){failed++;continue;}expired+=paths.length;
 }
 // Prune expired rate-limit bookkeeping; this does not touch messages or images.
 const stale = new Date(Date.now() - 48 * 3600_000).toISOString();
 await Promise.all([
  db.from("rate_limits").delete().lt("created_at", stale),
  db.from("message_upload_limits").delete().lt("created_at", stale),
  db.from("profile_picture_rate_limits").delete().lt("created_at", stale)
 ]);
 // Process object deletions queued by message/profile deletion triggers.
 const {data:q,error:qe}=await db.from("storage_deletion_queue").select("id,bucket_id,object_path").order("id").limit(500);if(qe)return json({error:"Could not load deletion queue."},500);
 for(const bucket of ["message-attachments","profile-avatars"]){const rows=(q||[]).filter((x:any)=>x.bucket_id===bucket);if(!rows.length)continue;const {error:re}=await db.storage.from(bucket).remove(rows.map((x:any)=>x.object_path));if(re){failed+=rows.length;console.error("queued storage deletion",bucket,re);continue;}const ids=rows.map((x:any)=>x.id);const {error:de}=await db.from("storage_deletion_queue").delete().in("id",ids);if(de)failed+=rows.length;else queued+=rows.length;}
 return json({ok:true,expiredMessagePictures:expired,queuedObjectsDeleted:queued,failed});
});
