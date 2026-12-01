# Wedding site template

Private, Notion-backed wedding websites. Guests sign in with their name and a shared password, see only the
events they're invited to, and RSVP. Everything guests read comes from Notion.

One codebase serves every couple. Everything that belongs to one wedding lives in its own folder:

| What | Where |
| --- | --- |
| Names, date, Notion links, events, hotels, colors, password hint, page wording | `sites/<slug>/site.js` |
| Watercolors, link preview image | `sites/<slug>/img/` |
| Optional illustrated map | `sites/<slug>/map.svg` |
| Example content and guests (tests, and demo sites that run without Notion) | `sites/<slug>/demo/` |

`sites/demo` is a made-up wedding (Ava & Mateo, Tulum) for Reels and planner demos.
`sites/fixture` is a made-up couple (Nora & Theo) whose example data exercises every feature; `npm test` runs on it.

## Adding a client

```
NOTION_TOKEN=ntn_... NOTION_PARENT_PAGE=<page id> VERCEL_TOKEN=... \
  node scripts/new-client.js --slug ava-mateo --names "Ava & Mateo" --full "Ava Laurent|Mateo Reyes" \
  --place "Tulum, Mexico" --date 2027-05-15 --time 17:00 --offset -05:00 --domain avaandmateo.com
```

This copies `sites/demo` to `sites/<slug>` with their details, creates their Notion pages (Website Content with
starter copy, Planned Guest List, Website Visits, RSVP Log) under the parent page, and creates their Vercel
project with every environment variable. Without the tokens it does only the parts it can and prints the rest.
Add `--dry-run` to see what it would do.

Then fill in `sites/<slug>/site.js` (events, hotels, password hint, colors), run
`node scripts/preview-image.js . <slug>` for their link preview, and push. Vercel deploys on the push.

## Editing a live site safely

Write the change as a new section whose heading starts with `[Draft]` (for example `## [Draft] Welcome Dinner`)
right under the section it replaces. Guests never see it. The couple open **Preview drafts** on the Admin tab
(`/?drafts=1`) to see the page with the draft in place. To publish, delete the old section and remove `[Draft]`
from the new heading. Guest list changes are data, not drafts, and show up within 20 seconds.

## Running it

- `SITE=demo npm run dev` serves the demo at http://localhost:3000 with no Notion (add `MOCK_NOTION=1`). Guest password: `bougainvillea`.
- `npm test` runs the end-to-end checks against the fixture's example data. `SITE=demo npm run build` builds the demo.
- `npm run build` (what Vercel runs) fills `template/index.html` for `SITE` and copies its images into `public/`.

A demo deployment sets `MOCK_NOTION=1`: it runs on the example data, and replies are kept in memory only.

---

The rest of this file describes how the site behaves, using Nora & Theo's site as the example.


Example: Nora & Theo's site. Guests sign in with their name and a shared
password, see their own invitation, and RSVP. Everything guests read comes from
Notion, and RSVPs are written back to the Notion guest list.

## Where things live

| What | Where |
| --- | --- |
| All page copy (events, resorts, travel, FAQ) | Notion: **Website Content** page |
| Guests, households, plus-ones, who's invited to what, personal notes | Notion: **Planned Guest List** |
| RSVP answers | Written back into each guest's row in the Planned Guest List |
| Design, layout, images | This repository (`public/`) |

Edits in Notion appear on the site within about two minutes.

## Vercel settings

Framework preset: **Other**. No build command. Output directory: `public`.

Environment variables (Project → Settings → Environment Variables):

| Name | Value |
| --- | --- |
| `NOTION_TOKEN` | The secret from the "Wedding Website" Notion connection (starts with `ntn_`) |
| `SITE_PASSWORD` | The password guests type. Not case sensitive. |
| `SESSION_SECRET` | Any random string of 32+ characters. Changing it signs everyone out. |

The Notion connection must be added to both the Planned Guest List and the
Website Content page (••• → Connections).

## How guests are matched

- Guests type their name; it must match **Guest Name** in Notion (case, accents, emoji and Jr./Sr. are ignored). A partner can also sign in with the name in **Plus One Name**.
- Guests with the same **Household** text share one page and one RSVP.
- An event shows to a guest if it has no **Invite tag**, or if its Invite tag is in the guest's **Invited To** column (any household member's).
- The plus-one field appears when **Plus One** is checked for anyone in the household.
- The Invitation page holds only the invitations: every guest opens the wedding invitation from a sealed envelope, and its button leads to the details. The event schedule lives on The Wedding Weekend (and The Bach Week) pages, not on the Invitation page.
- The Bach Week tab (and a bach week envelope next to the wedding one) appears only for households with a **Bach Party** tag in Invited To (any tag starting with "Bach Party", e.g. "Bach Party 10/16–10/21/2027"). Their cost is $rate × nights (Bach Nights, default 5) × people (each row plus any plus one), unless Bach Total Override is set. Bach Paid, Bach Room and Bach Note are per household. Split days are set per person with **Bach Girls (Spa Day)** and **Bach Guys (Marlin Fishing)**: tick Guest, Plus One, or both. A day with `For: Spa Day` or `For: Marlin Fishing` shows only to households with someone on it, labeled "For <name>", so a couple sees both days from one login.

