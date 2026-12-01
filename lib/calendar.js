// Builds a guest's personal calendar (.ics): the events they said yes to, and bach payment reminders.

const { TIMEZONE_OFFSET, BACH_PLANS } = require("./config");
const site = require("./site");

const OFFSET_H = -parseInt(TIMEZONE_OFFSET, 10); // e.g. UTC-7: add 7 hours to get UTC
const text = (html) =>
  String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}${pad(m)}${pad(d)}`;

// Lines over 75 bytes must be folded.
function fold(line) {
  const out = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = " " + ch; }
    else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}

// "5:30 PM", "12 to 3 PM", "4:30 PM in the Chapel" -> { h, m, eh?, em? } in 24h
function parseTime(s) {
  const t = text(s);
  const to24 = (h, ap) => (ap ? (h % 12) + (/p/i.test(ap) ? 12 : 0) : h);
  let m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (m) {
    const eh = to24(+m[4], m[6]);
    let h = to24(+m[1], m[3] || m[6]);
    if (!m[3] && h > eh) h = to24(+m[1], "am");
    return { h, m: +(m[2] || 0), eh, em: +(m[5] || 0) };
  }
  m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  return m ? { h: to24(+m[1], m[3]), m: +(m[2] || 0) } : null;
}

const TIME_KEYS = ["time", "ceremony", "welcome dinner", "welcome party", "beach club", "check-in", "ready by", "check-out", "dinner"];
function eventTime(fields) {
  for (const k of TIME_KEYS) {
    const f = fields.find(([fk]) => fk.toLowerCase() === k);
    const t = f && parseTime(f[1]);
    if (t) return t;
  }
  for (const [, v] of fields) { const t = parseTime(v); if (t) return t; }
  return null;
}

function utcStamp(dateStr, h, m) {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, h + OFFSET_H, m));
  return dt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function vevent({ uid, date, title, fields = [], note = "", location = "", hours = 3 }) {
  if (!date) return null;
  const t = eventTime(fields);
  const lines = ["BEGIN:VEVENT", `UID:${uid}@${site.domain}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`];
  if (t) {
    lines.push(`DTSTART:${utcStamp(date, t.h, t.m)}`);
    const endMin = t.eh != null ? t.eh * 60 + t.em : t.h * 60 + t.m + hours * 60;
    lines.push(`DTEND:${utcStamp(date, Math.floor(endMin / 60), endMin % 60)}`);
  } else {
    const [y, mo, d] = date.split("-").map(Number);
    const next = new Date(Date.UTC(y, mo - 1, d + 1));
    lines.push(`DTSTART;VALUE=DATE:${ymd(y, mo, d)}`, `DTEND;VALUE=DATE:${ymd(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())}`);
  }
  const desc = [...fields.map(([k, v]) => `${k}: ${text(v)}`), text(note)].filter(Boolean).join("\n");
  lines.push(`SUMMARY:${esc(title)}`);
  if (desc) lines.push(`DESCRIPTION:${esc(desc + "\n\n" + site.domain)}`);
  const place = location || text((fields.find(([k]) => /^place$/i.test(k)) || [])[1] || "");
  if (place && !/to be announced/i.test(place)) lines.push(`LOCATION:${esc(place)}`);
  lines.push("END:VEVENT");
  return lines.join("\r\n");
}

const money = (n) => "$" + (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// payments: one all-day reminder on the 1st of each payment month, the last one in the due month.
function paymentEvents(id, bach, mine) {
  // No payment plans anymore: one reminder ahead of the due date.
  const plan = BACH_PLANS[0];
  const owed = Math.max(0, mine.total - mine.paid);
  if (!plan || owed <= 0 || !bach.due) return [];
  const year = Number((bach.days.find((d) => d.date) || {}).date?.slice(0, 4)) || new Date().getFullYear() + 1;
  const due = new Date(`${bach.due} ${year}`);
  if (Number.isNaN(+due)) return [];
  const n = plan[1];
  const each = Math.round((owed / n) * 100) / 100;
  const how = [bach.venmo && `Venmo: ${bach.venmo}`, bach.zelle && `Zelle: ${bach.zelle}`, text(bach.memo)].filter(Boolean).join("\n");
  const out = [];
  if (n === 1) {
    const d = new Date(due.getFullYear(), due.getMonth() - 1, 1);
    out.push(vevent({ uid: `${id}-bach-pay-full`, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`, title: `Bach week payment · ${money(owed)} by ${bach.due}`, note: how }));
  } else {
    for (let i = 0; i < n; i++) {
      const d = new Date(due.getFullYear(), due.getMonth() - (n - 1) + i, 1);
      out.push(vevent({ uid: `${id}-bach-pay-${n}-${i + 1}`, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`,
        title: `Bach week payment ${i + 1} of ${n} · ${money(each)}`, note: `Any time this month.\n${how}` }));
    }
  }
  return out;
}

// events: content events this household said yes to; bachDays: the viewer's bach days (or null).
function buildCalendar({ id, events, attending, bachDays, bach, mine }) {
  const out = [];
  for (const e of events) {
    if (!e.tag || !attending.includes(e.tag)) continue;
    out.push(vevent({ uid: `${id}-${e.tag.replace(/\W+/g, "-")}`, date: e.date, title: e.title, fields: e.fields, note: e.note,
      location: /wedding/i.test(e.title) ? e.sub : "", hours: /wedding/i.test(e.title) ? 6 : 3 }));
  }
  if (bachDays) {
    bachDays.forEach((d, i) => {
      if (d.who && !d.yours) return; // a partner's split day stays off your calendar
      out.push(vevent({ uid: `${id}-bach-${i}-${d.title.replace(/\W+/g, "-")}`, date: d.date, title: `Bach week: ${d.title}`, fields: d.fields, note: d.plan }));
    });
    out.push(...paymentEvents(id, bach, mine));
  }
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${site.couple.names.replace(/&/g, "and")}//Wedding//EN`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${site.couple.names}`, `X-WR-TIMEZONE:${site.timezone}`, "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
    ...out.filter(Boolean).flatMap((ev) => ev.split("\r\n")), "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}

module.exports = { buildCalendar, parseTime };
