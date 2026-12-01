// Fake Notion API for local testing and for demo sites (MOCK_NOTION=1). Example guests only.
// Each site's example data lives in sites/<SITE>/demo/: content.txt (the Website Content page) and guests.js.
// Replies are kept in memory, so a demo deployment forgets them when it restarts.
const fs = require("fs");
const path = require("path");
const { PROPS, VISITS_DB_ID } = require("../lib/config");
const site = require("../lib/site");
const demoDir = path.join(__dirname, "..", "sites", site.slug, "demo");

const rt = (s) => (s ? [{ plain_text: s, annotations: {}, href: null }] : []);
const block = (type, text) => ({ type, [type]: { rich_text: rt(text) } });

// "**bold**" in content.txt becomes bold rich text, like Notion.
// "[text](https://...)" becomes linked text.
const richOf = (s) => s.split("**").flatMap((t, i) =>
  t.split(/(\[[^\]]+\]\(https?:\/\/[^)]+\))/).map((u) => {
    const l = u.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    return { plain_text: l ? l[1] : u, annotations: { bold: i % 2 === 1 }, href: l ? l[2] : null };
  })).filter((t) => t.plain_text);
const blockOf = (type, text) => ({ type, [type]: { rich_text: richOf(text) } });

// Lines: "# " h1, "## " h2, "#### " h4, "- " bullet, "1. " numbered, "> " quote, "  - " bullet nested under the one above.
let built = null;
function contentBlocks() {
  const lines = fs.readFileSync(process.env.MOCK_CONTENT || path.join(demoDir, "content.txt"), "utf8").split("\n").filter(Boolean);
  const top = [];
  const byId = {};
  let lastTop = null;
  lines.forEach((l, i) => {
    let b;
    if (l.startsWith("  - ") && lastTop) {
      b = blockOf("bulleted_list_item", l.slice(4));
      b.id = "b" + i;
      lastTop.has_children = true;
      (byId[lastTop.id] = byId[lastTop.id] || []).push(b);
      return;
    }
    if (l.startsWith("#### ")) b = blockOf("heading_4", l.slice(5));
    else if (l.startsWith("## ")) b = blockOf("heading_2", l.slice(3));
    else if (l.startsWith("# ")) b = blockOf("heading_1", l.slice(2));
    else if (l.startsWith("- ")) b = blockOf("bulleted_list_item", l.slice(2));
    else if (/^\d+\. /.test(l)) b = blockOf("numbered_list_item", l.replace(/^\d+\. /, ""));
    else if (l.startsWith("> ")) b = blockOf("quote", l.slice(2));
    else b = blockOf("paragraph", l.replace(/\\n/g, "\n"));
    b.id = "b" + i;
    top.push(b);
    lastTop = b;
  });
  built = { top, byId };
  return top;
}
function childBlocks(id) {
  if (!built) contentBlocks();
  return built.byId[id] || [];
}

function row(id, name, { household = "", plusOne = false, invited = [], note = "", plusName = "", bach = {}, roomCovered = false } = {}) {
  return {
    id,
    properties: {
      [PROPS.name]: { title: rt(name) },
      [PROPS.household]: { rich_text: rt(household) },
      [PROPS.plusOne]: { checkbox: plusOne },
      [PROPS.status]: { status: { name: "Save the Date Sent" } },
      [PROPS.attending]: { multi_select: [] },
      [PROPS.invited]: { multi_select: invited.map((name) => ({ name })) },
      [PROPS.note]: { rich_text: rt(note) },
      [PROPS.plusName]: { rich_text: rt(plusName) },
      [PROPS.hotel]: { select: null },
      [PROPS.hotelDetails]: { rich_text: [] },
      [PROPS.arrival]: { date: null },
      [PROPS.diet]: { rich_text: [] },
      [PROPS.comments]: { rich_text: [] },
      [PROPS.bachNights]: { number: bach.nights ?? null },
      [PROPS.bachPaid]: { number: bach.paid ?? null },
      [PROPS.bachOverride]: { number: bach.override ?? null },
      [PROPS.bachPerPerson]: { number: bach.perPerson ?? null },
      [PROPS.bachTbd]: { checkbox: !!bach.tbd },
      [PROPS.bachRoom]: { rich_text: rt(bach.room || "") },
      [PROPS.bachGirls]: { multi_select: (bach.girls || []).map((name) => ({ name })) },
      [PROPS.bachGuys]: { multi_select: (bach.guys || []).map((name) => ({ name })) },
      [PROPS.bachNote]: { rich_text: rt(bach.note || "") },
      [PROPS.roomCovered]: { checkbox: !!roomCovered },
      [PROPS.plusRsvp]: { select: null },
      [PROPS.bachRsvp]: { select: bach.rsvp ? { name: bach.rsvp } : null },
      [PROPS.bachPlan]: { select: bach.plan ? { name: bach.plan } : null },
      [PROPS.bachCard]: { url: bach.card || null },
    },
  };
}

