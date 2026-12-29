-- Run this once in the Supabase SQL Editor.
-- Every row belongs to one signed-in user, and row level security keeps it that way.

create table public.labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null check (color ~ '^#[0-9a-f]{6}$'),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index labels_user_name on public.labels (user_id, lower(name));

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A to-do (task) waits until it's checked off. An event happens on its date and then is past.
  kind text not null default 'task' check (kind in ('task', 'event')),
  title text not null check (char_length(title) between 1 and 500),
  notes text not null default '',
  label_id uuid,
  due date,
  -- HH:MM on a 24-hour clock, in the person's own time zone like the date.
  start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  priority smallint not null default 0 check (priority between 0 and 3),
  repeat text not null default 'none'
    check (repeat in ('none', 'daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'yearly')),
  -- Day of the month a monthly or yearly task is anchored to, so the 31st survives February
  -- and February 29 comes back in leap years.
  repeat_day smallint check (repeat_day between 1 and 31),
  -- The finished task this one follows. Unique, so a repeat is never created twice.
  repeat_from uuid unique references public.tasks (id) on delete set null,
  completed_at timestamptz,
  -- Minutes before start_time that the iPhone app reminds you, 0 for at the time. Null goes by the app's own setting.
  remind_before smallint check (remind_before between 0 and 10080),
  created_at timestamptz not null default now(),
  check (repeat = 'none' or due is not null),
  constraint tasks_time_needs_day check (start_time is null or due is not null),
  constraint tasks_end_after_start check (end_time is null or (start_time is not null and end_time > start_time)),
  constraint tasks_event_shape check (kind = 'task' or (due is not null and completed_at is null)),
  -- A task can only use a label owned by the same user.
  foreign key (label_id, user_id) references public.labels (id, user_id)
    on delete set null (label_id)
);
create index tasks_open on public.tasks (user_id, due) where completed_at is null;
create index tasks_done on public.tasks (user_id, completed_at desc) where completed_at is not null;

alter table public.labels enable row level security;
alter table public.tasks enable row level security;

create policy "own labels" on public.labels for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own tasks" on public.tasks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Supabase no longer exposes new tables to the API by default, so grant access here.
revoke all on public.labels, public.tasks from anon;
grant select, insert, update, delete on public.labels, public.tasks to authenticated;

-- Give each user the starting labels.
create function public.add_starter_labels() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.labels (user_id, name, color) values
    (new.id, 'Work', '#2563c9'),
    (new.id, 'Personal', '#b8328a'),
    (new.id, 'Exercise', '#1d8a4e'),
    (new.id, 'Misc', '#75706a');
  return new;
end $$;
revoke execute on function public.add_starter_labels() from public, anon, authenticated;

create trigger add_starter_labels after insert on auth.users
  for each row execute function public.add_starter_labels();

-- Cover users who were created before this script ran.
insert into public.labels (user_id, name, color)
select u.id, l.name, l.color from auth.users u
cross join (values ('Work', '#2563c9'), ('Personal', '#b8328a'),
                   ('Exercise', '#1d8a4e'), ('Misc', '#75706a')) as l (name, color);
