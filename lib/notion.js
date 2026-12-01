// Minimal Notion API client. The token never leaves the server.

const API = "https://api.notion.com/v1";
const VERSION = "2022-06-28";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function notion(path, { method = "GET", body } = {}) {
  if (process.env.MOCK_NOTION) return require("../dev/mock").notion(path, { method, body });

  const token = process.env.NOTION_TOKEN;
  if (!token) throw new Error("NOTION_TOKEN is not set");

  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": VERSION,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("retry-after")) || 0.5 * (attempt + 1);
      await sleep(wait * 1000);
      continue;
    }
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.message || `Notion error ${res.status}`);
      err.status = res.status;
      err.code = data.code;
      throw err;
    }
    return data;
  }
  throw new Error("Notion is busy right now");
}

// Rich text helpers
const plain = (rt) => (rt || []).map((t) => t.plain_text).join("");

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function safeHref(url) {
  if (!url) return null;
  const u = String(url).trim();
  return /^(https?:|mailto:)/i.test(u) ? u : null;
}

// Booking sites get mentioned on the site, never linked.
const NO_LINK = /(^|[./])(hotels|expedia|booking|priceline|kayak|trivago|airbnb|vrbo)\.com/i;

// Escapes text and turns plain emails, URLs and bare domains into links.
function autolink(text) {
  return esc(text).replace(
    /\b([\w.+-]+@[\w-]+\.[\w.-]*\w)|\b(https?:\/\/[^\s<]*[^\s<.,;:)])|\b((?:[a-z0-9-]+\.)+(?:com|gov|org|net|mx)(?:\/[^\s<]*[^\s<.,;:)])?)/gi,
    (m, email, url, bare) => {
      if (email) return `<a href="mailto:${email}">${email}</a>`;
      // Booking sites are mentioned, not recommended, so they stay plain text.
      if (NO_LINK.test(url || bare || "")) return m;
      return `<a href="${url || "https://" + bare}" target="_blank" rel="noopener">${m}</a>`;
    }
  );
}

// Rich text to safe HTML, keeping links, bold and italic.
function richHtml(rt) {
  return (rt || [])
    .map((t) => {
      let href = safeHref(t.href || (t.text && t.text.link && t.text.link.url));
      if (href && NO_LINK.test(href)) href = null;
      let h = (href ? esc(t.plain_text) : autolink(t.plain_text)).replace(/\n/g, "<br>");
      const a = t.annotations || {};
      if (a.bold) h = `<b>${h}</b>`;
      if (a.italic) h = `<i>${h}</i>`;
      if (href) h = `<a href="${esc(href)}" target="_blank" rel="noopener">${h}</a>`;
      return h;
    })
    .join("");
}

module.exports = { notion, plain, richHtml, esc, autolink };
