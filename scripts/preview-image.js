// Renders a site's link-preview image: node scripts/preview-image.js <repo root> <slug> (needs Playwright). Writes sites/<slug>/img/preview.png.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [root, slug] = process.argv.slice(2);
  process.env.SITE = slug;
  const site = require(path.join(root, 'sites', slug, 'site.js'));
  const t = site.theme;
  const html = `<html><head><link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital@0;1&family=Jost:wght@500&display=swap" rel="stylesheet"></head>
  <body style="margin:0;width:1200px;height:630px;display:grid;place-items:center;background:${t.paper};font-family:'Playfair Display',Georgia,serif;position:relative;overflow:hidden">
  <div style="position:absolute;left:-120px;top:-160px;width:560px;height:560px;border-radius:50%;background:radial-gradient(closest-side,${t.bloomSea[0]},${t.bloomSea[1]} 50%,transparent);opacity:.55;filter:blur(6px)"></div>
  <div style="position:absolute;right:-140px;bottom:-200px;width:620px;height:620px;border-radius:50%;background:radial-gradient(closest-side,${t.bloomSun[0]},${t.bloomSun[1]} 50%,transparent);opacity:.5;filter:blur(6px)"></div>
  <div style="text-align:center;position:relative">
    <div style="font-style:italic;color:${t.sea};font-size:44px">you're invited</div>
    <div style="color:${t.ink};font-size:120px;line-height:1.1">${site.couple.names.replace('&','&amp;')}</div>
    <div style="font-family:Jost,sans-serif;letter-spacing:.3em;text-transform:uppercase;color:${t.muted};font-size:26px;margin-top:18px">${site.place} · ${site.dateLabel}</div>
  </div></body></html>`;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(html, { waitUntil: 'networkidle' });
  await p.screenshot({ path: path.join(root, 'sites', slug, 'img', 'preview.png') });
  await b.close();
})();
