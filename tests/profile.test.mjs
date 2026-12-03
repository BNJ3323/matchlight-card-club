import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function start(rpcAnswer) {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    const name = url.split("/rpc/")[1];
    calls.push({ name, body: options.body ? JSON.parse(options.body) : null });
    return rpcAnswer(name, calls.at(-1).body);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key" },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const headers = { Cookie: `matchlight_access=${access}`, "Content-Type": "application/json" };
  return { baseUrl, headers, calls };
}

test("the profile tells whether the pseudo was confirmed", async () => {
  const { baseUrl, headers } = await start(() => json({ name: "Club de joueur", confirmed: false, emailName: "joueur" }));
  assert.deepEqual(await (await fetch(`${baseUrl}/api/profile`, { headers })).json(), { name: "Club de joueur", confirmed: false, emailName: "joueur" });
});

test("a pseudo is sent as typed, or as 'keep the start of the e-mail'", async () => {
  const { baseUrl, headers, calls } = await start(() => json({ name: "ok", confirmed: true, emailName: "joueur" }));
  await fetch(`${baseUrl}/api/profile`, { method: "POST", headers, body: JSON.stringify({ name: "Les Aigles" }) });
  await fetch(`${baseUrl}/api/profile`, { method: "POST", headers, body: JSON.stringify({ keepEmail: true, name: "ignoré" }) });
  assert.deepEqual(calls.map((call) => call.body), [
    { p_name: "Les Aigles", p_keep_email: false },
    { p_name: null, p_keep_email: true }
  ]);
});

test("a refused or taken pseudo comes back with its message", async () => {
  const failure = (code, message) => new Response(JSON.stringify({ code, message }), { status: 400, headers: { "Content-Type": "application/json" } });
  let next = failure("22023", "Le pseudo doit faire de 3 à 20 caractères.");
  const { baseUrl, headers } = await start(() => next);
  const invalid = await fetch(`${baseUrl}/api/profile`, { method: "POST", headers, body: JSON.stringify({ name: "x" }) });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /3 à 20 caractères/);
  next = failure("P0001", "Ce pseudo est déjà pris.");
  const taken = await fetch(`${baseUrl}/api/profile`, { method: "POST", headers, body: JSON.stringify({ name: "Doublon" }) });
  assert.equal(taken.status, 409);
  assert.match((await taken.json()).error, /déjà pris/);
});

test("the profile needs a session", async () => {
  const { baseUrl } = await start(() => json({}));
  assert.equal((await fetch(`${baseUrl}/api/profile`)).status, 401);
});
