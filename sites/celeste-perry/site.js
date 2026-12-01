// Everything that makes this site Celeste & Perry's. A new client gets a copy of this folder
// (sites/<slug>/site.js plus sites/<slug>/img/) and nothing else in the repo changes.

module.exports = {
  couple: {
    names: "Celeste & Perry",            // titles, sign-offs, link previews
    fullNames: ["Celeste Giraud", "Perry Littrell Jr."], // invitation default; also the admins below
    monogram: "C&P",                     // wax seal, nav, favicon
  },
  domain: "celesteandperry.com",
  place: "Cabo San Lucas",
  dateLabel: "October 2027",
  description: "Celeste and Perry are getting married in Cabo San Lucas, October 2027.",

  // Countdown target, with the wedding's UTC offset.
  ceremony: "2027-10-22T16:30:00-07:00",
  timezoneOffset: "-07:00",              // wedding location, no daylight saving there
  timezone: "America/Mazatlan",          // calendar feed
  // Where the couple lives: times on the Admin tab and in the RSVP log.
  adminTimezone: "America/Puerto_Rico",
  adminTimezoneLabel: "Puerto Rico time",

  // Guest list columns whose names differ from the template's.
  columns: { comments: "Questions/Comments for Celeste & Perry" },

  admins: ["Celeste Giraud", "Perry Littrell Jr."],

  notion: {
    guestDb: "6bd0ce0013c9471286f320c9065350f3",
    contentPage: "3fe2dad913f381dc8cd6eb263f4ba227",
    visitsDb: "4ac5596e6e81401a9b4856d219d9f1ee",
    rsvpLog: "4022dad913f381c3a34bc922e98838b8",
    notifyUserIds: ["3c82b7a7-ac8c-487a-a9af-1bc7b404423a", "211cd0cc-abc0-42f0-89d6-5fcfd9c86a3c"],
  },

  // Optional "Don't have a password?" picker. Set to null to turn it off.
  passwordHint: {
    prompt: "Your password is the animal on your save-the-date magnet.",
    groupLabel: "Pick the animal on your magnet",
    choices: ["Turtle", "Swordfish", "Manta", "Whale"],
    answers: ["manta", "manta ray", "mantaray"],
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
    "Not booked yet", "Corazón Cabo", "Bahia Hotel & Beach House", "Casa Dorada", "Hacienda Beach Club",
    "Sandos Finisterra", "Pueblo Bonito Rosé", "The Cape", "Montage Los Cabos", "Grand Fiesta Americana",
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
    image: "villa.webp",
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
    invitationWhere: "Amara De La Baja · Cabo San Lucas",
    footerScript: "see you in Cabo",
    weekendTitle: "Four days in Cabo",
    stayTitle: "Two easy zones",
    travelTitle: "Traveling to Cabo",
  },

  images: {
    footer: "manta.webp",
    preview: "preview.jpg?v=2",
    // Watercolor on an event card, matched against the event title.
    events: [{ match: "rehearsal", image: "" }, { match: "wedding|ceremony|amara", image: "amara.webp" }],
  },

  // Optional illustrated map on Where to Stay: a file in this folder, or null.
  map: "map.svg",

  theme: {
    paper: "#fdfbf6", linen: "#f1eadc", ink: "#1a2f4c", sea: "#2b8399", lagoon: "#7fc3c9",
    mist: "#dff0ef", sunset: "#e39a7f", gold: "#b8955a", muted: "#667489", hair: "#e3d9c6",
    inkSoft: "#34496a", rust: "#9b4f36", rustSoft: "#e7b9a5", rustWash: "#fbf1ec", seaWash: "#eef6f7", sunWash: "#f9e3d7",
    wash: ["#4c9fb2", "#a9d6da"],
    bloomSea: ["#5fb3c2", "#9fd5d8"], bloomDeep: ["#2b6f8d", "#6aaebf"], bloomSun: ["#f0b39b", "#f6d3c1"], bloomSand: ["#ead6b0", "#f3e8d2"],
    seal: ["#4f93ad", "#235f7d", "#14334f"], sealInner: ["#2f7594", "#173f5e"], sealRing: "#5fa3bb", sealText: "#e9d7a6",
  },
};
