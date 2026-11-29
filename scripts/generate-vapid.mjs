#!/usr/bin/env node
// Generates a VAPID key pair for Web Push using only Node's built-in crypto (no dependencies).
//   node scripts/generate-vapid.mjs
// PUBLIC key  -> assets/js/config.js (BACKEND.notifications.vapidPublicKey) and Edge secret VAPID_PUBLIC_KEY
// PRIVATE key -> Edge Function secret VAPID_PRIVATE_KEY ONLY. Never commit it, never put it in frontend code.
import { generateKeyPairSync } from "node:crypto";
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" }), prv = privateKey.export({ format: "jwk" });
const b64u = (s) => s; // JWK members are already base64url
const x = Buffer.from(pub.x, "base64url"), y = Buffer.from(pub.y, "base64url");
const raw = Buffer.concat([Buffer.from([4]), x, y]).toString("base64url");
console.log("VAPID_PUBLIC_KEY=" + raw);
console.log("VAPID_PRIVATE_KEY=" + b64u(prv.d));
console.log("\nSet as Edge Function secrets (together with VAPID_SUBJECT=mailto:you@example.com):");
console.log("  supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com");
console.log("Put ONLY the public key in assets/js/config.js.");
