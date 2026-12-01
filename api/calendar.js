// A guest's personal calendar feed. Calendar apps subscribe to /api/calendar?t=<token>.
const session = require("../lib/session");
const { listGuests, householdOf, partyView, bachView } = require("../lib/guests");
const { getContent, bachDaysFor } = require("../lib/content");
const { buildCalendar } = require("../lib/calendar");
const { handle } = require("../lib/http");

module.exports = handle(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const tok = session.readCalToken(url.searchParams.get("t")) || session.read(req);
  if (!tok) { res.statusCode = 401; return res.end("Not found"); }
  const [guests, content] = await Promise.all([listGuests(), getContent()]);
  const me = guests.find((g) => g.id === tok.id);
  if (!me) { res.statusCode = 404; return res.end("Not found"); }
  const members = householdOf(guests, me);
  const party = partyView(members, me);
  const attending = [...new Set(party.members.filter((m) => m.response === "yes").flatMap((m) => m.events))];
  const mine = content.settings.bachVisible ? bachView(members, me, content.bach.rate, tok.n || tok.name, { perTrip: content.bach.perTrip }) : null;
  const joining = mine && mine.rsvp.members.some((m) => m.response && m.response !== "no");
  const ics = buildCalendar({
    id: me.id.replace(/-/g, "").slice(0, 12),
    events: content.events, attending,
    bachDays: joining ? bachDaysFor(content.bach, mine.groups) : null,
    bach: content.bach, mine,
  });
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="${require("../lib/site").slug}.ics"`);
  res.setHeader("Cache-Control", "no-store");
  res.end(ics);
});
