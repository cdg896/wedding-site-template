// Builds one client's site: `SITE=<slug> node scripts/build.js`
// Fills template/index.html from sites/<slug>/site.js into public/index.html and copies sites/<slug>/img to public/img.
// Vercel runs this as the build command; each client's Vercel project sets SITE.

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
process.env.SITE = process.env.SITE || "demo";
const site = require("../lib/site");
const dir = path.join(root, "sites", site.slug);

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// "C&P" -> ["C", "P"] for the monograms that style the ampersand.
const [m1, m2] = site.couple.monogram.split("&").map((x) => x.trim());
const trip = site.groupTrip;
const hint = site.passwordHint;

const derived = {
  names: site.couple.names,
  monogram: site.couple.monogram,
  monoItalic: { raw: `${esc(m1)}<i>&amp;</i>${esc(m2)}` },
  monoBold: { raw: `${esc(m1)}<b>&amp;</b>${esc(m2)}` },
  faviconBg: { raw: encodeURIComponent(site.theme.seal[1]) },
  faviconText: { raw: encodeURIComponent(site.theme.sealText) },
  faviconMono: { raw: encodeURIComponent(esc(site.couple.monogram)) },
  previewImage: { raw: site.images.preview },
  invNames: { raw: site.couple.fullNames.map((n) => `<span>${esc(n)}</span>`).join("<em>and</em>") },
  footerImg: { raw: site.images.footer ? `<img src="img/${esc(site.images.footer)}" alt="">` : "" },
  map: { raw: site.map && fs.existsSync(path.join(dir, site.map)) ? `<div class="mapwrap">${fs.readFileSync(path.join(dir, site.map), "utf8").trim()}</div>` : "" },
  passwordHint: {
    raw: hint
      ? `<button type="button" class="pw-help" id="pwHelp">Don't have a password? Tap here</button>
      <div class="pw-pick" id="pwPick" hidden>
        <p>${esc(hint.prompt)}</p>
        <div class="pw-opts" role="group" aria-label="${esc(hint.groupLabel)}">
${hint.choices.map((c) => `          <button type="button" data-pw="${esc(c.toLowerCase())}">${esc(c)}</button>`).join("\n")}
        </div>
      </div>`
      : "",
  },
  trip: trip
    ? {
        ...trip,
        envelopeTitle: { raw: trip.envelopeTitle },
        heroArt: { raw: trip.image ? `<div class="hero-art"><img src="img/${esc(trip.image)}" alt="${esc(trip.imageAlt || "")}"></div>` : "" },
        image: { raw: trip.image ? `<img src="img/${esc(trip.image)}" alt="${esc(trip.imageAlt || "")}">` : "" },
        amenitiesScript: trip.amenitiesScript || "inside the villa",
      }
    : { name: "", dates: "", envelopeTitle: "", heroArt: { raw: "" }, image: { raw: "" }, stayTitle: "", amenitiesScript: "" },
  // What the browser needs. Never put Notion IDs, passwords or hint answers here.
  siteJson: {
    raw: JSON.stringify({
      names: site.couple.names,
      slug: site.slug,
      ceremony: site.ceremony,
      adminTimezone: site.adminTimezone,
      arrival: site.arrival,
      tripConfirmYes: trip ? trip.confirmYes : "",
      tripDates: trip ? trip.dates : "",
      eventImages: site.images.events || [],
      hotelPhotos: site.images.hotels || {},
    }).replace(/</g, "\\u003c"),
  },
};

const values = { ...site, ...derived };
const lookup = (key) => key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), values);

let html = fs.readFileSync(path.join(root, "template", "index.html"), "utf8");
const missing = new Set();
html = html.replace(/\{\{([\w.]+)(\|raw)?\}\}/g, (m, key, raw) => {
  const v = lookup(key);
  if (v === undefined) { missing.add(key); return ""; }
  if (v && typeof v === "object" && "raw" in v) return v.raw;
  return raw ? String(v) : esc(v);
});
if (missing.size) {
  console.error(`sites/${site.slug}/site.js is missing: ${[...missing].join(", ")}`);
  process.exit(1);
}

const pub = path.join(root, "public");
fs.writeFileSync(path.join(pub, "index.html"), html);
const imgOut = path.join(pub, "img");
fs.rmSync(imgOut, { recursive: true, force: true });
fs.cpSync(path.join(dir, "img"), imgOut, { recursive: true });
console.log(`Built ${site.slug}: public/index.html and ${fs.readdirSync(imgOut).length} images`);
