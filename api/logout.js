const { send, handle } = require("../lib/http");
const session = require("../lib/session");

module.exports = handle(async (req, res) => {
  session.clear(res);
  send(res, 200, { ok: true });
});
