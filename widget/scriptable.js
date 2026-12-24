// To-do planner widget for Scriptable (scriptable.app) on iPhone.
// Copy it from /widget on your planner's site, which fills in the three settings below.
// It only reads tasks. Your password is never saved: the sign-in it returns goes in the iOS Keychain.
const SUPABASE_URL = "__SUPABASE_URL__";
const SUPABASE_KEY = "__SUPABASE_KEY__";
const SITE_URL = "__SITE_URL__";

const SESSION = "todo-widget-session";
const SAVED = "todo-widget-tasks";
const REFRESH_MINUTES = 15;

const BG = Color.dynamic(new Color("#ffffff"), new Color("#171010"));
const INK = Color.dynamic(new Color("#1f1211"), new Color("#f6eae8"));
const SOFT = Color.dynamic(new Color("#6b5856"), new Color("#bba7a4"));
const BRAND = Color.dynamic(new Color("#d01c0c"), new Color("#ff6a55"));
const BAD = Color.dynamic(new Color("#bf2f14"), new Color("#ff8f73"));

class SignInNeeded extends Error {}

const read = (key) => (Keychain.contains(key) ? JSON.parse(Keychain.get(key)) : null);
const write = (key, value) => Keychain.set(key, JSON.stringify(value));
const forget = (key) => { if (Keychain.contains(key)) Keychain.remove(key); };

function toDay(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

async function loadTasks() {
  let session = read(SESSION);
  if (!session) throw new SignInNeeded("Not signed in.");
  const renew = async () => { session = await startSession("refresh_token", { refresh_token: session.refresh }); };
  if (session.expires < Date.now() + 60_000) await renew();

  const path = "/rest/v1/tasks?select=title,due,labels(color)&completed_at=is.null"
    + `&due=lte.${toDay(new Date())}&order=due.asc,priority.desc,created_at.asc`;
  let result = await send(path, { token: session.access });
  if (result.status === 401) {
    await renew();
    result = await send(path, { token: session.access });
  }
  if (result.status !== 200) throw new Error(result.json.message || `Couldn't load tasks (${result.status}).`);
  const data = { total: result.json.length, tasks: result.json.slice(0, 12), at: Date.now() };
  write(SAVED, data);
  return data;
}

// ---- Widget ----
function addText(to, text, font, color, lines = 1) {
  const t = to.addText(text);
  t.font = font;
  if (color) t.textColor = color;
  t.lineLimit = lines;
  return t;
}

function build(family, data, problem) {
  const w = new ListWidget();
  w.url = SITE_URL;
  const now = new Date();
  // iOS treats this as the earliest time, and decides when to actually refresh.
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  w.refreshAfterDate = new Date(Math.min(now.getTime() + REFRESH_MINUTES * 60_000, midnight));

  // Lock Screen: iOS picks the colors.
  if (family.startsWith("accessory")) {
    if (!data) addText(w, "Sign in", Font.caption1());
    else if (family === "accessoryCircular") {
      const n = addText(w, String(data.total), Font.boldSystemFont(22));
      n.centerAlignText();
    } else {
      addText(w, data.total ? `${data.total} to do` : "All done", Font.headline());
      if (family === "accessoryRectangular") for (const t of data.tasks.slice(0, 2)) addText(w, t.title, Font.caption1());
    }
    return w;
  }

  w.backgroundColor = BG;
  w.setPadding(14, 14, 14, 14);
  const top = w.addStack();
  top.centerAlignContent();
  addText(top, "Today", Font.boldSystemFont(16), BRAND);
  top.addSpacer();
  if (data) addText(top, String(data.total), Font.boldSystemFont(16), INK);
  w.addSpacer(8);

  if (!data) {
    addText(w, problem, Font.systemFont(13), SOFT, 5);
    w.addSpacer();
    return w;
  }

  const today = toDay(now);
  const room = family === "large" || family === "extraLarge" ? 11 : 4;
  // Leave the last line for "+ more" when they don't all fit.
  const shown = data.tasks.slice(0, data.total > room ? room - 1 : room);
  if (!shown.length) addText(w, "Nothing due today.", Font.systemFont(14), SOFT, 2);
  for (const t of shown) {
    const row = w.addStack();
    row.centerAlignContent();
    row.spacing = 7;
    const dot = addText(row, "●", Font.systemFont(9), SOFT);
    if (t.labels) dot.textColor = new Color(t.labels.color);
    addText(row, t.title, Font.systemFont(14), t.due < today ? BAD : INK);
    w.addSpacer(5);
  }
  if (data.total > shown.length) addText(w, `+${data.total - shown.length} more`, Font.systemFont(12), SOFT);
  w.addSpacer();
  if (problem) {
    const f = new DateFormatter();
    f.useShortDateStyle();
    f.useShortTimeStyle();
    addText(w, `${problem} Saved ${f.string(new Date(data.at))}`, Font.systemFont(10), SOFT, 2);
  }
  return w;
}

async function render(family) {
  try {
    return build(family, await loadTasks());
  } catch (e) {
    if (e instanceof SignInNeeded) return build(family, null, "Open Scriptable and run this script to sign in.");
    return build(family, read(SAVED), "Couldn't refresh.");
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

async function runInApp() {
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
      forget(SESSION);
      forget(SAVED);
      return;
    }
    if (choice === 1 && !(await signIn())) return;
  } else if (!(await signIn())) return;
  await (await render("medium")).presentMedium();
}

if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(await render(config.widgetFamily || "medium"));
else await runInApp();
Script.complete();
