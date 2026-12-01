// Reads the Notion "Website Content" page and turns it into site sections.
//
// Page layout the parser expects:
//   # Settings / Home / Events / Where to Stay / Travel / FAQ   (heading 1)
//   ## Any title                                              (heading 2)
//   paragraphs, optionally "Label: value" lines

const { notion, plain, richHtml, esc, autolink } = require("./notion");
const { CONTENT_PAGE_ID, BACH_GROUPS, TIMEZONE_OFFSET } = require("./config");

// Two copies: what guests see, and the couple's draft preview (drafts swapped in).
const caches = { live: { at: 0, data: null }, drafts: { at: 0, data: null } };
const TTL = 2 * 60 * 1000; // edits in Notion show up within ~2 minutes

const TEXT_TYPES = ["paragraph", "bulleted_list_item", "numbered_list_item", "quote", "heading_3", "heading_4", "callout", "toggle"];

const NESTS = ["bulleted_list_item", "numbered_list_item", "toggle"];

// Top-level blocks, plus the nested items under bullet lists (one level deep is plenty for this page).
async function fetchBlocks(id, depth = 0) {
  const out = [];
  let cursor;
  do {
    const data = await notion(`/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    out.push(...data.results);
    cursor = data.has_more ? data.next_cursor : null;
  } while (cursor);
  if (depth < 2) {
    await Promise.all(out.filter((b) => b.has_children && NESTS.includes(b.type)).map(async (b) => {
      b.children = await fetchBlocks(b.id, depth + 1);
    }));
  }
  return out;
}

// Splits "**Label:** the rest" into its bold lead and the rest.
function lead(rt) {
  const segs = rt || [];
  let i = 0;
  while (i < segs.length && segs[i].annotations && segs[i].annotations.bold) i++;
  const boldText = plain(segs.slice(0, i)).trim();
  const title = boldText.replace(/:$/, "").trim();
  const rest = segs.slice(i);
  // "Label: value" is a label; "**Pool** with a jacuzzi" is just a sentence with a bold start.
  const labeled = /:$/.test(boldText) || (rest[0] && /^\s*[:–-]/.test(rest[0].plain_text));
  if (rest[0]) rest[0] = { ...rest[0], plain_text: rest[0].plain_text.replace(/^\s*[:\-–]\s*/, "") };
  return { title, html: richHtml(rest).trim(), labeled: !!labeled, full: richHtml(segs) };
}

const itemOf = (b) => {
  const rt = b[b.type].rich_text;
  return {
    type: b.type,
    text: plain(rt),
    html: richHtml(rt),
    list: b.type.endsWith("list_item"),
    lead: lead(rt),
    children: (b.children || []).filter((c) => c[c.type] && c[c.type].rich_text).map(itemOf),
  };
};

function group(blocks) {
  const sections = {};
  let h1 = null;
  let h2 = null;
  for (const b of blocks) {
    const t = b.type;
    if (t === "heading_1") {
      h1 = { title: plain(b[t].rich_text).trim(), items: [], subs: [] };
      sections[h1.title.toLowerCase()] = h1;
      h2 = null;
    } else if (t === "heading_2") {
      if (!h1) continue;
      h2 = { title: plain(b[t].rich_text).trim(), items: [] };
      h1.subs.push(h2);
    } else if (TEXT_TYPES.includes(t) && h1) {
      const item = itemOf(b);
      if (!item.text.trim()) continue;
      if (t === "heading_3" || t === "heading_4") item.heading = true;
      (h2 || h1).items.push(item);
    }
  }
  return sections;
}

// Splits items into "Label: value" pairs and free lines.
function kv(items) {
  const pairs = [];
  const rest = [];
  for (const it of items) {
    for (const line of it.text.split("\n")) {
      const l = line.trim();
      if (!l) continue;
      const m = l.match(/^([A-Za-z][A-Za-z /&'-]{0,38}):\s*(.+)$/);
      if (m && !/^https?$/i.test(m[1])) pairs.push([m[1].trim(), m[2].trim()]);
      else rest.push(l);
    }
  }
  return { pairs, rest };
}

// Like kv(), but keeps each value's formatting and links (e.g. "Name: [Villa](https://...)").
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const textOf = (h) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
function kvHtml(items) {
  const pairs = [];
  for (const it of items) {
    for (const seg of String(it.html || "").split(/<br\s*\/?>/)) {
      const m = textOf(seg).trim().match(/^([A-Za-z][A-Za-z /&'-]{0,38}):\s*(.+)$/);
      if (!m || /^https?$/i.test(m[1])) continue;
      const lead = new RegExp(`^\\s*((?:<[^>]+>)*)\\s*${reEsc(esc(m[1]))}\\s*:\\s*((?:</[^>]+>)*)\\s*`);
      const html = seg.replace(lead, "$1$2").trim();
      pairs.push([m[1].trim(), textOf(html).trim() === m[2].trim() ? html : autolink(m[2].trim())]);
    }
  }
  return pairs;
}

const htmlOf = (items) =>
  items.map((it) => (it.list ? `<p class="li">${it.html}</p>` : `<p>${it.html}</p>`)).join("");

// Travel keeps more of Notion's structure: numbered lists become steps, bullets a list,
// and quote or callout blocks a tip box. A section with steps gets the full width.
function richBlocks(items) {
  const out = [];
  let open = null;
  const close = () => { if (open) { out.push(`</${open}>`); open = null; } };
  for (const it of items) {
    const tag = it.type === "numbered_list_item" ? "ol" : it.type === "bulleted_list_item" ? "ul" : null;
    if (tag !== open) { close(); if (tag) { out.push(tag === "ol" ? `<ol class="steps">` : `<ul class="tl">`); open = tag; } }
    if (tag) out.push(`<li>${it.html}</li>`);
    else if (it.type === "quote" || it.type === "callout") out.push(`<div class="tip">${it.html}</div>`);
    else out.push(`<p>${it.html}</p>`);
  }
  close();
  return out.join("");
}

function pick(pairs, key) {
  const hit = pairs.find(([k]) => k.toLowerCase() === key);
  return hit ? hit[1] : "";
}

function parseDate(s) {
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// "[paste your link]" style placeholders count as empty.
const filled = (v) => (v && !/^\[.*\]$/.test(v.trim()) ? v.trim() : "");

// Hotel photos live in public/img/hotels/<slug>.webp and are listed in public/app.js.
const slug = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function build(sections) {
  const sec = (name) => sections[name] || { items: [], subs: [] };
  const sub = (s, re) => s.subs.find((x) => re.test(x.title.toLowerCase()));

  const settingsSec = sec("settings");
  const settings = {};
  for (const [k, v] of kv([...settingsSec.items, ...settingsSec.subs.flatMap((s) => s.items)]).pairs)
    settings[k.toLowerCase()] = v;

  const home = sec("home");
  const welcome = sub(home, /welcome/);
  const wording = sub(home, /invitation/);

  // An event whose heading is in [brackets] stays off the site (schedule, invitation and calendar) until they come off.
  const events = sec("events").subs.filter((s) => filled(s.title)).map((s, i) => {
    const { pairs, rest } = kv(s.items);
    const skip = ["date", "subtitle", "invite tag", "note"];
    return {
      order: i,
      title: s.title,
      date: parseDate(pick(pairs, "date")),
      dateText: pick(pairs, "date"),
      sub: pick(pairs, "subtitle"),
      tag: pick(pairs, "invite tag"),
      fields: pairs.filter(([k]) => !skip.includes(k.toLowerCase())).map(([k, v]) => [k, autolink(v)]),
      note: [pick(pairs, "note"), ...rest].filter(Boolean).map(autolink).join("<br>"),
    };
  });

  const stay = sec("where to stay");
  const intro = sub(stay, /intro/);
  const notes = sub(stay, /booking notes/);
  const covered = sub(stay, /covered/);
  // "## Zone: Downtown and Médano Beach" starts a zone; the hotel headings after it belong to it.
  // A hotel is any heading with a Description or Price line. Anything else becomes a blue card below.
  const zones = [];
  let shuttles = null;
  const resorts = [];
  const callouts = [];
  for (const s of stay.subs) {
    if (s === intro || s === notes || s === covered || !filled(s.title)) continue;
    const { pairs, rest } = kv(s.items);
    const f = (k) => pick(pairs, k);
    if (/^zone\b/i.test(s.title)) {
      zones.push({
        title: s.title.replace(/^zone\s*\d*\s*[:·-]?\s*/i, ""),
        pickup: autolink(filled(f("pickup"))),
        about: [f("about"), ...rest].filter((l) => filled(l)).map(autolink).join("<br>"),
        hotels: [],
      });
      continue;
    }
    if (f("description") || f("price")) {
      const hotel = {
        key: slug(s.title),
        name: s.title,
        area: f("area"),
        best: f("best for"),
        description: autolink(f("description")),
        highlights: f("highlights").split(/\s*[·•;]\s*/).filter(Boolean).map(esc),
        beach: autolink(f("beach")),
        meals: autolink(filled(f("meals"))),
        pickup: autolink(filled(f("to the pickup"))),
        note: autolink(filled(f("note"))),
        // "Badge: This is where we're staying" puts a ribbon on the card
        badge: esc(filled(f("badge"))),
        price: autolink(filled(f("price"))),
        link: /^https?:\/\//.test(f("link")) ? f("link") : "",
      };
      resorts.push(hotel);
      if (!zones.length) zones.push({ title: "", pickup: "", about: "", hotels: [] });
      zones[zones.length - 1].hotels.push(hotel);
      continue;
    }
    // "How the shuttles work": route lines ("Downtown route: …") and day lines get their own section under the map.
    if (/shuttle/i.test(s.title) && !shuttles) {
      const routes = pairs.filter(([k]) => /route$/i.test(k)).map(([k, v]) => [k, autolink(v)]);
      shuttles = {
        title: s.title,
        intro: rest.filter((l) => filled(l)).map(autolink).join("<br>"),
        routes,
        days: pairs.filter(([k]) => !/route$/i.test(k)).map(([k, v]) => [k, autolink(v)]),
      };
      continue;
    }
    callouts.push({ title: s.title, html: htmlOf(s.items) });
  }

  // Registry
  const reg = sec("registry");
  const regIntro = sub(reg, /intro/);
  const amazon = sub(reg, /amazon|registry link/);
  const fund = sub(reg, /honeymoon|fund/);
  const fundKv = fund ? kv(fund.items) : { pairs: [], rest: [] };
  const amazonLink = amazon ? filled(pick(kv(amazon.items).pairs, "link")) : "";
  const registry = {
    intro: regIntro ? htmlOf(regIntro.items) : "",
    amazon: /^https?:\/\//.test(amazonLink) ? amazonLink : "",
    fund: fund
      ? {
          title: fund.title,
          description: autolink(filled(pick(fundKv.pairs, "description")) || fundKv.rest.join(" ")),
          venmo: filled(pick(fundKv.pairs, "venmo")),
          zelle: filled(pick(fundKv.pairs, "zelle")),
        }
      : null,
  };

  // Bach party (only sent to invited households; see api/guest.js)
  // The big heading can be "Bach Party" or "Bach Week" (any heading starting with "Bach").
  const bachKey = Object.keys(sections).find((k) => k === "bach party") || Object.keys(sections).find((k) => /^bach\b/.test(k));
  const bachSec = bachKey ? sections[bachKey] : sec("bach party");
  const bachIntro = sub(bachSec, /intro/);
  const bachInvite = sub(bachSec, /invitation/);
  const bachKind = sub(bachSec, /note from us/);
  const villa = sub(bachSec, /villa/);
  const cost = sub(bachSec, /cost/);
  const pay = sub(bachSec, /payment/);
  const costParsed = cost ? kv(cost.items.filter((it) => !it.list)) : { pairs: [], rest: [] };
  // "Not covered:" (or "Covers:") on its own line takes its text from the next line, so either layout works in Notion.
  for (const label of ["covers", "not covered"]) {
    if (pick(costParsed.pairs, label)) continue;
    const i = costParsed.rest.findIndex((l) => l.toLowerCase().replace(/:\s*$/, "") === label && /:\s*$/.test(l));
    if (i < 0) continue;
    const next = costParsed.rest[i + 1];
    const takesNext = next && filled(next);
    if (takesNext) costParsed.pairs.push([label === "covers" ? "Covers" : "Not covered", next]);
    costParsed.rest.splice(i, takesNext ? 2 : 1);
  }
  const costKv = costParsed.pairs;
  const payKv = pay ? kv(pay.items.filter((it) => !it.list)).pairs : [];
  // Venmo can be a handle (@name) or a venmo.com/u/name link; show the handle, link to the profile.
  const venmoRaw = filled(pick(payKv, "venmo"));
  const venmoUser = (venmoRaw.match(/venmo\.com\/(?:u\/)?([\w-]+)/i) || venmoRaw.match(/^@?([\w-]+)$/) || [])[1] || "";
  const rateText = pick(costKv, "rate");
  const bach = {
    intro: bachIntro ? htmlOf(bachIntro.items) : "",
    kindNote: bachKind ? htmlOf(bachKind.items) : "",
    invitation: bachInvite ? bachInvite.items.flatMap((it) => it.text.split("\n")).map((l) => l.trim()).filter(Boolean) : [],
    villa: villa ? kvHtml(villa.items.filter((it) => !it.list && !it.heading)).filter(([, v]) => filled(textOf(v))) : [],
    // The villa's amenities: a small heading, then bullet groups ("**Bedrooms & Suites:**" with nested rooms).
    amenities: villa
      ? {
          title: (villa.items.find((it) => it.heading) || {}).text?.trim().replace(/:$/, "") || "",
          groups: villa.items.filter((it) => it.list).map((it) => ({
            title: it.lead.title || "",
            html: it.lead.title ? it.lead.html : it.html,
            items: it.children.map((c) =>
              c.lead.title && c.lead.labeled ? { title: c.lead.title, html: c.lead.html } : { title: "", html: c.html }),
          })),
        }
      : { title: "", groups: [] },
    rate: Number((rateText.match(/\$?\s*([\d,]+(?:\.\d+)?)/) || [])[1]?.replace(/,/g, "")) || 0,
    rateText,
    // "Rate: $2,000 per person for the week" is a whole-trip price; only a rate that says "night" is nightly.
    perTrip: !!rateText && !/night/i.test(rateText),
    covers: autolink(filled(pick(costKv, "covers"))),
    // Bullets under Cost: what's included, shown as a list under "What's covered". [placeholder] bullets stay hidden.
    coversList: cost ? cost.items.filter((it) => it.list && filled(it.text)).map((it) => it.html) : [],
    notCovered: autolink(filled(pick(costKv, "not covered"))),
    // Other lines under Cost (e.g. "That's $2,000 per person…"). A line that's only a [placeholder] stays hidden.
    costNote: costParsed.rest.filter((l) => filled(String(l))).map(autolink).join("<br>"),
    venmo: venmoUser ? "@" + venmoUser : venmoRaw,
    venmoLink: venmoUser ? `https://venmo.com/u/${encodeURIComponent(venmoUser)}` : "",
    zelle: filled(pick(payKv, "zelle")),
    // "Card: $15 service fee for every $300" → the wording, plus the fee as a fraction for the math.
    card: cardFee(filled(pick(payKv, "card"))),
    due: filled(pick(payKv, "due by")),
    // Everything in Payment that isn't a "Label: value" line: the schedule wording and its bullets.
    plans: pay ? htmlOf(pay.items.filter((it) => it.list || !kv([it]).pairs.length)) : "",
    memo: autolink(pick(payKv, "memo")),
    days: bachSec.subs
      .filter((s) => ![bachIntro, bachInvite, bachKind, villa, cost, pay].includes(s))
      .filter((s) => filled(s.title))
      .map((s, i) => {
        const { pairs, rest } = kv(s.items);
        return {
          order: i,
          title: s.title,
          date: parseDate(pick(pairs, "date")),
          dateText: pick(pairs, "date"),
          for: pick(pairs, "for"),
          plan: [pick(pairs, "plan"), ...rest].filter(Boolean).map(autolink).join("<br>"),
          fields: pairs.filter(([k, v]) => !["date", "for", "plan"].includes(k.toLowerCase()) && filled(v)).map(([k, v]) => [k, autolink(v)]),
        };
      }),
  };

  return {
    registry,
    bach,
    settings: {
      rsvpDeadline: settings["rsvp deadline"] || "",
      bachRsvpDeadline: settings["bach rsvp deadline"] || "",
      lastUpdated: settings["last updated"] || "",
      // "Bach week visible: no" hides the bach tab from every guest (the couple still see it).
      bachVisible: !/^(no|off|hidden|hide|false)\b/i.test(settings["bach week visible"] || ""),
      contactEmail: settings["contact email"] || "",
    },
    home: {
      welcome: welcome ? htmlOf(welcome.items) : "",
      invitation: wording ? wording.items.flatMap((it) => it.text.split("\n")).map((l) => l.trim()).filter(Boolean) : [],
    },
    events,
    stay: {
      intro: intro ? htmlOf(intro.items) : "",
      notes: notes ? kv(notes.items).pairs.map(([k, v]) => [k, autolink(v)]) : [],
      zones,
      shuttles,
      resorts,
      callouts,
      covered: covered
        ? { stay: autolink(filled(pick(kv(covered.items).pairs, "where to stay"))), rsvp: autolink(filled(pick(kv(covered.items).pairs, "rsvp"))) }
        : null,
    },
    travel: sec("travel").subs.map((s) => ({
      title: s.title,
      html: richBlocks(s.items.filter((it) => filled(it.text))),
      wide: s.items.some((it) => it.type === "numbered_list_item") || (s.items.length >= 3 && s.items.every((it) => it.type === "bulleted_list_item")),
    })),
    // An FAQ that still has a "[fill this in]" blank stays hidden until it's filled.
    faq: sec("faq").subs
      .filter((s) => !s.items.some((it) => /\[[^\]]+\]/.test(it.text)))
      .map((s) => ({ q: s.title, html: htmlOf(s.items) })),
  };
}

