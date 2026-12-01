/* Wedding site. Talks to /api/* which reads and writes Notion. Per-site settings arrive as window.SITE (see scripts/build.js). */
(function () {
  "use strict";
  const SITE = window.SITE || {};

  const $ = (s) => document.querySelector(s);
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Hotel photos by heading, slugged (e.g. "Montage Los Cabos" -> "montage-los-cabos"), from images.hotels in the site's settings.
  const HOTEL_PHOTOS = SITE.hotelPhotos || {};

  let state = { party: null, content: null };
  // Admin preview: /?as=<guest row id>&n=<name> shows that guest's view. Read-only, never logged.
  const PREVIEW = (() => {
    const q = new URLSearchParams(location.search);
    return q.get("as") ? { id: q.get("as"), name: q.get("n") || "" } : null;
  })();
  // Draft preview: /?drafts=1 shows sections marked [Draft] in Notion (the couple only; guests get the live page).
  const DRAFTS = new URLSearchParams(location.search).get("drafts") === "1";

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    });
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      const err = new Error(data.error || "Something went wrong. Please try again.");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------------- screens ---------------- */
  function show(which) {
    $("#gate").hidden = which !== "gate";
    $("#loading").hidden = which !== "loading";
    $("#fail").hidden = which !== "fail";
    $("#app").hidden = which !== "app";
    if (which === "app") requestAnimationFrame(() => requestAnimationFrame(() => $("#app").classList.add("show")));
    else $("#app").classList.remove("show");
  }

  async function load() {
    show("loading");
    try {
      const q = new URLSearchParams();
      if (PREVIEW) { q.set("as", PREVIEW.id); q.set("n", PREVIEW.name); }
      if (DRAFTS) q.set("drafts", "1");
      const data = await api("/api/guest" + (q.toString() ? "?" + q : ""));
      state = data;
      render();
      show("app");
      showTab(location.hash.replace("#", "") || "home", false);
    } catch (e) {
      if (e.status === 401) { resetGate(); show("gate"); startTracking(); return; }
      $("#failMsg").textContent = e.message;
      show("fail");
    }
  }

  function resetGate() {
    $("#gateIn").classList.remove("opened");
    $("#login").hidden = true;
    $("#guestPass").value = "";
    $("#loginErr").textContent = "";
    if ($("#pwPick")) { $("#pwPick").hidden = true; $("#pwHelp").hidden = false; }
    document.querySelectorAll("#pwPick [data-pw]").forEach((b) => b.classList.remove("on"));
  }

  // "Don't have a password?" shows four animals; the one on the save-the-date magnet is the password.
  // Sites without a password hint (passwordHint: null) have no picker.
  if ($("#pwHelp")) $("#pwHelp").addEventListener("click", () => {
    ev("pwhelp");
    $("#pwHelp").hidden = true;
    $("#pwPick").hidden = false;
  });
  document.querySelectorAll("#pwPick [data-pw]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#pwPick [data-pw]").forEach((x) => x.classList.toggle("on", x === b));
    $("#guestPass").value = b.dataset.pw;
    $("#loginErr").textContent = "";
    ev("pwpick", b.dataset.pw);
    ($("#guestName").value.trim() ? $("#loginBtn") : $("#guestName")).focus({ preventScroll: true });
  }));

  /* ---------------- envelope + login ---------------- */
  $("#seal").addEventListener("click", () => {
    if (!track.events.length) ev("open");
    ev("seal");
    $("#gateIn").classList.add("opened");
    // The card finishes rising at about 0.95s (same timing as the bach and wedding envelopes).
    setTimeout(() => { $("#login").hidden = false; }, 950);
    setTimeout(() => { $("#guestName").focus({ preventScroll: true }); }, 1400);
  });

  $("#login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#loginBtn");
    $("#loginErr").textContent = "";
    btn.disabled = true;
    try {
      await api("/api/login", { method: "POST", body: { name: $("#guestName").value, password: $("#guestPass").value, device: deviceType() } });
      ev("signin");
      track.signedIn = true;
      await load();
      sendVisit();
    } catch (err) {
      ev("loginfail");
      sendVisit();
      $("#loginErr").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  $("#signout").addEventListener("click", async () => {
    ev("signout");
    await sendVisit();
    newVisit();
    try { await api("/api/logout", { method: "POST" }); } catch (e) {}
    resetGate();
    show("gate");
    window.scrollTo(0, 0);
  });
  $("#retry").addEventListener("click", load);

  /* ---------------- tabs ---------------- */
  function showTab(t, scroll = true) {
    if (!document.querySelector(`[data-panel="${t}"]`) || (t === "bach" && !(state.content && state.content.bach)) || (t === "admin" && !(state.party && state.party.isAdmin))) t = "home";
    if (t === "admin") loadAdmin();
    notePage(t);
    document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    document.querySelectorAll("#footLinks button").forEach((b) => (b.dataset.tab === t ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== t));
    if (scroll) window.scrollTo({ top: 0 });
    try { history.replaceState(null, "", t === "home" ? location.pathname : "#" + t); } catch (e) {}
  }
  $("#biBtn").addEventListener("click", () => showTab("bach"));

  /* ---------------- visit tracking ---------------- */
  // One visit per browser session: which pages were opened, how long the site was on screen, and a timeline
  // of everything they did (pages with time on each, envelopes, RSVPs). Starts before sign-in, so people who
  // open the site but never get in are recorded too; the server attaches the visit to them once they sign in.
  const track = { pages: new Set(), seconds: 0, token: null, on: false, lastTick: 0, skip: false, events: [], cur: null, signedIn: false };
  function ev(k, v) {
    const e = { at: Date.now(), k };
    if (v) e.v = v;
    track.events.push(e);
    if (track.events.length > 200) track.events.splice(1, track.events.length - 200);
    return e;
  }
  function notePage(t) {
    if (t === "admin") return;
    track.pages.add(t);
    if (!track.cur || track.cur.v !== t) { track.cur = ev("page", t); track.cur.s = 0; }
  }
  // Signing out ends the visit; the next one starts when someone touches the seal or signs in.
  function newVisit() {
    Object.assign(track, { pages: new Set(), seconds: 0, token: null, skip: false, events: [], cur: null, signedIn: false, lastTick: Date.now() });
    try { sessionStorage.removeItem("cp_visit"); } catch (e) {}
  }
  const deviceType = () => (/iPad|Tablet/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)) ? "Tablet" : /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "Phone" : "Computer");
  // Adds the time since the last check. `wasVisible` covers the moment the page is being hidden,
  // when visibilityState already reads "hidden" but the screen was on until now.
  function tickVisit(wasVisible) {
    const now = Date.now();
    if ((wasVisible || document.visibilityState === "visible") && track.lastTick) {
      const add = Math.min(90, (now - track.lastTick) / 1000);
      track.seconds += add;
      if (track.cur) track.cur.s += add;
    }
    track.lastTick = now;
  }
  // One send at a time, so a quick second send waits for the first visit row's token instead of starting another row.
  let sending = Promise.resolve();
  function sendVisit(keepalive, wasVisible) {
    if (track.skip || !track.events.length) return sending;
    tickVisit(wasVisible);
    sending = sending.then(() => postVisit(keepalive));
    return sending;
  }
  async function postVisit(keepalive) {
    if (track.skip) return;
    try {
      const res = await fetch("/api/track", {
        method: "POST", credentials: "same-origin", keepalive: !!keepalive,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: track.token, pages: [...track.pages], seconds: Math.round(track.seconds), device: deviceType(),
          signedIn: track.signedIn, events: track.events.map(({ at, ...e }) => ({ ...e, ago: Math.max(0, Date.now() - at), s: e.s != null ? Math.round(e.s) : undefined })) }),
      });
      const d = await res.json();
      if (d.skip) track.skip = true;
      if (d.token) {
        track.token = d.token;
        try { sessionStorage.setItem("cp_visit", JSON.stringify({ token: d.token, seconds: track.seconds, pages: [...track.pages], events: track.events, signedIn: track.signedIn, at: Date.now() })); } catch (e) {}
      }
    } catch (e) {}
  }
  function startTracking() {
    if (PREVIEW) track.skip = true;
    if (track.on) return;
    track.on = true;
    // Same tab, back within 30 minutes: keep adding to the same visit.
    try {
      const prev = JSON.parse(sessionStorage.getItem("cp_visit") || "null");
      if (prev && Date.now() - prev.at < 30 * 60 * 1000) {
        track.token = prev.token; track.seconds = prev.seconds || 0; track.signedIn = !!prev.signedIn;
        (prev.pages || []).forEach((p) => track.pages.add(p));
        track.events = Array.isArray(prev.events) ? prev.events : [];
      }
    } catch (e) {}
    if (!track.events.length) ev("open");
    track.lastTick = Date.now();
    setTimeout(() => sendVisit(), 1500);
    setInterval(() => { if (document.visibilityState === "visible") sendVisit(); else tickVisit(); }, 60000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendVisit(true, true); else track.lastTick = Date.now(); });
  }

  /* ---------------- admin ---------------- */
  const when = (iso) => iso ? new Date(iso).toLocaleString("en-US", { timeZone: SITE.adminTimezone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m * 10) / 10} min`);
  // A guest's name on the Admin tab opens their view of the site in a new tab (read-only, not logged).
  const viewAs = (id, name) => `<a class="view-as" href="/?as=${encodeURIComponent(id)}&n=${encodeURIComponent(name)}${DRAFTS ? "&drafts=1" : ""}" target="_blank" rel="noopener" title="See the site as ${esc(name)}">${esc(name)}</a>`;
  async function loadAdmin() {
    $("#admStats").innerHTML = `<p style="grid-column:1/-1;text-align:center;font-style:italic">Loading…</p>`;
    try {
      const d = await api("/api/admin");
      const r = d.rsvpTotals;
      const money = (n) => "$" + Number(n || 0).toLocaleString("en-US");
      $("#admRsvpStats").innerHTML = [
        ["Coming to the wedding", `${r.attending} of ${r.invited}`], ["Can't make it", r.declined], ["Invitations with no reply", r.waiting],
        ["Joining the bach week", `${r.bachJoining} of ${r.bachInvited}`], ["Bach invitations with no reply", r.bachWaiting], ["Bach paid so far", money(r.bachPaid)],
      ].map(([k, v]) => `<div><b>${esc(String(v))}</b><span class="label">${esc(k)}</span></div>`).join("");
      const tag = (txt) => txt ? `<span class="rs ${txt === "Attending" || /^Joining/.test(txt) ? "yes" : txt === "Declined" ? "no" : ""}">${esc(txt)}</span>` : `<span class="rs wait">No reply</span>`;
      const day = (iso) => iso ? new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
      $("#admRsvps").innerHTML = `<thead><tr><th>Guest</th><th>Wedding</th><th class="pg">Events</th><th>Staying at</th><th>Arriving</th><th>Bach week</th></tr></thead><tbody>` +
        d.rsvps.map((x) => `<tr class="${x.wedding ? "" : "never"}"><td>${viewAs(x.guestId, x.name)}${x.plus ? `<br><span class="pg">+ ${esc(x.plus.name)}</span>` : ""}</td>
          <td>${tag(x.wedding)}${x.plus ? `<br>${x.plus.reply ? tag(x.plus.reply) : x.wedding ? "" : ""}` : ""}</td>
          <td class="pg">${esc(x.events.map((e) => e.replace(/\s+\d.*$/, "")).join(", "))}${x.diet ? `<br><i>${esc(x.diet)}</i>` : ""}</td>
          <td>${esc(x.hotel)}</td><td>${esc(day(x.arrival))}</td>
          <td>${x.bach ? `${tag(x.bach.reply)}${x.bach.paid ? `<br><span class="pg">${money(x.bach.paid)} paid</span>` : ""}` : `<span class="pg">Not invited</span>`}</td></tr>`).join("") + `</tbody>`;
      const t = d.totals;
      $("#admStats").innerHTML = [
        ["People who've visited", `${t.visited} of ${t.people}`], ["Visits", t.visits], ["Total time", mins(t.minutes)], ["Not yet", t.people - t.visited],
        ["Opened without signing in", t.anon], ["Sign-ins that didn't work", t.failed],
      ].map(([k, v]) => `<div><b>${esc(String(v))}</b><span class="label">${esc(k)}</span></div>`).join("");
      $("#admPeople").innerHTML = `<thead><tr><th>Guest</th><th style="text-align:right">Visits</th><th style="text-align:right">Time</th><th>Last visit</th><th class="pg">Pages seen</th></tr></thead><tbody>` +
        d.summary.map((p) => `<tr class="${p.visits ? "" : "never"}"><td>${viewAs(p.guestId, p.name)}${p.plus ? ` <span class="pg">(guest)</span>` : ""}</td><td class="num">${p.visits || "No visits yet"}</td><td class="num">${p.visits ? mins(p.minutes) : ""}</td><td>${esc(when(p.lastSeen))}</td><td class="pg">${esc(p.pages.join(", "))}</td></tr>`).join("") + `</tbody>`;
      // Every visit, each with its full timeline underneath.
      const who = (v) => v.name ? (v.guestId ? viewAs(v.guestId, v.name) : esc(v.name)) : `<span class="anon">Didn't sign in</span>`;
      $("#admRecent").innerHTML = `<thead><tr><th>Who</th><th>Started</th><th style="text-align:right">Time</th><th>How</th><th>Device</th></tr></thead>` +
        (d.recent.length ? d.recent.map((v) => `<tbody class="visit"><tr><td>${who(v)}</td><td>${esc(when(v.started))}</td><td class="num">${mins(v.minutes)}</td><td>${esc(v.type)}</td><td>${esc(v.device)}</td></tr>` +
          `<tr class="tl"><td colspan="5">${esc(v.timeline || (v.pages.length ? "Pages: " + v.pages.join(", ") : "No details recorded"))}</td></tr></tbody>`).join("")
          : `<tbody><tr><td colspan="5" style="text-align:center;font-style:italic">No visits yet.</td></tr></tbody>`);
      $("#admFailed").innerHTML = `<thead><tr><th>When</th><th>Name typed</th><th>Why</th><th>Device</th></tr></thead><tbody>` +
        (d.failed.length ? d.failed.map((v) => `<tr><td>${esc(when(v.started))}</td><td>${esc(v.name)}</td><td>${esc(v.details)}</td><td>${esc(v.device)}</td></tr>`).join("")
          : `<tr><td colspan="4" style="text-align:center;font-style:italic">None so far.</td></tr>`) + `</tbody>`;
    } catch (e) {
      $("#admStats").innerHTML = `<p style="grid-column:1/-1;text-align:center">${esc(e.message)}</p>`;
    }
  }
  $("#admRefresh").addEventListener("click", loadAdmin);
  // Sends a test RSVP notification to the couple in Notion and says whether it worked.
  $("#admNotifyTest").addEventListener("click", async () => {
    const msg = $("#admNotifyMsg"), btn = $("#admNotifyTest");
    btn.disabled = true; msg.hidden = false; msg.textContent = "Sending…";
    try {
      const r = await api("/api/admin", { method: "POST" });
      msg.textContent = r.ok ? "Sent. Check your Notion inbox for a comment on the RSVP Log page." : r.error;
    } catch (e) { msg.textContent = e.message; }
    btn.disabled = false;
  });
  // Preview tabs were opened from the Admin tab: closing returns there.
  $("#previewClose").addEventListener("click", () => {
    window.close();
    setTimeout(() => { location.href = "/#admin"; }, 150);
  });
  $("#wiBtn").addEventListener("click", () => showTab("schedule"));
  document.addEventListener("click", (e) => {
    const cal = e.target.closest("[data-cal]");
    if (cal) { ev("cal", cal.dataset.cal); sendVisit(true); }
    if (e.target.closest("[data-card]")) { ev("card"); sendVisit(true); }
    const a = e.target.closest("[data-goto]");
    if (a) { e.preventDefault(); showTab(a.dataset.goto); }
  });

  // Which invitation envelopes this guest has opened (remembered in this browser only).
  const ENV_KEY = "cp_envelopes";
  function openedEnvelopes() {
    if (PREVIEW) return state.envOpened || [];
    try { return JSON.parse(localStorage.getItem(ENV_KEY) || "[]"); } catch (e) { return state.envOpened || []; }
  }
  function rememberEnvelope(id) {
    const list = [...new Set([...openedEnvelopes(), id])];
    state.envOpened = list;
    if (!PREVIEW) try { localStorage.setItem(ENV_KEY, JSON.stringify(list)); } catch (e) {}
    return list;
  }
  function forgetEnvelope(id) {
    const list = openedEnvelopes().filter((x) => x !== id);
    state.envOpened = list;
    if (!PREVIEW) try { localStorage.setItem(ENV_KEY, JSON.stringify(list)); } catch (e) {}
    return list;
  }
  // Which envelopes this guest has: the wedding for everyone, plus the bach week for bach households.
  let envIds = ["wedInvite"];
  const openedHere = (list) => list.filter((id) => envIds.includes(id)).length;
  // The hint above the envelopes: what's left to open, or gone once everything is open.
  function setEnvHint(list) {
    const h = $("#envHint");
    const n = openedHere(list);
    h.hidden = n >= envIds.length;
    h.textContent = envIds.length === 1 ? "Tap the envelope to open it" : n === 1 ? "Now tap the other envelope to open it" : "Tap each envelope to open it";
  }
  // Put an invitation back: hide it and close its envelope again.
  document.querySelectorAll(".put-away").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.close;
    const left = forgetEnvelope(id);
    $("#" + id).hidden = true;
    const env = document.querySelector(`.menv[data-open="${id}"]`);
    if (env) env.classList.remove("open", "was-open");
    setEnvHint(left);
    $("#envPick").scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  document.querySelectorAll(".menv").forEach((btn) => btn.addEventListener("click", () => {
    const id = btn.dataset.open;
    if (!btn.classList.contains("open")) ev("env", id);
    const list = rememberEnvelope(id);
    btn.classList.add("open");
    setEnvHint(list);
    setTimeout(() => {
      $("#" + id).hidden = false;
      $("#" + id).scrollIntoView({ behavior: "smooth", block: "start" });
    }, btn.classList.contains("was-open") ? 0 : 750);
    btn.classList.add("was-open");
  }));
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) showTab(b.dataset.tab);
  });

  /* ---------------- rendering ---------------- */
  // Countdown to the ceremony (site settings: ceremony, with the location's UTC offset)
  function tickCountdown() {
    const ms = Math.max(0, new Date(SITE.ceremony) - new Date());
    const mins = Math.floor(ms / 6e4);
    $("#cdDays").textContent = Math.floor(mins / 1440);
    $("#cdHours").textContent = Math.floor((mins % 1440) / 60);
    $("#cdMins").textContent = mins % 60;
  }

  function render() {
    const { party, content } = state;
    const first = ((party.me || "").replace(/[^\p{L}\s'-]/gu, "").trim().split(/\s+/)[0]) || "friend";
    $("#dear").textContent = `Dear ${first},`;

    // Every guest opens the wedding invitation from its envelope; bach households also get the bach week envelope.
    const bi = content.bach && content.bach.invitation;
    const hasBachInvite = !!(bi && bi.length);
    envIds = hasBachInvite ? ["bachInvite", "wedInvite"] : ["wedInvite"];
    $("#bachEnvWrap").hidden = !hasBachInvite;
    $("#envCount").textContent = hasBachInvite ? "You have two invitations" : "You have an invitation";
    const opened = openedEnvelopes();
    $("#bachInvite").hidden = !(hasBachInvite && opened.includes("bachInvite"));
    $("#wedInvite").hidden = !opened.includes("wedInvite");
    document.querySelectorAll(".menv").forEach((b) => { const o = opened.includes(b.dataset.open); b.classList.toggle("open", o); b.classList.toggle("was-open", o); });
    setEnvHint(opened);
    if (hasBachInvite) {
      $("#bachDear").textContent = `Dear ${first},`;
      [["#biLead", 0], ["#biTitle", 1], ["#biCopy", 2], ["#biWhen", 3], ["#biWhere", 4]].forEach(([id, i]) => { $(id).textContent = bi[i] || ""; });
      $("#dear").hidden = true; // one greeting at the top is enough
    } else $("#dear").hidden = false;

    // Invitation wording (5 lines in Notion)
    const w = content.home.invitation || [];
    if (w[0]) $("#invLead").textContent = w[0];
    if (w[1]) {
      const parts = w[1].split(/\s+and\s+|\s*&\s*/);
      $("#invNames").innerHTML = parts.length === 2
        ? `<span>${esc(parts[0])}</span><em>and</em><span>${esc(parts[1])}</span>`
        : `<span>${esc(w[1])}</span>`;
    }
    if (w[2]) $("#invCopy").textContent = w[2];
    if (w[3]) $("#invWhen").innerHTML = esc(w[3]).replace(/,\s*(two thousand)/i, "<br>$1");
    if (w[4]) $("#invWhere").textContent = w[4];
    $("#welcome").innerHTML = content.home.welcome || "";

    // Countdown
    tickCountdown();
    clearInterval(window.__cd);
    window.__cd = setInterval(tickCountdown, 20000);

    renderWho();
    renderRSVP();

    $("#allDays").innerHTML = content.events.map(evRow).join("");
    const upd = content.settings.lastUpdated;
    $("#schedNote").textContent = `Times may shift a little as we get closer.${upd ? ` Last updated ${upd}.` : ""}`;

    // Where to stay
    $("#stayIntro").innerHTML = content.stay.intro;
    const cov = content.stay.covered;
    $("#stayCovered").hidden = !(cov && cov.stay);
    $("#stayCovered").innerHTML = cov && cov.stay ? `<span class="label">Taken care of</span>${cov.stay}` : "";
    // Booking notes sit with the other blue cards below the resorts, so guests read the resorts first.
    $("#bookNotes").hidden = true;
    $("#resortList").innerHTML = (content.stay.zones || []).map(zoneBlock).join("");
    const sh = content.stay.shuttles;
    $("#shuttles").hidden = !sh;
    $("#shuttles").innerHTML = sh ? `<span class="script">getting around</span><h3>${esc(sh.title)}</h3>
      ${sh.intro ? `<p class="sh-intro">${sh.intro}</p>` : ""}
      ${sh.routes.length ? `<div class="sh-routes">${sh.routes.map(([k, v]) => `<div><span class="sh-k">${esc(k)}</span><p>${v}</p></div>`).join("")}</div>` : ""}
      ${sh.days.length ? `<dl class="sh-days">${sh.days.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}` : "";
    const stayCards = [...content.stay.notes.map(([k, v]) => ({ title: k, html: `<p>${v}</p>` })), ...content.stay.callouts];
    $("#stayCallouts").innerHTML = stayCards
      .map((c, i, all) => `<div class="callout${i === all.length - 1 && all.length % 2 ? " sun" : ""}"><h3>${esc(c.title)}</h3>${c.html}</div>`).join("");

    $("#travelList").innerHTML = content.travel
      .map((t) => `<div class="panel${t.wide ? " wide" : ""}"><h3>${esc(t.title)}</h3>${t.html}</div>`).join("");
    renderRegistry(content.registry);
    renderBach(content.bach);
    $("#adminTab").hidden = !party.isAdmin;
    $("#previewBar").hidden = !party.previewOf;
    $("#previewName").textContent = party.previewOf || "";
    $("#draftBar").hidden = !party.drafts;
    $("#signout").hidden = !!party.previewOf;
    if (party.previewOf) document.title = `Viewing as ${party.previewOf} · ${SITE.names}`;
    renderFootNav();
    startTracking();
    $("#faqList").innerHTML = content.faq
      .map((f) => `<details><summary>${esc(f.q)}</summary>${f.html}</details>`).join("");
  }

  const money = (n) => { const v = Number(n || 0); return "$" + v.toLocaleString("en-US", Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  // "Pay by card" for households with a card link and something left to pay. The fee wording comes from
  // the Card line in Website Content; the dollar amount is worked out on what they still owe.
  function cardBlock(bach, m) {
    if (!m || !(m.cards || []).length || !(m.balance > 0)) return "";
    const fee = bach.card && bach.card.rate ? Math.round(m.balance * bach.card.rate * 100) / 100 : 0;
    const many = m.cards.length > 1;
    return `<div class="card-pay"><span class="label">Prefer to pay by card?</span>
      ${bach.card ? `<p>Card payments include a ${esc(bach.card.text.replace(/^(an?|the)\s+/i, "").replace(/\.\s*$/, ""))}.${fee ? ` On your ${money(m.balance)} remaining, that's ${money(fee)}, so ${money(m.balance + fee)} in all.` : ""}</p>` : ""}
      <div class="card-btns">${m.cards.map((c) => `<a class="btn ghost" data-card href="${esc(c.url)}" target="_blank" rel="noopener">${many ? `Pay by card: ${esc(c.name)}` : "Pay by card"}</a>`).join("")}</div></div>`;
  }

  function copyRow(label, value) {
    if (!value) return "";
    return `<div><span class="pk">${esc(label)}</span><span class="pv">${esc(value)}</span><button type="button" class="copy-btn" data-copy="${esc(value)}">Copy</button></div>`;
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest(".copy-btn");
    if (!b) return;
    const v = b.dataset.copy;
    try { await navigator.clipboard.writeText(v); b.textContent = "Copied"; }
    catch (err) {
      const r = document.createRange(); r.selectNodeContents(b.previousElementSibling);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); b.textContent = "Selected";
    }
    setTimeout(() => { b.textContent = "Copy"; }, 1800);
  });

  function renderRegistry(reg) {
    $("#regIntro").innerHTML = reg.intro || "";
    const cards = [];
    if (reg.amazon) cards.push(`<article class="gift"><span class="k">our registry</span><h3>Amazon</h3>
      <p>A few things for our home together.</p>
      <a class="btn" href="${esc(reg.amazon)}" target="_blank" rel="noopener">View the registry</a></article>`);
    const f = reg.fund;
    if (f && (f.venmo || f.zelle)) cards.push(`<article class="gift"><span class="k">honeymoon fund</span><h3>${esc(f.title || "Honeymoon fund")}</h3>
      ${f.description ? `<p>${f.description}</p>` : ""}
      <div class="pay">${copyRow("Venmo", f.venmo)}${copyRow("Zelle", f.zelle)}</div></article>`);
    $("#gifts").innerHTML = cards.join("") || `<p class="lead-c" style="font-style:italic">Registry details are coming soon.</p>`;
  }

  // The bach week as a timeline: one point per date, several plans that day become an agenda.
  function bachTimeline(bach, m) {
    const first = (n) => (n === "Your guest" ? "Your guest" : n.split(/\s+/)[0]);
    const listNames = (a) => a.map(first).join(a.length === 2 ? " & " : ", ");
    const item = (d) => {
      let sub = "";
      let optional = "";
      if (d.who) {
        sub = d.yours ? "Your day" : `${listNames(d.who)}'s day`;
        if (d.optional && m.total > 0) {
          optional = d.optional.self
            ? "This one is optional for you. If you'd rather skip it, that's completely fine, but the cost per person stays the same."
            : `Optional for ${esc(listNames(d.optional.names))}. If they'd rather skip it, that's completely fine, but the cost per person stays the same.`;
        }
      }
      if (!d.who && d.group) sub = d.group;
      return {
        title: d.title, sub, fields: d.fields, note: d.plan, optional,
        cls: d.who ? (d.yours ? "yours" : "lesser") : "",
        more: d.who && !d.yours ? `See what ${listNames(d.who)} will be doing` : "",
      };
    };
    // One point on the timeline per date; several plans that day become that day's agenda.
    const byDate = [];
    for (const d of bach.days) {
      const last = byDate[byDate.length - 1];
      if (last && d.date && last.date === d.date) last.items.push(item(d));
      else byDate.push({ date: d.date, dateText: d.dateText, items: [item(d)] });
    }
    return byDate.map((g) =>
      g.items.length === 1
        ? evRow({ ...g.items[0], date: g.date, dateText: g.dateText, tag: "", noImg: true })
        : evRow({ title: g.items[0].title, sub: "", date: g.date, dateText: g.dateText, tag: "", fields: [], note: "", agenda: g.items, noImg: true })
    ).join("");
  }

  // "Add to my calendar": a personal feed calendar apps subscribe to, so changes in Notion reach them.
  function calBlock() {
    const t = state.party && state.party.calToken;
    if (!t) return "";
    const feed = `${location.host}/api/calendar?t=${encodeURIComponent(t)}`;
    const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent("webcal://" + feed)}`;
    return `<div class="cal-add"><span class="label">Add it to your calendar</span>
      <div class="cal-btns"><a class="btn ghost" data-cal="google" href="${google}" target="_blank" rel="noopener">Google Calendar</a>
      <a class="btn ghost" data-cal="apple" href="webcal://${feed}">Apple or Outlook</a></div>
      <a class="cal-dl" data-cal="file" href="${location.protocol}//${feed}" download="${esc(SITE.slug)}.ics">or download the file</a></div>`;
  }

  // Bach week reply: one answer per row in the household, plus how they'd like to pay.
  function bachProjected(mine, picks) {
    if (mine.rsvp.override != null) return mine.rsvp.override;
    let people = 0;
    for (const m of mine.rsvp.members) {
      const r = picks[m.id];
      if (r === "no") continue;
      people += 1 + (m.plusOne && r !== "solo" ? 1 : 0);
    }
    if (mine.rsvp.perPerson != null) return mine.rsvp.perPerson * people;
    // A whole-trip price ("$2,000 per person for the week") isn't multiplied by nights.
    return mine.perTrip ? mine.rate * people : mine.rate * mine.nights * people;
  }

  function renderBachRsvp(message) {
    const bach = state.content.bach;
    if (!bach) return;
    const mine = bach.mine;
    const r = mine.rsvp;
    const form = $("#bachRsvp");
    const picks = Object.fromEntries(r.members.map((m) => [m.id, m.response]));
    const rows = r.members.map((m, i) => {
      const guest = m.plusName ? m.plusName.split(/\s+/)[0] : "your guest";
      const opts = m.plusOne
        ? [["yes", `${esc(guest === "your guest" ? "Both of us" : "Me and " + guest)}`], ["solo", "Just me"], ["no", "Can't make it"]]
        : [["yes", "Count me in"], ["no", "Can't make it"]];
      return `<div class="att" data-id="${esc(m.id)}"><b>${esc(m.name)}</b>${m.plusOne ? `<span class="guest-line">and ${m.plusName ? esc(m.plusName) : "guest"}</span>` : ""}
        <div class="choice" role="radiogroup" aria-label="${esc(m.name)}">${opts.map(([v, t]) =>
          `<input type="radio" id="b${i}${v}" name="b${i}" value="${v}" ${m.response === v ? "checked" : ""}><label for="b${i}${v}">${t}</label>`).join("")}</div></div>`;
    }).join("");
    const anyYes = Object.values(picks).some((v) => v && v !== "no");
    const bachDeadline = state.content.settings.bachRsvpDeadline;
    form.innerHTML = `<div class="top"><span class="script">kindly reply</span><span class="label">to the bach week${bachDeadline ? ` by ${esc(bachDeadline)}` : ""}</span></div>
      ${bach.kindNote ? `<div class="kind-note">${bach.kindNote}<small>${esc(SITE.names)}</small></div>` : ""}
      ${rows}
      <div class="plan-wrap" ${anyYes ? "" : "hidden"}>
        ${bach.due ? `<p class="pay-due" id="payDue"></p>` : ""}
        ${bach.plans ? `<div class="plans"><span class="label">How it works</span>${bach.plans}</div>` : ""}
        ${bach.venmo || bach.zelle ? `<div class="pay-box"><span class="label">Pay by Venmo or Zelle</span>
          <div class="pay">${copyRow("Venmo", bach.venmo)}${copyRow("Zelle", bach.zelle)}</div>
          ${bach.venmoLink ? `<a class="btn" href="${esc(bach.venmoLink)}" target="_blank" rel="noopener">Pay on Venmo</a>` : ""}
          ${bach.memo ? `<p class="hint" style="text-align:center;font-size:.95rem">${bach.memo}</p>` : ""}
          ${mine.paid > 0 ? `<p class="hint" style="text-align:center">Paid so far: ${money(mine.paid)}</p>` : ""}</div>` : ""}
        ${cardBlock(bach, mine)}
      </div>
      <div class="field"><label for="bachNote">A note or question for us</label><textarea id="bachNote" rows="2" placeholder="Optional">${esc(r.note || "")}</textarea></div>
      <button class="btn" type="submit" id="bachRsvpBtn" style="justify-self:center">${r.responded ? "Update my reply" : "Send my reply"}</button>
      <p class="saved" id="bachSaved" role="status"></p>
      ${r.members.some((m) => m.response && m.response !== "no") ? calBlock() : ""}`;
    const drawPlans = () => {
      const cur = {};
      r.members.forEach((m, i) => { const c = form.querySelector(`input[name="b${i}"]:checked`); cur[m.id] = c ? c.value : ""; });
      const total = bachProjected(mine, cur);
      form.querySelector(".plan-wrap").hidden = mine.tbd || !Object.values(cur).some((v) => v && v !== "no") || total === 0;
      if ($("#payDue")) $("#payDue").textContent = total > 0 ? `${money(Math.max(0, total - mine.paid))} due by ${bach.due}` : "";
    };
    drawPlans();
    form.onchange = () => drawPlans();
    const saved = $("#bachSaved");
    if (message) { saved.textContent = message.text; saved.classList.toggle("bad", !!message.bad); }
    else if (r.responded) saved.textContent = "We have your reply. You can change it here any time.";
  }

  $("#bachRsvp").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (PREVIEW) { $("#bachSaved").textContent = "Preview only: replies aren't sent from here."; $("#bachSaved").classList.add("bad"); return; }
    const r = state.content.bach.mine.rsvp;
    const members = [];
    for (const [i, m] of r.members.entries()) {
      const c = document.querySelector(`#bachRsvp input[name="b${i}"]:checked`);
      if (!c) return renderBachRsvp({ text: "Please choose a reply for everyone in your party.", bad: true });
      members.push({ id: m.id, response: c.value });
    }
    const btn = $("#bachRsvpBtn");
    btn.disabled = true;
    $("#bachSaved").classList.remove("bad");
    $("#bachSaved").textContent = "Sending…";
    try {
      const data = await api("/api/bach-rsvp", { method: "POST", body: { members, note: $("#bachNote").value } });
      state.content.bach.mine = data.mine;
      ev("bachrsvp");
      sendVisit();
      const anyYes = members.some((m) => m.response !== "no");
      renderBach(state.content.bach, { text: anyYes ? SITE.tripConfirmYes || "You're in. We can't wait." : "Thank you for letting us know. You'll be missed." });
    } catch (err) {
      btn.disabled = false;
      $("#bachSaved").textContent = err.message || "Something went wrong. Please try again.";
      $("#bachSaved").classList.add("bad");
    }
  });

  // Groups with no sub-items lead the section; the bedrooms group spans the full width.
  function renderAmenities(a) {
    const groups = (a && a.groups) || [];
    $("#amenWrap").hidden = !groups.length;
    if (!groups.length) return;
    if (a.title) $("#amenTitle").textContent = a.title;
    const leads = groups.filter((g) => !g.items.length);
    // A group that's a single plain sentence (like "Bathrooms") becomes a note on the card before it.
    const cards = [];
    for (const g of groups.filter((g) => g.items.length)) {
      const note = g.items.length === 1 && !g.items[0].title;
      if (note && cards.length) cards[cards.length - 1].notes.push(g.items[0].html);
      else cards.push({ ...g, notes: [] });
    }
    const li = (it) => it.title ? `<li><b>${esc(it.title)}</b><span>${it.html}</span></li>` : `<li class="solo"><span>${it.html}</span></li>`;
    // In the two-column layout, a card left alone in the last row spans the full width.
    const halves = cards.filter((g) => !(/bed|suite|room/i.test(g.title) || g.items.length > 6));
    const lastHalf = halves.length % 2 ? halves[halves.length - 1] : null;
    $("#amenities").innerHTML =
      leads.map((g) => `<div class="amen-lead">${esc(g.title)}${g.html ? `<span>${g.html.replace(/^\(|\)$/g, "")}</span>` : ""}</div>`).join("") +
      cards.map((g) => {
        const wide = /bed|suite|room/i.test(g.title) || g.items.length > 6;
        return `<article class="amen-card${wide ? " wide" : ""}${g === lastHalf ? " last-half" : ""}"><h3>${esc(g.title)}</h3>${g.html ? `<p>${g.html}</p>` : ""}<ul>${g.items.map(li).join("")}</ul>${g.notes.map((n) => `<p class="amen-note">${n}</p>`).join("")}</article>`;
      }).join("");
  }

  // Footer copy of the top menu: same pages, same order, all visible at once.
  function renderFootNav() {
    const current = (document.querySelector('#tabs button[aria-selected="true"]') || {}).dataset?.tab;
    $("#footLinks").innerHTML = [...document.querySelectorAll("#tabs button")]
      .filter((b) => !b.hidden)
      .map((b) => `<button type="button" data-tab="${b.dataset.tab}"${b.dataset.tab === current ? ' aria-current="page"' : ""}>${esc(b.textContent)}</button>`).join("");
    const email = state.content && state.content.settings.contactEmail;
    $("#footMail").hidden = !email;
    if (email) { $("#footMail").href = `mailto:${email}`; $("#footMail").textContent = `Questions? ${email}`; }
  }
  $("#footLinks").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) showTab(b.dataset.tab);
  });

  function renderBach(bach, rsvpMessage) {
    const tab = $("#bachTab");
    tab.hidden = !bach;
    if (!bach) return;
    const m = bach.mine;
    $("#bachIntro").innerHTML = bach.intro || "";
    $("#bachNote").hidden = !m.note;
    $("#bachNoteText").textContent = m.note || "";

    const who = m.people.map(esc).join(m.people.length === 2 ? " &amp; " : ", ");
    const status = m.tbd || m.total === 0 ? "" : m.balance === 0
      ? `<span class="balance paid">Paid in full. Thank you.</span>`
      : `<span class="balance due">${money(m.balance)} remaining${bach.due ? ` · due ${esc(bach.due)}` : ""}</span>`;
    const ppl = `${m.people.length} ${m.people.length === 1 ? "person" : "people"}`;
    const breakdown = m.calculated && m.total > 0
      ? (m.perPerson != null
        ? `<div><span class="lk">${money(m.perPerson)} per person × ${ppl}</span><span class="lv">${money(m.total)}</span></div>`
        : m.perTrip
        ? `<div><span class="lk">${money(m.rate)} per person × ${ppl}</span><span class="lv">${money(m.total)}</span></div>`
        : `<div><span class="lk">${money(m.rate)} × ${m.nights} nights × ${ppl}</span><span class="lv">${money(m.total)}</span></div>`)
      : "";
    const previewNote = m.preview ? `<p class="preview-note">Preview: this is what a paying couple sees. Your own share is still $0 in Notion.</p>` : "";
    // Price and what it covers come first and are always visible; this household's share follows.
    // The headline price is this household's own: a special per-person price or a set total replaces the general rate.
    const forYou = m.people.length === 1 ? "for you" : m.people.length === 2 ? "for the two of you" : `for the ${m.people.length} of you`;
    const rateLine = m.tbd
      ? `<div class="rate-line"><b>TBD</b><span>We'll figure out your share together.</span></div>`
      : m.perPerson != null
      ? `<div class="rate-line"><b>${money(m.perPerson)} per person</b><span>That's ${money(m.total)} total ${forYou}.</span></div>`
      : !m.calculated
        ? `<div class="rate-line"><b>${money(m.total)}</b><span>Your total ${forYou}.</span></div>`
        : bach.rateText ? `<div class="rate-line"><b>${esc(bach.rateText)}</b>${bach.costNote ? `<span>${bach.costNote}</span>` : ""}</div>` : "";
    const details = `
      ${rateLine}
      ${bach.covers || (bach.coversList || []).length ? `<div class="incl"><span class="label">What's covered</span>${bach.covers ? `<p>${bach.covers}</p>` : ""}${(bach.coversList || []).length ? `<ul>${bach.coversList.map((li) => `<li>${li}</li>`).join("")}</ul>` : ""}</div>` : ""}
      ${bach.notCovered ? `<div class="incl not"><span class="label">Not covered</span><p>${bach.notCovered}</p></div>` : ""}`;
    $("#yourStay").innerHTML = previewNote + details + `
      <div class="share-head"><span class="label">Your share · ${who}</span></div>
      <div class="ledger">
        ${m.perTrip && m.calculated && m.perPerson == null && !m.tbd
          ? `<div><span class="lk">Your stay</span><span class="lv" style="font-size:1.05rem">${esc(SITE.tripDates)}</span></div>`
          : `<div><span class="lk">Nights at the villa</span><span class="lv">${m.nights}</span></div>`}
        ${m.room ? `<div><span class="lk">Your room</span><span class="lv" style="font-size:1.05rem">${esc(m.room)}</span></div>` : ""}
        ${m.tbd ? "" : breakdown}
        <div class="total"><span class="lk">Your share</span><span class="lv">${m.tbd ? "TBD" : m.total === 0 ? "On us" : money(m.total)}</span></div>
        ${!m.tbd && m.total > 0 ? `<div><span class="lk">Paid so far</span><span class="lv">${money(m.paid)}</span></div>` : ""}
      </div>
      ${status ? `<div style="text-align:center">${status}</div>` : ""}
`;

    renderBachRsvp(rsvpMessage);
    renderAmenities(bach.amenities);
    $("#villaDl").innerHTML = bach.villa.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("");
    $("#bachDays").innerHTML = bachTimeline(bach, m);
  }

  function evImage(ev) {
    // Match on the title only: subtitles like "for the wedding party" shouldn't pull in a picture.
    // Rules come from images.events in the site's settings, first match wins; an empty image means none.
    const t = String(ev.title || "").toLowerCase();
    const rule = (SITE.eventImages || []).find((r) => new RegExp(r.match, "i").test(t));
    return rule && rule.image ? "img/" + rule.image : "";
  }

  function evRow(ev) {
    const d = ev.date ? new Date(ev.date + "T12:00:00") : null;
    const img = ev.noImg ? "" : evImage(ev);
    const priv = ev.tag && /rehearsal|shower|golf/i.test(ev.tag);
    const meta = ev.fields.length ? metaDl(ev.fields) : "";
    return `<article class="ev${priv ? " private" : ""}${ev.cls && !ev.agenda ? " " + ev.cls : ""}">
      <div class="ev-date">${d
        ? `<span class="d">${d.getDate()}</span><span class="w">${d.toLocaleDateString("en-US", { weekday: "long" })}</span><span class="m">${d.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>`
        : `<span class="w">${esc(ev.dateText || "Date to come")}</span>`}</div>
      <span class="dot" aria-hidden="true"></span>
      <div class="ev-body${img ? "" : " noimg"}">
        <div class="ev-text">
          ${priv ? `<span class="flag">By invitation</span>` : ""}
          ${ev.agenda ? `<div class="agenda">${ev.agenda.map(agendaItem).join("")}</div>` : `
          <h3>${esc(ev.title)}</h3>${ev.sub ? `<p class="sub">${esc(ev.sub)}</p>` : ""}${meta}
          ${ev.note ? `<p class="extra">${ev.note}</p>` : ""}
          ${ev.optional ? `<p class="optional">${ev.optional}</p>` : ""}`}
        </div>
        ${img ? `<div class="ev-img"><img src="${img}" alt="Watercolor illustration for ${esc(ev.title)}" loading="lazy"></div>` : ""}
      </div></article>`;
  }

  // A "Work time" line (remote-work window on a bach day) is highlighted so it's easy to spot.
  function metaDl(fields) {
    return `<dl class="meta">${fields.map(([k, v]) => {
      const w = /^work/i.test(k) ? ' class="wfh"' : "";
      return `<dt${w}>${esc(k)}</dt><dd${w}>${v}</dd>`;
    }).join("")}</dl>`;
  }

  // One block in a day's agenda: an optional time, the plan's title, then its details.
  function agendaItem(it) {
    const meta = it.fields.length ? metaDl(it.fields) : "";
    const body = `<h3>${esc(it.title)}</h3>${it.sub ? `<p class="sub">${esc(it.sub)}</p>` : ""}${meta}
      ${it.note ? `<p class="extra">${it.note}</p>` : ""}
      ${it.optional ? `<p class="optional">${it.optional}</p>` : ""}`;
    // A partner's split day sits folded away under the viewer's own day.
    if (it.more) return `<details class="ag ag-more"><summary>${esc(it.more)}</summary><div class="ag-in">${body}</div></details>`;
    return `<section class="ag${it.cls ? " " + it.cls : ""}">${body}</section>`;
  }

  function zoneBlock(z, i) {
    return `<section class="zone">
      ${z.title ? `<header class="zone-head z${i + 1}"><span class="zone-num" aria-hidden="true">${i + 1}</span>
        <div class="zone-txt"><span class="zone-k">Zone ${i + 1}</span><h3>${esc(z.title)}</h3>
        ${z.pickup ? `<p class="zone-pick"><span class="label">Shuttle pickup</span> ${z.pickup}</p>` : ""}
        ${z.about ? `<p class="zone-about">${z.about}</p>` : ""}</div></header>` : ""}
      <div class="hotel-grid">${z.hotels.map(resortCard).join("")}</div></section>`;
  }

  function resortCard(r) {
    const photo = HOTEL_PHOTOS[r.key];
    const best = r.best ? r.best.charAt(0).toLowerCase() + r.best.slice(1) : "";
    const facts = [["Price", r.price], ["Meals", r.meals], ["To the pickup", r.pickup], ["Beach", r.beach]].filter(([, v]) => v);
    return `<article class="hc${r.badge ? " featured" : ""}">
      ${r.badge ? `<span class="hc-badge">${r.badge}</span>` : ""}
      ${photo ? `<img class="rz-photo" src="${photo}" alt="${esc(r.name)}">` : ""}
      ${r.area ? `<span class="pb">${esc(r.area)}</span>` : ""}<h4>${esc(r.name)}</h4>
      ${r.description ? `<p>${r.description}</p>` : ""}${best ? `<p class="best">Best for ${esc(best)}</p>` : ""}
      ${facts.length ? `<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}
      ${r.note ? `<p class="hc-note">${r.note}</p>` : ""}
      ${r.link ? `<a class="book" href="${esc(r.link)}" target="_blank" rel="noopener">Visit ${esc(r.name)}</a>` : ""}
    </article>`;
  }

  function renderWho() {
    const p = state.party;
    const st = (v) => v === "yes" ? `<span class="st yes">Attending</span>` : v === "no" ? `<span class="st no">Regrets</span>` : `<span class="st wait">Awaiting reply</span>`;
    let h = p.members.map((m) => `<div><span class="n">${esc(m.name)}</span>${st(m.response)}</div>`).join("");
    if (p.plusOne) h += p.plusName
      ? `<div><span class="n">${esc(p.plusName)}</span>${st(p.plusResponse)}</div>`
      : `<div><span class="n" style="font-style:italic">and a guest</span><span class="st no">Optional</span></div>`;
    $("#who").innerHTML = h;
    $("#note").hidden = !p.note;
    $("#noteText").textContent = p.note || "";
  }

  // "Welcome Dinner 10/20/2027" -> "Welcome Dinner · Wednesday, October 20"
  function eventLabel(opt) {
    const m = opt.match(/^(.*?)\s+(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return opt;
    const d = new Date(+m[4], +m[2] - 1, +m[3], 12);
    return `${m[1]} · ${d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`;
  }

  function renderRSVP(message) {
    const { party, content } = state;
    const deadline = content.settings.rsvpDeadline;
    const evOpts = party.rsvpEvents;
    const rows = party.members.map((m, i) => {
      const chosen = m.response === "yes" ? m.events : evOpts;
      return `<div class="att sub-member" data-id="${esc(m.id)}">
        <b>${esc(m.name)}</b>
        <div class="choice" role="radiogroup" aria-label="${esc(m.name)}">
          <input type="radio" id="p${i}y" name="p${i}" value="yes" ${m.response === "yes" ? "checked" : ""}><label for="p${i}y">Joyfully accepts</label>
          <input type="radio" id="p${i}n" name="p${i}" value="no" ${m.response === "no" ? "checked" : ""}><label for="p${i}n">Regretfully declines</label>
        </div>
        <div class="yes-only" ${m.response === "yes" ? "" : "hidden"}>
          ${evOpts.length > 1 ? `<div class="evs"><span class="hl-label">Which celebrations will you join?</span>${evOpts.map((o, j) =>
            `<label><input type="checkbox" id="p${i}e${j}" value="${esc(o)}" ${chosen.includes(o) ? "checked" : ""}> ${esc(eventLabel(o))}</label>`).join("")}</div>` : ""}
          <div class="field"><label for="p${i}d">Dietary needs or allergies</label><input id="p${i}d" value="${esc(m.diet)}" placeholder="Optional"></div>
        </div>
      </div>`;
    }).join("");

    // A guest already named in Notion gets their own accept/decline; otherwise, a box for their name.
    const named = party.plusOne && party.plusName;
    const plus = !party.plusOne ? "" : named
      ? `<div class="att sub-member plus-member">
          <b>${esc(party.plusName)}</b>
          <div class="choice" role="radiogroup" aria-label="${esc(party.plusName)}">
            <input type="radio" id="ppy" name="pp" value="yes" ${party.plusResponse === "yes" ? "checked" : ""}><label for="ppy">Joyfully accepts</label>
            <input type="radio" id="ppn" name="pp" value="no" ${party.plusResponse === "no" ? "checked" : ""}><label for="ppn">Regretfully declines</label>
          </div>
        </div>`
      : `<div class="field"><label for="plusName">Your guest's full name</label><input id="plusName" value="" placeholder="Leave blank if you're coming solo"></div>`;

    $("#rsvp").innerHTML = `<div class="top"><span class="script">kindly reply</span>${deadline ? `<span class="label">by ${esc(deadline)}</span>` : ""}</div>
      ${rows}${plus}
      <p class="hint who-note">Your invitation is for the guests listed here. Questions about kids? See our <a href="#faq" data-goto="faq">FAQ</a>.</p>
      ${party.roomCovered && content.stay.covered && content.stay.covered.rsvp ? `<p class="covered"><span class="label">Taken care of</span>${content.stay.covered.rsvp}</p>` : ""}
      <div class="two">
        <div class="field"><label for="arrive">Arriving</label><input id="arrive" type="date" min="${esc((SITE.arrival || {}).min || "")}" max="${esc((SITE.arrival || {}).max || "")}" value="${esc(party.arrival)}"></div>
        <div class="field"><label for="resort">Where you're staying</label><select id="resort"><option value="">Choose one</option>${party.hotels.map((h) => `<option ${party.hotel === h ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></div>
      </div>
      <p class="hint">Shuttle stops depend on where everyone's staying, so please tell us where you booked. You can update it anytime.</p>
      <div class="field" id="hotelOtherWrap" ${party.hotel === "Somewhere else" ? "" : "hidden"}><label for="hotelOther">Where are you staying?</label><input id="hotelOther" maxlength="200" placeholder="Hotel, villa or rental name" value="${esc(party.hotelDetails || "")}"></div>
      <div class="field"><label for="comments">A note or question for us</label><textarea id="comments" rows="2" placeholder="Optional">${esc(party.comments)}</textarea></div>
      <button class="btn" type="submit" id="rsvpBtn" style="justify-self:center">${party.responded ? "Update my reply" : "Send my reply"}</button>
      <p class="saved" id="saved" role="status"></p>
      ${party.members.some((m) => m.response === "yes") ? calBlock() : ""}`;

    const saved = $("#saved");
    if (message) { saved.textContent = message.text; saved.classList.toggle("bad", !!message.bad); }
    else if (party.responded) saved.textContent = `We have your reply.${deadline ? ` You can change it until ${deadline}.` : ""}`;

    $("#rsvp").querySelectorAll(".sub-member").forEach((box) => {
      box.addEventListener("change", (e) => {
        const yesOnly = box.querySelector(".yes-only");
        if (e.target.type === "radio" && yesOnly) yesOnly.hidden = e.target.value !== "yes";
      });
    });
  }

  // "Somewhere else" opens a box to type where they're staying.
  $("#rsvp").addEventListener("change", (e) => {
    if (e.target.id !== "resort") return;
    const other = e.target.value === "Somewhere else";
    $("#hotelOtherWrap").hidden = !other;
    if (other) $("#hotelOther").focus();
  });

  $("#rsvp").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (PREVIEW) { $("#saved").textContent = "Preview only: replies aren't sent from here."; $("#saved").classList.add("bad"); return; }
    const party = state.party;
    const members = [];
    for (const [i, m] of party.members.entries()) {
      const picked = document.querySelector(`input[name="p${i}"]:checked`);
      if (!picked) return renderInlineError("Please choose a reply for everyone in your party.");
      const evs = [...document.querySelectorAll(`[data-id="${CSS.escape(m.id)}"] .evs input:checked`)].map((x) => x.value);
      members.push({
        id: m.id,
        response: picked.value,
        events: party.rsvpEvents.length > 1 ? evs : party.rsvpEvents,
        diet: ($(`#p${i}d`) || {}).value || "",
      });
    }
    if (document.querySelector('input[name="pp"]') && !document.querySelector('input[name="pp"]:checked'))
      return renderInlineError("Please choose a reply for everyone in your party.");
    const btn = $("#rsvpBtn");
    btn.disabled = true;
    $("#saved").classList.remove("bad");
    $("#saved").textContent = "Sending…";
    try {
      const data = await api("/api/rsvp", {
        method: "POST",
        body: {
          members,
          plusName: ($("#plusName") || {}).value || "",
          plusResponse: (document.querySelector('input[name="pp"]:checked') || {}).value || "",
          arrival: $("#arrive").value,
          hotel: $("#resort").value,
          hotelDetails: $("#resort").value === "Somewhere else" ? $("#hotelOther").value.trim() : "",
          comments: $("#comments").value,
        },
      });
      state.party = { ...data.party, calToken: state.party.calToken };
      renderWho();
      ev("rsvp");
      sendVisit();
      const anyYes = members.some((m) => m.response === "yes");
      renderRSVP({ text: anyYes ? "Thank you. We can't wait to celebrate with you." : "Thank you for letting us know. You'll be missed." });
    } catch (err) {
      if (err.status === 401) { resetGate(); show("gate"); return; }
      renderInlineError(err.message);
      btn.disabled = false;
    }
  });

  function renderInlineError(msg) {
    const s = $("#saved");
    s.textContent = msg;
    s.classList.add("bad");
  }

  /* ---------------- start ---------------- */
  load();
})();
