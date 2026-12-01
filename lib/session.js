// Signed session cookie. Holds only the guest's Notion row id and name.

const crypto = require("crypto");

const COOKIE = "cp_session";
const MAX_AGE = 60 * 60 * 24 * 120; // 120 days

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return s;
}

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const sign = (data) => crypto.createHmac("sha256", secret()).update(data).digest("base64url");

function create(res, payload) {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + MAX_AGE }));
  const value = `${body}.${sign(body)}`;
  const secure = process.env.NODE_ENV === "development" ? "" : " Secure;";
  res.setHeader("Set-Cookie", `${COOKIE}=${value}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${MAX_AGE}`);
}

function clear(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}

function read(req) {
  const header = req.headers.cookie || "";
  const match = header.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!match) return null;
  const [body, sig] = match.slice(COOKIE.length + 1).split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}

// Long-lived token for a guest's calendar feed (calendar apps can't send our cookie).
function calToken(payload) {
  const body = b64(JSON.stringify({ c: 1, ...payload }));
  return `${body}.${sign("cal." + body)}`;
}
function readCalToken(token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const expected = sign("cal." + body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    return data.c === 1 ? data : null;
  } catch {
    return null;
  }
}

// Ties a visit row to the guest who started it, so one guest can't update another's.
const visitToken = (payload) => calToken({ k: "visit", ...payload });
function readVisitToken(t) {
  const d = readCalToken(t);
  return d && d.k === "visit" ? d : null;
}

// Optional password hint (sites/<SITE>/site.js passwordHint): one of the choices on the sign-in screen
// also works as the password, and the guest-list name check is still required.
const site = require("./site");
const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const HINT = site.passwordHint;
const MAGNET_ANSWERS = HINT ? HINT.answers.map(norm) : [];
const MAGNET_DECOYS = HINT ? HINT.choices.map(norm).filter((c) => !MAGNET_ANSWERS.includes(c)) : [];
const same = (x, y) => crypto.timingSafeEqual(crypto.createHash("sha256").update(x).digest(), crypto.createHash("sha256").update(y).digest());

function passwordMatches(input) {
  const real = process.env.SITE_PASSWORD;
  if (!real) throw new Error("SITE_PASSWORD is not set");
  const typed = norm(input);
  return [norm(real), ...MAGNET_ANSWERS].map((ok) => same(typed, ok)).includes(true);
}
// The couple use ADMIN_PASSWORD (set in Vercel). Without it, nobody can open the admin view.
function adminPasswordMatches(input) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real || !String(input || "").trim()) return false;
  return same(String(input).trim(), real.trim());
}
const isMagnetDecoy = (input) => MAGNET_DECOYS.includes(norm(input));

module.exports = { create, clear, read, passwordMatches, adminPasswordMatches, isMagnetDecoy, calToken, readCalToken, visitToken, readVisitToken };
