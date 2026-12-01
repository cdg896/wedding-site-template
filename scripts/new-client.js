// Sets up a new couple's site in one command.
//
//   node scripts/new-client.js --slug ava-mateo --names "Ava & Mateo" --full "Ava Laurent|Mateo Reyes" \
//     --place "Tulum, Mexico" --date 2027-05-15 --time 17:00 --offset -05:00 [--domain avaandmateo.com] [--dry-run]
//
// 1. Copies sites/demo to sites/<slug> with the couple's names, place and date filled in.
// 2. With NOTION_TOKEN and NOTION_PARENT_PAGE set: creates their Website Content page (starter copy from
//    sites/<slug>/demo/content.txt), Planned Guest List, Website Visits and RSVP Log in Notion, under that parent
//    page. The parent page must be shared with the Notion connection.
// 3. With VERCEL_TOKEN set: creates their Vercel project from this repo with every environment variable,
//    and adds --domain if given. It deploys once sites/<slug> is pushed to main.
//
// Prints the guest password and admin password at the end. Nothing is written to the repo except sites/<slug>.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--dry-run") args.dryRun = true;
  else if (a.startsWith("--")) args[a.slice(2)] = process.argv[++i];
}
const need = ["slug", "names", "full", "place", "date"];
const missingArgs = need.filter((k) => !args[k]);
if (require.main === module && missingArgs.length) {
  console.error(`Missing: ${missingArgs.map((k) => "--" + k).join(" ")}\nSee the top of scripts/new-client.js for an example.`);
  process.exit(1);
}
const slug = String(args.slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "-");
const full = String(args.full || "").split("|").map((s) => s.trim());
const offset = args.offset || "-05:00";
const ceremony = `${args.date}T${args.time || "17:00"}:00${offset}`;
const when = new Date(`${args.date}T12:00:00`);
const monthYear = when.toLocaleDateString("en-US", { month: "long", year: "numeric" });
const monogram = String(args.names || "?&?").split("&").map((n) => n.trim()[0].toUpperCase()).join("&");
const firstPlace = String(args.place || "").split(",")[0].trim();
const log = (...m) => console.log(...m);

// ---------- 1. the site folder ----------
function makeSiteFolder() {
  const dir = path.join(root, "sites", slug);
  if (fs.existsSync(dir)) throw new Error(`sites/${slug} already exists`);
  if (args.dryRun) return log(`[dry run] would create sites/${slug}`);
  fs.cpSync(path.join(root, "sites", "demo"), dir, { recursive: true });
  fs.rmSync(path.join(dir, "img", "preview.png"), { force: true });
  const js = (v) => JSON.stringify(v);
  let s = fs.readFileSync(path.join(dir, "site.js"), "utf8");
  const set = (re, to) => { if (!re.test(s)) throw new Error("site.js template changed: " + re); s = s.replace(re, to); };
  set(/^\/\/ A made-up wedding[\s\S]*?\n\n/m, `// ${args.names}. Created by scripts/new-client.js. Notion IDs are environment variables on the Vercel project.\n\n`);
  set(/names: "Ava & Mateo"/, `names: ${js(args.names)}`);
  set(/fullNames: \[[^\]]*\]/, `fullNames: ${js(full)}`);
  set(/monogram: "A&M"/, `monogram: ${js(monogram)}`);
  set(/domain: "[^"]*"/, `domain: ${js(args.domain || `${slug}.vercel.app`)}`);
  set(/place: "[^"]*"/, `place: ${js(args.place)}`);
  set(/dateLabel: "[^"]*"/, `dateLabel: ${js(monthYear)}`);
  set(/description: "[^"]*"/, `description: ${js(`${args.names.replace("&", "and")} are getting married in ${args.place}, ${monthYear}.`)}`);
  set(/ceremony: "[^"]*"/, `ceremony: ${js(ceremony)}`);
  set(/timezoneOffset: "[^"]*"/, `timezoneOffset: ${js(offset)}`);
  set(/admins: \[[^\]]*\]/, `admins: ${js(full)}`);
  set(/columns: \{\},/, `columns: {},\n  // Notion's API can only create Select columns, so RSVP Status is a Select here.\n  statusColumn: "select",`);
  set(/footerScript: "[^"]*"/, `footerScript: ${js(`see you in ${firstPlace}`)}`);
  set(/weekendTitle: "[^"]*"/, `weekendTitle: ${js(`The weekend in ${firstPlace}`)}`);
  set(/travelTitle: "[^"]*"/, `travelTitle: ${js(`Traveling to ${firstPlace}`)}`);
  fs.writeFileSync(path.join(dir, "site.js"), s);
  log(`Created sites/${slug}. Review site.js: events, hotels, the password hint and colors are still the demo's.`);
}

