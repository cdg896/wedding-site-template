const { send, body, handle } = require("../lib/http");
const OTHER_HOTEL = "Somewhere else";
const session = require("../lib/session");
const { listGuests, householdOf, partyView, updateGuest, invalidate, splitComments, joinComments } = require("../lib/guests");
const { getContent } = require("../lib/content");
const { logRsvp } = require("../lib/rsvplog");
const { STATUS_YES, STATUS_NO, NOT_ATTENDING_OPTION, HOTELS, TIMEZONE_OFFSET } = require("../lib/config");

const clean = (s, max = 500) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);

// Replies close at the end of the deadline day, wedding-location time.
function pastDeadline(text) {
  if (!text) return false;
  const t = Date.parse(`${text} 23:59:59 GMT${TIMEZONE_OFFSET.replace(":", "")}`);
  return !Number.isNaN(t) && Date.now() > t;
}

module.exports = handle(async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const s = session.read(req);
  if (!s) return send(res, 401, { error: "Please sign in again." });

  const content = await getContent();
  if (pastDeadline(content.settings.rsvpDeadline)) {
    const email = content.settings.contactEmail;
    return send(res, 403, { error: `RSVPs closed on ${content.settings.rsvpDeadline}.${email ? ` Please email us at ${email} with any changes.` : ""}` });
  }

  const input = await body(req);
  const guests = await listGuests({ fresh: true });
  const me = guests.find((g) => g.id === s.id);
  if (!me) return send(res, 401, { error: "Please sign in again." });
  const members = householdOf(guests, me);
  const view = partyView(members, me);

  const answers = Array.isArray(input.members) ? input.members : [];
  for (const m of members) {
    const a = answers.find((x) => x && x.id === m.id);
    if (!a || !["yes", "no"].includes(a.response)) {
      return send(res, 400, { error: "Please choose a reply for everyone in your party." });
    }
  }

  const hotel = HOTELS.includes(input.hotel) ? input.hotel : "";
  // Only kept when they chose "Somewhere else"; any other choice clears it.
  const hotelDetails = hotel === OTHER_HOTEL ? clean(input.hotelDetails, 200) : "";
  const arrival = /^\d{4}-\d{2}-\d{2}$/.test(input.arrival || "") ? input.arrival : "";
  const plusHolder = members.find((m) => m.plusOne);

  // Text backup first, so it exists even if a database write fails.
  const lines = members.map((m) => {
    const a = answers.find((x) => x.id === m.id);
    if (a.response !== "yes") return `${m.name}: regretfully declines`;
    let ev = (Array.isArray(a.events) ? a.events : []).filter((e) => view.rsvpEvents.includes(e));
    if (!ev.length) ev = view.rsvpEvents;
    return `${m.name}: joyfully accepts (${ev.join(", ")})${clean(a.diet) ? ` · dietary: ${clean(a.diet)}` : ""}`;
  });
  if (plusHolder) {
    const nm = clean(input.plusName, 120) || plusHolder.plusName;
    if (["yes", "no"].includes(input.plusResponse)) lines.push(`${nm || "Guest"} (guest): ${input.plusResponse === "yes" ? "joyfully accepts" : "regretfully declines"}`);
    else lines.push(nm ? `Guest: ${nm}` : "Guest: none named");
  }
  lines.push(arrival && `Arriving: ${arrival}`, hotel && `Staying at: ${hotel}${hotelDetails ? ` (${hotelDetails})` : ""}`, clean(input.comments, 1500) && `Note: ${clean(input.comments, 1500)}`);
  await logRsvp("Wedding RSVP", s.name || me.name, lines);

  for (const m of members) {
    const a = answers.find((x) => x.id === m.id);
    const yes = a.response === "yes";
    let events = (Array.isArray(a.events) ? a.events : []).filter((e) => view.rsvpEvents.includes(e));
    if (yes && events.length === 0) events = view.rsvpEvents;
    const fields = {
      status: yes ? STATUS_YES : STATUS_NO,
      attending: yes ? events : [NOT_ATTENDING_OPTION],
      diet: clean(a.diet),
      hotel,
      hotelDetails,
      arrival,
    };
    if (plusHolder && m.id === plusHolder.id) {
      const typed = clean(input.plusName, 120);
      if (["yes", "no"].includes(input.plusResponse)) {
        // A named guest answers for themselves; their name is kept even if the main guest declines.
        fields.plusRsvp = input.plusResponse === "yes" ? STATUS_YES : STATUS_NO;
        fields.plusName = typed || plusHolder.plusName;
      } else {
        fields.plusName = yes ? typed : "";
        fields.plusRsvp = yes && typed ? STATUS_YES : "";
      }
    }
    if (m.id === me.id) fields.comments = joinComments(clean(input.comments, 1500), splitComments(me.comments).bach);
    await updateGuest(m.id, fields);
  }

  invalidate();
  const fresh = await listGuests({ fresh: true });
  const meNow = fresh.find((g) => g.id === me.id) || me;
  send(res, 200, { ok: true, party: partyView(householdOf(fresh, meNow), meNow) });
});
module.exports.pastDeadline = pastDeadline;
