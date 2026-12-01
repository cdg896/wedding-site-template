// Checks that every Notion column the site writes to still exists. Shows column names only, no guest data.
const { notion } = require("../lib/notion");
const { GUEST_DB_ID, PROPS, RSVP_LOG_PAGE_ID, VISITS_DB_ID } = require("../lib/config");
const { send, handle } = require("../lib/http");

module.exports = handle(async (req, res) => {
  const db = await notion(`/databases/${GUEST_DB_ID}`);
  const have = Object.keys(db.properties || {});
  const missing = Object.values(PROPS).filter((name) => !have.includes(name));
  let rsvpLog = "reachable";
  try { await notion(`/pages/${RSVP_LOG_PAGE_ID}`); } catch (e) { rsvpLog = "not reachable: share the RSVP Log page with the Wedding Website connection"; }
  let visits = "reachable";
  const VISIT_COLS = ["Visit", "Guest Name", "Guest ID", "Started", "Last Seen", "Minutes", "Pages", "Device", "Type", "Timeline", "Details"];
  try {
    const vdb = await notion(`/databases/${VISITS_DB_ID}`);
    const gone = VISIT_COLS.filter((c) => !Object.keys(vdb.properties || {}).includes(c));
    if (gone.length) visits = `missing columns in Website Visits: ${gone.join(", ")}`;
  } catch (e) { visits = "not reachable: share the Website Visits database with the Wedding Website connection"; }
  const ok = !missing.length && rsvpLog === "reachable" && visits === "reachable";
  send(res, ok ? 200 : 500, ok
    ? { ok: true, message: "All guest list columns the site needs are there, and the RSVP Log and Website Visits are reachable." }
    : { ok: false, missing, rsvpLog, visits, fix: missing.length ? "Add the missing columns back to the Planned Guest List with exactly these names." : undefined });
});
