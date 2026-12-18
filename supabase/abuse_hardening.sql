-- Closes gaps found by trying the app the way a malicious signed-in user would,
-- straight from the browser console with their own session (no UI checks apply).
-- Run after security_hardening.sql. Safe to re-run.
-- Caps are NOT VALID: they apply to new writes only, so existing rows never block this script.

-- 1. Moving a wardrobe photo could rename it into another user's folder:
--    the update policy checked the old path but not the new one.
drop policy if exists "Replace own wardrobe photos" on storage.objects;
create policy "Replace own wardrobe photos"
  on storage.objects for update to authenticated
  using (bucket_id = 'wardrobe-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'wardrobe-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- 2. A shared photo was readable by anyone who had *a* share with that bundle id,
--    and the sender picks the bundle id. Now the share must also come from the folder's owner.
drop policy if exists "Read shared images" on storage.objects;
create policy "Read shared images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'shared-images'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.shares s
        where s.bundle_id::text = (storage.foldername(name))[2]
          and s.sender_id::text = (storage.foldername(name))[1]
          and s.recipient_id = auth.uid()
      )
    )
  );

-- 3. An outfit could list another user's wardrobe item ids. Both must be yours.
drop policy if exists "Users can insert outfit items for their outfits" on public.outfit_items;
create policy "Users can insert outfit items for their outfits"
  on public.outfit_items for insert
  with check (
    exists (select 1 from public.saved_outfits o where o.id = outfit_items.outfit_id and o.user_id = auth.uid())
    and exists (select 1 from public.wardrobe_items w where w.id = outfit_items.item_id and w.user_id = auth.uid())
  );

-- 4. Size caps. Without them one console call can store megabytes per row.
--    profiles.name is shown to friends; shares.payload is stored per recipient.
alter table public.profiles drop constraint if exists profiles_name_len;
alter table public.profiles add constraint profiles_name_len check (char_length(name) <= 100) not valid;

alter table public.wardrobe_items drop constraint if exists wardrobe_items_text_len;
alter table public.wardrobe_items add constraint wardrobe_items_text_len check (
  char_length(name) <= 200
  and char_length(coalesce(notes, '')) <= 2000
  and char_length(coalesce(brand, '')) <= 200
  and cardinality(colour) <= 20 and cardinality(seasons) <= 10 and cardinality(occasions) <= 20
  and times_worn between 0 and 100000
) not valid;

alter table public.saved_outfits drop constraint if exists saved_outfits_text_len;
alter table public.saved_outfits add constraint saved_outfits_text_len check (
  char_length(name) <= 200
  and char_length(coalesce(styling_notes, '')) <= 4000
  and char_length(coalesce(why_it_works, '')) <= 4000
) not valid;

alter table public.shares drop constraint if exists shares_payload_size;
alter table public.shares add constraint shares_payload_size check (pg_column_size(payload) <= 65536) not valid;

alter table public.recommendation_feedback drop constraint if exists recommendation_feedback_size;
alter table public.recommendation_feedback add constraint recommendation_feedback_size check (
  char_length(key) <= 2000 and pg_column_size(payload) <= 32768
) not valid;

-- 5. Friend message limit: 300 an hour per sender, across all friends. Far above
--    normal chatting; stops a script flooding someone. The error text is shown in the app.
create or replace function public.limit_friend_messages()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.friend_messages
      where sender_id = new.sender_id and created_at > now() - interval '1 hour') >= 300 then
    raise exception 'You''re sending messages very quickly. Please wait a little and try again.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.limit_friend_messages() from public, anon, authenticated;
drop trigger if exists limit_friend_messages on public.friend_messages;
create trigger limit_friend_messages before insert on public.friend_messages
  for each row execute function public.limit_friend_messages();
