#!/bin/sh
# Usage: sh configure.sh SUPABASE_URL ANON_KEY CONTACT_EMAIL
# (Turnstile is no longer used by the frontend, so the old SITEKEY argument is gone.
#  For backwards compatibility a 4-argument call is still accepted: SUPABASE_URL ANON_KEY IGNORED CONTACT_EMAIL.)
if [ $# -eq 3 ]; then URL="$1"; KEY="$2"; MAIL="$3"
elif [ $# -eq 4 ]; then URL="$1"; KEY="$2"; MAIL="$4"
else echo "Need 3 values: SUPABASE_URL ANON_KEY CONTACT_EMAIL"; exit 1; fi
# Every occurrence is replaced (the Edge Function URLs in config.js also contain the placeholder).
sed -i "s|YOUR_SUPABASE_URL|$URL|g;s|YOUR_SUPABASE_ANON_KEY|$KEY|g" assets/js/config.js
: "${VAPID_PUBLIC_KEY:?Set VAPID_PUBLIC_KEY before building}"
sed -i "s|YOUR_VAPID_PUBLIC_KEY|$VAPID_PUBLIC_KEY|g" assets/js/config.js
grep -q "YOUR_SUPABASE" assets/js/config.js && { echo "ERROR: placeholders still present in assets/js/config.js"; exit 1; }
grep -q "YOUR_VAPID_PUBLIC_KEY" assets/js/config.js && { echo "ERROR: VAPID_PUBLIC_KEY placeholder remains"; exit 1; }
# privacy.html / terms.html: only replaces the CONTACT_EMAIL placeholder if it is still present.
sed -i "s|CONTACT_EMAIL|$MAIL|g" privacy.html terms.html
echo "Done. Check: cat assets/js/config.js"

# Enable Web Push notifications in production builds.
sed -i '/notifications: {/,/}/ s/enabled: false/enabled: true/' assets/js/config.js
