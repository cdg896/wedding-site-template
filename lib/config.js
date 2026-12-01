// Everything that ties the site to Notion lives here.
// If a column is renamed in Notion, change the matching name below.
// Per-wedding values (Notion IDs, names, events, hotels) come from sites/<SITE>/site.js.

const site = require("./site");
const trip = site.groupTrip || {};

module.exports = {
  GUEST_DB_ID: process.env.NOTION_GUEST_DB || site.notion.guestDb,
  CONTENT_PAGE_ID: process.env.NOTION_CONTENT_PAGE || site.notion.contentPage,
  // Where visits are recorded, and who can see the Admin tab (their own visits aren't recorded).
  VISITS_DB_ID: process.env.NOTION_VISITS_DB || site.notion.visitsDb,
  ADMINS: site.admins,
  // Notion users @mentioned when an RSVP comes in.
  NOTIFY_USER_IDS: (process.env.NOTIFY_USER_IDS ? process.env.NOTIFY_USER_IDS.split(",") : site.notion.notifyUserIds || []).map((s) => s.trim()).filter(Boolean),
  PAGE_NAMES: site.pages,
  // Plain-text backup of every RSVP (a page inside Website Content, so the site's connection can write to it).
  RSVP_LOG_PAGE_ID: process.env.NOTION_RSVP_LOG || site.notion.rsvpLog,

  PROPS: {
    name: "Guest Name",
    household: "Household",
    plusOne: "Plus One",
    status: "RSVP Status",
    attending: "Which events will you be attending?",
    invited: "Invited To",
    note: "Personal Note",
    plusName: "Plus One Name",
    plusRsvp: "Plus One RSVP",
    hotel: "Hotel",
    hotelDetails: "Hotel Details",
    arrival: "Arrival Date",
    diet: "Dietary / Accessibility",
    comments: "Questions/Comments",
    bachNights: "Bach Nights",
    bachPaid: "Bach Paid",
    bachOverride: "Bach Total Override",
    bachRoom: "Bach Room",
    bachGirls: "Bach Girls (Spa Day)",
    bachGuys: "Bach Guys (Marlin Fishing)",
    bachNote: "Bach Note",
    roomCovered: "Room Covered",
    bachRsvp: "Bach RSVP",
    bachPlan: "Bach Payment Plan",
    bachCard: "Bach Card Link",
    bachPerPerson: "Bach Per Person",
    bachTbd: "Bach Cost TBD",
    // A site can rename any column in sites/<SITE>/site.js under columns.
    ...(site.columns || {}),
  },

  // Any Invited To option starting with this unlocks the private bach party page,
  // so the dates in "Bach Party 10/16–10/21/2027" can change without breaking it.
  // Empty when the site has no group trip, so no Invited To tag can unlock it.
  BACH_TAG: site.groupTrip ? trip.tag : null,
  BACH_DEFAULT_NIGHTS: trip.defaultNights || 5,
  // Bach RSVP options in the "Bach RSVP" column, by the reply the guest picks on the site.
  BACH_RSVP: { yes: "Joining", solo: "Joining without guest", no: "Declined" },
  // Options in "Bach Payment Plan" and how many payments each one is.
  BACH_PLANS: [["Pay in full", 1], ["4 payments", 4], ["6 payments", 6], ["8 payments", 8]],
  // Split activity days. "for" must match the "For:" line on the day in Website Content.
  // "For:" can also say Girls or Guys, for any other split plan (bridal shower, golf).
  BACH_GROUPS: trip.groups || [],

  // "status" for a Notion Status column, "select" for a Select column (the API can only create Select).
  STATUS_KIND: site.statusColumn || "status",
  STATUS_YES: "Attending",
  STATUS_NO: "Declined",
  NOT_ATTENDING_OPTION: "Will not be attending",

  // Options that exist in the "Which events will you be attending?" column.
  ATTEND_OPTIONS: site.attendOptions,

  // The RSVP's "Where you're staying" choices. Each must also be an option in the guest list's Hotel column.
  HOTELS: site.hotels,

  // The wedding location's UTC offset, e.g. "-07:00".
  TIMEZONE_OFFSET: site.timezoneOffset,
};
