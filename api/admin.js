// Admin tab data: who has visited, when, for how long, what they did, who hasn't visited yet,
// visits where nobody signed in, and sign-ins that didn't work. Celeste and Perry only.
const { send, handle } = require("../lib/http");
const session = require("../lib/session");
const { listGuests, normName, householdOf } = require("../lib/guests");
const { STATUS_YES, STATUS_NO, NOT_ATTENDING_OPTION, BACH_TAG } = require("../lib/config");
const { TYPES, isAdmin, listVisits } = require("../lib/visits");
const { notify, notifyProblem } = require("../lib/notify");

module.exports = handle(async (req, res) => {
  const s = session.read(req);
  if (!s || !isAdmin(s.name)) return send(res, 404, { error: "Not found" });
  // "Send a test notification" button: proves RSVP notifications reach Notion.
  if (req.method === "POST") {
    try {
      await notify(`Test from the Admin tab (sent by ${s.name}): RSVP notifications are working.`);
      return send(res, 200, { ok: true });
    } catch (e) {
      return send(res, 200, { ok: false, error: notifyProblem(e) });
    }
  }
  const [guests, all] = await Promise.all([listGuests(), listVisits()]);
  const visits = all.filter((v) => v.guestId && v.type !== TYPES.failed);
  const anon = all.filter((v) => v.type === TYPES.anon);
  const failed = all.filter((v) => v.type === TYPES.failed);

  // One line per person who can sign in: each guest, and each named plus one.
  const people = [];
  for (const g of guests) {
    if (isAdmin(g.name)) continue;
    people.push({ name: g.name, guestId: g.id, household: g.household });
    if (g.plusOne && g.plusName && !isAdmin(g.plusName)) people.push({ name: g.plusName, guestId: g.id, household: g.household, plus: true });
  }
  // RSVPs: one row per guest-list row, plus one included. Replies come straight from the guest list.
  const reply = (st) => (st === STATUS_YES ? "Attending" : st === STATUS_NO ? "Declined" : "");
  const rsvps = guests.filter((g) => !isAdmin(g.name)).map((g) => {
    const plus = g.plusOne ? { name: g.plusName || "Guest", reply: reply(g.plusRsvp) || (g.status === STATUS_NO ? "Declined" : "") } : null;
    // Same rule as the site: a household is invited to the bach week if anyone in it has the tag.
    const bachInvited = householdOf(guests, g).some((m) => m.invited.some((t) => t.toLowerCase().startsWith(BACH_TAG.toLowerCase())));
    return {
      guestId: g.id,
      name: g.name,
      household: g.household,
      wedding: reply(g.status),
      plus,
      events: g.attending.filter((e) => e !== NOT_ATTENDING_OPTION),
      hotel: g.hotel === "Somewhere else" && g.hotelDetails ? `${g.hotel} (${g.hotelDetails})` : g.hotel,
      arrival: g.arrival,
      diet: g.diet,
      bach: bachInvited ? { reply: g.bach.rsvp, paid: g.bach.paid || 0 } : null,
    };
  });
  const count = (rows, pick) => rows.reduce((n, r) => n + pick(r), 0);
  // Celeste and Perry don't RSVP to their own wedding, but they're part of the headcount:
  // they count as invited and coming (and as joining the bach week when their row has the tag).
  const hosts = guests.filter((g) => isAdmin(g.name));
  const hostCount = count(hosts, (g) => 1 + (g.plusOne ? 1 : 0));
  const hostBach = count(hosts.filter((g) => g.invited.some((t) => t.toLowerCase().startsWith(BACH_TAG.toLowerCase()))), (g) => 1 + (g.plusOne ? 1 : 0));
  const rsvpTotals = {
    invited: hostCount + count(rsvps, (r) => 1 + (r.plus ? 1 : 0)),
    attending: hostCount + count(rsvps, (r) => (r.wedding === "Attending" ? 1 : 0) + (r.plus && r.plus.reply === "Attending" ? 1 : 0)),
    declined: count(rsvps, (r) => (r.wedding === "Declined" ? 1 : 0) + (r.plus && r.plus.reply === "Declined" ? 1 : 0)),
    waiting: rsvps.filter((r) => !r.wedding).length,
    bachInvited: hostBach + count(rsvps.filter((r) => r.bach), (r) => 1 + (r.plus ? 1 : 0)),
    bachJoining: hostBach + count(rsvps.filter((r) => r.bach), (r) => (r.bach.reply === "Joining" ? 1 + (r.plus ? 1 : 0) : r.bach.reply === "Joining without guest" ? 1 : 0)),
    bachWaiting: rsvps.filter((r) => r.bach && !r.bach.reply).length,
    bachPaid: count(rsvps.filter((r) => r.bach), (r) => r.bach.paid),
  };

  const summary = people.map((p) => {
    const mine = visits.filter((v) => v.guestId === p.guestId && normName(v.name, true) === normName(p.name, true));
    return {
      name: p.name,
      guestId: p.guestId,
      plus: !!p.plus,
      visits: mine.length,
      minutes: Math.round(mine.reduce((t, v) => t + v.minutes, 0) * 10) / 10,
      lastSeen: mine.reduce((m, v) => (v.lastSeen > m ? v.lastSeen : m), ""),
      pages: [...new Set(mine.flatMap((v) => v.pages))],
    };
  });
  send(res, 200, {
    totals: {
      people: people.length,
      visited: summary.filter((x) => x.visits).length,
      visits: visits.length,
      minutes: Math.round(visits.reduce((t, v) => t + v.minutes, 0)),
      anon: anon.length,
      failed: failed.length,
    },
    rsvpTotals,
    // Replied first (newest edits aren't tracked here, so alphabetical within each group), then no reply yet.
    rsvps: rsvps.sort((a, b) => (!a.wedding - !b.wedding) || a.name.localeCompare(b.name)),
    summary: summary.sort((a, b) => (b.lastSeen || "").localeCompare(a.lastSeen || "") || a.name.localeCompare(b.name)),
    // Every visit, newest first: signed in, already signed in, and didn't sign in.
    recent: all.filter((v) => v.type !== TYPES.failed).slice(0, 300),
    failed: failed.slice(0, 100),
  });
});
