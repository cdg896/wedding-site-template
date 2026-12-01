// Test fixture: a made-up couple (Nora & Theo) whose example data exercises every feature. Used by `npm test`.

module.exports = {
  couple: {
    names: "Nora & Theo",            // titles, sign-offs, link previews
    fullNames: ["Nora Ellis", "Theo Marsh Jr."], // invitation default; also the admins below
    monogram: "N&T",                     // wax seal, nav, favicon
  },
  domain: "noraandtheo.com",
  place: "Puerto Vela",
  dateLabel: "October 2027",
  description: "Nora and Theo are getting married in Puerto Vela, October 2027.",

  // Countdown target, with the wedding's UTC offset.
  ceremony: "2027-10-22T16:30:00-07:00",
  timezoneOffset: "-07:00",              // wedding location, no daylight saving there
  timezone: "America/Mazatlan",          // calendar feed
  // Where the couple lives: times on the Admin tab and in the RSVP log.
  adminTimezone: "America/New_York",
  adminTimezoneLabel: "New York time",

  // Guest list columns whose names differ from the template's.
  columns: { comments: "Questions/Comments for Nora & Theo" },

  admins: ["Nora Ellis", "Theo Marsh Jr."],

  // Real Notion IDs are set as environment variables on the Vercel project
  // (NOTION_GUEST_DB, NOTION_CONTENT_PAGE, NOTION_VISITS_DB, NOTION_RSVP_LOG, NOTIFY_USER_IDS), not kept in this repo.
  notion: {
    guestDb: "example-guests",
    contentPage: "example-content",
    visitsDb: "example-visits",
    rsvpLog: "example-rsvp-log",
    notifyUserIds: [],
  },

  // Optional "Don't have a password?" picker. Set to null to turn it off.
  passwordHint: {
    prompt: "Your password is the animal on your save-the-date magnet.",
    groupLabel: "Pick the animal on your magnet",
    choices: ["Turtle", "Swordfish", "Heron", "Whale"],
    answers: ["heron", "blue heron", "blueheron"],
    wrongChoice: "Not quite. Take another look at the animal on your magnet.",
  },

  // Options in the guest list's "Which events will you be attending?" column.
  attendOptions: [
    "Welcome Dinner 10/20/2027",
    "Rehearsal Dinner 10/21/2027",
    "Boat Day 10/21/2027",
    "Ceremony and Reception 10/22/2027",
  ],
  // The RSVP's "Where you're staying" choices. Each must also be an option in the guest list's Hotel column.
  hotels: [
    "Not booked yet", "Corazón Vela", "Bahia Hotel & Beach House", "Casa Dorada", "Hacienda Beach Club",
    "Sandos Finisterra", "Pueblo Bonito Rosé", "The Cape", "Montage Puerto Vela", "Grand Fiesta Americana",
    "Garza Blanca", "Somewhere else",
  ],
  arrival: { min: "2027-10-10", max: "2027-10-23" },

  // Optional private group trip (bach week). Set to null to turn the whole module off.
  groupTrip: {
    name: "The Bach Week",
    envelopeTitle: "<em>the</em>Bach Week",
    dates: "October 16 to 21",
    tag: "Bach Party",
    defaultNights: 5,
    image: "",
    imageAlt: "Watercolor of the villa on the cliffs above the Pacific at sunset",
    stayTitle: "The Villa",
    confirmYes: "You're in. We can't wait for the villa week.",
    groups: [
      { key: "girls", for: "Spa Day", aliases: ["girls", "the girls"], label: "For the girls" },
      { key: "guys", for: "Marlin Fishing", aliases: ["guys", "the guys", "boys"], label: "For the guys" },
    ],
  },

  pages: { home: "Invitation", bach: "The Bach Week", schedule: "The Wedding Weekend", stay: "Where to Stay", travel: "Travel", faq: "FAQ", registry: "Registry" },

  // Words on the page that aren't in Notion.
  copy: {
    weddingDateShort: "October 22",
    invitationLead: "Together with their families",
    invitationCopy: "request the pleasure of your company as they celebrate their marriage by the sea",
    invitationWhen: "Friday, the twenty-second of October<br>two thousand twenty-seven",
    invitationWhere: "Casa Mirador · Puerto Vela",
    footerScript: "see you in Vela",
    weekendTitle: "Four days in Vela",
    stayTitle: "Two easy zones",
    travelTitle: "Traveling to Vela",
  },

  images: {
    footer: "",
    preview: "preview.png",
    events: [],
  },

  // Optional illustrated map on Where to Stay: a file in this folder, or null.
  map: null,

  theme: {
    paper: "#fdfbf6", linen: "#f1eadc", ink: "#1a2f4c", sea: "#2b8399", lagoon: "#7fc3c9",
    mist: "#dff0ef", sunset: "#e39a7f", gold: "#b8955a", muted: "#667489", hair: "#e3d9c6",
    inkSoft: "#34496a", rust: "#9b4f36", rustSoft: "#e7b9a5", rustWash: "#fbf1ec", seaWash: "#eef6f7", sunWash: "#f9e3d7",
    wash: ["#4c9fb2", "#a9d6da"],
    bloomSea: ["#5fb3c2", "#9fd5d8"], bloomDeep: ["#2b6f8d", "#6aaebf"], bloomSun: ["#f0b39b", "#f6d3c1"], bloomSand: ["#ead6b0", "#f3e8d2"],
    seal: ["#4f93ad", "#235f7d", "#14334f"], sealInner: ["#2f7594", "#173f5e"], sealRing: "#5fa3bb", sealText: "#e9d7a6",
  },
};
