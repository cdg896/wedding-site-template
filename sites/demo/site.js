// A made-up wedding for Reels, planner demos and testing. Runs without Notion: set MOCK_NOTION=1
// and the site reads sites/demo/demo/ (content.txt and guests.js). Replies are kept in memory only.
// Copy this folder to start a new client.

module.exports = {
  couple: {
    names: "Ava & Mateo",
    fullNames: ["Ava Laurent", "Mateo Reyes"],
    monogram: "A&M",
  },
  domain: "demo.example.com",
  place: "Tulum, Mexico",
  dateLabel: "May 2027",
  description: "Ava and Mateo are getting married in Tulum, May 2027.",

  ceremony: "2027-05-15T17:00:00-05:00",
  timezoneOffset: "-05:00",
  timezone: "America/Cancun",
  adminTimezone: "America/New_York",
  adminTimezoneLabel: "New York time",

  admins: ["Ava Laurent", "Mateo Reyes"],
  columns: {},

  notion: {
    guestDb: "demo-guests",
    contentPage: "demo-content",
    visitsDb: "demo-visits",
    rsvpLog: "demo-rsvp-log",
    notifyUserIds: [],
  },

  passwordHint: {
    prompt: "Your password is the flower on your save-the-date.",
    groupLabel: "Pick the flower on your save-the-date",
    choices: ["Orchid", "Bougainvillea", "Hibiscus", "Plumeria"],
    answers: ["bougainvillea"],
    wrongChoice: "Not quite. Take another look at the flower on your save-the-date.",
  },

  attendOptions: [
    "Welcome Dinner 5/13/2027",
    "Cenote Day 5/14/2027",
    "Rehearsal Dinner 5/14/2027",
    "Ceremony and Reception 5/15/2027",
    "Farewell Brunch 5/16/2027",
  ],
  hotels: ["Not booked yet", "Casa Palma", "Hotel Selva", "Azul Beach House", "Jardín Cenote Suites", "Somewhere else"],
  arrival: { min: "2027-05-08", max: "2027-05-16" },

  groupTrip: {
    name: "The Bach Weekend",
    envelopeTitle: "<em>the</em>Bach Weekend",
    dates: "May 10 to 13",
    tag: "Bach Weekend",
    defaultNights: 3,
    image: "",
    imageAlt: "",
    stayTitle: "The Villa",
    amenitiesScript: "inside the villa",
    confirmYes: "You're in. See you at the villa.",
    groups: [
      { key: "girls", for: "Spa Day", aliases: ["girls", "the girls"], label: "For the girls" },
      { key: "guys", for: "Fishing Trip", aliases: ["guys", "the guys", "boys"], label: "For the guys" },
    ],
  },

  pages: { home: "Invitation", bach: "The Bach Weekend", schedule: "The Wedding Weekend", stay: "Where to Stay", travel: "Travel", faq: "FAQ", registry: "Registry" },

  copy: {
    weddingDateShort: "May 15",
    invitationLead: "Together with their families",
    invitationCopy: "request the pleasure of your company as they celebrate their marriage in the jungle by the sea",
    invitationWhen: "Saturday, the fifteenth of May<br>two thousand twenty-seven",
    invitationWhere: "Hacienda Solana · Tulum",
    footerScript: "see you in Tulum",
    weekendTitle: "Four days in Tulum",
    stayTitle: "Two easy areas",
    travelTitle: "Traveling to Tulum",
  },

  images: {
    footer: "",
    preview: "preview.png",
    events: [],
  },

  map: null,

  // Terracotta and sage.
  theme: {
    paper: "#fbf8f3", linen: "#efe6d8", ink: "#3b2f2a", sea: "#6f8a5f", lagoon: "#b5c4a8",
    mist: "#e8eee1", sunset: "#d9876a", gold: "#b38b59", muted: "#7d7268", hair: "#e6dccb",
    inkSoft: "#5a4a42", rust: "#a8573b", rustSoft: "#e5b8a5", rustWash: "#fbefe9", seaWash: "#eef3ea", sunWash: "#f8e2d8",
    wash: ["#8fa67f", "#c9d6bd"],
    bloomSea: ["#9db58c", "#c8d8bb"], bloomDeep: ["#5d7a4f", "#94ad85"], bloomSun: ["#e8a487", "#f4cdbb"], bloomSand: ["#e6d2b2", "#f2e7d4"],
    seal: ["#c27a5c", "#a8573b", "#6e3524"], sealInner: ["#b8664a", "#7d3e29"], sealRing: "#d99a7f", sealText: "#f3e3c8",
  },
};
