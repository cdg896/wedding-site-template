// Pings Celeste and Perry in Notion when an RSVP comes in: a comment on the RSVP Log page that
// @mentions them, which lands in their Notion inbox and as a phone notification.
// Needs the "Insert comments" capability on the Wedding Website connection in Notion.
const { notion } = require("./notion");
const { RSVP_LOG_PAGE_ID, NOTIFY_USER_IDS } = require("./config");

async function notify(message) {
  const mentions = NOTIFY_USER_IDS.flatMap((id) => [
    { type: "mention", mention: { type: "user", user: { id } } },
    { type: "text", text: { content: " " } },
  ]);
  await notion("/comments", {
    method: "POST",
    body: { parent: { page_id: RSVP_LOG_PAGE_ID }, rich_text: [...mentions, { type: "text", text: { content: String(message).slice(0, 1800) } }] },
  });
}

// What Notion says when the connection can't comment, in plain words for the Admin tab.
function notifyProblem(e) {
  if (e && (e.status === 403 || e.code === "restricted_resource"))
    return "The website's Notion connection isn't allowed to comment yet. In Notion: Settings → Connections → Wedding Website → Capabilities → tick \"Insert comments\" → Save.";
  if (e && e.status === 404) return "The website can't see the RSVP Log page. Share it with the Wedding Website connection.";
  return (e && e.message) || "Something went wrong sending the notification.";
}

module.exports = { notify, notifyProblem };
