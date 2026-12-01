// Reads and writes the Notion "Planned Guest List".

const { notion, plain } = require("./notion");
const { GUEST_DB_ID, PROPS, STATUS_YES, STATUS_NO, NOT_ATTENDING_OPTION, ATTEND_OPTIONS, HOTELS, BACH_TAG, BACH_DEFAULT_NIGHTS, BACH_GROUPS, BACH_RSVP, BACH_PLANS, STATUS_KIND } = require("./config");

let cache = { at: 0, rows: null };
const TTL = 20 * 1000;

function toGuest(page) {
  const p = page.properties || {};
  const get = (k) => p[PROPS[k]];
  return {
    id: page.id,
    name: plain(get("name")?.title).trim(),
    household: plain(get("household")?.rich_text).trim(),
    plusOne: !!get("plusOne")?.checkbox,
    status: get("status")?.status?.name || get("status")?.select?.name || "",
    attending: (get("attending")?.multi_select || []).map((o) => o.name),
    invited: (get("invited")?.multi_select || []).map((o) => o.name),
    note: plain(get("note")?.rich_text).trim(),
    plusName: plain(get("plusName")?.rich_text).trim(),
    plusRsvp: get("plusRsvp")?.select?.name || "",
    hotel: get("hotel")?.select?.name || "",
    hotelDetails: plain(get("hotelDetails")?.rich_text).trim(),
    arrival: get("arrival")?.date?.start || "",
    diet: plain(get("diet")?.rich_text).trim(),
    comments: plain(get("comments")?.rich_text).trim(),
    roomCovered: !!get("roomCovered")?.checkbox,
    bach: {
      nights: get("bachNights")?.number ?? null,
      paid: get("bachPaid")?.number ?? null,
      override: get("bachOverride")?.number ?? null,
      perPerson: get("bachPerPerson")?.number ?? null,
      tbd: !!get("bachTbd")?.checkbox,
      room: plain(get("bachRoom")?.rich_text).trim(),
      girls: (get("bachGirls")?.multi_select || []).map((o) => o.name),
      guys: (get("bachGuys")?.multi_select || []).map((o) => o.name),
      note: plain(get("bachNote")?.rich_text).trim(),
      rsvp: get("bachRsvp")?.select?.name || "",
      plan: get("bachPlan")?.select?.name || "",
      // Personal card payment link, pasted in by the couple. Only real web links are used.
      card: /^https:\/\/\S+$/.test(String(get("bachCard")?.url || "").trim()) ? String(get("bachCard").url).trim() : "",
    },
  };
}

async function listGuests({ fresh = false } = {}) {
  if (!fresh && cache.rows && Date.now() - cache.at < TTL) return cache.rows;
  const rows = [];
  let cursor;
  do {
    const data = await notion(`/databases/${GUEST_DB_ID}/query`, {
      method: "POST",
      body: { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) },
    });
    for (const page of data.results) if (!page.archived && !page.in_trash) rows.push(toGuest(page));
    cursor = data.has_more ? data.next_cursor : null;
  } while (cursor);
  cache = { at: Date.now(), rows };
  return rows;
}

// "José  Pérez Jr." -> "joseperez"
function normName(s, dropSuffix = false) {
  let words = String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (dropSuffix) words = words.filter((w) => !["jr", "sr", "ii", "iii", "iv"].includes(w));
  return words.join("");
}
const normHousehold = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

// Matches the typed name against Guest Name, or Plus One Name so partners can sign in too.
// Returns [{ guest, as }] where `as` is the name that matched.
function findByName(guests, input) {
  const match = (strict) => {
    const out = [];
    for (const g of guests) {
      const names = [g.name, g.plusOne ? g.plusName : ""].filter(Boolean);
      const hit = names.find((n) => normName(n, !strict) && normName(n, !strict) === normName(input, !strict));
      if (hit) out.push({ guest: g, as: hit });
    }
    return out;
  };
  const hits = match(true);
  return hits.length ? hits : match(false);
}

