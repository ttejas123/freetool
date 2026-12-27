-- Calls the notify-email function for every new contact message and sign-up.
-- Before running this, save two values once in the SQL editor (never in this file):
--   select vault.create_secret('https://YOUR-PROJECT.supabase.co/functions/v1/notify-email', 'notify_email_url');
--   select vault.create_secret('THE SAME TEXT AS NOTIFY_SECRET', 'notify_email_secret');

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.notify_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target text;
  secret text;
BEGIN
  SELECT decrypted_secret INTO target FROM vault.decrypted_secrets WHERE name = 'notify_email_url';
  SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name = 'notify_email_secret';
  IF target IS NOT NULL AND secret IS NOT NULL THEN
    PERFORM net.http_post(
      url := target,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
      body := jsonb_build_object('table', TG_TABLE_NAME, 'record', to_jsonb(NEW)),
      timeout_milliseconds := 10000
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- the message is saved even when the email cannot be sent
  RAISE WARNING 'notify_email: %', SQLERRM;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_email ON public.contact_submissions;
CREATE TRIGGER notify_email AFTER INSERT ON public.contact_submissions
  FOR EACH ROW EXECUTE FUNCTION public.notify_email();

DROP TRIGGER IF EXISTS notify_email ON public.tool_notifications;
CREATE TRIGGER notify_email AFTER INSERT ON public.tool_notifications
  FOR EACH ROW EXECUTE FUNCTION public.notify_email();
