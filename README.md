# Personal calendar and to-do list

A planner for phone and computer that keeps events and to-dos, with labels, dates, priorities, repeats and search. It's a Next.js app that stores its data in Supabase and can be hosted on Vercel.

## Try it now

You need Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. Until you connect a database, the app runs in demo mode and saves tasks only in that browser. Demo tasks don't move to the database later.

## Connect the database

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste in all of [`supabase/schema.sql`](supabase/schema.sql), and run it once.
3. Go to **Authentication > Users**, add a user with your email and a strong password, and choose to auto-confirm it. This is your login for the app. It gets the Work, Personal, Exercise and Misc labels.
4. Go to **Authentication > Sign In / Providers** and turn off **Allow new users to sign up**, so that nobody else can make an account.
5. Copy the example settings file, then fill in the project URL and publishable key. The **Connect** button at the top of your project shows both.

   ```bash
   cp .env.example .env.local
   ```

6. Restart `npm run dev` and sign in.

Git ignores `.env.local`. Use only the publishable key: a secret or `service_role` key would give anyone who opens the site full access to your data.

If your database is from before tasks had times, run [`supabase/add-times.sql`](supabase/add-times.sql) once in the SQL Editor before you put the new version online.

If it's from before events and to-dos were separate, run [`supabase/add-events.sql`](supabase/add-events.sql) once, also before you put the new version online. Appointments that the email check added become events. If you use the email check, then run all of [`supabase/email-appointments.sql`](supabase/email-appointments.sql) again, which keeps your keys. Update the Scriptable widget or iPhone app too, or they'll show past events as overdue.

If it's from before tasks could repeat every 2 weeks or have their own reminder, run [`supabase/add-reminders.sql`](supabase/add-reminders.sql) once, before you put the new version online. If you use the email check, then run all of [`supabase/email-appointments.sql`](supabase/email-appointments.sql) again. Update the Scriptable widget too, or it shows an every-2-weeks task on every day.

Then run all of [`supabase/work-calendar.sql`](supabase/work-calendar.sql), for new and existing databases alike. The planner needs it even if you don't connect a work calendar. On an existing database, run it before you put the new version online.

## Put it online

