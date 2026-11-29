#!/bin/sh
# Switch frontend features on AFTER the matching backend part is deployed (see DEPLOYMENT-INSTRUCTIONS.md).
# Usage: sh scripts/enable-features.sh attachments|avatars|push|referrals|all [VAPID_PUBLIC_KEY]
# push needs the PUBLIC VAPID key (second argument). Never pass the private key anywhere in the frontend.
F=assets/js/config.js
[ -f "$F" ] || { echo "run from the project root"; exit 1; }
on() { # $1 = block name
  awk -v blk="$1" 'BEGIN{inb=0} { if ($0 ~ blk": \\{") inb=1; if (inb && $0 ~ /enabled: false/) { sub(/enabled: false/,"enabled: true"); inb=0 } print }' "$F" > "$F.tmp" && mv "$F.tmp" "$F"; }
for w in $1; do
  case "$w" in
    attachments) on messageAttachments;;
    avatars) on profilePictures;;
    referrals) on referrals;;
    push) [ -n "$2" ] || { echo "push needs the PUBLIC VAPID key as 2nd argument"; exit 1; }
          on notifications; sed -i "s|vapidPublicKey: \"[^\"]*\"|vapidPublicKey: \"$2\"|" "$F";;
    all) on messageAttachments; on profilePictures; on referrals;;
    *) echo "unknown feature $w"; exit 1;;
  esac
done
grep -n "enabled:" "$F"