// The newest edit to the page's own text, as "November 27, 2026" in wedding-location time. The RSVP Log page and
// the Website Visits database live on this page too, but they change with guest activity, so they don't count.
function lastEdited(blocks) {
  let max = "";
  const walk = (list) => list.forEach((b) => {
    if (["child_page", "child_database"].includes(b.type)) return;
    if (b.last_edited_time > max) max = b.last_edited_time;
    if (b.children) walk(b.children);
  });
  walk(blocks);
  if (!max) return "";
  const [sign, hh, mm] = TIMEZONE_OFFSET.match(/([+-])(\d\d):(\d\d)/).slice(1);
  const local = new Date(Date.parse(max) + (sign === "-" ? -1 : 1) * (Number(hh) * 60 + Number(mm)) * 60000);
  return local.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}

// Drafts: a heading 1 or 2 that starts with "[Draft]" holds a proposed version of a section.
// Guests never see it. In the couple's draft preview it replaces the section with the same title
// at the same level (or is added, if there isn't one). Publishing is a Notion edit: delete the old
// section and take "[Draft]" off the new heading.
const DRAFT = /^\s*\[draft\]\s*/i;
const LEVEL = { heading_1: 1, heading_2: 2 };
const headText = (b) => plain(b[b.type].rich_text).trim();
function applyDrafts(blocks, showDrafts) {
  // Split into runs: each heading with the blocks under it, up to the next heading of the same or a higher level.
  const out = [];
  const drafts = [];
  let skipTo = 0; // drop blocks until a heading at or above this level
  let parent = "";
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const lvl = LEVEL[b.type] || 0;
    if (skipTo && lvl && lvl <= skipTo) skipTo = 0;
    if (lvl === 1) parent = headText(b).replace(DRAFT, "").toLowerCase();
    if (lvl && DRAFT.test(headText(b))) {
      const title = headText(b).replace(DRAFT, "");
      if (showDrafts) {
        const renamed = { ...b, [b.type]: { ...b[b.type], rich_text: [{ plain_text: title, annotations: {}, href: null }] } };
        drafts.push({ lvl, title: title.toLowerCase(), parent, at: out.length });
        out.push(renamed);
      } else skipTo = lvl;
      continue;
    }
    if (!skipTo) out.push(b);
  }
  if (!showDrafts || !drafts.length) return out;
  // Remove the published sections that a draft replaces.
  const keep = [];
  let dropTo = 0;
  let par = "";
  for (let i = 0; i < out.length; i++) {
    const b = out[i];
    const lvl = LEVEL[b.type] || 0;
    if (dropTo && lvl && lvl <= dropTo) dropTo = 0;
    if (lvl === 1) par = headText(b).toLowerCase();
    if (lvl && !dropTo) {
      const t = headText(b).toLowerCase();
      const replaced = drafts.some((d) => d.lvl === lvl && d.title === t && d.at !== i && (lvl === 1 || d.parent === par));
      if (replaced) { dropTo = lvl; continue; }
    }
    if (!dropTo) keep.push(b);
  }
  return keep;
}

