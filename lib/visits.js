// Records every visit in the "Website Visits" Notion database, and reads them back for the Admin tab.
// A row is one visit: who (or "Didn't sign in"), when, minutes on screen, pages, device, and a timeline
// of everything they did. Sign-ins that don't work get their own "Sign-in failed" row.
const { notion, plain } = require("./notion");
const { VISITS_DB_ID, ADMINS, PAGE_NAMES } = require("./config");
const { normName } = require("./guests");

const TZ = require("./site").adminTimezone;
const TYPES = { signedIn: "Signed in", returning: "Already signed in", anon: "Didn't sign in", failed: "Sign-in failed" };

// Exact name match, suffix included, so "John Smith Sr" is never mistaken for "John Smith Jr.".
const isAdmin = (name) => !!normName(name) && ADMINS.some((a) => normName(a) === normName(name));
const txt = (s, max = 200) => [{ type: "text", text: { content: String(s || "").slice(0, max) } }];
// Notion allows 2,000 characters per text piece; long timelines are split across pieces.
const longTxt = (s) => {
  const out = [];
  for (let i = 0; i < Math.min(s.length, 8000); i += 2000) out.push({ type: "text", text: { content: s.slice(i, i + 2000) } });
  return out;
};
const nowIso = () => new Date().toISOString();
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
const clock = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const dur = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} sec` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);

// What the page may report, and how each item reads in the timeline.
const ENVELOPES = { bachInvite: "bach week", wedInvite: "wedding" };
const CAL = { google: "Google Calendar", apple: "Apple or Outlook", file: "the calendar file" };
const LABELS = {
  open: () => "Opened the site",
  seal: () => "Touched the seal",
  loginfail: () => "Sign-in didn't work",
  signin: () => "Signed in",
  signout: () => "Signed out",
  page: (e) => `${PAGE_NAMES[e.v]}${e.s >= 1 ? ` (${dur(e.s)})` : ""}`,
  env: (e) => `Opened the ${ENVELOPES[e.v]} envelope`,
  rsvp: () => "Sent the wedding RSVP",
  bachrsvp: () => "Sent the bach week RSVP",
  cal: (e) => `Added to calendar: ${CAL[e.v]}`,
  card: () => "Opened their card payment link",
};
const VALID = { page: (v) => !!PAGE_NAMES[v], env: (v) => !!ENVELOPES[v], cal: (v) => !!CAL[v] };

// Keeps only events the page is allowed to send, in order. The page says how long ago each one happened
// ("ago", in ms) and the time is worked out here, so a phone with its clock set wrong can't skew the log.
function cleanEvents(list) {
  if (!Array.isArray(list)) return [];
  const now = Date.now();
  return list
    .slice(-200)
    .filter((e) => e && LABELS[e.k] && (!VALID[e.k] || VALID[e.k](e.v)))
    .map((e) => ({ ago: Number(e.ago), k: e.k, v: e.v, s: Math.max(0, Math.min(Number(e.s) || 0, 6 * 3600)) }))
    .filter((e) => e.ago >= 0 && e.ago < 24 * 3600 * 1000)
    .map(({ ago, ...e }) => ({ at: now - ago, ...e }))
    .sort((a, b) => a.at - b.at);
}

// "9:41 AM Opened the site · 9:41 AM Touched the seal · 9:42 AM Invitation (2 min) · …"
function timelineText(events) {
  return events.map((e) => `${clock(e.at)} ${LABELS[e.k](e)}`).join(" · ");
}

function props({ seconds, pages, events, identity, type, started, device }) {
  const p = {
    "Last Seen": { date: { start: nowIso() } },
    Minutes: { number: Math.round((seconds / 60) * 10) / 10 },
    Pages: { multi_select: pages.map((n) => ({ name: n })) },
    Timeline: { rich_text: longTxt(timelineText(events)) },
  };
  if (type) p.Type = { select: { name: type } };
  if (identity) {
    p.Visit = { title: txt(`${identity.name} · ${day(started)}`) };
    p["Guest Name"] = { rich_text: txt(identity.name) };
    p["Guest ID"] = { rich_text: txt(identity.guestId) };
  }
  if (started) p.Started = { date: { start: new Date(started).toISOString() } };
  if (device) p.Device = { select: { name: device } };
  return p;
}

// New row. identity is { name, guestId } for a signed-in guest, or null for someone who hasn't signed in.
async function startVisit({ identity, type, started, seconds, pages, events, device }) {
  const p = props({ seconds, pages, events, identity, type, started, device });
  if (!identity) p.Visit = { title: txt(`Didn't sign in · ${day(started)}`) };
  const page = await notion("/pages", { method: "POST", body: { parent: { database_id: VISITS_DB_ID }, properties: p } });
  return page.id;
}

// Existing row. Pass identity and type when someone signs in partway through the visit.
async function updateVisit(id, { seconds, pages, events, identity, type, started }) {
  await notion(`/pages/${id}`, { method: "PATCH", body: { properties: props({ seconds, pages, events, identity, type, started }) } });
}

// One of the couple opened the site, then signed in: their visit isn't kept.
async function dropVisit(id) {
  await notion(`/pages/${id}`, { method: "PATCH", body: { archived: true } });
}

// A sign-in that didn't work: what they typed as their name, and why. The password is never saved.
async function logFailedSignIn({ typed, reason, device }) {
  const at = Date.now();
  const name = String(typed || "").trim() || "(no name typed)";
  const p = {
    Visit: { title: txt(`Sign-in failed · ${name} · ${day(at)}`) },
    "Guest Name": { rich_text: txt(name) },
    Type: { select: { name: TYPES.failed } },
    Details: { rich_text: txt(reason, 500) },
    Started: { date: { start: new Date(at).toISOString() } },
    "Last Seen": { date: { start: new Date(at).toISOString() } },
    Minutes: { number: 0 },
    Timeline: { rich_text: txt(`${clock(at)} Tried to sign in as "${name}": ${reason}`, 600) },
  };
  if (device) p.Device = { select: { name: device } };
  await notion("/pages", { method: "POST", body: { parent: { database_id: VISITS_DB_ID }, properties: p } });
}

async function listVisits(max = 3000) {
  const rows = [];
  let cursor;
  do {
    const data = await notion(`/databases/${VISITS_DB_ID}/query`, {
      method: "POST",
      body: { page_size: 100, sorts: [{ property: "Started", direction: "descending" }], ...(cursor ? { start_cursor: cursor } : {}) },
    });
    for (const r of data.results) {
      const p = r.properties || {};
      const guestId = plain(p["Guest ID"]?.rich_text);
      rows.push({
        name: plain(p["Guest Name"]?.rich_text),
        guestId,
        // Rows from before the Type column were all signed-in visits.
        type: p.Type?.select?.name || (guestId ? TYPES.signedIn : TYPES.anon),
        started: p.Started?.date?.start || "",
        lastSeen: p["Last Seen"]?.date?.start || "",
        minutes: p.Minutes?.number || 0,
        pages: (p.Pages?.multi_select || []).map((o) => o.name),
        device: p.Device?.select?.name || "",
        timeline: plain(p.Timeline?.rich_text),
        details: plain(p.Details?.rich_text),
      });
    }
    cursor = data.has_more && rows.length < max ? data.next_cursor : null;
  } while (cursor);
  return rows;
}

module.exports = { TYPES, isAdmin, startVisit, updateVisit, dropVisit, logFailedSignIn, listVisits, cleanEvents, timelineText };
