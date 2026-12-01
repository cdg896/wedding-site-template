// Everything that ties the site to Notion lives here.
// If a column is renamed in Notion, change the matching name below.

module.exports = {
  GUEST_DB_ID: process.env.NOTION_GUEST_DB || "6bd0ce0013c9471286f320c9065350f3",
  CONTENT_PAGE_ID: process.env.NOTION_CONTENT_PAGE || "3fe2dad913f381dc8cd6eb263f4ba227",
  // Plain-text backup of every RSVP (a page inside Website Content, so the site's connection can write to it).
  // Where visits are recorded, and who can see the Admin tab (their own visits aren't recorded).
  VISITS_DB_ID: process.env.NOTION_VISITS_DB || "4ac5596e6e81401a9b4856d219d9f1ee",
  ADMINS: ["Celeste Giraud", "Perry Littrell Jr."],
  // Notion users @mentioned when an RSVP comes in (Celeste, Perry).
  NOTIFY_USER_IDS: (process.env.NOTIFY_USER_IDS || "3c82b7a7-ac8c-487a-a9af-1bc7b404423a,211cd0cc-abc0-42f0-89d6-5fcfd9c86a3c").split(",").map((s) => s.trim()).filter(Boolean),
  PAGE_NAMES: { home: "Invitation", bach: "The Bach Week", schedule: "The Wedding Weekend", stay: "Where to Stay", travel: "Travel", faq: "FAQ", registry: "Registry" },
  RSVP_LOG_PAGE_ID: process.env.NOTION_RSVP_LOG || "4022dad913f381c3a34bc922e98838b8",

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
    comments: "Questions/Comments for Celeste & Perry",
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
  },

  // Any Invited To option starting with this unlocks the private bach party page,
  // so the dates in "Bach Party 10/16–10/21/2027" can change without breaking it.
  BACH_TAG: "Bach Party",
  BACH_DEFAULT_NIGHTS: 5,
  // Bach RSVP options in the "Bach RSVP" column, by the reply the guest picks on the site.
  BACH_RSVP: { yes: "Joining", solo: "Joining without guest", no: "Declined" },
  // Options in "Bach Payment Plan" and how many payments each one is.
  BACH_PLANS: [["Pay in full", 1], ["4 payments", 4], ["6 payments", 6], ["8 payments", 8]],
  // Split activity days. "for" must match the "For:" line on the day in Website Content.
  BACH_GROUPS: [
    // "For:" can also say Girls or Guys, for any other split plan (bridal shower, golf).
    { key: "girls", for: "Spa Day", aliases: ["girls", "the girls"], label: "For the girls" },
    { key: "guys", for: "Marlin Fishing", aliases: ["guys", "the guys", "boys"], label: "For the guys" },
  ],

  STATUS_YES: "Attending",
  STATUS_NO: "Declined",
  NOT_ATTENDING_OPTION: "Will not be attending",

  // Options that exist in the "Which events will you be attending?" column.
  ATTEND_OPTIONS: [
    "Welcome Dinner 10/20/2027",
    "Rehearsal Dinner 10/21/2027",
    "Boat Day 10/21/2027",
    "Ceremony and Reception 10/22/2027",
  ],

  // The RSVP's "Where you're staying" choices. Each must also be an option in the guest list's Hotel column.
  HOTELS: [
    "Not booked yet",
    "Corazón Cabo",
    "Bahia Hotel & Beach House",
    "Casa Dorada",
    "Hacienda Beach Club",
    "Sandos Finisterra",
    "Pueblo Bonito Rosé",
    "The Cape",
    "Montage Los Cabos",
    "Grand Fiesta Americana",
    "Garza Blanca",
    "Somewhere else",
  ],

  // Cabo is UTC-7 year round.
  TIMEZONE_OFFSET: "-07:00",
};
