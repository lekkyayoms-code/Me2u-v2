import { ORIGIN } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { readSafeImage } from "../_shared/image.ts";


const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Please log in again." }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(jwt);
  if (authError || !user) return json({ error: "Your session has expired. Please log in again." }, 401);

  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: "Choose a picture to upload." }, 400); }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Choose a picture to upload." }, 400);
  let image;
  try { image = await readSafeImage(file, 2_097_152); }
  catch (e) { return json({ error: e instanceof Error ? e.message : "Unsupported picture." }, 415); }

  const admin = createClient(url, service);
  const { data: allowed, error: limitError } = await admin.rpc("consume_profile_picture_limit", { p_user_id: user.id });
  if (limitError) { console.error("consume_profile_picture_limit", limitError); return json({ error: "Picture protection is temporarily unavailable." }, 503); }
  if (allowed !== true) return json({ error: "Too many profile picture changes. Try again later." }, 429);

  const ext = image.type === "image/jpeg" ? "jpg" : image.type === "image/png" ? "png" : "webp";
  const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
  const { data: oldProfile, error: oldError } = await admin.from("profiles").select("avatar_path,avatar_url").eq("id", user.id).single();
  if (oldError) return json({ error: "Could not load your current profile picture." }, 500);

  const { error: uploadError } = await admin.storage.from("profile-avatars").upload(path, image.bytes, { contentType: image.type, upsert: false, cacheControl: "3600" });
  if (uploadError) { console.error(uploadError); return json({ error: "Could not save your profile picture." }, 500); }
  const { data: publicData } = admin.storage.from("profile-avatars").getPublicUrl(path);
  const { error: updateError } = await admin.from("profiles").update({ avatar_url: publicData.publicUrl, avatar_path: path }).eq("id", user.id);
  if (updateError) {
    await admin.storage.from("profile-avatars").remove([path]);
    console.error(updateError);
    return json({ error: "Could not update your profile." }, 500);
  }

  // New avatar is committed before the old object is removed. If removal fails,
  // queue it for the scheduled cleanup worker rather than breaking the update.
  let oldPath = oldProfile.avatar_path as string | null;
  if (!oldPath && oldProfile.avatar_url) {
    const match = String(oldProfile.avatar_url).match(/\/profile-avatars\/([^?]+)/);
    if (match) oldPath = decodeURIComponent(match[1]);
  }
  if (oldPath && oldPath !== path) {
    const { error: removeError } = await admin.storage.from("profile-avatars").remove([oldPath]);
    if (removeError) {
      const { error: queueError } = await admin.from("storage_deletion_queue").upsert({ bucket_id: "profile-avatars", object_path: oldPath }, { onConflict: "bucket_id,object_path" });
      if (queueError) console.error("avatar cleanup queue failed", queueError);
    }
  }
  return json({ url: publicData.publicUrl });
});
