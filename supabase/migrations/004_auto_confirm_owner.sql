-- Auto-confirm email for owner registrations so no email verification is required
CREATE OR REPLACE FUNCTION public.auto_confirm_owner_user()
RETURNS TRIGGER AS $$
DECLARE
  user_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO user_count FROM public.profiles;

  IF user_count = 0 OR COALESCE(NEW.raw_user_meta_data->>'role', '') = 'owner' THEN
    NEW.email_confirmed_at := COALESCE(NEW.email_confirmed_at, NOW());
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_auto_confirm_owner ON auth.users;
CREATE TRIGGER on_auth_user_auto_confirm_owner
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_owner_user();

-- Also confirm any existing unconfirmed owner accounts
UPDATE auth.users u
SET email_confirmed_at = COALESCE(u.email_confirmed_at, NOW())
FROM public.profiles p
WHERE p.id = u.id
  AND p.role = 'owner'
  AND u.email_confirmed_at IS NULL;
