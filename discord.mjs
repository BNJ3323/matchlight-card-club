// Discord: every club is linked to a Discord account (OAuth "identify"), so players can be pinged
// in a channel (webhook) when someone challenges them or when their league match is about to start.
// Nothing here is active until DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET are set.
import { randomBytes } from "node:crypto";

const STATE_COOKIE = "matchlight_discord_state";
const API = "https://discord.com/api/v10";
const LEAGUE_CHECK_MS = 30_000;

function getCookie(request, name) {
  const part = (request.headers.cookie?.split(";") || []).map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
}

function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

export function createDiscord({ env = {}, supabaseUrl, anonKey, serviceRoleKey = "", publicUrl = "", fetchImpl = fetch, onAlert = () => {} }) {
  const clientId = env.DISCORD_CLIENT_ID || "";
  const clientSecret = env.DISCORD_CLIENT_SECRET || "";
  // Friendlies go to DISCORD_WEBHOOK_PINGS, league kick-offs to DISCORD_WEBHOOK_LEAGUE (same channel if unset).
  const webhook = env.DISCORD_WEBHOOK_PINGS || "";
  const leagueWebhook = env.DISCORD_WEBHOOK_LEAGUE || webhook;
  const enabled = Boolean(clientId && clientSecret);
  const base = supabaseUrl.replace(/\/+$/, "");
  const linkedUsers = new Set(); // a link is never removed, so "linked" can be remembered

  async function rpc(name, payload, { accessToken, serviceRole = false } = {}) {
    const key = serviceRole ? serviceRoleKey : anonKey;
    const headers = { apikey: key, "Content-Type": "application/json" };
    if (!serviceRole || serviceRoleKey.startsWith("eyJ")) headers.Authorization = `Bearer ${serviceRole ? serviceRoleKey : accessToken}`;
    const response = await fetchImpl(`${base}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(payload) });
    const text = await response.text();
    const result = text ? JSON.parse(text) : {};
    if (!response.ok) throw Object.assign(new Error(result?.message || "Supabase error"), { status: response.status >= 500 ? 502 : 400 });
    return result;
  }

  async function status(user, accessToken) {
    if (linkedUsers.has(user.id)) return { linked: true };
    const result = await rpc("matchlight_discord_status", {}, { accessToken });
    if (result.linked) linkedUsers.add(user.id);
    return result;
  }

  const origin = (request) => {
    if (publicUrl) return publicUrl;
    const proto = request.headers["x-forwarded-proto"]?.split(",")[0]?.trim() === "https" || request.socket.encrypted ? "https" : "http";
    return `${proto}://${request.headers["x-forwarded-host"]?.split(",")[0]?.trim() || request.headers.host || "localhost"}`;
  };
  const secureFlag = (request) => (origin(request).startsWith("https") ? "; Secure" : "");

  function redirect(response, location, cookies = []) {
    response.writeHead(302, { Location: location, "Cache-Control": "no-store", ...(cookies.length ? { "Set-Cookie": cookies } : {}) });
    response.end();
  }

  async function exchange(request, code) {
    const token = await fetchImpl(`${API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code",
        code, redirect_uri: `${origin(request)}/api/discord/callback`
      })
    });
    if (!token.ok) throw new Error("Discord a refusé le code.");
    const { access_token: accessToken } = await token.json();
    const me = await fetchImpl(`${API}/users/@me`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!me.ok) throw new Error("Impossible de lire ton compte Discord.");
    const profile = await me.json();
    return { id: String(profile.id), username: profile.global_name || profile.username || "Discord" };
  }

  // Returns true when the request was answered here.
  async function handle(request, response, url, user, accessToken) {
    if (!enabled) return false;
    if (url.pathname === "/api/discord/status" && request.method === "GET") {
      const result = await status(user, accessToken);
      json(response, 200, { enabled: true, linked: Boolean(result.linked), username: result.username || null });
      return true;
    }
    if (url.pathname === "/api/discord/login" && request.method === "GET") {
      const state = randomBytes(16).toString("hex");
      const authorize = new URL("https://discord.com/oauth2/authorize");
      authorize.searchParams.set("client_id", clientId);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("scope", "identify");
      authorize.searchParams.set("redirect_uri", `${origin(request)}/api/discord/callback`);
      authorize.searchParams.set("state", state);
      redirect(response, authorize.toString(), [`${STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secureFlag(request)}`]);
      return true;
    }
    if (url.pathname === "/api/discord/callback" && request.method === "GET") {
      const clear = `${STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag(request)}`;
      const expected = getCookie(request, STATE_COOKIE);
      const code = url.searchParams.get("code");
      if (!expected || url.searchParams.get("state") !== expected || !code) {
        redirect(response, "/?discord=error", [clear]);
        return true;
      }
      try {
        const profile = await exchange(request, code);
        await rpc("matchlight_discord_link", { p_discord_id: profile.id, p_username: profile.username }, { accessToken });
        linkedUsers.add(user.id);
        redirect(response, "/?discord=linked", [clear]);
      } catch (error) {
        const taken = /déjà lié/.test(error.message);
        redirect(response, `/?discord=${taken ? "taken" : "error"}`, [clear]);
      }
      return true;
    }
    // Everything else needs a linked account.
    if (!(await status(user, accessToken)).linked) {
      json(response, 403, { error: "Lie ton compte Discord pour continuer.", code: "discord_required" });
      return true;
    }
    return false;
  }

  async function post(content, users, target = webhook) {
    if (!target || !content) return;
    try {
      await fetchImpl(target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, allowed_mentions: { users: users.filter(Boolean) } })
      });
    } catch (error) {
      onAlert("discord-ping", "discord", { erreur: error.message });
    }
  }

  const mention = (id, name) => (id ? `<@${id}>` : `**${name}**`);

  // Called once a friendly is created ("challenged") or accepted ("accepted").
  async function notifyFriendly(matchId, kind) {
    if (!enabled || !webhook || !serviceRoleKey || !matchId) return;
    try {
      const m = await rpc("matchlight_discord_friendly", { p_match: matchId }, { serviceRole: true });
      if (!m) return;
      if (kind === "challenged") {
        await post(`⚽ ${mention(m.opponentDiscord, m.opponentName)}, **${m.challengerName}** te défie en match amical ! Ouvre Matchlight → Amis pour répondre.`, [m.opponentDiscord]);
      } else if (kind === "accepted") {
        await post(`🔥 ${mention(m.challengerDiscord, m.challengerName)}, **${m.opponentName}** a accepté ton défi : le match amical commence !`, [m.challengerDiscord]);
      }
    } catch (error) {
      onAlert("discord-ping", "discord", { erreur: error.message });
    }
  }

  async function announceLeague() {
    const due = await rpc("matchlight_discord_due_league", {}, { serviceRole: true });
    for (const match of due) {
      await post(
        `🏟️ Journée ${match.round} : ${mention(match.homeDiscord, match.homeName)} contre ${mention(match.awayDiscord, match.awayName)} — coup d’envoi dans quelques minutes !`,
        [match.homeDiscord, match.awayDiscord],
        leagueWebhook
      );
    }
  }

  // Checks every 30 seconds for league matches that are about to start.
  function startLeagueWatch() {
    if (!enabled || !leagueWebhook || !serviceRoleKey) return () => {};
    const timer = setInterval(() => announceLeague().catch((error) => onAlert("discord-ping", "discord", { erreur: error.message })), LEAGUE_CHECK_MS);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  return { enabled, handle, notifyFriendly, startLeagueWatch, announceLeague };
}