async function getContent({ drafts = false } = {}) {
  const cache = caches[drafts ? "drafts" : "live"];
  if (cache.data && Date.now() - cache.at < TTL) return cache.data;
  try {
    const blocks = await fetchBlocks(CONTENT_PAGE_ID);
    const data = build(group(applyDrafts(blocks, drafts)));
    // "Last updated: automatic" (or no line at all) follows the page's latest edit.
    if (!data.settings.lastUpdated || /^auto/i.test(data.settings.lastUpdated)) data.settings.lastUpdated = lastEdited(blocks);
    caches[drafts ? "drafts" : "live"] = { at: Date.now(), data };
    return data;
  } catch (e) {
    if (cache.data) return cache.data; // serve the last good copy if Notion hiccups
    throw e;
  }
}

// Minutes after midnight from an event's Time (or Ceremony) line; words like "Evening" count too.
function startMinutes(e) {
  const f = e.fields.find(([k]) => /^(time|ceremony)$/i.test(k));
  if (!f) return null;
  const t = require("./calendar").parseTime(f[1]);
  if (t) return t.h * 60 + t.m;
  const word = String(f[1]).toLowerCase().match(/morning|afternoon|evening|night/);
  return word ? { morning: 540, afternoon: 840, evening: 1080, night: 1200 }[word[0]] : null;
}

