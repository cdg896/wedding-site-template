// Everything the signed-in guest's page needs: their party and the site content.
// the couple can add ?as=<guest row id>&n=<name> to see exactly what that guest sees (read-only preview).
const { send, handle } = require("../lib/http");
const { isAdmin } = require("../lib/visits");
const { normName } = require("../lib/guests");
const session = require("../lib/session");
const { listGuests, householdOf, partyView, bachView } = require("../lib/guests");
const { getContent, eventsFor, bachDaysFor } = require("../lib/content");

module.exports = handle(async (req, res) => {
  const s = session.read(req);
  if (!s) return send(res, 401, { error: "Please sign in." });

  const url = new URL(req.url, "http://x");
  // ?drafts=1: the couple preview sections marked [Draft] in Notion. Anyone else gets the live page.
  const drafts = url.searchParams.get("drafts") === "1" && isAdmin(s.name);
  const [guests, content] = await Promise.all([listGuests(), getContent({ drafts })]);
  const asId = url.searchParams.get("as");
  // Preview: only for the couple, and only for someone on the guest list.
  let viewer = s;
  let previewOf = null;
  if (asId) {
    if (!isAdmin(s.name)) return send(res, 404, { error: "Not found" });
    const target = guests.find((g) => g.id === asId);
    if (!target) return send(res, 404, { error: "That guest isn't on the guest list anymore." });
    const asName = url.searchParams.get("n") || "";
    // A plus one sees the page under their own name; anything else falls back to the guest's name.
    const name = target.plusOne && target.plusName && normName(asName, true) === normName(target.plusName, true) ? target.plusName : target.name;
    viewer = { id: target.id, name };
    previewOf = name;
  }
  const me = guests.find((g) => g.id === viewer.id);
  if (!me) {
    session.clear(res);
    return send(res, 401, { error: "We couldn't find your invitation. Please sign in again." });
  }
  const members = householdOf(guests, me);
  const party = partyView(members, me);
  party.me = viewer.name || me.name;
  party.isAdmin = !previewOf && isAdmin(party.me);
  party.previewOf = previewOf;
  party.drafts = drafts;
  party.calToken = session.calToken({ id: me.id, n: viewer.name || me.name }); // greet whoever signed in, even if it was a partner's sign-in name
  const { events, bach, ...rest } = content;

  // The bach section never leaves the server unless this household is tagged for it.
  // While "Bach week visible: no" is set, only the couple (signed in as themselves) see it.
  const bachOn = rest.settings.bachVisible || party.isAdmin;
  const myBach = bachOn ? bachView(members, me, bach.rate, viewer.name, { preview: party.isAdmin, perTrip: bach.perTrip }) : null;
  const bachOut = myBach ? { ...bach, days: bachDaysFor(bach, myBach.groups), mine: myBach } : null;

  // Covered-room wording only goes to households we're hosting.
  const stay = { ...rest.stay, covered: party.roomCovered ? rest.stay.covered : null };
  send(res, 200, { party, content: { ...rest, stay, events: eventsFor(content, party.invited), bach: bachOut } });
});
