// To-do planner widget for Scriptable (scriptable.app) on iPhone.
// Copy it from /widget on your planner's site, which fills in the three settings below.
// Running it in the app adds To-do Day, To-do Week and To-do Month to your scripts. Pick one of them
// as a widget's Script to choose what it shows. Small widgets always show the day.
// It only reads tasks. Your password is never saved: the sign-in it returns goes in the iOS Keychain.
const SUPABASE_URL = "__SUPABASE_URL__";
const SUPABASE_KEY = "__SUPABASE_KEY__";
const SITE_URL = "__SITE_URL__";

const SESSION = "todo-widget-session";
const SAVED = "todo-widget-saved-";
const VIEWS = ["day", "week", "month"];
const REFRESH_MINUTES = 15;

const BG = Color.dynamic(new Color("#ffffff"), new Color("#171010"));
const INK = Color.dynamic(new Color("#1f1211"), new Color("#f6eae8"));
const SOFT = Color.dynamic(new Color("#6b5856"), new Color("#bba7a4"));
const BRAND = Color.dynamic(new Color("#d01c0c"), new Color("#ff6a55"));
const ON_BRAND = Color.dynamic(new Color("#ffffff"), new Color("#1f1211"));
const BAD = Color.dynamic(new Color("#bf2f14"), new Color("#ff8f73"));

class SignInNeeded extends Error {}

const read = (key) => (Keychain.contains(key) ? JSON.parse(Keychain.get(key)) : null);
const write = (key, value) => Keychain.set(key, JSON.stringify(value));
const forget = (key) => { if (Keychain.contains(key)) Keychain.remove(key); };

const signOut = () => [SESSION, "todo-widget-tasks", ...VIEWS.map((v) => SAVED + v)].forEach(forget);

const scriptFor = (view) => `To-do ${view[0].toUpperCase()}${view.slice(1)}`;

/** A widget's Parameter wins if it has one ("week", "Weekly" and "w" all work). Otherwise the script's name decides. */
function viewFrom(parameter, name) {
  const typed = String(parameter ?? "").trim().toLowerCase();
  return VIEWS.find((v) => typed && v[0] === typed[0]) ?? VIEWS.find((v) => name === scriptFor(v)) ?? "day";
}