// ---------- 2. Notion ----------
async function notion(p, body, method = "POST") {
  const res = await fetch("https://api.notion.com/v1" + p, {
    method,
    headers: { Authorization: `Bearer ${process.env.NOTION_TOKEN}`, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Notion ${p}: ${data.message || res.status}`);
  return data;
}
const text = (s) => [{ type: "text", text: { content: s } }];

// The mock's content.txt format, as Notion blocks: "# " h1, "## " h2, "#### " h3, "- " bullet, "1. " numbered,
// "> " quote, "**bold**", "[text](url)" and "\n" inside a paragraph.
function richText(line) {
  return line.split("**").flatMap((part, i) =>
    part.split(/(\[[^\]]+\]\(https?:\/\/[^)]+\))/).filter(Boolean).map((seg) => {
      const l = seg.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      return { type: "text", text: { content: l ? l[1] : seg, link: l ? { url: l[2] } : null }, annotations: { bold: i % 2 === 1 } };
    }));
}
function contentBlocks(file) {
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  const out = [];
  for (const l of lines) {
    const b = (type, t) => ({ object: "block", type, [type]: { rich_text: richText(t) } });
    if (l.startsWith("  - ") && out.length && out[out.length - 1].type.endsWith("list_item")) {
      const parent = out[out.length - 1];
      const k = parent.type;
      (parent[k].children = parent[k].children || []).push(b("bulleted_list_item", l.slice(4)));
    } else if (l.startsWith("#### ")) out.push(b("heading_3", l.slice(5)));
    else if (l.startsWith("## ")) out.push(b("heading_2", l.slice(3)));
    else if (l.startsWith("# ")) out.push(b("heading_1", l.slice(2)));
    else if (l.startsWith("- ")) out.push(b("bulleted_list_item", l.slice(2)));
    else if (/^\d+\. /.test(l)) out.push(b("numbered_list_item", l.replace(/^\d+\. /, "")));
    else if (l.startsWith("> ")) out.push(b("quote", l.slice(2)));
    else out.push(b("paragraph", l.replace(/\\n/g, "\n")));
  }
  return out;
}

function guestListSchema(site) {
  const { PROPS, BACH_RSVP, BACH_PLANS, STATUS_YES, STATUS_NO, NOT_ATTENDING_OPTION } = require("../lib/config");
  const opts = (names) => ({ options: names.map((name) => ({ name })) });
  const rt = { rich_text: {} };
  const trip = site.groupTrip;
  const s = {
    [PROPS.name]: { title: {} },
    [PROPS.household]: rt,
    [PROPS.plusOne]: { checkbox: {} },
    [PROPS.status]: { select: opts(["Invited", "Save the Date Sent", STATUS_YES, STATUS_NO]) },
    [PROPS.attending]: { multi_select: opts([...site.attendOptions, NOT_ATTENDING_OPTION]) },
    [PROPS.invited]: { multi_select: opts([...site.attendOptions, ...(trip ? [trip.tag] : [])]) },
    [PROPS.note]: rt,
    [PROPS.plusName]: rt,
    [PROPS.plusRsvp]: { select: opts([STATUS_YES, STATUS_NO]) },
    [PROPS.hotel]: { select: opts(site.hotels) },
    [PROPS.hotelDetails]: rt,
    [PROPS.arrival]: { date: {} },
    [PROPS.diet]: rt,
    [PROPS.comments]: rt,
    [PROPS.roomCovered]: { checkbox: {} },
  };
  if (trip) Object.assign(s, {
    [PROPS.bachNights]: { number: {} }, [PROPS.bachPaid]: { number: { format: "dollar" } }, [PROPS.bachOverride]: { number: { format: "dollar" } },
    [PROPS.bachPerPerson]: { number: { format: "dollar" } }, [PROPS.bachTbd]: { checkbox: {} }, [PROPS.bachRoom]: rt, [PROPS.bachNote]: rt,
    [PROPS.bachGirls]: { multi_select: opts(["Guest", "Plus One"]) }, [PROPS.bachGuys]: { multi_select: opts(["Guest", "Plus One"]) },
    [PROPS.bachRsvp]: { select: opts(Object.values(BACH_RSVP)) }, [PROPS.bachPlan]: { select: opts(BACH_PLANS.map(([n]) => n)) },
    [PROPS.bachCard]: { url: {} },
  });
  return s;
}
const VISITS_SCHEMA = {
  Visit: { title: {} }, "Guest Name": { rich_text: {} }, "Guest ID": { rich_text: {} }, Started: { date: {} }, "Last Seen": { date: {} },
  Minutes: { number: {} }, Pages: { multi_select: {} }, Device: { select: {} }, Type: { select: {} }, Timeline: { rich_text: {} }, Details: { rich_text: {} },
};

async function makeNotion() {
  if (!process.env.NOTION_TOKEN || !process.env.NOTION_PARENT_PAGE) {
    log("Skipping Notion: set NOTION_TOKEN and NOTION_PARENT_PAGE to create the pages.");
    return null;
  }
  process.env.SITE = slug;
  const site = require(path.join(root, "sites", slug, "site.js"));
  const blocks = contentBlocks(path.join(root, "sites", slug, "demo", "content.txt"));
  if (args.dryRun) { log(`[dry run] would create a Website Content page with ${blocks.length} blocks, the guest list, visits and RSVP Log`); return null; }
  const home = await notion("/pages", { parent: { page_id: process.env.NOTION_PARENT_PAGE }, properties: { title: { title: text(`${args.names} · Wedding website`) } } });
  const content = await notion("/pages", { parent: { page_id: home.id }, properties: { title: { title: text("Website Content") } } });
  for (let i = 0; i < blocks.length; i += 100) await notion(`/blocks/${content.id}/children`, { children: blocks.slice(i, i + 100) }, "PATCH");
  const guests = await notion("/databases", { parent: { page_id: home.id }, title: text("Planned Guest List"), properties: guestListSchema(site) });
  // The RSVP Log and Website Visits live inside Website Content, so one connection share covers them.
  const rsvpLog = await notion("/pages", { parent: { page_id: content.id }, properties: { title: { title: text("RSVP Log") } } });
  const visits = await notion("/databases", { parent: { page_id: content.id }, title: text("Website Visits"), properties: VISITS_SCHEMA });
  log(`Created Notion pages: ${home.url}`);
  log("Starter copy is the demo's. Replace it with the couple's intake answers before launch.");
  return { NOTION_GUEST_DB: guests.id, NOTION_CONTENT_PAGE: content.id, NOTION_VISITS_DB: visits.id, NOTION_RSVP_LOG: rsvpLog.id };
}

// ---------- 3. Vercel ----------
async function vercel(p, body, method = "POST") {
  const team = process.env.VERCEL_TEAM_ID ? (p.includes("?") ? "&" : "?") + "teamId=" + process.env.VERCEL_TEAM_ID : "";
  const res = await fetch("https://api.vercel.com" + p + team, {
    method,
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Vercel ${p}: ${(data.error && data.error.message) || res.status}`);
  return data;
}

async function makeVercel(env) {
  if (!process.env.VERCEL_TOKEN) {
    log("Skipping Vercel: set VERCEL_TOKEN to create the project. Environment variables to set by hand:");
    for (const [k, v] of Object.entries(env)) log(`  ${k}=${v}`);
    return;
  }
  const repo = process.env.GITHUB_REPO || "cdg896/wedding-site-template";
  if (args.dryRun) return log(`[dry run] would create Vercel project ${slug} from ${repo} with ${Object.keys(env).length} environment variables`);
  const project = await vercel("/v11/projects", {
    name: slug,
    framework: null,
    gitRepository: { type: "github", repo },
    environmentVariables: Object.entries(env).map(([key, value]) => ({ key, value, target: ["production", "preview"], type: "encrypted" })),
  });
  log(`Created Vercel project ${project.name}. It deploys on the next push to main.`);
  if (args.domain) {
    await vercel(`/v10/projects/${project.id}/domains`, { name: args.domain });
    log(`Added ${args.domain}. Point its DNS at Vercel (the project's Domains page shows the records).`);
  }
}

module.exports = { contentBlocks, guestListSchema, VISITS_SCHEMA };
if (require.main === module) (async () => {
  makeSiteFolder();
  const ids = await makeNotion();
  const guestPassword = args.password || crypto.randomBytes(4).toString("hex");
  const env = {
    SITE: slug,
    SITE_PASSWORD: guestPassword,
    ADMIN_PASSWORD: crypto.randomBytes(9).toString("base64url"),
    SESSION_SECRET: crypto.randomBytes(32).toString("base64url"),
    ...(ids || {}),
    ...(process.env.NOTION_TOKEN ? { NOTION_TOKEN: process.env.NOTION_TOKEN } : {}),
  };
  await makeVercel(env);
  log(`\nGuest password: ${env.SITE_PASSWORD}\nAdmin password (for the couple): ${env.ADMIN_PASSWORD}`);
  log(`Next: commit and push sites/${slug}. Vercel builds the site from it.`);
})().catch((e) => { console.error(e.message); process.exit(1); });
