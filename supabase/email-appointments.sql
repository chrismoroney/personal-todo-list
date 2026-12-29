-- Lets the email check add appointments without giving it access to the database.
-- Run this in the Supabase SQL Editor. Running it again updates it and keeps your keys. See "Appointments from email" in the README.
--
-- The check holds a key that can only do two things: list what's coming up (title, date and time),
-- and add or move events that it added itself. It can't read notes, delete, or change your own tasks.
begin;

-- Not in the public schema, so the API can't reach these tables.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.import_keys (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'), -- SHA-256, so the key itself isn't stored
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists private.imports (
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (char_length(source) between 3 and 200),
  -- Empty once the task is deleted. The row stays, so a deleted appointment isn't added again.
  task_id uuid references public.tasks (id) on delete set null,
  -- False when the person had already typed this one in. Those are never changed.
  ours boolean not null,
  -- What the email last said. If the task differs, the person edited it, and their version wins.
  due date,
  start_time text,
  end_time text,
  created_at timestamptz not null default now(),
  primary key (user_id, source)
);
create index if not exists imports_task on private.imports (task_id);

-- Whose key came with this request, in its X-Import-Key header.
create or replace function private.import_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare found_user uuid;
begin
  select k.user_id into found_user from private.import_keys k
    where k.key_hash = encode(sha256(convert_to(current_setting('request.headers', true)::json ->> 'x-import-key', 'UTF8')), 'hex');
  if found_user is null then raise exception 'Unknown key' using errcode = '28000'; end if;
  return found_user;
end $$;

-- Events and open to-dos from today on, so the check can tell what's already there.
create or replace function public.import_list()
returns table (id uuid, title text, due date, start_time text, end_time text, source text)
language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := private.import_user();
begin
  return query
    select t.id, t.title, d.day, t.start_time, t.end_time, i.source
    from public.tasks t
    left join private.imports i on i.task_id = t.id and i.user_id = owner
    -- A repeating event keeps its first date, so work out the next one.
    cross join lateral (select case when t.kind = 'task' or t.repeat = 'none' or t.due >= current_date - 1 then t.due else (
      select min(n.day) from (
        select (t.due + k * case t.repeat when 'weekly' then interval '7 days' when 'biweekly' then interval '14 days' when 'monthly' then interval '1 month'
          when 'yearly' then interval '1 year' else interval '1 day' end)::date as day
        from generate_series(1, current_date - t.due + 3) k
      ) n where n.day >= current_date and (t.repeat <> 'weekdays' or extract(isodow from n.day) < 6)
    ) end as day) d
    where t.user_id = owner and t.completed_at is null and d.day >= current_date - 1
      -- Work events and the names you gave them aren't the check's business. Written this way so it
      -- also runs without supabase/work-calendar.sql.
      and to_jsonb(t) ->> 'work_id' is null
    order by d.day, t.start_time;
end $$;

/*
  Adds an appointment, or moves it if the email's date or time changed. Returns what happened:
  added, moved, unchanged, linked, deleted (the person removed it), done, or kept (the person's
  version differs from the email, so it was left alone).
  Pass existing_task when the person already has it. That only remembers the match.
*/
create or replace function public.import_appointment(
  source text, title text, due date,
  start_time text default null, end_time text default null,
  notes text default '', label text default null, existing_task uuid default null
) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  owner uuid := private.import_user();
  past private.imports;
  task public.tasks;
  new_id uuid;
begin
  -- One at a time per person, so two runs can't both add the same appointment.
  perform pg_advisory_xact_lock(hashtextextended(owner::text, 0));

  if due is null or due < current_date - 1 or due > current_date + 730 then
    raise exception 'The date must be between today and two years from now' using errcode = '22023';
  end if;

  -- Another email about something already added, such as a reminder, counts as the first one.
  select coalesce(min(i.source), source) into source from private.imports i
    where i.user_id = owner and i.task_id = existing_task and i.ours;

  select * into past from private.imports i where i.user_id = owner and i.source = source;

  if found then
    if past.task_id is null then return 'deleted'; end if;
    select * into task from public.tasks t where t.id = past.task_id and t.user_id = owner;
    if task.completed_at is not null then return 'done'; end if;
    if (task.due, task.start_time, task.end_time) is not distinct from (due, start_time, end_time) then
      return 'unchanged';
    end if;
    if not past.ours or (task.due, task.start_time, task.end_time) is distinct from (past.due, past.start_time, past.end_time) then
      return 'kept';
    end if;
    update public.tasks t set due = due, start_time = start_time, end_time = end_time,
      notes = left(format('Needs review: moved from %s because of an email.', concat_ws(' ', past.due::text, past.start_time)) || E'\n' || t.notes, 5000)
      where t.id = task.id;
    update private.imports i set due = due, start_time = start_time, end_time = end_time
      where i.user_id = owner and i.source = source;
    return 'moved';
  end if;

  if existing_task is not null then
    select * into task from public.tasks t where t.id = existing_task and t.user_id = owner;
    if not found then raise exception 'No such task' using errcode = '22023'; end if;
    insert into private.imports (user_id, source, task_id, ours, due, start_time, end_time)
      values (owner, source, task.id, false, due, start_time, end_time);
    return 'linked';
  end if;

  -- A reminder about something the person already deleted or finished shouldn't bring it back.
  if exists (
    select 1 from private.imports i left join public.tasks t on t.id = i.task_id
    where i.user_id = owner and i.due = due and i.start_time is not distinct from start_time
      and (i.task_id is null or t.completed_at is not null)
  ) then return 'deleted'; end if;

  -- A misled check can only do so much.
  if (select count(*) from private.imports i where i.user_id = owner and i.ours and i.created_at > now() - interval '1 day') >= 25 then
    raise exception 'Daily limit of 25 new appointments reached' using errcode = '54000';
  end if;

  insert into public.tasks (user_id, kind, title, notes, label_id, due, start_time, end_time)
    values (owner, 'event', left(btrim(title), 200),
      left(E'Needs review: added from your email.\n' || coalesce(notes, ''), 2000),
      (select l.id from public.labels l where l.user_id = owner and lower(l.name) = lower(label)),
      due, start_time, end_time)
    returning id into new_id;
  insert into private.imports (user_id, source, task_id, ours, due, start_time, end_time)
    values (owner, source, new_id, true, due, start_time, end_time);
  return 'added';
end $$;

-- The key is the check, so these are open to requests that aren't signed in.
revoke execute on function private.import_user() from public, anon, authenticated;
revoke execute on function public.import_list() from public, authenticated;
revoke execute on function public.import_appointment(text, text, date, text, text, text, text, uuid) from public, authenticated;
grant execute on function public.import_list() to anon;
grant execute on function public.import_appointment(text, text, date, text, text, text, text, uuid) to anon;

commit;
