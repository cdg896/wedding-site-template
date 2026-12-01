// Called by the page when someone opens the site, then about once a minute while it's on screen.
// Works before sign-in too: that visit is recorded as "Didn't sign in", and becomes theirs if they sign in.
const { send, body, handle } = require("../lib/http");
const session = require("../lib/session");
const { TYPES, isAdmin, startVisit, updateVisit, dropVisit, cleanEvents } = require("../lib/visits");
const { PAGE_NAMES } = require("../lib/config");

const ANON = "anon";

module.exports = handle(async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const s = session.read(req);
  const input = await body(req);
  const tok = session.readVisitToken(input.token);

  // Celeste and Perry: nothing recorded, and a visit they started before signing in is removed.
  if (s && isAdmin(s.name)) {
    if (tok && tok.g === ANON) await dropVisit(tok.v).catch(() => {});
    return send(res, 200, { skip: true });
  }

  const events = cleanEvents(input.events);
  const pageKeys = [...(Array.isArray(input.pages) ? input.pages : []), ...events.filter((e) => e.k === "page").map((e) => e.v)];
  const pages = [...new Set(pageKeys.map((t) => PAGE_NAMES[t]).filter(Boolean))];
  const seconds = Math.max(0, Math.min(Number(input.seconds) || 0, 6 * 3600));
  const device = ["Phone", "Tablet", "Computer"].includes(input.device) ? input.device : "";
  const owner = s ? s.id : ANON;
  const identity = s ? { name: s.name, guestId: s.id } : null;
  const type = !s ? TYPES.anon : input.signedIn ? TYPES.signedIn : TYPES.returning;
  const started = Math.min(Date.now() - seconds * 1000, events.length ? events[0].at : Infinity);
  const v = { seconds, pages, events, device, started };

  if (tok && (tok.g === owner || (s && tok.g === ANON))) {
    try {
      if (tok.g === owner) {
        await updateVisit(tok.v, v);
        return send(res, 200, { token: input.token });
      }
      // They signed in partway through: the visit becomes theirs.
      await updateVisit(tok.v, { ...v, identity, type });
      return send(res, 200, { token: session.visitToken({ v: tok.v, g: owner }) });
    } catch (e) {
      // the row was deleted in Notion; start a fresh one below
    }
  }
  const id = await startVisit({ ...v, identity, type });
  send(res, 200, { token: session.visitToken({ v: id, g: owner }) });
});
