const { send, body, handle } = require("../lib/http");
const session = require("../lib/session");
const { listGuests, findByName, normName } = require("../lib/guests");
const { isAdmin, logFailedSignIn } = require("../lib/visits");
const site = require("../lib/site");

const pause = () => new Promise((r) => setTimeout(r, 600));

// Every sign-in that doesn't work goes in Website Visits with the name typed and why (never the password).
// Runs alongside the usual pause, so it doesn't slow anyone down.
async function failed({ name, device }, reason, { always = false } = {}) {
  const typed = String(name || "").trim();
  // Your own typos aren't logged, but a wrong password on the couple's names always is.
  const record = isAdmin(typed) && !always ? Promise.resolve() : logFailedSignIn({ typed, reason, device }).catch((e) => console.error("visit log:", e.message));
  await Promise.all([pause(), record]);
}

// Letters that differ between two names (a typo or two counts as close).
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// For the log only (never shown to the person signing in): guest names close to what they typed, so
// "Laura Fernandez" points to "Laura Fernandez-Delgado" and "Sam Morgen" to "Sam Morgan".
function closest(guests, typed) {
  const t = normName(typed, true);
  if (t.length < 3) return [];
  const names = guests.flatMap((g) => [g.name, g.plusOne && g.plusName].filter(Boolean));
  return [...new Set(names.filter((n) => {
    const k = normName(n, true);
    return k.includes(t) || t.includes(k) || distance(k, t) <= Math.max(2, Math.floor(k.length / 6));
  }))].slice(0, 3);
}

module.exports = handle(async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = await body(req);
  const { name, password } = input;
  const device = ["Phone", "Tablet", "Computer"].includes(input.device) ? input.device : "";

  // The couple sign in with their own admin password; the guest password and the magnet
  // answer never open their view.
  if (name && String(name).trim()) {
    const adminHits = findByName(await listGuests(), name).filter((h) => isAdmin(h.as));
    if (adminHits.length === 1) {
      if (!session.adminPasswordMatches(password)) {
        await failed({ name, device }, `Wrong admin password for ${adminHits[0].as}`, { always: true });
        return send(res, 401, { error: `That password doesn't match. Reach out to ${site.couple.names} if you don't have a password.` });
      }
      session.create(res, { id: adminHits[0].guest.id, name: adminHits[0].as });
      return send(res, 200, { ok: true });
    }
  }

  if (!session.passwordMatches(password)) {
    const hits = name && String(name).trim() ? findByName(await listGuests(), name) : [];
    if (session.isMagnetDecoy(password)) {
      const who = hits.length === 1 ? ` (the name matches ${hits[0].as})` : "";
      await failed({ name, device }, `Picked "${String(password).trim().toLowerCase()}" on the password hint${who}`);
      return send(res, 401, { error: (site.passwordHint && site.passwordHint.wrongChoice) || "Not quite. Try again." });
    }
    await failed({ name, device }, hits.length === 1 ? `Wrong password (the name matches ${hits[0].as})` : hits.length || !String(name || "").trim() ? "Wrong password" : "Wrong password, and the name doesn't match anyone on the guest list");
    return send(res, 401, { error: `That password doesn't match. Reach out to ${site.couple.names} if you don't have a password.` });
  }
  if (!name || !String(name).trim()) {
    await failed({ name, device }, "No name typed");
    return send(res, 400, { error: "Please enter your name." });
  }

  const guests = await listGuests();
  const hits = findByName(guests, name);
  if (hits.length === 0) {
    const near = closest(guests, name);
    await failed({ name, device }, `Name not found on the guest list${near.length ? `. Closest: ${near.join(", ")}` : ""}`);
    return send(res, 404, { error: "We couldn't find that name. Try your full name as it appears on your save-the-date." });
  }
  if (hits.length > 1) {
    await failed({ name, device }, `More than one guest has that name (${hits.map((h) => h.as).join(", ")})`);
    return send(res, 409, { error: "More than one guest has that name. Please email us and we'll sort it out." });
  }

  session.create(res, { id: hits[0].guest.id, name: hits[0].as });
  send(res, 200, { ok: true });
});