// Events this guest should see: untagged events, plus tagged ones they're invited to.
// Same-day events go by start time when both have one, otherwise by their order in Notion.
function eventsFor(content, invited) {
  return content.events
    .filter((e) => !e.tag || invited.includes(e.tag))
    .map((e) => ({ e, min: startMinutes(e) }))
    .sort((a, b) =>
      (a.e.date || "9").localeCompare(b.e.date || "9") ||
      (a.min != null && b.min != null ? a.min - b.min : 0) ||
      a.e.order - b.e.order)
    .map((x) => x.e);
}

// Bach days this household sees: shared days, plus split days someone in the household is on.
// Split days are labeled with who they're for; on a shared date the signed-in person's own day comes first.
function bachDaysFor(bach, groups) {
  const groupOf = (d) => {
    const f = d.for.trim().toLowerCase();
    return BACH_GROUPS.find((g) => g.for.toLowerCase() === f || (g.aliases || []).includes(f));
  };
  const peopleFor = (d) => { const g = groupOf(d); return g ? groups[g.for] : undefined; };
  const labelFor = (d) => groupOf(d)?.label || "";
  // Nobody in the household assigned to a split day yet: show every split day, labeled girls or guys.
  const unassigned = !Object.keys(groups).length;
  const days = bach.days
    .filter((d) => !d.for || unassigned || peopleFor(d))
    .map((d) => {
      if (!d.for) return d;
      if (unassigned) return { ...d, group: labelFor(d) };
      const people = peopleFor(d);
      const plus = people.filter((p) => p.plus);
      return {
        ...d,
        group: labelFor(d),
        who: people.map((p) => p.name),
        yours: people.some((p) => p.viewer),
        // The "optional, cost stays the same" note is for the paid split days (spa, marlin), not every split plan.
        optional: plus.length && groupOf(d)?.for.toLowerCase() === d.for.trim().toLowerCase()
          ? { self: plus.some((p) => p.viewer), names: plus.map((p) => p.name) } : null,
      };
    });
  // Split days on the same date share one slot (the earliest), so they stay together in the page order.
  const slot = (d) => (d.for ? Math.min(...days.filter((x) => x.for && x.date === d.date).map((x) => x.order)) : d.order);
  return days.sort(
    (a, b) =>
      (a.date || "9").localeCompare(b.date || "9") ||
      slot(a) - slot(b) ||
      (a.for && b.for ? (b.yours ? 1 : 0) - (a.yours ? 1 : 0) : 0) ||
      a.order - b.order
  );
}

// Reads "$15 for every $300" (or "5%") from the Card line. Returns the wording and the fee rate.
function cardFee(text) {
  if (!text) return null;
  const nums = [...String(text).matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
  const pct = String(text).match(/([\d.]+)\s*%/);
  const rate = nums.length >= 2 && nums[1] > 0 ? nums[0] / nums[1] : pct ? Number(pct[1]) / 100 : 0;
  return { text: String(text), rate: rate > 0 && rate < 0.5 ? rate : 0 };
}

module.exports = {
  lastEdited, getContent, eventsFor, bachDaysFor, applyDrafts, _build: build, _group: group };
