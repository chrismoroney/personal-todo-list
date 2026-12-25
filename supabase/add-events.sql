-- For a database made before events and to-dos were separate. Run this once in the Supabase SQL Editor,
-- before putting the new version of the site online. New databases get this from schema.sql.
-- If you use the email check, run email-appointments.sql again afterwards, so it adds events.
begin;

alter table public.tasks
  add column kind text not null default 'task' check (kind in ('task', 'event')),
  add constraint tasks_event_shape check (kind = 'task' or (due is not null and completed_at is null));

-- Open appointments that the email check added, or matched to one you typed, become events.
-- Everything else stays a to-do. You can switch any of them in its edit window.
do $$
begin
  if to_regclass('private.imports') is not null then
    update public.tasks t set kind = 'event', priority = 0
      where t.completed_at is null and t.due is not null
        and exists (select 1 from private.imports i where i.task_id = t.id);
  end if;
end $$;

commit;