## Code

- `api/` server routes (login, logout, guest, rsvp). The Notion token and password never reach the browser.
- `lib/config.js` Notion IDs and column names. Rename a column in Notion → rename it here.
- `lib/content.js` turns the Website Content page into site sections.
- `public/` the page, script and images.
- `dev/` local test server with example data: `MOCK_NOTION=1 npm run dev`, or `npm test`.
- Bach RSVP (Bach Week page) saves Bach RSVP and Bach Payment Plan; its note is saved in Questions/Comments after a "Bach week:" label, so it never overwrites the wedding RSVP note.
- **Bach Card Link** (link): paste a guest's personal card payment link into their row. Their household then sees a "Pay by card" button in Your Share and next to Venmo/Zelle in the bach RSVP, with the fee from the **Card:** line under Bach Week (or Bach Party) > Payment in Website Content (e.g. "Card: $15 service fee for every $300"), worked out on what they still owe. It disappears once they've paid in full. If two rows in a household each have a link, both show, labeled by name.
- **Room Covered** (checkbox): tick for guests whose stay you're covering (covers their plus one). They see the "Covered rooms" wording from Website Content on their RSVP and Where to Stay page. It doesn't change anything about the bach villa cost.
- **Where to Stay layout**: in Website Content, a heading starting with "Zone" (e.g. "Zone 1: Downtown and Médano Beach", with Pickup: and About: lines) starts a group, and every hotel heading after it (any heading with a Description: or Price: line) joins that group. A heading with "shuttle" in it becomes the shuttle section under the map (lines ending in "route:" become the two route columns). Hotel photos go in public/img/hotels and are listed in HOTEL_PHOTOS in public/app.js. The RSVP's hotel choices are HOTELS in lib/config.js, and each must also be an option in the guest list's Hotel column.
- **Calendar:** after a yes RSVP, guests get "Add it to your calendar" (Google Calendar, Apple/Outlook, or a file). It's a personal feed at /api/calendar?t=… with the events they said yes to, their own bach days, and a reminder on the 1st of each bach payment month. Calendar apps re-check it every 12 to 24 hours, so changes in Notion reach them on their own.
- **Health check:** visit /api/health to confirm every guest list column the site writes to still exists. It lists only column names, never guest data. Run it after renaming or deleting columns in Notion.
- FAQ entries with a bracketed blank like "[what's included]" stay hidden on the site until the blank is filled in.
- **RSVP Log:** every wedding and bach RSVP is also written as plain text to the "RSVP Log" page (inside Website Content), before the guest list is updated. If the page is moved, share it with the Wedding Website connection again; /api/health reports whether it's reachable.
- **RSVP notifications:** every wedding or bach RSVP is written to the RSVP Log page and posts a comment there @mentioning Nora and Theo (Notion inbox + phone push). Needs the "Insert comments" capability on the Wedding Website connection. The Admin tab has a "Send a test notification" button. NOTIFY_USER_IDS in lib/config.js lists who gets pinged.
- **Visits and Admin tab:** every visit is a row in the "Website Visits" database inside Website Content: who, when it started and was last active, minutes on screen, pages, device, **Type** (Signed in, Already signed in, Didn't sign in, Sign-in failed) and a **Timeline** of everything they did in order (opened the site, touched the seal, signed in, each page with time on it, envelopes opened, RSVPs sent, calendar added). Recording starts on the sign-in screen, so people who open the site but never get in show as "Didn't sign in"; if they do sign in, that same visit becomes theirs. Every sign-in that doesn't work gets a "Sign-in failed" row with the name typed and why in **Details** (wrong password, name not found plus the closest guest name, more than one match). Passwords are never saved. Nora and Theo (ADMINS in lib/config.js) see all of it on the Admin tab; their own visits and sign-in typos aren't recorded. Clicking a guest's name on the Admin tab opens the site as that guest sees it, in a new tab (/?as=<row id>&n=<name>): same invitations, events, bach share and card link. A banner marks it as a preview, replies can't be sent from it, envelopes opened there don't affect your own, and nothing is logged.
