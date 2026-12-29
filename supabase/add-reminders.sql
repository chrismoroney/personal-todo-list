-- For a database made before tasks could repeat every 2 weeks or have their own reminder. Run this once in the
-- Supabase SQL Editor, before putting the new version of the site online. New databases get this from schema.sql.
-- If you use the email check, run email-appointments.sql again afterwards, so it knows the new repeat.
begin;

alter table public.tasks drop constraint tasks_repeat_check;
alter table public.tasks
  add constraint tasks_repeat_check
    check (repeat in ('none', 'daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'yearly')),
  -- Minutes before start_time that the iPhone app reminds you, 0 for at the time. Null goes by the app's own setting.
  add column remind_before smallint check (remind_before between 0 and 10080);

commit;
