import { ORIGIN } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";


const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Please log in again." }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(jwt);
  if (authError || !user) return json({ error: "Your session has expired. Please log in again." }, 401);

  const { data: profile, error: readError } = await admin.from("profiles").select("avatar_path,avatar_url").eq("id", user.id).single();
  if (readError) return json({ error: "Could not load your profile picture." }, 500);
  const { error: updateError } = await admin.from("profiles").update({ avatar_url: null, avatar_path: null }).eq("id", user.id);
  if (updateError) return json({ error: "Could not update your profile." }, 500);

  let paths: string[] = [];
  if (profile.avatar_path) paths = [profile.avatar_path];
  else if (profile.avatar_url) {
    const match = String(profile.avatar_url).match(/\/profile-avatars\/([^?]+)/);
    if (match) paths = [decodeURIComponent(match[1])];
    else paths = ["jpg", "png", "webp"].map((x) => `${user.id}/avatar.${x}`);
  }
  if (paths.length) {
    const { error: removeError } = await admin.storage.from("profile-avatars").remove(paths);
    if (removeError) {
      const rows = paths.map((object_path) => ({ bucket_id: "profile-avatars", object_path }));
      const { error: queueError } = await admin.from("storage_deletion_queue").upsert(rows, { onConflict: "bucket_id,object_path" });
      if (queueError) console.error("avatar cleanup queue failed", queueError);
    }
  }
  return json({ ok: true });
});
