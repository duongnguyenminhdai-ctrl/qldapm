const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { compileFunction } = require("node:vm");

// Load only the selected CommonJS module. Each test supplies all external
// dependencies and its own clock, without mutating require.cache or process.env.
function loadBackend(file, dependencies, globals = {}) {
  const filename = resolve(__dirname, "../../backend/src", file);
  const source = readFileSync(filename, "utf8");
  const mod = { exports: {} };
  function load(id) {
    if (!Object.hasOwn(dependencies, id)) {
      throw new Error("Missing test dependency: " + id);
    }
    return dependencies[id];
  }
  const params = { module: mod, exports: mod.exports, require: load, process: { env: {} }, ...globals };
  compileFunction(source, Object.keys(params), { filename })(...Object.values(params));
  return mod.exports;
}

async function invoke(handler, req) {
  const res = {
    statusCode: 200,
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; },
  };
  await handler(req, res, error => { throw error; });
  if (res.body === undefined) throw new Error("Missing JSON response");
  return res;
}

module.exports = { loadBackend, invoke };
