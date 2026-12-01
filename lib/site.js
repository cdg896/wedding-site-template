// Loads the client's settings from sites/<SITE>/site.js. Each Vercel project sets SITE to its folder name.
const path = require("path");

const slug = String(process.env.SITE || "demo").replace(/[^a-z0-9-]/gi, "");
const site = require(path.join(__dirname, "..", "sites", slug, "site.js"));

module.exports = { slug, ...site };