function householdOf(guests, guest) {
  if (!guest.household) return [guest];
  const key = normHousehold(guest.household);
  const members = guests.filter((g) => g.household && normHousehold(g.household) === key);
  // Keep the logged-in guest first
  return [guest, ...members.filter((g) => g.id !== guest.id)];
}

// What the guest's page needs to show.
function partyView(members, me) {
  const plusMember = members.find((m) => m.plusOne);
  const invited = [...new Set(members.flatMap((m) => m.invited))];
  return {
    me: me.name,
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      response: m.status === STATUS_YES ? "yes" : m.status === STATUS_NO ? "no" : "",
      events: m.attending.filter((e) => e !== NOT_ATTENDING_OPTION),
      diet: m.diet,
    })),
    plusOne: !!plusMember,
    plusName: plusMember ? plusMember.plusName : "",
    plusResponse: plusMember ? (plusMember.plusRsvp === STATUS_YES ? "yes" : plusMember.plusRsvp === STATUS_NO ? "no" : "") : "",
    invited,
    rsvpEvents: ATTEND_OPTIONS.filter((o) => invited.includes(o)),
    note: me.note || members.map((m) => m.note).find(Boolean) || "",
    hotel: me.hotel || members.map((m) => m.hotel).find(Boolean) || "",
    // What they typed for "Somewhere else", from the same row the hotel choice came from.
    hotelDetails: (me.hotel ? me : members.find((m) => m.hotel) || me).hotelDetails || "",
    arrival: me.arrival || members.map((m) => m.arrival).find(Boolean) || "",
    comments: splitComments(me.comments).wedding,
    roomCovered: members.some((m) => m.roomCovered),
    responded: members.some((m) => m.status === STATUS_YES || m.status === STATUS_NO),
    hotels: HOTELS,
  };
}

// Who in the household goes to each split day, e.g.
// { "Spa Day": [{ name: "Nora Ellis", viewer: true, plus: false }], "Marlin Fishing": [...] }.
// `viewer` marks the person signed in; `plus` marks a plus one (their split day is optional).
function bachGroups(members, me, viewerName) {
  const viewerIsPlus = !!(me.plusOne && viewerName && viewerName === me.plusName && viewerName !== me.name);
  const out = {};
  for (const g of BACH_GROUPS) {
    const people = [];
    for (const m of members) {
      const picks = m.bach[g.key].map((v) => v.toLowerCase());
      if (picks.includes("guest")) people.push({ name: m.name, viewer: m.id === me.id && !viewerIsPlus, plus: false });
      if (picks.includes("plus one") && m.plusOne)
        people.push({ name: m.plusName || "Your guest", viewer: m.id === me.id && viewerIsPlus, plus: true });
    }
    if (people.length) out[g.for] = people;
  }
  return out;
}