// ---- Dates: YYYY-MM-DD text, with the same repeat rules as lib/dates.ts ----
function toDay(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toDate(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(day, n) {
  const d = toDate(day);
  return toDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

function nextDue(due, repeat, today, anchor) {
  let next = due;
  do {
    if (repeat === "monthly" || repeat === "yearly") {
      const d = toDate(next);
      const month = d.getMonth() + (repeat === "yearly" ? 12 : 1);
      const last = new Date(d.getFullYear(), month + 1, 0).getDate();
      next = toDay(new Date(d.getFullYear(), month, Math.min(anchor, last)));
    } else next = addDays(next, repeat === "weekly" ? 7 : repeat === "biweekly" ? 14 : 1);
  } while (next <= today || (repeat === "weekdays" && [0, 6].includes(toDate(next).getDay())));
  return next;
}

/** The days a view covers. Weeks run Sunday to Saturday, like the planner. */
function daysIn(view, today) {
  if (view === "day") return [today];
  const d = toDate(today);
  const start = view === "week" ? addDays(today, -d.getDay()) : addDays(today, 1 - d.getDate());
  const count = view === "week" ? 7 : new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

const isEvent = (task) => task.kind === "event";

/** Events on the given days, in order. One that repeats does so on every date, checked off or not. */
function eventsOn(tasks, days) {
  const end = days[days.length - 1];
  const found = [];
  for (const task of tasks.filter(isEvent)) {
    const anchor = task.repeat_day ?? toDate(task.due).getDate();
    for (let day = task.due; day <= end; day = nextDue(day, task.repeat, day, anchor)) {
      if (day >= days[0]) found.push({ ...task, due: day });
      if (task.repeat === "none") break;
    }
  }
  const key = (t) => `${t.due} ${t.start_time ?? ""}`;
  return found.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** What the list shows: overdue to-dos, then each day's events and to-dos from today on. */
function agenda(tasks, days, today) {
  const ahead = eventsOn(tasks, days.filter((d) => d >= today));
  const todos = tasks.filter((t) => !isEvent(t));
  return [...todos.filter((t) => t.due < today),
    ...days.filter((d) => d >= today).flatMap((d) => [...ahead, ...todos].filter((t) => t.due === d))];
}

/** What's on each day: events, open to-dos, then the later dates of repeating ones. */
function byDay(tasks, days, today) {
  const map = new Map(days.map((d) => [d, []]));
  const end = days[days.length - 1];
  for (const task of eventsOn(tasks, days)) map.get(task.due).push({ task });
  const todos = tasks.filter((t) => !isEvent(t));
  for (const task of todos) map.get(task.due)?.push({ task });
  for (const task of todos) {
    if (task.repeat === "none") continue;
    const anchor = task.repeat_day ?? toDate(task.due).getDate();
    let next = nextDue(task.due, task.repeat, today, anchor);
    while (next <= end) {
      map.get(next)?.push({ task, later: true });
      next = nextDue(next, task.repeat, today, anchor);
    }
  }
  return map;
}

// ---- Supabase ----
async function send(path, { token, body } = {}) {
  const req = new Request(SUPABASE_URL + path);
  req.timeoutInterval = 15;
  req.headers = { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
  if (body) {
    req.method = "POST";
    req.body = JSON.stringify(body);
  }
  const json = await req.loadJSON();
  return { status: req.response.statusCode, json };
}

async function startSession(grant, body) {
  const { status, json } = await send(`/auth/v1/token?grant_type=${grant}`, { body });
  if (status === 200) {
    const session = { access: json.access_token, refresh: json.refresh_token, expires: Date.now() + json.expires_in * 1000 };
    // Each refresh replaces the old token, so save the new one right away.
    write(SESSION, session);
    return session;
  }
  const message = json.msg || json.error_description || `Sign-in failed (${status}).`;
  // Too many requests or a server problem will pass. Anything else needs a new sign-in.
  throw status === 429 || status >= 500 ? new Error(message) : new SignInNeeded(message);
}

async function loadTasks(view) {
  let session = read(SESSION);
  if (!session) throw new SignInNeeded("Not signed in.");
  const renew = async () => { session = await startSession("refresh_token", { refresh_token: session.refresh }); };
  if (session.expires < Date.now() + 60_000) await renew();

  const days = daysIn(view, toDay(new Date()));
  const path = "/rest/v1/tasks?select=id,kind,title,due,start_time,repeat,repeat_day,labels(color)&completed_at=is.null"
    + `&due=lte.${days[days.length - 1]}&order=due.asc,start_time.asc,priority.desc,created_at.asc`;
  let result = await send(path, { token: session.access });
  if (result.status === 401) {
    await renew();
    result = await send(path, { token: session.access });
  }
  if (result.status !== 200) throw new Error(result.json.message || `Couldn't load tasks (${result.status}).`);
  const data = { tasks: result.json, at: Date.now() };
  // Kept for when there's no connection.
  const useful = data.tasks.filter((t) => !isEvent(t) || t.repeat !== "none" || t.due >= days[0]);
  write(SAVED + view, { ...data, tasks: useful.slice(0, 300) });
  return data;
}

// ---- Widget ----
/** The time and title, so a cut-off line still shows when it is. */
function nameOf(task) {
  if (!task.start_time) return task.title;
  const [h, m] = task.start_time.split(":").map(Number);
  return `${new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} ${task.title}`;
}

function addText(to, text, font, color, lines = 1) {
  const t = to.addText(text);
  t.font = font;
  if (color) t.textColor = color;
  t.lineLimit = lines;
  return t;
}

const format = (day, options) => toDate(day).toLocaleDateString(undefined, options);

/** A fixed-size line, which centers what's in it. */
function addLine(to, width, height) {
  const line = to.addStack();
  line.size = new Size(width, height);
  line.centerAlignContent();
  return line;
}

function addDot(to, task, size, { faded, color } = {}) {
  const dot = to.addImage(SFSymbol.named(isEvent(task) ? "square.fill" : "circle.fill").image);
  dot.imageSize = new Size(size, size);
  dot.tintColor = color ?? (task.labels ? new Color(task.labels.color) : SOFT);
  if (faded) dot.imageOpacity = 0.5;
}

/** One day in a calendar: an optional weekday letter, the date, and a dot per task. */
function addCell(row, day, items, today, { width, height, font, dots, letter }) {
  const cell = row.addStack();
  cell.size = new Size(width, height);
  cell.layoutVertically();
  cell.centerAlignContent();
  if (!day) return cell.addSpacer(); // Keeps the empty cell's space
  cell.url = `${SITE_URL}/?day=${day}`;
  const isToday = day === today;
  if (isToday) {
    cell.backgroundColor = BRAND;
    cell.cornerRadius = 5;
  }
  if (letter) addText(addLine(cell, width, font - 1), format(day, { weekday: "narrow" }), Font.systemFont(font - 3), isToday ? ON_BRAND : SOFT);
  const late = day < today && items.some(({ task }) => !isEvent(task));
  const date = addText(addLine(cell, width, font + 2), String(toDate(day).getDate()), isToday ? Font.boldSystemFont(font) : Font.systemFont(font),
    isToday ? ON_BRAND : late ? BAD : day < today ? SOFT : INK);
  date.minimumScaleFactor = 0.7;
  const size = font > 12 ? 5 : 3;
  const marks = addLine(cell, width, size);
  marks.spacing = 2;
  for (const { task, later } of items.slice(0, dots)) addDot(marks, task, size, { faded: later, color: isToday ? ON_BRAND : null });
}

function addWeek(to, items, today, cell) {
  const row = to.addStack();
  [...items].forEach(([day, list], i) => {
    if (i) row.addSpacer();
    addCell(row, day, list, today, { ...cell, letter: true });
  });
}

function addMonth(to, items, today, cell) {
  const grid = to.addStack();
  grid.layoutVertically();
  if (!cell.stretch) grid.size = new Size(cell.width * 7, 0);
  const days = [...items.keys()];
  const cells = [...Array(toDate(days[0]).getDay()).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const letters = grid.addStack();
  for (let i = 0; i < 7; i++) {
    if (i && cell.stretch) letters.addSpacer();
    addText(addLine(letters, cell.width, cell.font + 3), format(addDays("2023-01-01", i), { weekday: "narrow" }), Font.systemFont(cell.font - 1), SOFT); // a Sunday
  }
  for (let i = 0; i < cells.length; i += 7) {
    const row = grid.addStack();
    cells.slice(i, i + 7).forEach((day, n) => {
      if (n && cell.stretch) row.addSpacer();
      addCell(row, day, items.get(day) ?? [], today, cell);
    });
  }
}

/** The list of tasks. A last line says how many didn't fit, when there's room to spare for it. */
function addList(to, tasks, today, room, view, showDay) {
  const list = to.addStack();
  list.layoutVertically();
  list.spacing = 4;
  if (!tasks.length) {
    addText(list, view === "day" ? "Nothing planned today." : `Nothing left this ${view}.`, Font.systemFont(13), SOFT, 2);
    return;
  }
  const shown = tasks.slice(0, tasks.length > room && room > 3 ? room - 1 : room);
  for (const t of shown) {
    const late = t.due < today;
    const row = list.addStack();
    row.centerAlignContent();
    row.spacing = 6;
    // Small widgets ignore this: iOS gives them a single link.
    row.url = `${SITE_URL}/?day=${t.due}&task=${t.id}`;
    addDot(row, t, 7);
    addText(row, nameOf(t), Font.systemFont(13), late ? BAD : INK);
    if (showDay && t.due !== today) {
      row.addSpacer();
      const soon = view === "week" && !late;
      addText(row, format(t.due, soon ? { weekday: "short" } : { month: "short", day: "numeric" }), Font.systemFont(11), late ? BAD : SOFT);
    }
  }
  if (tasks.length > shown.length && room > 3) addText(list, `+${tasks.length - shown.length} more`, Font.systemFont(11), SOFT);
}

/** Each size gets its own layout: small is today at a glance, large shows the most. */
function build(family, view, data, problem) {
  const w = new ListWidget();
  w.url = view === "day" ? SITE_URL : `${SITE_URL}/?view=${view}`;
  const now = new Date();
  const today = toDay(now);
  // iOS treats this as the earliest time, and decides when to actually refresh.
  w.refreshAfterDate = new Date(Math.min(now.getTime() + REFRESH_MINUTES * 60_000, toDate(addDays(today, 1)).getTime()));
  const days = daysIn(view, today);
  // A saved copy can be from an earlier day.
  const loaded = (data?.tasks ?? []).filter((t) => t.due <= days[days.length - 1]);
  const tasks = agenda(loaded, days, today);

  // Lock Screen: iOS picks the colors.
  if (family.startsWith("accessory")) {
    if (!data) addText(w, "Can't load", Font.caption1());
    else if (family === "accessoryCircular") addText(w, String(tasks.length), Font.boldSystemFont(22)).centerAlignText();
    else {
      const when = view === "day" ? "today" : `this ${view}`;
      addText(w, tasks.length ? `${tasks.length} left ${when}` : `Clear ${when}`, Font.headline());
      if (family === "accessoryRectangular") for (const t of tasks.slice(0, 2)) addText(w, nameOf(t), Font.caption1());
    }
    return w;
  }

  const small = family === "small";
  const large = family === "large";
  const extraLarge = family === "extraLarge";
  w.backgroundColor = BG;
  w.setPadding(12, 14, 12, 14);

  const top = w.addStack();
  top.centerAlignContent();
  const title = view === "day" ? "Today" : view === "week" ? "This week" : format(today, { month: "long" });
  addText(top, title, Font.boldSystemFont(small ? 14 : 16), BRAND);
  top.addSpacer();
  if (data) addText(top, String(tasks.length), Font.boldSystemFont(small ? 14 : 16), INK);
  w.addSpacer(view === "month" && !large && !extraLarge ? 2 : 6);

  if (!data) {
    addText(w, problem, Font.systemFont(13), SOFT, 5);
    w.addSpacer();
    return w;
  }

  if (view === "day") addList(w, tasks, today, large || extraLarge ? 12 : 4, view, !small);
  else {
    const items = byDay(loaded, days, today);
    if (view === "week") {
      addWeek(w, items, today, { width: 36, height: large || extraLarge ? 46 : 40, font: 15, dots: 3 });
      w.addSpacer(6);
      addList(w, tasks, today, large || extraLarge ? 9 : 2, view, true);
    } else if (large) {
      addMonth(w, items, today, { width: 36, height: 25, font: 13, dots: 3, stretch: true });
      w.addSpacer(6);
      addList(w, tasks, today, 4, view, true);
    } else {
      const both = w.addStack();
      both.topAlignContent();
      addMonth(both, items, today, extraLarge ? { width: 42, height: 38, font: 15, dots: 3 } : { width: 18, height: 14, font: 9, dots: 2 });
      both.addSpacer(16);
      addList(both, tasks, today, extraLarge ? 11 : 4, view, extraLarge);
      both.addSpacer();
    }
  }
  w.addSpacer();
  if (problem) {
    const f = new DateFormatter();
    f.useShortDateStyle();
    f.useShortTimeStyle();
    // The small and medium sizes have no spare line, so it goes beside the title.
    if (large || extraLarge) addText(w, `${problem} Saved ${f.string(new Date(data.at))}`, Font.systemFont(10), SOFT);
    else {
      top.addSpacer(4);
      addText(top, small ? "old" : `Saved ${f.string(new Date(data.at))}`, Font.systemFont(10), SOFT);
    }
  }
  return w;
}

async function render(family, picked) {
  // Small widgets are only for the day, whichever script they use.
  const view = family === "small" ? "day" : picked;
  try {
    return build(family, view, await loadTasks(view));
  } catch (e) {
    if (e instanceof SignInNeeded) return build(family, view, null, "Open Scriptable and run this script to sign in.");
    return build(family, view, read(SAVED + view), "Couldn't refresh.");
  }
}

// ---- Running it in the app ----
async function signIn() {
  let message = "Use your planner email and password.";
  for (;;) {
    const box = new Alert();
    box.title = "Sign in to your planner";
    box.message = message;
    box.addTextField("Email").setEmailAddressKeyboard();
    box.addSecureTextField("Password");
    box.addAction("Sign in");
    box.addCancelAction("Cancel");
    if ((await box.presentAlert()) === -1) return false;
    try {
      await startSession("password", { email: box.textFieldValue(0).trim(), password: box.textFieldValue(1) });
      return true;
    } catch (e) {
      message = e instanceof SignInNeeded ? e.message : "Couldn't reach the server. Try again.";
    }
  }
}

async function tell(title, message) {
  const box = new Alert();
  box.title = title;
  box.message = message;
  box.addAction("OK");
  await box.presentAlert();
}

/** Saves this script under a name for each view, so a widget can pick its view from Scriptable's list. */
async function addViews() {
  try {
    const local = FileManager.local();
    const files = local.isFileStoredIniCloud(module.filename) ? FileManager.iCloud() : local;
    const source = files.readString(module.filename);
    let changed = false;
    for (const view of VIEWS) {
      const path = files.joinPath(files.documentsDirectory(), `${scriptFor(view)}.js`);
      if (path === module.filename) continue;
      if (files.fileExists(path)) {
        if (files.isFileStoredIniCloud(path)) await files.downloadFileFromiCloud(path);
        if (files.readString(path) === source) continue;
      }
      files.writeString(path, source);
      changed = true;
    }
    if (changed) await tell("Widgets ready", `When you edit a widget, set Script to ${VIEWS.map(scriptFor).join(", ")}.`);
  } catch {
    await tell("Couldn't add the widget choices", "You can still set a widget's Script to this one, and its Parameter to day, week or month.");
  }
}

async function choose(title, options) {
  const menu = new Alert();
  menu.title = title;
  for (const o of options) menu.addAction(o);
  menu.addCancelAction("Cancel");
  return menu.presentSheet();
}

async function runInApp() {
  // First, so that pasting in an update and running it updates every widget.
  await addViews();
  if (read(SESSION)) {
    const menu = new Alert();
    menu.title = "To-do widget";
    menu.addAction("Preview");
    menu.addAction("Sign in again");
    menu.addDestructiveAction("Sign out");
    menu.addCancelAction("Cancel");
    const choice = await menu.presentSheet();
    if (choice === -1) return;
    if (choice === 2) {
      signOut();
      return;
    }
    if (choice === 1 && !(await signIn())) return;
  } else if (!(await signIn())) return;
  const size = await choose("Size", ["Small", "Medium", "Large"]);
  if (size === -1) return;
  const view = size === 0 ? 0 : await choose("Show", ["Day", "Week", "Month"]);
  if (view === -1) return;
  const w = await render(["small", "medium", "large"][size], VIEWS[view]);
  await [() => w.presentSmall(), () => w.presentMedium(), () => w.presentLarge()][size]();
}

if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(await render(config.widgetFamily || "medium", viewFrom(args.widgetParameter, Script.name())));
else await runInApp();
Script.complete();
