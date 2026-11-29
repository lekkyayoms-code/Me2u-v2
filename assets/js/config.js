/* ME2U runtime configuration (V2).
 * The project URL, the anon key and the Edge Function URLs below ship as placeholders.
 * Run `sh configure.sh <url> <anon-key> <contact-email>` once; it replaces every occurrence. Do not deploy before that.
 * The anon key is public by design; never put a service-role key or any secret here.
 * Turnstile has been removed from the frontend (verification is disabled in production).
 *
 * BACKEND holds the switches for features that need server work. Everything is OFF
 * until the backend developer has built the matching server side (see
 * docs/DEPLOYMENT-GUIDE.md). While a switch is off, the UI is fully usable
 * for previewing but never pretends that anything was uploaded or stored.
 */
window.CONFIG = {
  SUPABASE_URL: "https://rdgirqudnmwcroexyamp.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_IreBVvFUIdzfXiQ9XFg4GQ_7pztYFsZ",

  BACKEND: {
    /* Anonymous picture attachments on messages (public profile -> send). */
    messageAttachments: {
      enabled: true,
      /* URL that accepts multipart/form-data: slug, body, attachments[]  (max 2 files).
         Leave empty to reuse <SUPABASE_URL>/functions/v1/send-message once that function supports it. */
      sendUrl: "https://rdgirqudnmwcroexyamp.supabase.co/functions/v1/send-message"
    },
    /* Profile pictures (account owner uploads; public page displays). */
    profilePictures: {
      enabled: true,
      uploadUrl: "https://rdgirqudnmwcroexyamp.supabase.co/functions/v1/upload-profile-picture",   /* Set to <SUPABASE_URL>/functions/v1/upload-profile-picture after deployment. */
      removeUrl: "https://rdgirqudnmwcroexyamp.supabase.co/functions/v1/remove-profile-picture"    /* Set to <SUPABASE_URL>/functions/v1/remove-profile-picture after deployment. */
    },
    /* Column / JSON field names the frontend reads. Change here if the backend names differ. */
    fields: {
      profileAvatarUrl: "avatar_url",   /* on profiles row and on get_public_profile result */
      messageAttachments: "attachments" /* on messages row: array of {url, name?, type?, size?} */
    },
    /* Real Web Push. Needs: sql/6_push_referrals.sql, the push-subscription + push-dispatch Edge Functions,
       VAPID secrets on the server, and the PUBLIC VAPID key below. Leave enabled:false until all of that is deployed.
       The private VAPID key must NEVER appear in this file. */
    notifications: {
      enabled: false,
      subscribeUrl: "https://rdgirqudnmwcroexyamp.supabase.co/functions/v1/push-subscription",
      vapidPublicKey: "BKq59-xXrRGZQ-eHRtzEcwDfM7VmqVxO1C5RLfx-aWBDY3nk3EDp9xrjOGJ1hCVxOEME-7WYlqhbSXpiAQZ7eeg"            /* output of: node scripts/generate-vapid.mjs  (public half only) */
    },
    /* Referral programme, badges, rewards, leaderboard. Needs sql/6_push_referrals.sql. */
    referrals: { enabled: false }
  },

  /* Hard client-side limits (the server MUST enforce the same limits again). */
  LIMITS: {
    maxAttachments: 2,
    maxAttachmentBytesTotal: 1048576,          /* 1 MB combined */
    attachmentTypes: ["image/jpeg", "image/png", "image/webp"],
    maxProfilePictureBytes: 500000,
    messageRetentionDays: 30
  }
};
