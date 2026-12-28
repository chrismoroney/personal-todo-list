import assert from "node:assert/strict";
import { test } from "node:test";
import { busyBlocks, isOutlookLink } from "./outlook.ts";

const zones = `BEGIN:VTIMEZONE
TZID:Eastern Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE`;
const event = (uid: string, status: string, lines: string) =>
  `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:Secret plans\nX-MICROSOFT-CDO-BUSYSTATUS:${status}\n${lines}\nEND:VEVENT`;
const at = (start: string, end: string) => `DTSTART;TZID=Eastern Standard Time:${start}\nDTEND;TZID=Eastern Standard Time:${end}`;
const read = (events: string[], more = {}) =>
  busyBlocks(["BEGIN:VCALENDAR", "VERSION:2.0", zones, ...events, "END:VCALENDAR"].join("\n").replaceAll("\n", "\r\n"),
    { zone: "America/Los_Angeles", from: "2027-01-01", to: "2027-12-31", allDay: false, ...more });
const when = (blocks: ReturnType<typeof read>) => blocks.map((b) => [b.due, b.start_time, b.end_time].filter(Boolean).join(" "));

test("only busy times come in, on the person's own clock and without their titles", () => {
  const blocks = read(["BUSY", "FREE", "TENTATIVE", "OOF"].map((s) => event(s, s, at("20270106T133000", "20270106T140000"))));
  assert.deepEqual(when(blocks), ["2027-01-06 10:30 11:00"]);
  assert.doesNotMatch(JSON.stringify(blocks), /Secret|BUSY/);
});

test("repeats keep to the meeting's clock, skip removed dates and follow moved or freed ones", () => {
  const blocks = read([
    event("a", "BUSY", `${at("20270303T120000", "20270303T123000")}\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE;UNTIL=20270512T160000Z\nEXDATE;TZID=Eastern Standard Time:20270331T120000`),
    event("a", "BUSY", `${at("20270318T150000", "20270318T153000")}\nRECURRENCE-ID;TZID=Eastern Standard Time:20270317T120000`),
    event("a", "FREE", `${at("20270414T120000", "20270414T123000")}\nRECURRENCE-ID;TZID=Eastern Standard Time:20270414T120000`),
  ]);
  assert.deepEqual(when(blocks), ["2027-03-03 09:00 09:30", "2027-03-18 12:00 12:30", "2027-04-28 09:00 09:30", "2027-05-12 09:00 09:30"]);
  assert.match(blocks[1].work_id, /^[0-9a-f]{32}#20270317$/); // still the 17th's meeting, so its name follows it
});

test("all-day times are off unless asked for, and cover each day once", () => {
  const days = [event("trip", "BUSY", "DTSTART;VALUE=DATE:20270104\nDTEND;VALUE=DATE:20270107"), event("again", "BUSY", "DTSTART;VALUE=DATE:20270105\nDTEND;VALUE=DATE:20270106")];
  assert.deepEqual(read(days), []);
  assert.deepEqual(when(read(days, { allDay: true })), ["2027-01-04", "2027-01-05", "2027-01-06"]);
});

test("a time past midnight stays on its first day", () => {
  assert.deepEqual(when(read([event("late", "BUSY", at("20270107T010000", "20270107T050000"))])), ["2027-01-06 22:00 23:59"]);
});

test("only Outlook links are fetched, and other files are refused", () => {
  assert.ok(isOutlookLink("https://outlook.office365.com/owa/calendar/abc/def/reachcalendar.ics"));
  for (const bad of ["http://outlook.office365.com/a.ics", "https://outlook.office365.com.evil.test/a.ics", "https://x@outlook.office.com/a.ics", "https://169.254.169.254/a.ics", "https://outlook.office365.com/a.html", "nope"])
    assert.equal(isOutlookLink(bad), false, bad);
  assert.throws(() => busyBlocks("<html></html>", { zone: "UTC", from: "2027-01-01", to: "2027-01-02", allDay: false }));
});
