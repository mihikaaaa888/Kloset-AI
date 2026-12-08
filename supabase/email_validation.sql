-- Kloset: reject badly formed email addresses at the database, so an account can't be
-- created by calling Supabase directly and skipping the app's check. Run in the Supabase
-- SQL Editor after the other files. Idempotent.
--
-- Mirrors src/lib/email.ts: keep the two in step. This checks the format only; whether
-- the mailbox is real is proved by Supabase's confirmation email
-- (Authentication → Sign In / Providers → Email → Confirm email: on).

create or replace function public.is_valid_email(p_email text)
returns boolean language sql immutable as $$
  select p_email is not null
    and length(p_email) <= 254
    and length(split_part(p_email, '@', 1)) <= 64
    and p_email ~* $re$^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$$re$
    and position('..' in p_email) = 0
    and left(p_email, 1) <> '.'
    and right(split_part(p_email, '@', 1), 1) <> '.'
$$;

create or replace function public.reject_invalid_email()
returns trigger language plpgsql as $$
begin
  -- Phone-only sign-ups have no email; anything else must be well formed.
  if new.email is not null and not public.is_valid_email(new.email) then
    raise exception 'Invalid email address' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_invalid_email on auth.users;
create trigger reject_invalid_email before insert or update of email on auth.users
  for each row execute function public.reject_invalid_email();

-- To list accounts already created with a bad address (review before deleting any):
--   select id, email, created_at from auth.users where email is not null and not public.is_valid_email(email);
