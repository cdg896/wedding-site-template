// Saves a household's bach week reply. Payment plans are worked out one on one, so there's no plan to pick.
const { send, body, handle } = require("../lib/http");
const session = require("../lib/session");
const { listGuests, householdOf, bachView, updateGuest, invalidate, splitComments, joinComments } = require("../lib/guests");
const { getContent } = require("../lib/content");
const { BACH_RSVP } = require("../lib/config");
const { pastDeadline } = require("./rsvp");
const { logRsvp } = require("../lib/rsvplog");

module.exports = handle(async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const s = session.read(req);
  if (!s) return send(res, 401, { error: "Please sign in again." });

  const input = await body(req);
  const [guests, content] = await Promise.all([listGuests({ fresh: true }), getContent()]);
  if (!content.settings.bachVisible) return send(res, 404, { error: "Not found" });
  const deadline = content.settings.bachRsvpDeadline;
  if (pastDeadline(deadline)) {
    const email = content.settings.contactEmail;
    return send(res, 403, { error: `Bach week replies closed on ${deadline}.${email ? ` Please email us at ${email} with any changes.` : ""}` });
  }
  const me = guests.find((g) => g.id === s.id);
  if (!me) return send(res, 401, { error: "Please sign in again." });
  const members = householdOf(guests, me);
  // Only households invited to the bach week can reply to it.
  const view = bachView(members, me, content.bach.rate, s.name, { perTrip: content.bach.perTrip });
  if (!view) return send(res, 404, { error: "Not found" });

  const answers = Array.isArray(input.members) ? input.members : [];
  const picks = [];
  for (const m of members) {
    const a = answers.find((x) => x && x.id === m.id);
    const ok = a && (a.response === "yes" || a.response === "no" || (a.response === "solo" && m.plusOne));
    if (!ok) return send(res, 400, { error: "Please choose a reply for everyone in your party." });
    picks.push([m, a.response]);
  }
  const anyYes = picks.some(([, r]) => r !== "no");

  const note = String(input.note || "").replace(/\s+/g, " ").trim().slice(0, 1000);
  const label = { yes: "joining", solo: "joining without their guest", no: "can't make it" };
  await logRsvp("Bach week RSVP", s.name || me.name, [
    ...picks.map(([m, r]) => `${m.name}${m.plusOne && r === "yes" ? ` and ${m.plusName || "guest"}` : ""}: ${label[r]}`),
    anyYes && view.tbd && "Cost: TBD",
    note && `Note: ${note}`,
  ]);
  for (const [m, r] of picks) {
    const fields = { bachRsvp: BACH_RSVP[r] };
    if (m.id === me.id) fields.comments = joinComments(splitComments(me.comments).wedding, note);
    await updateGuest(m.id, fields);
  }

  invalidate();
  const fresh = await listGuests({ fresh: true });
  const meNow = fresh.find((g) => g.id === me.id) || me;
  const preview = require("../lib/visits").isAdmin(s.name);
  send(res, 200, { ok: true, mine: bachView(householdOf(fresh, meNow), meNow, content.bach.rate, s.name, { preview, perTrip: content.bach.perTrip }) });
});
