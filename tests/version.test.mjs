import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

async function version(env) {
  const app = createAppServer({ env });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const response = await fetch(`http://127.0.0.1:${app.server.address().port}/api/version`);
  return { response, body: await response.json() };
}

test("the version endpoint tells which commit Render is serving", async () => {
  const { response, body } = await version({ RENDER_GIT_COMMIT: "abc123" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(body, { commit: "abc123" });
});

test("the version endpoint answers null outside Render", async () => {
  assert.deepEqual((await version({})).body, { commit: null });
});
