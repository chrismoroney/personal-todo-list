-- Adds a work calendar whose busy times show up as events. See "Work calendar" in the README.
-- Run this in the Supabase SQL Editor before putting the new version online. Running it again is safe.
begin;

-- Set on events that come from the work calendar. Their times follow it, and only their names are yours.
alter table public.tasks add column if not exists work_id text;
create unique index if not exists tasks_work on public.tasks (user_id, work_id);

create table if not exists public.work_calendars (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  url text not null check (url like 'https://%' and char_length(url) <= 2000),
  -- What a busy time is called until it gets a name of its own.
  name text not null check (char_length(name) between 1 and 200),
  all_day boolean not null default false,
  zone text not null,
  checked_at timestamptz not null default now(),
  problem text
);

-- Names given to busy times. Kept apart from the events, so a meeting that moves keeps its name.
create table if not exists public.work_names (
  user_id uuid not null default auth.uid() references public.work_calendars (user_id) on delete cascade,
  -- One date of a repeating meeting ends in #20270106. Without that, the name is for all of them.
  work_id text not null,
  name text not null check (char_length(name) between 1 and 500),
  primary key (user_id, work_id)
);

alter table public.work_calendars enable row level security;
alter table public.work_names enable row level security;
drop policy if exists "own work calendar" on public.work_calendars;
create policy "own work calendar" on public.work_calendars for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own work names" on public.work_names;
create policy "own work names" on public.work_names for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.work_calendars, public.work_names from anon;
grant select, insert, update, delete on public.work_calendars, public.work_names to authenticated;

-- These run as the signed-in person, so the rules above still apply.

/* Saves the settings and makes the events from one day to another match the blocks. Earlier events stay. */
create or replace function public.save_work_calendar(
  link text, usual_name text, with_all_day boolean, time_zone text, blocks jsonb, first_day date, last_day date
) returns void
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform pg_advisory_xact_lock(hashtextextended('work ' || me::text, 0));

  insert into public.work_calendars as w (user_id, url, name, all_day, zone, checked_at, problem)
    values (me, link, usual_name, with_all_day, time_zone, now(), null)
    on conflict (user_id) do update set url = excluded.url, name = excluded.name, all_day = excluded.all_day,
      zone = excluded.zone, checked_at = excluded.checked_at, problem = null;

  delete from public.tasks t
    where t.user_id = me and t.work_id is not null and t.due between first_day and last_day
      and not exists (select 1 from jsonb_array_elements(blocks) b where b ->> 'work_id' = t.work_id);

  insert into public.tasks as t (user_id, kind, work_id, title, label_id, due, start_time, end_time)
    select me, 'event', b.work_id, coalesce(one.name, every.name, usual_name),
      (select l.id from public.labels l where l.user_id = me and lower(l.name) = 'work'),
      b.due, b.start_time, b.end_time
    from jsonb_to_recordset(blocks) as b (work_id text, due date, start_time text, end_time text)
    left join public.work_names one on one.user_id = me and one.work_id = b.work_id
    left join public.work_names every on every.user_id = me and every.work_id = split_part(b.work_id, '#', 1)
    on conflict (user_id, work_id) do update
      set title = excluded.title, due = excluded.due, start_time = excluded.start_time, end_time = excluded.end_time
      where (t.title, t.due, t.start_time, t.end_time)
        is distinct from (excluded.title, excluded.due, excluded.start_time, excluded.end_time);
end $$;

/* Names one busy time, or every date of a repeating one. An empty name goes back to the usual one. */
create or replace function public.rename_work(block text, new_name text, every_date boolean) returns void
language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  series text := split_part(block, '#', 1);
  target text := case when every_date then split_part(block, '#', 1) else block end;
begin
  perform pg_advisory_xact_lock(hashtextextended('work ' || me::text, 0));

  delete from public.work_names n
    where n.user_id = me and (n.work_id = target or (every_date and split_part(n.work_id, '#', 1) = series));
  if btrim(new_name) <> '' then
    insert into public.work_names (user_id, work_id, name) values (me, target, btrim(new_name));
  end if;

  update public.tasks t set title = coalesce(
      (select n.name from public.work_names n where n.user_id = me and n.work_id = t.work_id),
      (select n.name from public.work_names n where n.user_id = me and n.work_id = series),
      (select w.name from public.work_calendars w where w.user_id = me))
    where t.user_id = me and split_part(t.work_id, '#', 1) = series and (every_date or t.work_id = block);
end $$;

/* Forgets the link and the names, and takes the work events out of the planner. */
create or replace function public.remove_work_calendar() returns void
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform pg_advisory_xact_lock(hashtextextended('work ' || me::text, 0));
  delete from public.tasks t where t.user_id = me and t.work_id is not null;
  delete from public.work_calendars w where w.user_id = me;
end $$;

revoke execute on function public.save_work_calendar(text, text, boolean, text, jsonb, date, date) from public, anon;
revoke execute on function public.rename_work(text, text, boolean) from public, anon;
revoke execute on function public.remove_work_calendar() from public, anon;
grant execute on function public.save_work_calendar(text, text, boolean, text, jsonb, date, date) to authenticated;
grant execute on function public.rename_work(text, text, boolean) to authenticated;
grant execute on function public.remove_work_calendar() to authenticated;

commit;
