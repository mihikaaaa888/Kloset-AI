-- Saved trips from Stylist → Pack for a trip. Run once in the Supabase SQL
-- Editor (safe to re-run). A trip keeps its dates and the plan as it was
-- saved (each day's piece ids, the pack list, what was missing), so Home can
-- show "Day 2 of your trip" with the same look every time.

create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  start_date  date not null,
  days        int  not null check (days between 2 and 14),
  -- Destination, weather, extras, looks (label, day, occasion, item ids),
  -- pack list ids, gaps and reminders. Capped so a row stays small.
  plan        jsonb not null check (pg_column_size(plan) < 32768),
  created_at  timestamptz not null default now()
);

create index if not exists trips_user_start_idx on public.trips(user_id, start_date);

alter table public.trips enable row level security;

drop policy if exists "Read own trips" on public.trips;
create policy "Read own trips"
  on public.trips for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Add own trips" on public.trips;
create policy "Add own trips"
  on public.trips for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Change own trips" on public.trips;
create policy "Change own trips"
  on public.trips for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Delete own trips" on public.trips;
create policy "Delete own trips"
  on public.trips for delete to authenticated
  using (auth.uid() = user_id);