1. Push this repo to GitHub.
2. In [Vercel](https://vercel.com), import the repo.
3. Add the same two settings from `.env.local` as environment variables, then deploy. If you add or change them later, redeploy.

Each push to `main` then updates the site.

## On your phone

Open the site in Safari on iPhone, or Chrome on Android, and choose **Add to Home Screen**. It opens full screen like an app.

On iPhone you can also add widgets for your day, week or month. Small widgets show today; medium and large can show any of the three. Open `/widget` on your site and follow the steps. It uses the free [Scriptable](https://scriptable.app) app. To choose a view, edit the widget and set **Script** to **To-do Day**, **To-do Week** or **To-do Month**. Tap a day or a task on a medium or large widget to open it in your browser, where you can mark the task done. iOS decides how often they refresh. After an update to the script, copy it from `/widget` again, paste it over **To-do** in Scriptable and run it once.

## iPhone app

The `ios` folder has an iPhone app with Day, Week and Month widgets that work right on the Home Screen: tap a day to see only that day, tap **Show all** to go back, check things off, and move between weeks and months. The app itself opens your planner. It needs a Mac with Xcode, and iOS 17 or later.

1. Run `ios/setup.sh`. It copies your project URL and publishable key from `.env.local` into the app. If your site isn't the one in the script, add its address: `ios/setup.sh https://your-site.vercel.app`.
2. Open `ios/ToDo.xcodeproj` in Xcode. Under **Signing & Capabilities**, choose your team for both **ToDo** and **ToDoWidget**.
3. Connect your iPhone, choose it at the top of the window and press Run.
4. Open the app and sign in, then add a **To-do** widget from the Home Screen.

Widgets can't scroll, so the arrows under a long list page through it. A task you check off without a connection is kept on your phone, marked with a crossed-out cloud, and saved the next time the widget refreshes. Widgets ask for new tasks about every 30 minutes, and right after you change something in the app. If a widget shows a time next to the refresh button, its tasks are from then.

### Reminders

The app offers reminders when you first open it. After that, tap **Reminders** at the top of the planner to change them. You can get:

- a reminder before each event that has a time, one hour ahead unless you change it
- one list at 8 PM of the next day's events, including all-day ones
- a reminder when a to-do with a time is due

An event or to-do with a time can also have its own reminder, such as 1 hour before. Pick it under **Reminder** when you add it or in its edit window, on the phone or the computer. It wins over the settings above, so a to-do can remind you an hour ahead while the rest remind you when they're due. The planner's site doesn't send reminders itself, so they come from the app.

Your iPhone keeps the next 60 reminders, so they arrive without a connection. They update when you open or change something in the app, and each time a widget refreshes. Keep a widget on your Home Screen so that appointments added from email or on your computer get reminders without opening the app. One added after its reminder time has passed doesn't get that reminder.

With a free Apple account the app stops opening after 7 days. Press Run again to renew it. A paid developer account lasts a year.

If you fork this, change `io.github.chrismoroney.todo` to your own identifier throughout the `ios` folder.

## Events and to-dos

An **event** is something that happens, such as an appointment. It has a date, usually a time, and no checkbox. When it's over it moves into the past by itself and is never overdue. A repeating event shows on all of its dates, and editing or deleting it changes all of them.

A **to-do** is something you finish. It stays, and turns overdue, until you check it off.

Pick one when you add something, or switch it later in the edit window. Events show as bars and to-dos as circles, and events come first on each day. The **Events** and **To-dos** buttons show only one kind.

### When a save fails

If a change can't be saved, for example on a bad connection, it stays on screen with a message that it isn't saved yet. Anything you change after that waits behind it.

- **Try again** saves the waiting changes in the order you made them. The planner also tries once by itself when your device comes back online.
- **Discard** drops all of them and loads the saved list again.

If the server refuses a change for another reason, the message says why, and the planner doesn't try that one again by itself.

Waiting changes are kept only in the open page. Your browser warns you before you close it with something unsaved, though some phone browsers and the iPhone app can close without asking.

### Overlaps

The planner warns you when an event you're adding or editing is at the same time as another one, including work meetings. You can still save it. Overlaps already on your calendar say so in lists, and have a **!** in the week and month grids.

It looks a year ahead, on every date of a repeating event. An event without an end counts as an hour. All-day events and to-dos never overlap anything, and neither do events that start just as another ends.

## Quick add

Type it the way you'd say it, and the date, time and repeat fill themselves in:

- `Dentist Friday at 3pm`
- `Lunch with Sam tomorrow 12 to 1`
- `Pay rent on the 1st of every month`
- `Set out the bins every other Tuesday at 8:30pm`
- `Submit report by Jan 8`

The line under the box shows what was understood before you add it. Pick a different date, time or type there and your choice wins. If a word such as "Friday" belongs in the title, select **Keep my words**. Without "am" or "pm" it goes by what's likely, so "at 3" is the afternoon and "dinner at 7" is the evening.

Something with a time becomes an event, unless it starts with something to do ("Call", "Pay", "Pick up"), has a deadline ("by 5pm"), or you've filtered the list to one kind. "Next Friday" is the Friday of next week. More than one date, such as "Monday and Wednesday", isn't supported and stays in the title.

You can also use symbols, such as `Call the dentist #personal @fri @3pm !high`.

| Type | For |
| --- | --- |
| `#work` | A label. The first few letters are enough. For a name with spaces, use dashes: `#side-project` |
| `@today` `@tomorrow` `@fri` `@12/30` | A due date. `12/30` is month, then day |
| `@3pm` `@15:30` `@3pm-4:30pm` | A time, or a start and end. Without a date, it's today unless the view you're in sets one |
| `!low` `!med` `!high` | A priority |
| `!event` | An event instead of a to-do |

When you finish a repeating task, the next one is created. If you missed a few, it skips ahead to the next date after today.

If you don't need to do it this time, open it and select **Skip this time**. It moves to that same next date without going into Done, and **Undo** puts the original date back. A monthly or yearly one keeps its day, so one for the 31st goes back to the 31st after a short month. Save or cancel any other edits in the window first.

In **Today**, **Move all to today** next to Overdue gives everything listed there today's date, and **Undo** puts the original dates back. Repeats keep their usual day: if you move Monday's weekly to-do to Thursday, Thursday's becomes a one-time to-do and the weekly one carries on from the next Monday.

### Move a to-do

Select **Move** next to an open to-do in a list to change its date without opening it: **Today**, **Tomorrow**, **This weekend**, **Next week** or **Pick a date**. The menu leaves out its current date. **This weekend** is the coming Saturday, or today if it's already the weekend, and **Next week** is the coming Monday. The time, label and reminder stay the same, and **Undo** puts everything back.

Repeats keep their usual days, as with **Move all to today**. If you move one past other dates it repeats on, those stay too: a daily to-do moved from Friday to Monday becomes a one-time to-do on Monday, and the daily one carries on from Saturday. If you move it to the very next date it repeats on, you get one to-do there, not two.

Events don't have a Move button, and neither do the week and month grids.

## Week and month

**Week** and **Month** show events as colored blocks and every to-do on its due date: overdue ones in red, finished ones crossed out, and later dates of a repeating task in italics. To-dos with no date are listed underneath. Check a task off right in the grid, use the arrows to move around, and select a date to open that day. In the month view on a phone, tap a day to see its tasks and check them off.

## Appointments from email

A scheduled Claude task can read your Gmail a few times a day and add appointments as events. New ones have "Needs review" in their notes. If an email moves an appointment that the check added, the event moves too. It never changes anything you typed, or ones you've edited since, and it doesn't bring back ones you deleted.

The task gets a key that can only list what's coming up (title, date and time) and add or move its own, up to 25 new ones a day. The database keeps only a fingerprint of the key.

1. Run all of [`supabase/email-appointments.sql`](supabase/email-appointments.sql) in the Supabase SQL Editor.
2. On your Mac, run `email-check/new-key.sh`. It copies a new key and prints its fingerprint. Then run this in the SQL Editor with the fingerprint and your login email:

   ```sql
   insert into private.import_keys (key_hash, user_id)
   select 'FINGERPRINT', id from auth.users where email = 'YOU@EXAMPLE.COM';
   ```

3. At [claude.ai/code](https://claude.ai/code), make a cloud environment just for this. Add `TODO_URL` and `TODO_PUBLISHABLE_KEY` as environment variables, with the same values as in `.env.local`. Under **Network secrets**, add a secret for your Supabase host with the header name `X-Import-Key`, no prefix, and the key as the value.
4. Make a scheduled task that uses this repo, that environment and only the Gmail connector, with the prompt "Follow `email-check/instructions.md`."

To include text messages, make an automation in the iPhone's Shortcuts app for messages that contain a word such as "appointment". Have it email the text to your Gmail address with the subject `Text for to-do list`. Each word needs its own automation.

To cut it off, delete the row in `private.import_keys`.

## Work calendar

The planner can show when you're busy in Outlook as events with the Work label. Check that your company allows it first.

1. In Outlook on the web, go to **Settings > Calendar > Shared calendars**. Share the calendar with your personal email as **Can view when I'm busy**, or publish it if you have that option.
2. Copy the calendar's link, which ends in `.ics`. Treat it like a password: anyone who has it can see when you're busy.
3. At the bottom of the planner, select **Connect your work calendar** and paste it there.

Only times marked busy come in. Free, tentative and away times are left out, and so are all-day ones unless you ask for them. The planner never keeps the titles in the file, and nothing in Outlook changes.

Each time is called "Work meeting", or whatever you choose. Select one to give it your own name, for just that date or every date of a repeating meeting. The name stays when the meeting moves. It's saved in your planner's database, so keep confidential details out of it.

The planner checks for changes when you open it and about every 15 minutes while it's open. The iPhone app and its widgets check too, about every 30 minutes. Outlook can take a few hours to update the link itself. **Work calendar > Disconnect** removes the link, the events and your names for them.

## Download your data

At the bottom of the planner, select **Download my data**. There are two choices:

- **Backup** saves one JSON file with every event, to-do and label, including everything you've finished. It also has a version number and the date it was made. The planner can't restore from one yet.
- **Calendar file** saves your events, with their repeats, as an `.ics` file that other calendar apps can open. To-dos and reminders aren't in it. Times have no time zone, like in the planner, so 3 PM is 3 PM wherever you open it. An app that ignores this may show times shifted, so check a few after you import.

Busy times from the work calendar are in neither file, and nor are its link, your account details or any keys. The files are made in your browser and sent nowhere. If some of your data can't be loaded, you get an error and no file.

It works in demo mode too. The iPhone app can't save files, so use Safari there.

## Where things are

| Path | What it holds |
| --- | --- |
| `components/Planner.tsx` | The main screen |
| `components/Calendar.tsx` | The week and month grids |
| `components/Move.tsx` | The Move menu and its date window |
| `lib/store.ts` | Reading and writing, for both Supabase and demo mode |
| `lib/queue.ts` | Changes waiting to be saved, and trying them again |
| `lib/dates.ts`, `lib/parse.ts`, `lib/plain.ts` | Repeat rules, calendar dates, moving to-dos and quick add |
| `widget/scriptable.js` | The iPhone widget |
| `lib/download.ts`, `components/Download.tsx` | Making the backup and calendar files, and the window for them |
| `lib/overlaps.ts` | Finding events at the same time |
| `lib/outlook.ts`, `app/api/work/route.ts` | Reading the work calendar and fetching it |
| `ios/` | The iPhone app, its widgets and reminders |
| `supabase/schema.sql` | Tables and access rules |
| `email-check/` | What the scheduled email check does, and how it reaches the list |

Run `npm test` for the repeat, calendar, quick add, saving, work calendar and download tests, and `npm run build` to check the whole app.