const db = require(path.join(demoDir, "guests.js"))(row);
const writes = [];

const visits = [];
const comments = [];
// Text written to Notion comes back with plain_text when read.
const asRead = (props) => {
  for (const v of Object.values(props)) if (v.rich_text) v.rich_text = v.rich_text.map((t) => ({ plain_text: t.text.content }));
  return props;
};
async function notion(p, { method, body }) {
  if (p === "/comments" && method === "POST") {
    if (process.env.MOCK_NO_COMMENTS) throw Object.assign(new Error("Insufficient permissions for this endpoint."), { status: 403, code: "restricted_resource" });
    comments.push(body);
    return { object: "comment", id: "c" + comments.length };
  }
  if (p === "/pages" && method === "POST") {
    const page = { id: "v" + (visits.length + 1), properties: asRead(body.properties) };
    visits.unshift(page);
    return page;
  }
  const visitsDb = VISITS_DB_ID;
  if (p === `/databases/${visitsDb}/query`) return { results: visits, has_more: false };
  if (p === `/databases/${visitsDb}`) return { properties: Object.fromEntries(["Visit", "Guest Name", "Guest ID", "Started", "Last Seen", "Minutes", "Pages", "Device", "Type", "Timeline", "Details"].map((n) => [n, {}])) };
  if (/^\/pages\/v\d+$/.test(p) && method === "PATCH") {
    const i = visits.findIndex((x) => "/pages/" + x.id === p);
    if (i < 0) throw Object.assign(new Error("gone"), { status: 404 });
    if (body.archived) return visits.splice(i, 1)[0];
    Object.assign(visits[i].properties, asRead(body.properties || {}));
    return visits[i];
  }
  if (/\/databases\/.+\/query/.test(p)) return { results: db, has_more: false };
  if (/^\/blocks\/.+\/children$/.test(p) && method === "PATCH") { writes.push({ log: body.children }); return { results: body.children }; }
  const kids = p.match(/^\/blocks\/([^/]+)\/children/);
  if (kids && /^b\d+$/.test(kids[1])) return { results: childBlocks(kids[1]), has_more: false };
  if (kids) return { results: contentBlocks(), has_more: false };
  if (/^\/databases\/[^/]+$/.test(p)) return { properties: Object.fromEntries(Object.values(PROPS).map((n) => [n, {}])) };
  if (/^\/pages\/[^/]+$/.test(p) && method === "GET") return { id: p.split("/").pop() };
  const m = p.match(/^\/pages\/(.+)$/);
  if (m && method === "PATCH") {
    const page = db.find((r) => r.id === m[1]);
    if (!page) throw Object.assign(new Error("not found"), { status: 404 });
    Object.assign(page.properties, body.properties);
    // Notion returns rich_text with plain_text filled in
    for (const v of Object.values(page.properties)) {
      if (v.rich_text) v.rich_text = v.rich_text.map((t) => ({ plain_text: t.plain_text || t.text?.content || "", annotations: {} }));
    }
    writes.push({ id: m[1], properties: body.properties });
    return page;
  }
  throw new Error("mock: unhandled " + method + " " + p);
}

module.exports = { notion, writes, db, visits, comments };
