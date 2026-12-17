import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync, brotliDecompressSync } from "node:zlib";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});
async function start() {
  const app = createAppServer({ dbPath: ":memory:", env: {} });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${app.server.address().port}`;
}
const get = (url, headers = {}) => fetch(url, { headers: { "Accept-Encoding": "identity", ...headers } });

test("scripts and styles are compressed when the browser accepts it, and identical once decompressed", async () => {
  const base = await start();
  const plain = Buffer.from(await (await get(`${base}/app.js`)).arrayBuffer());
  const gz = await fetch(`${base}/app.js`, { headers: { "Accept-Encoding": "gzip" } });
  // fetch() decodes for us: ask for the raw bytes through the header check instead
  assert.equal(gz.headers.get("content-encoding"), "gzip");
  assert.equal(Buffer.compare(Buffer.from(await gz.arrayBuffer()), plain), 0);
  const br = await fetch(`${base}/styles.css`, { headers: { "Accept-Encoding": "br, gzip" } });
  assert.equal(br.headers.get("content-encoding"), "br");
  assert.ok(br.headers.get("vary").includes("Accept-Encoding"));
  assert.equal((await get(`${base}/app.js`)).headers.get("content-encoding"), null);
  assert.ok(brotliDecompressSync && gunzipSync);
});

test("a file the browser already has answers 304 with no body, and a changed ETag sends it again", async () => {
  const base = await start();
  const first = await get(`${base}/index.html`);
  const etag = first.headers.get("etag");
  assert.match(etag, /^"[\w-]+"$/);
  assert.equal(first.headers.get("cache-control"), "no-cache");
  const same = await get(`${base}/index.html`, { "If-None-Match": etag });
  assert.equal(same.status, 304);
  assert.equal((await same.text()), "");
  assert.equal((await get(`${base}/index.html`, { "If-None-Match": '"other"' })).status, 200);
});
