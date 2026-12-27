#!/bin/bash
# Turns on emails for the contact form and sign-ups (supabase/functions/notify-email).
# Run it in your own terminal: bash scripts/setup-email.sh
# It reads RESEND_API_KEY from .env (never in git), or asks for it without showing it.
set -euo pipefail
cd "$(dirname "$0")/.."

URL=$(sed -n 's/^NEXT_PUBLIC_SUPABASE_URL=//p' .env | tr -d "\"'\r")
REF=$(printf '%s' "$URL" | sed -E 's#^https://([a-z0-9]+)\.supabase\.co/?$#\1#')
[[ "$REF" =~ ^[a-z0-9]+$ ]] || { echo "NEXT_PUBLIC_SUPABASE_URL in .env is not a Supabase address."; exit 1; }

read -r -p "Email of your Resend account (messages go here): " TO
[[ "$TO" =~ ^[^[:space:]@\"\\]+@[^[:space:]@\"\\]+\.[^[:space:]@\"\\]+$ ]] || { echo "That is not a correct email."; exit 1; }
KEY=$(sed -n 's/^RESEND_API_KEY=//p' .env | tail -1 | tr -d "\"' \r")
[ -n "$KEY" ] || { read -r -s -p "Resend API key (starts with re_, stays hidden): " KEY; echo; }
[[ "$KEY" =~ ^re_[A-Za-z0-9_]+$ ]] || { echo "That does not look like a Resend key."; exit 1; }

echo; echo "1/4 Sending you a test email..."
CODE=$(printf 'header = "Authorization: Bearer %s"\n' "$KEY" | curl -sS -K - -o /dev/null -w '%{http_code}' https://api.resend.com/emails \
  -H 'Content-Type: application/json' \
  -d "{\"from\":\"FreeTool <onboarding@resend.dev>\",\"to\":[\"$TO\"],\"subject\":\"FreeTool test\",\"text\":\"Resend works.\"}")
[ "$CODE" = 200 ] || { echo "Resend said no ($CODE). Check the key, and use the same email as your Resend account."; exit 1; }
echo "    Sent. Look in your inbox, and in spam."

echo "2/4 Signing in to Supabase (your browser may open)..."
npx --yes supabase@2 projects list >/dev/null 2>&1 || npx --yes supabase@2 login

echo "3/4 Saving the secrets and putting the email sender online..."
SECRET=$(openssl rand -hex 32)
umask 077
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
printf 'RESEND_API_KEY=%s\nNOTIFY_TO=%s\nNOTIFY_SECRET=%s\n' "$KEY" "$TO" "$SECRET" > "$TMP"
npx --yes supabase@2 secrets set --env-file "$TMP" --project-ref "$REF"
npx --yes supabase@2 functions deploy notify-email --project-ref "$REF" --no-verify-jwt --use-api

echo "4/4 Copying the database part..."
{
  echo "delete from vault.secrets where name in ('notify_email_url', 'notify_email_secret');"
  echo "select vault.create_secret('https://$REF.supabase.co/functions/v1/notify-email', 'notify_email_url');"
  echo "select vault.create_secret('$SECRET', 'notify_email_secret');"
  cat supabase/migrations/notify_email.sql
} | pbcopy
echo; echo "Last step: the SQL is copied. Paste it here and press Run:"
echo "https://supabase.com/dashboard/project/$REF/sql/new"
