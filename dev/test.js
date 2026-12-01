// End-to-end check against the mock: `npm test` (runs on the fixture example data)
process.env.SITE = process.env.SITE || "fixture";
process.env.NOTIFY_USER_IDS = process.env.NOTIFY_USER_IDS || "user-one,user-two";
process.env.MOCK_NOTION = "1";
require("../scripts/build");
process.env.PORT = "3999";
require("./server");
const assert = require("assert");
const base = "http://localhost:3999";

async function call(path, { method = "GET", body, cookie } = {}) {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}

(async () => {
  await new Promise((r) => setTimeout(r, 200));
  let r = await call("/api/guest");
  assert.equal(r.status, 401, "guest page needs login");

  r = await call("/api/login", { method: "POST", body: { name: "Sam Morgan", password: "wrong" } });
  assert.equal(r.status, 401);
  r = await call("/api/login", { method: "POST", body: { name: "Nobody Here", password: "heron" } });
  assert.equal(r.status, 404);
  // Password hint: decoy animals get a friendly nudge; the magnet animal works even if the texted password differs.
  r = await call("/api/login", { method: "POST", body: { name: "Sam Morgan", password: "Turtle" } });
  assert.ok(r.status === 401 && /animal on your magnet/.test(r.data.error), "decoy animal nudge");
  {
    const session = require("../lib/session");
    const saved = process.env.SITE_PASSWORD;
    process.env.SITE_PASSWORD = "something-else";
    assert.ok(session.passwordMatches("Blue Heron") && session.passwordMatches(" heron ") && session.passwordMatches("something-else"), "magnet answer and real password both work");
    assert.ok(!session.passwordMatches("whale") && !session.passwordMatches(""), "decoys and blanks don't");
    process.env.SITE_PASSWORD = saved;
  }
  r = await call("/api/login", { method: "POST", body: { name: "jose perez", password: "Heron " } });
  assert.equal(r.status, 200, "accent, suffix and case insensitive");

  r = await call("/api/login", { method: "POST", body: { name: "sam morgan", password: "heron" } });
  assert.equal(r.status, 200);
  const cookie = r.cookie;
  assert.ok(cookie.startsWith("cp_session="));

  r = await call("/api/guest", { cookie });
  assert.equal(r.status, 200);
  const { party, content } = r.data;
  assert.deepEqual(party.members.map((m) => m.name), ["Sam Morgan", "Alex Morgan"], "household grouping");
  assert.ok(content.events.some((e) => /rehearsal/i.test(e.title)), "Morgans see rehearsal");
  assert.equal(content.events.at(-1).title, "No Planned Events", "untagged event shown, sorted last");
  assert.equal(content.stay.resorts.length, 10);
  assert.deepEqual(content.stay.zones.map((z) => [z.title, z.hotels.length]), [["Downtown and Médano Beach", 6], ["The Tourist Corridor", 4]]);
  assert.equal(content.stay.zones[0].pickup, "Corazón Vela lobby");
  assert.match(content.stay.zones[1].pickup, /^Garza Blanca/);
  assert.deepEqual(content.stay.resorts.filter((r) => r.badge).map((r) => [r.name, r.badge]), [["Montage Puerto Vela", "This is where we&#39;re staying"]]);
  assert.deepEqual(content.stay.shuttles.routes.map(([k]) => k), ["Downtown route", "Corridor route"]);
  assert.deepEqual(content.stay.shuttles.days.map(([k]) => k), ["Welcome dinner", "Boat Day", "The wedding"]);
  assert.ok(!content.stay.callouts.some((c) => /shuttle/i.test(c.title)), "shuttles get their own section");
  assert.ok(content.stay.resorts.every((r) => !/(hotels|expedia|booking|kayak)\.com/i.test(r.link)), "no booking-site links");
  assert.equal(content.stay.notes.length, 5);
  assert.equal(content.home.invitation.length, 5);
  assert.equal(content.settings.rsvpDeadline, "July 1, 2027");
  assert.ok(content.faq[1].html.includes('href="mailto:hello@example.com"'));
  console.log("events:", content.events.map((e) => `${e.date} ${e.title}`).join(" | "));
  console.log("callouts:", content.stay.callouts.map((c) => c.title).join(" | "));

  // A different guest must not see rehearsal
  const j = await call("/api/login", { method: "POST", body: { name: "Jordan Rivera", password: "heron" } });
  const jr = await call("/api/guest", { cookie: j.cookie });
  assert.ok(!jr.data.content.events.some((e) => /rehearsal/i.test(e.title)), "Jordan does not see rehearsal");
  assert.equal(jr.data.party.plusOne, true);

  // RSVP validation
  r = await call("/api/rsvp", { method: "POST", cookie, body: { members: [{ id: party.members[0].id, response: "yes" }] } });
  assert.equal(r.status, 400, "must answer for everyone");

  // Can't write to someone outside the household
  r = await call("/api/rsvp", { method: "POST", cookie, body: { members: [{ id: party.members[0].id, response: "yes" }, { id: party.members[1].id, response: "no" }, { id: "g1", response: "no" }], hotel: "Montage Puerto Vela", arrival: "2027-10-20" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const { writes } = require("./mock");
  assert.ok(!writes.some((w) => w.id === "g1"), "never touches another household");
  assert.equal(r.data.party.members[0].response, "yes");
  assert.equal(r.data.party.members[1].response, "no");
  assert.equal(r.data.party.hotel, "Montage Puerto Vela");
  // "Somewhere else" keeps what they typed; any other hotel clears it.
  r = await call("/api/rsvp", { method: "POST", cookie, body: { members: [{ id: party.members[0].id, response: "yes" }, { id: party.members[1].id, response: "no" }, { id: "g1", response: "no" }], hotel: "Somewhere else", hotelDetails: "  VIP Cliffside Villa ", arrival: "2027-10-20" } });
  assert.equal(r.status, 200);
  assert.equal(r.data.party.hotel, "Somewhere else");
  assert.equal(r.data.party.hotelDetails, "VIP Cliffside Villa");
  r = await call("/api/rsvp", { method: "POST", cookie, body: { members: [{ id: party.members[0].id, response: "yes" }, { id: party.members[1].id, response: "no" }, { id: "g1", response: "no" }], hotel: "Montage Puerto Vela", hotelDetails: "ignored", arrival: "2027-10-20" } });
  assert.equal(r.data.party.hotelDetails, "", "cleared when a listed hotel is chosen");
  assert.deepEqual(r.data.party.members[0].events.sort(), party.rsvpEvents.slice().sort(), "accepting with no picks = all invited events");

  // Plus one name saved for Jordan (who then could sign in as Casey Lee too)
  r = await call("/api/rsvp", { method: "POST", cookie: j.cookie, body: { members: [{ id: "g1", response: "yes", events: ["Ceremony and Reception 10/22/2027", "Rehearsal Dinner 10/21/2027"] }], plusName: "Casey Lee", hotel: "Fake Hotel" } });
  assert.equal(r.status, 200);
  assert.equal(r.data.party.plusName, "Casey Lee");
  assert.deepEqual(r.data.party.members[0].events, ["Ceremony and Reception 10/22/2027"], "can't RSVP to an event they aren't invited to");
  assert.equal(r.data.party.hotel, "", "unknown hotel ignored");

  // Bach: Morgans (2 rows, no plus one) see it with their own total; Jordan does not
  const mb = (await call("/api/guest", { cookie })).data.content.bach;
  assert.ok(mb, "Morgans see bach");
  assert.equal(mb.mine.total, 1250 * 2, "whole-trip price × people, not × nights");
  assert.equal(mb.perTrip, true);
  const vName = mb.villa.find(([k]) => k === "Name")[1];
  assert.match(vName, /^<a href="https:\/\/example\.com\/villa-solana\/"[^>]*>Villa Solana<\/a>$/, "villa name keeps its Notion link");
  assert.ok(mb.villa.some(([k, v]) => k === "Area" && v === "Las Lomas, Puerto Vela"), "plain values unchanged");
  assert.equal(mb.mine.perTrip, true);
  assert.equal(mb.mine.balance, 2000);
  // The details box: rate, what's covered and what isn't; a [placeholder] line under Cost stays hidden
  assert.equal(mb.rateText, "$1,250 per person for the week");
  assert.equal(mb.costNote, "That covers all five nights, October 16 to 21, or $2,500 for a couple.");
  {
    // A nightly rate still works if the Rate line ever says "per night" again
    const { bachView } = require("../lib/guests");
    const g = { id: "x", name: "N", plusOne: false, invited: ["Bach Party 10/16–10/21/2027"], bach: { girls: [], guys: [] } };
    assert.equal(bachView([g], g, 400, "N").total, 2000, "nightly: 400 × 5 nights");
    assert.equal(bachView([g], g, 2000, "N", { perTrip: true }).total, 2000, "trip: 2000 × 1 person");
  }
  assert.ok(/every planned activity/.test(mb.covers));
  assert.ok(/dinners out/.test(mb.notCovered));
  assert.deepEqual(mb.coversList, ["Your room for five nights", "A beach club day on Tuesday"], "Covers bullets, without the [placeholder] one");
  assert.ok(!mb.days.some((d) => /Hidden day|Not planned yet/.test(JSON.stringify(d))), "a day with a [bracketed] heading stays off the page");
  {
    const celH = await call("/api/login", { method: "POST", body: { name: "Nora Ellis", password: "admin-dev" } });
    const evs = (await call("/api/guest", { cookie: celH.cookie })).data.content.events;
    assert.ok(evs.length && !evs.some((e) => /Hidden shower|Not planned yet/.test(JSON.stringify(e))), "a wedding event with a [bracketed] heading stays off the site");
  }
  assert.ok(!/Wednesday/.test(JSON.stringify(mb)), "placeholder lines never reach the page");
  // Card payment: Sam's own link (from the guest list) and the fee wording from Website Content
  assert.deepEqual(mb.mine.cards, [{ name: "Sam Morgan", url: "https://pay.example.com/sam" }], "card link for this household");
  assert.equal(mb.card.text, "$15 service fee for every $300");
  assert.equal(mb.card.rate, 0.05, "$15 per $300 is 5%");
  assert.equal(mb.mine.balance * mb.card.rate, 100, "fee on Sam's $2,000 remaining");
  {
    const j2 = await call("/api/login", { method: "POST", body: { name: "Ross Smith", password: "heron" } });
    const rb = (await call("/api/guest", { cookie: j2.cookie })).data.content.bach.mine;
    assert.deepEqual(rb.cards, [], "no link, no card button");
    // "Bach Per Person" $1,000: each person coming pays that, so Ross and Lu share $2,000.
    assert.equal(rb.perPerson, 1000);
    assert.equal(rb.total, 2000, "per-person price times the two of them");
    assert.equal(rb.rsvp.perPerson, 1000, "the RSVP's projected total uses it too");
  }
  assert.deepEqual(mb.days.map((d) => d.title), ["Arrival day", "Spa day", "Girls lunch", "Marlin fishing", "Sunset dinner", "Yacht day"], "Sam's own days first, shared plan after");
  assert.deepEqual(mb.days.find((d) => d.title === "Girls lunch").who, ["Sam Morgan"], "For: Girls maps to the girls group");
  assert.equal(mb.days.find((d) => d.title === "Spa day").yours, true);
  assert.equal(mb.days.find((d) => d.title === "Spa day").optional, null, "no plus ones in the Morgan household");
  const alex = await call("/api/login", { method: "POST", body: { name: "Alex Morgan", password: "heron" } });
  const ab = (await call("/api/guest", { cookie: alex.cookie })).data.content.bach;
  assert.deepEqual(ab.days.map((d) => d.title).slice(1, 4), ["Marlin fishing", "Spa day", "Girls lunch"], "Alex's own day first");
  // Ross (guest, guys) and Lu (plus one, girls): Lu's day is the optional one
  const ross = await call("/api/login", { method: "POST", body: { name: "Ross Smith", password: "heron" } });
  const rb = (await call("/api/guest", { cookie: ross.cookie })).data.content.bach;
  assert.deepEqual(rb.days.map((d) => d.title).slice(1, 4), ["Marlin fishing", "Spa day", "Girls lunch"]);
  assert.deepEqual(rb.days.find((d) => d.title === "Spa day").optional, { self: false, names: ["Lu Jones"] });
  const rg = (await call("/api/guest", { cookie: ross.cookie })).data;
  assert.equal(rg.party.roomCovered, true);
  assert.equal(rg.content.stay.covered.rsvp, "Your stay is on us.");
  assert.equal(rb.invitation[1], "The Bach Week");
  assert.ok(!rb.days.some((d) => d.title === "Invitation"), "invitation isn't a day");
  assert.equal(jr.data.content.stay.covered, null, "covered wording only for hosted guests");
  assert.ok(!jr.data.content.stay.callouts.some((c) => /covered/i.test(c.title)), "not a callout");
  // A bach household with nobody assigned girls/guys yet still sees both split days, labeled
  const { bachDaysFor } = require("../lib/content");
  const un = bachDaysFor({ days: rb.days.map(({ who, yours, optional, group, ...d }) => d) }, {});
  assert.deepEqual([...new Set(un.filter((d) => d.for).map((d) => d.group))].sort(), ["For the girls", "For the guys"]);
  {
    // "Bach week visible" defaults to on; "Last updated" follows the newest edit, in Vela time, ignoring the logs
    assert.equal(content.settings.bachVisible, true);
    const { lastEdited } = require("../lib/content");
    assert.equal(lastEdited([
      { type: "paragraph", last_edited_time: "2026-11-20T10:00:00.000Z" },
      { type: "bulleted_list_item", last_edited_time: "2026-11-21T10:00:00.000Z", children: [{ type: "paragraph", last_edited_time: "2026-11-28T03:00:00.000Z" }] },
      { type: "child_database", last_edited_time: "2026-12-25T10:00:00.000Z" },
      { type: "child_page", last_edited_time: "2026-12-25T10:00:00.000Z" },
    ]), "November 27, 2026", "Nov 28 03:00 UTC is still Nov 27 in Vela; the logs don't count");
  }
  {
    // Bach replies have their own deadline, and close after it like the wedding RSVP does
    const { pastDeadline } = require("../api/rsvp");
    assert.equal(content.settings.bachRsvpDeadline, "March 1, 2027");
    // Travel: numbered steps, a tip box from a quote, and a wide basics strip.
    const arrive = content.travel.find((t) => t.title === "Arriving at SJD");
    assert.ok(arrive.wide && /<ol class="steps">(<li>.*?<\/li>){4}<\/ol>/.test(arrive.html), "arrival steps");
    assert.ok(/<div class="tip"><b>Waiting on your ride\?<\/b>/.test(arrive.html), "arrival tip");
    const basics = content.travel.find((t) => t.title === "The basics");
    assert.ok(basics.wide && basics.html.startsWith('<ul class="tl">'), "basics strip");
    assert.ok(!content.travel.find((t) => t.title === "Money").wide, "plain card stays narrow");
    assert.equal(pastDeadline("March 1, 2020"), true);
    assert.equal(pastDeadline("March 1, 2099"), false);
  }
  // Bach RSVP: no payment plan to pick; "just me" drops the plus one from the total; uninvited can't reply
  let br = await call("/api/bach-rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "solo" }] } });
  assert.equal(br.status, 200);
  assert.equal(br.data.mine.total, 1000, "just Ross counts: one person at his $1,000 per-person price");
  assert.equal(br.data.mine.rsvp.members[0].response, "solo");
  br = await call("/api/bach-rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "yes" }], plan: "8 payments" } });
  assert.equal(br.data.mine.total, 2000, "both count again at $1,000 each");
  br = await call("/api/bach-rsvp", { method: "POST", cookie: j.cookie, body: { members: [{ id: "g1", response: "yes" }], plan: "Pay in full" } });
  assert.equal(br.status, 404, "not invited to bach");
  // "Bach Cost TBD": the household sees no prices and can RSVP without a payment plan
  const tess = await call("/api/login", { method: "POST", body: { name: "Tess Tbd", password: "heron" } });
  const tg = await call("/api/guest", { cookie: tess.cookie });
  assert.equal(tg.data.content.bach.mine.tbd, true, "TBD household flagged");
  br = await call("/api/bach-rsvp", { method: "POST", cookie: tess.cookie, body: { members: [{ id: "g7", response: "yes" }] } });
  assert.equal(br.status, 200, "no plan needed when the cost is TBD");
  assert.equal(br.data.mine.tbd, true);
  assert.equal(br.data.mine.rsvp.plan || "", "", "no plan saved");
  assert.equal(rg.content.bach.mine.tbd, false, "other households still see prices");
  // Wedding and bach notes share one Notion column without overwriting each other
  await call("/api/rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "yes" }], plusName: "Lu Jones", comments: "Wedding question" } });
  await call("/api/bach-rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "yes" }], plan: "Pay in full", note: "Bach question" } });
  await call("/api/rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "yes" }], plusName: "Lu Jones", comments: "Wedding question 2" } });
  const both = (await call("/api/guest", { cookie: ross.cookie })).data;
  assert.equal(both.party.comments, "Wedding question 2");
  assert.equal(both.content.bach.mine.rsvp.note, "Bach question");
  // Calendar feed: wedding events they said yes to, bach days, payment reminders; bad token refused
  await call("/api/bach-rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "yes" }], plan: "4 payments" } });
  const tokRoss = (await call("/api/guest", { cookie: ross.cookie })).data.party.calToken;
  const cal = await fetch(base + "/api/calendar?t=" + encodeURIComponent(tokRoss));
  const ics = await cal.text();
  if (process.env.SHOWICS) console.log(ics);
  assert.equal(cal.status, 200);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR") && ics.includes("END:VCALENDAR"));
  assert.ok(ics.includes("SUMMARY:Bach week: Marlin fishing"), "Ross's own split day");
  assert.ok(!ics.includes("SUMMARY:Bach week: Spa day"), "not Lu's day on Ross's calendar");
  assert.equal((ics.match(/Bach week payment/g) || []).length, 1, "one payment reminder");
  assert.ok(/Ceremony|The Wedding/.test(ics));
  const bad = await fetch(base + "/api/calendar?t=abc.def");
  assert.equal(bad.status, 401);
  // FAQ with a blank is hidden; health check passes
  assert.ok(!jr.data.content.faq.some((f) => /hosted/i.test(f.q)), "unfinished FAQ hidden");
  assert.equal((await call("/api/health")).status, 200);
  // A named plus one answers for themselves, and keeps their name if the main guest declines
  let pr = await call("/api/rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "no" }], plusName: "Lu Jones", plusResponse: "yes" } });
  assert.equal(pr.status, 200);
  assert.equal(pr.data.party.plusName, "Lu Jones", "name kept");
  assert.equal(pr.data.party.plusResponse, "yes");
  assert.equal(pr.data.party.members[0].response, "no");
  pr = await call("/api/rsvp", { method: "POST", cookie: ross.cookie, body: { members: [{ id: "g5", response: "yes" }], plusName: "Lu Jones", plusResponse: "no" } });
  assert.equal(pr.data.party.plusResponse, "no");
  // Every RSVP also lands in the text log
  const logs = require("./mock").writes.filter((w) => w.log).map((w) => w.log.map((b) => b[b.type].rich_text[0].text.content).join(" | "));
  assert.ok(logs.some((l) => l.startsWith("Wedding RSVP · Ross Smith") && l.includes("Lu Jones (guest): regretfully declines")), "wedding RSVP logged");
  assert.ok(logs.some((l) => l.startsWith("Bach week RSVP · Ross Smith") && !l.includes("Payment plan")), "bach RSVP logged, no plan line");
  // Visit tracking and the admin page
  let tr = await call("/api/track", { method: "POST", cookie: ross.cookie, body: { pages: ["home", "stay", "bogus"], seconds: 90, device: "Phone" } });
  assert.ok(tr.data.token, "visit started");
  tr = await call("/api/track", { method: "POST", cookie: ross.cookie, body: { token: tr.data.token, pages: ["home", "stay", "faq"], seconds: 240 } });
  assert.equal((await call("/api/track", { method: "POST", cookie: j.cookie, body: { token: tr.data.token, pages: ["home"], seconds: 5 } })).status, 200, "someone else's token starts their own visit");
  // Before sign-in: the visit is recorded as "Didn't sign in", then becomes theirs when they sign in.
  const ago = (ms) => 60000 - ms; // events from a minute ago onward
  let an = await call("/api/track", { method: "POST", body: { events: [{ ago: ago(0), k: "open" }, { ago: ago(2000), k: "seal" }], seconds: 20, device: "Phone" } });
  assert.ok(an.data.token, "visit recorded before sign-in");
  const anonOnly = await call("/api/track", { method: "POST", body: { events: [{ ago: ago(0), k: "open" }, { ago: ago(0), k: "hack", v: "x" }], seconds: 5 } });
  assert.ok(anonOnly.data.token, "someone who never signs in still gets a row");
  an = await call("/api/track", { method: "POST", cookie: ross.cookie, body: { token: an.data.token, signedIn: true, seconds: 200,
    events: [{ ago: ago(0), k: "open" }, { ago: ago(2000), k: "seal" }, { ago: ago(30000), k: "signin" }, { ago: ago(31000), k: "page", v: "bach", s: 125 }, { ago: ago(50000), k: "env", v: "wedInvite" }, { ago: ago(55000), k: "bachrsvp" }] } });
  assert.ok(an.data.token, "visit handed over at sign-in");
  // Nora opening the site and then signing in: that visit is removed, not kept.
  const celAnon = await call("/api/track", { method: "POST", body: { events: [{ ago: ago(0), k: "open" }] } });
  const celIn = await call("/api/login", { method: "POST", body: { name: "Nora Ellis", password: "admin-dev" } });
  assert.equal((await call("/api/track", { method: "POST", cookie: celIn.cookie, body: { token: celAnon.data.token, signedIn: true, events: [{ ago: ago(0), k: "open" }] } })).data.skip, true);
  assert.equal(require("./mock").visits.filter((v) => !v.properties["Guest ID"] && v.properties.Type.select.name === "Didn't sign in").length, 1, "only the never-signed-in visit stays anonymous");
  // Sign-ins that don't work are recorded with the name typed and why, never the password.
  await call("/api/login", { method: "POST", body: { name: "Jordan", password: "heron", device: "Phone" } });
  await call("/api/login", { method: "POST", body: { name: "Sam Morgen", password: "heron" } });
  await call("/api/login", { method: "POST", body: { name: "Nora Ellis", password: "nope" } });
  // The guest password and the magnet answer never open Nora's or Theo's view, and the attempt is logged.
  for (const pw of ["heron", "Blue Heron"]) assert.equal((await call("/api/login", { method: "POST", body: { name: "Nora Ellis", password: pw } })).status, 401, "guest password can't open admin");
  assert.equal((await call("/api/login", { method: "POST", body: { name: "Theo Marsh Jr.", password: "heron" } })).status, 401, "or Theo's");
  assert.ok(require("./mock").visits.some((v) => /Wrong admin password for Nora Ellis/.test(JSON.stringify(v.properties))), "admin attempts are logged");
  assert.equal((await call("/api/admin", { cookie: ross.cookie })).status, 404, "guests can't see admin");
  const cel = await call("/api/login", { method: "POST", body: { name: "Nora Ellis", password: "admin-dev" } });
  assert.equal(cel.status, 200);
  const cb = (await call("/api/guest", { cookie: cel.cookie })).data.content.bach.mine;
  assert.equal(cb.preview, true, "admins preview the paying view");
  assert.equal(cb.total, 1250 * 2, "full price shown despite the $0 override");
  {
    const ad = (await call("/api/admin", { cookie: cel.cookie })).data;
    const r = ad.summary.find((x) => x.name === "Ross Smith");
    assert.equal(r.visits, 2, "his own visit plus the one he started before signing in"); assert.equal(r.minutes, 7.3); assert.deepEqual([...r.pages].sort(), ["Invitation", "Where to Stay", "FAQ", "The Bach Week"].sort());
    assert.ok(ad.summary.some((x) => x.visits === 0), "people with no visits listed");
    // RSVP tracking: totals and one row per invitation, with bach replies for bach invitees only
    const rt = ad.rsvpTotals;
    const { isAdmin } = require("../lib/visits");
    assert.ok(isAdmin("Theo Marsh Jr.") && isAdmin("theo marsh jr") && isAdmin("Nora Ellis"), "hosts are admins");
    assert.ok(!isAdmin("Theo Marsh Sr") && !isAdmin("Theo Marsh") && !isAdmin(""), "Theo's dad is not an admin");
    assert.ok(rt.invited >= ad.rsvps.length && rt.attending >= 1 && rt.bachInvited >= 1, "RSVP totals add up");
    assert.ok(!ad.rsvps.some((x) => /^(Nora|Theo)/.test(x.name)), "you two aren't listed as RSVP rows");
    const people = ad.rsvps.reduce((n, x) => n + 1 + (x.plus ? 1 : 0), 0);
    assert.equal(rt.invited, people + 2, "headcount includes Nora and Theo");
    assert.ok(rt.attending >= 2 && rt.bachJoining >= 2, "the two of you count as coming");
    const rossRow = ad.rsvps.find((x) => x.name === "Ross Smith");
    assert.ok(rossRow && rossRow.bach && /^Joining/.test(rossRow.bach.reply), "bach reply shows");
    assert.ok(ad.rsvps.some((x) => !x.bach), "non-bach guests show no bach reply");
    assert.ok(ad.rsvps.find((x) => x.name === "Alex Morgan").bach, "household members of a bach invitee count as invited");
    assert.equal((await call("/api/track", { method: "POST", cookie: cel.cookie, body: { pages: ["home"], seconds: 10 } })).data.skip, true, "admin visits not recorded");
    // "View as": Nora sees exactly what a guest sees, and it isn't logged.
    assert.ok(ad.summary.every((x) => x.guestId), "every admin row can open that guest's view");
    const asSam = (await call("/api/guest?as=g2&n=Sam%20Morgan", { cookie: cel.cookie })).data;
    assert.equal(asSam.party.previewOf, "Sam Morgan");
    assert.equal(asSam.party.isAdmin, false, "no Admin tab inside the preview");
    assert.equal(asSam.content.bach.mine.total, 2500, "Sam's own bach share");
    assert.deepEqual(asSam.party.members.map((m) => m.name), ["Sam Morgan", "Alex Morgan"]);
    const asJordan = (await call("/api/guest?as=g1&n=Jordan%20Rivera", { cookie: cel.cookie })).data;
    assert.equal(asJordan.content.bach, null, "a guest without the bach week doesn't see it in preview either");
    assert.ok(!asJordan.content.events.some((e) => /rehearsal/i.test(e.title)), "only Jordan's events");
    const asLu = (await call("/api/guest?as=g5&n=Lu%20Jones", { cookie: cel.cookie })).data;
    assert.equal(asLu.party.me, "Lu Jones", "a plus one previews under their own name");
    assert.equal((await call("/api/guest?as=g2", { cookie: ross.cookie })).status, 404, "guests can't view as anyone");
    assert.equal((await call("/api/guest?as=nobody", { cookie: cel.cookie })).status, 404);
    const before = require("./mock").visits.length;
    await call("/api/track", { method: "POST", cookie: cel.cookie, body: { pages: ["home"], seconds: 30, events: [{ ago: 0, k: "open" }] } });
    assert.equal(require("./mock").visits.length, before, "previews aren't logged");
    assert.equal(ad.totals.anon, 1, "one visit without sign-in");
    const handed = ad.recent.find((v) => v.name === "Ross Smith" && v.type === "Signed in");
    assert.ok(handed, "the pre-sign-in visit now belongs to Ross");
    for (const bit of ["Opened the site", "Touched the seal", "Signed in", "The Bach Week (2 min)", "Opened the wedding envelope", "Sent the bach week RSVP"])
      assert.ok(handed.timeline.includes(bit), "timeline has: " + bit);
    assert.ok(!/hack/.test(JSON.stringify(ad.recent)), "unknown events dropped");
    const why = ad.failed.map((f) => `${f.name}: ${f.details}`);
    assert.ok(why.includes("Sam Morgan: Wrong password (the name matches Sam Morgan)"), why.join(" | "));
    assert.ok(why.includes("Nobody Here: Name not found on the guest list"));
    assert.ok(why.includes("Jordan: Name not found on the guest list. Closest: Jordan Rivera"));
    assert.ok(why.includes("Sam Morgen: Name not found on the guest list. Closest: Sam Morgan"), "typos point to the guest");
    assert.ok(why.includes("Nora Ellis: Wrong admin password for Nora Ellis"), "wrong passwords on admin names are logged");
    assert.ok(!JSON.stringify(require("./mock").visits).includes("nope"), "passwords never saved");
  }
  const luIn = await call("/api/login", { method: "POST", body: { name: "Lu Jones", password: "heron" } });
  const lb = (await call("/api/guest", { cookie: luIn.cookie })).data.content.bach;
  assert.deepEqual(lb.days.map((d) => d.title).slice(1, 4), ["Spa day", "Girls lunch", "Marlin fishing"], "Lu's own days first");
  assert.equal(lb.days.find((d) => d.title === "Spa day").optional.self, true);
  assert.deepEqual(mb.days.find((d) => d.title === "Spa day").who, ["Sam Morgan"], "spa day labeled for Sam");
  assert.deepEqual(mb.days.find((d) => d.title === "Marlin fishing").who, ["Alex Morgan"], "marlin labeled for Alex");
  assert.equal(mb.days.find((d) => d.title === "Arrival day").who, undefined, "shared days unlabeled");
  assert.ok(!mb.villa.some(([k]) => k === "Bedrooms"), "placeholder rows hidden");
  assert.equal(jr.data.content.bach, null, "Jordan has no bach section");
  assert.equal(jr.data.content.registry.fund.venmo, "@example-handle");
  assert.equal(jr.data.content.registry.fund.zelle, "", "placeholder hidden");
  assert.ok(jr.data.content.registry.amazon.startsWith("https://"));

  // Partner can sign in with the Plus One Name and is greeted by name
  const lu = await call("/api/login", { method: "POST", body: { name: "lu jones", password: "heron" } });
  assert.equal(lu.status, 200);
  const lr = await call("/api/guest", { cookie: lu.cookie });
  assert.equal(lr.data.party.me, "Lu Jones");
  assert.equal(lr.data.party.members[0].name, "Ross Smith");

  // Tampered cookie rejected
  r = await call("/api/guest", { cookie: cookie.slice(0, -3) + "abc" });
  assert.equal(r.status, 401);

  // Two functions with the same name in the page script: the later one silently replaces the first
  // (this once zeroed every visit's minutes, when the countdown's tick() replaced the visit timer's).
  const appJs = require("fs").readFileSync(require("path").join(__dirname, "../public/app.js"), "utf8");
  const fnNames = [...appJs.matchAll(/^\s*(?:async\s+)?function\s+(\w+)\s*\(/gm)].map((m) => m[1]);
  assert.deepEqual(fnNames.filter((n, i) => fnNames.indexOf(n) !== i), [], "duplicate function names in public/app.js");

  // The bach section is found whether its big heading says "Bach Party" or "Bach Week".
  {
    const fs = require("fs"), os = require("os"), path = require("path");
    const renamed = path.join(os.tmpdir(), "content-bach-week.txt");
    fs.writeFileSync(renamed, fs.readFileSync(path.join(__dirname, "..", "sites", "fixture", "demo", "content.txt"), "utf8").replace("# Bach Party", "# Bach Week"));
    const { execFileSync } = require("child_process");
    const out = execFileSync(process.execPath, ["-e", `
      process.env.MOCK_NOTION = "1"; process.env.MOCK_CONTENT = ${JSON.stringify(renamed)};
      require(${JSON.stringify(path.join(__dirname, "../lib/content"))}).getContent().then((c) => console.log(JSON.stringify({ inv: c.bach.invitation.length, days: c.bach.days.length, rate: c.bach.rate })));
    `]).toString();
    const r = JSON.parse(out);
    assert.ok(r.inv > 0 && r.days > 0 && r.rate > 0, "bach content found under a 'Bach Week' heading: " + out);
  }
  // RSVP notifications: each RSVP posts a comment on the RSVP Log page @mentioning Nora and Theo.
  {
    const { comments } = require("./mock");
    const text = (c) => c.rich_text.filter((r) => r.type === "text").map((r) => r.text.content).join("");
    const ids = (c) => c.rich_text.filter((r) => r.type === "mention").map((r) => r.mention.user.id);
    const bachPing = comments.find((c) => /Bach week RSVP from Ross Smith/.test(text(c)));
    assert.ok(bachPing, "a bach RSVP pings Nora and Theo");
    assert.deepEqual(ids(bachPing), ["user-one", "user-two"]);
    assert.equal(bachPing.parent.page_id, require("../lib/config").RSVP_LOG_PAGE_ID, "on the RSVP Log page");
    assert.ok(comments.some((c) => /Wedding RSVP from /.test(text(c))), "a wedding RSVP pings too");
    const celN = await call("/api/login", { method: "POST", body: { name: "Nora Ellis", password: "admin-dev" } });
    const t1 = await call("/api/admin", { method: "POST", cookie: celN.cookie });
    assert.equal(t1.data.ok, true, "test notification from the Admin tab");
    assert.ok(/Test from the Admin tab/.test(text(comments[comments.length - 1])));
    const rossN = await call("/api/login", { method: "POST", body: { name: "Ross Smith", password: "heron" } });
    assert.equal((await call("/api/admin", { method: "POST", cookie: rossN.cookie })).status, 404, "guests can't send test notifications");
    process.env.MOCK_NO_COMMENTS = "1";
    const t2 = await call("/api/admin", { method: "POST", cookie: celN.cookie });
    assert.ok(t2.data.ok === false && /Insert comments/.test(t2.data.error), "plain instructions when Notion won't allow comments");
    const r2 = await call("/api/bach-rsvp", { method: "POST", cookie: rossN.cookie, body: { members: [{ id: "g5", response: "yes" }], plan: "8 payments" } });
    assert.equal(r2.status, 200, "an RSVP still goes through if the notification fails");
    delete process.env.MOCK_NO_COMMENTS;
  }
  // Drafts: "[Draft] X" never reaches guests; in the couple's draft preview it replaces X.
  {
    const { applyDrafts } = require("../lib/content");
    const rt = (t) => [{ plain_text: t, annotations: {}, href: null }];
    const h = (n, t) => ({ type: "heading_" + n, ["heading_" + n]: { rich_text: rt(t) } });
    const p = (t) => ({ type: "paragraph", paragraph: { rich_text: rt(t) } });
    const page = [h(1, "Events"), h(2, "Welcome Dinner"), p("Time: 7 PM"), h(2, "[Draft] Welcome Dinner"), p("Time: 8 PM"),
      h(2, "[Draft] Farewell Brunch"), p("Time: 10 AM"), h(2, "The Wedding"), p("Time: 5 PM"), h(1, "FAQ"), h(2, "Welcome Dinner"), p("FAQ answer")];
    const text = (bs) => bs.map((b) => b[b.type].rich_text[0].plain_text).join(" | ");
    assert.equal(text(applyDrafts(page, false)), "Events | Welcome Dinner | Time: 7 PM | The Wedding | Time: 5 PM | FAQ | Welcome Dinner | FAQ answer", "guests see no drafts");
    assert.equal(text(applyDrafts(page, true)), "Events | Welcome Dinner | Time: 8 PM | Farewell Brunch | Time: 10 AM | The Wedding | Time: 5 PM | FAQ | Welcome Dinner | FAQ answer",
      "draft replaces its section, a new draft is added, and a same-named section under another heading is untouched");
    const guestDrafts = await call("/api/guest?drafts=1", { cookie });
    assert.equal(guestDrafts.status, 200);
    assert.ok(!guestDrafts.data.party.drafts, "guests can't turn on the draft preview");
  }
  console.log("All checks passed");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
