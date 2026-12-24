-- For a database made before tasks had times. Run this once in the Supabase SQL Editor,
-- before putting the new version of the site online. New databases get this from schema.sql.
begin;

alter table public.tasks
  add column start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column end_time text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add constraint tasks_time_needs_day check (start_time is null or due is not null),
  add constraint tasks_end_after_start check (end_time is null or (start_time is not null and end_time > start_time));

commit;
