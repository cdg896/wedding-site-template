// Appends a plain-text copy of each RSVP to the "RSVP Log" page in Notion, as a backup,
// then pings the couple with a comment there. Never throws: a logging or notification
// problem must not stop someone's RSVP.
const { notion } = require("./notion");
const { RSVP_LOG_PAGE_ID } = require("./config");
const { notify } = require("./notify");
const site = require("./site");

const txt = (s) => [{ type: "text", text: { content: String(s).slice(0, 1900) } }];

function stamp() {
  return new Date().toLocaleString("en-US", { timeZone: site.adminTimezone, dateStyle: "medium", timeStyle: "short" }) + ` (${site.adminTimezoneLabel})`;
}

async function logRsvp(kind, who, lines) {
  try {
    await notion(`/blocks/${RSVP_LOG_PAGE_ID}/children`, {
      method: "PATCH",
      body: {
        children: [
          { object: "block", type: "heading_3", heading_3: { rich_text: txt(`${kind} · ${who} · ${stamp()}`) } },
          ...lines.filter(Boolean).map((l) => ({ object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: txt(l) } })),
        ],
      },
    });
  } catch (e) {
    console.error("RSVP log failed", e.message);
  }
  try {
    await notify(`${kind} from ${who}: ${lines.filter(Boolean).join(" · ")}`);
  } catch (e) {
    console.error("RSVP notification failed", e.message);
  }
}

module.exports = { logRsvp };