// The household's private bach details. Only built for households tagged Bach Party.
function bachView(members, me, rate, viewerName, { preview = false, perTrip = false } = {}) {
  const isBach = (t) => !!BACH_TAG && t.toLowerCase().startsWith(BACH_TAG.toLowerCase());
  if (!members.some((m) => m.invited.some(isBach))) return null;
  // Before anyone replies, everyone counts. After, declined rows and a plus one who isn't coming drop out.
  const reply = (m) => Object.keys(BACH_RSVP).find((k) => BACH_RSVP[k] === m.bach.rsvp) || "";
  const people = [];
  for (const m of members) {
    const r = reply(m);
    if (r === "no") continue;
    people.push(m.name);
    if (m.plusOne && r !== "solo") people.push(m.plusName || "Your guest");
  }
  const nights = members.map((m) => m.bach.nights).find((n) => n != null) ?? BACH_DEFAULT_NIGHTS;
  // In preview (the couple), the override is ignored so they see what a paying couple sees.
  const realOverride = members.map((m) => m.bach.override).find((n) => n != null);
  const override = preview ? undefined : realOverride;
  // A special per-person price (e.g. $1,000 each) is multiplied by however many people are coming.
  const realPerPerson = members.map((m) => m.bach.perPerson).find((n) => n != null);
  const perPerson = preview || override != null ? undefined : realPerPerson;
  const total = override != null ? override : perPerson != null ? perPerson * people.length : perTrip ? rate * people.length : rate * nights * people.length;
  const paid = members.reduce((sum, m) => sum + (m.bach.paid || 0), 0);
  return {
    people,
    nights,
    rate,
    perTrip,
    total,
    calculated: override == null,
    perPerson: perPerson != null ? perPerson : null,
    paid,
    balance: Math.max(0, total - paid),
    room: me.bach.room || members.map((m) => m.bach.room).find(Boolean) || "",
    groups: bachGroups(members, me, viewerName),
    note: me.bach.note || members.map((m) => m.bach.note).find(Boolean) || "",
    // Card payment links in this household, the viewer's own first. Each covers that row and its plus one.
    cards: [me, ...members.filter((m) => m.id !== me.id)].filter((m) => m.bach.card)
      .map((m) => ({ name: m.plusOne && m.plusName ? `${m.name} & ${m.plusName}` : m.name, url: m.bach.card })),
    preview: preview && (realOverride != null || realPerPerson != null),
    // "Bach Cost TBD": prices are hidden on their page and they can RSVP without choosing a payment plan.
    tbd: !preview && members.some((m) => m.bach.tbd),
    rsvp: {
      members: members.map((m) => ({ id: m.id, name: m.name, plusOne: m.plusOne, plusName: m.plusName, response: reply(m) })),
      plan: me.bach.plan || members.map((m) => m.bach.plan).find(Boolean) || "",
      plans: BACH_PLANS.map(([name, n]) => ({ name, n })),
      responded: members.some((m) => reply(m)),
      note: splitComments(me.comments).bach,
      override: override != null ? override : null,
      perPerson: perPerson != null ? perPerson : null,
    },
  };
}

// Wedding and bach notes share the "Questions/Comments" column; the bach note follows a "Bach week:" label.
const BACH_NOTE = /(?:^|\n+)Bach week:\s*([\s\S]*)$/;
function splitComments(text) {
  const t = String(text || "");
  const m = t.match(BACH_NOTE);
  return { wedding: (m ? t.slice(0, m.index) : t).trim(), bach: m ? m[1].trim() : "" };
}
function joinComments(wedding, bach) {
  return [wedding.trim(), bach.trim() ? `Bach week: ${bach.trim()}` : ""].filter(Boolean).join("\n\n");
}

const rich = (s) => (s ? [{ type: "text", text: { content: String(s).slice(0, 1900) } }] : []);

async function updateGuest(id, fields) {
  const properties = {};
  if ("status" in fields) properties[PROPS.status] = { [STATUS_KIND]: { name: fields.status } };
  if ("attending" in fields) properties[PROPS.attending] = { multi_select: fields.attending.map((name) => ({ name })) };
  if ("diet" in fields) properties[PROPS.diet] = { rich_text: rich(fields.diet) };
  if ("plusName" in fields) properties[PROPS.plusName] = { rich_text: rich(fields.plusName) };
  if ("plusRsvp" in fields) properties[PROPS.plusRsvp] = { select: fields.plusRsvp ? { name: fields.plusRsvp } : null };
  if ("hotel" in fields) properties[PROPS.hotel] = { select: fields.hotel ? { name: fields.hotel } : null };
  if ("hotelDetails" in fields) properties[PROPS.hotelDetails] = { rich_text: rich(fields.hotelDetails) };
  if ("arrival" in fields) properties[PROPS.arrival] = { date: fields.arrival ? { start: fields.arrival } : null };
  if ("comments" in fields) properties[PROPS.comments] = { rich_text: rich(fields.comments) };
  if ("bachRsvp" in fields) properties[PROPS.bachRsvp] = { select: fields.bachRsvp ? { name: fields.bachRsvp } : null };
  if ("bachPlan" in fields) properties[PROPS.bachPlan] = { select: fields.bachPlan ? { name: fields.bachPlan } : null };
  await notion(`/pages/${id}`, { method: "PATCH", body: { properties } });
}

function invalidate() {
  cache = { at: 0, rows: null };
}

module.exports = { normName, splitComments, joinComments, listGuests, findByName, householdOf, partyView, bachView, updateGuest, invalidate };
