import { createHash, randomBytes } from "node:crypto";
import { createRateLimiter } from "./security.mjs";
import { describeRequest } from "./alerts.mjs";
import { suspiciousEmail, SUSPICIOUS_MESSAGE } from "./email-policy.mjs";

const ACCESS_COOKIE = "matchlight_access";
const REFRESH_COOKIE = "matchlight_refresh";
const VERIFIER_COOKIE = "matchlight_pkce";
const MAX_AUTH_BODY_BYTES = 16_000;

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

function getCookie(request, name) {
  const cookies = request.headers.cookie?.split(";") || [];
  const cookie = cookies.map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!cookie) return "";
  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return "";
  }
}

function cookieSettings(request) {
  const forwardedProtocol = request.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
  const secure = request.socket.encrypted || forwardedProtocol === "https";
  return `Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

function setSessionCookies(request, response, session, extraCookies = []) {
  const settings = cookieSettings(request);
  const expiresIn = Math.max(60, Math.min(Number(session.expires_in) || 3600, 86_400));
  response.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=${encodeURIComponent(session.access_token)}; ${settings}; Max-Age=${expiresIn}`,
    `${REFRESH_COOKIE}=${encodeURIComponent(session.refresh_token)}; ${settings}; Max-Age=31536000`,
    ...extraCookies
  ]);
}

function clearSessionCookies(request, response) {
  const settings = cookieSettings(request);
  response.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=; ${settings}; Max-Age=0`,
    `${REFRESH_COOKIE}=; ${settings}; Max-Age=0`
  ]);
}

function requestOrigin(request, publicUrl = "") {
  // A configured public address wins over headers, which a client can forge.
  if (publicUrl) return publicUrl;
  const forwardedProtocol = request.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
  const protocol = request.socket.encrypted || forwardedProtocol === "https" ? "https" : "http";
  const host = request.headers["x-forwarded-host"]?.split(",")[0]?.trim() || request.headers.host || "localhost";
  return `${protocol}://${host}`;
}

function redirect(response, location, extraCookies = []) {
  response.writeHead(302, {
    Location: location,
    "Cache-Control": "no-store",
    ...(extraCookies.length ? { "Set-Cookie": extraCookies } : {})
  });
  response.end();
}

function authErrorRedirect(response, message, extraCookies = []) {
  redirect(response, `/?auth_error=${encodeURIComponent(message)}`, extraCookies);
}

async function readJson(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_AUTH_BODY_BYTES) {
      throw Object.assign(new Error("Authentication request is too large."), { status: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 });
  }
}

function getErrorMessage(payload, fallback) {
  return payload.msg || payload.message || payload.error_description || payload.error || fallback;
}

export function createSupabaseAuthHandler({ supabaseUrl, anonKey, publicUrl = "", onAlert = () => {}, fetchImpl = fetch }) {
  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const loginAttempts = createRateLimiter({ windowMs: 5 * 60_000, max: 10 });
  const signupAttempts = createRateLimiter({ windowMs: 60 * 60_000, max: 5 });
  const tooMany = (response, limit) => {
    response.setHeader("Retry-After", String(limit.retryAfter));
    return sendJson(response, 429, { error: "Trop de tentatives. Réessaie dans quelques minutes." });
  };

  async function authRequest(path, { method = "POST", body, accessToken } = {}) {
    let response;
    try {
      response = await fetchImpl(`${baseUrl}/auth/v1/${path}`, {
        method,
        headers: {
          apikey: anonKey,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          ...(body ? { "Content-Type": "application/json" } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
    } catch {
      throw Object.assign(new Error("Supabase Auth is temporarily unavailable."), { status: 502 });
    }
    const bodyText = await response.text();
    let payload = {};
    if (bodyText) {
      try {
        payload = JSON.parse(bodyText);
      } catch {
        throw Object.assign(new Error("Supabase Auth returned an unreadable response."), { status: 502 });
      }
    }
    return { response, payload };
  }

  // The game fires many requests at once when it starts. With an expired access cookie, each of them used to
  // refresh with the same refresh token: Supabase rotates it, sees the old one reused and ends the whole session.
  // Now one refresh is shared by every request that carries the same token, and its result is kept briefly so
  // late requests still holding the old cookie reuse it instead of refreshing again.
  const refreshes = new Map();
  const verified = new Map();
  const REFRESH_MEMORY_MS = 60_000;
  const VERIFIED_MEMORY_MS = 20_000;
  const forget = (map, key, delay) => setTimeout(() => map.delete(key), delay).unref?.();

  function refreshOnce(refreshToken) {
    if (!refreshes.has(refreshToken)) {
      const attempt = authRequest("token?grant_type=refresh_token", { body: { refresh_token: refreshToken } });
      refreshes.set(refreshToken, attempt);
      attempt.then(
        (result) => {
          // A failure is not kept: the next request may try again.
          if (!result.response.ok) refreshes.delete(refreshToken);
          else forget(refreshes, refreshToken, REFRESH_MEMORY_MS);
        },
        () => refreshes.delete(refreshToken)
      );
    }
    return refreshes.get(refreshToken);
  }

  // Only an answer that says the token itself is dead may log the player out. A busy or failing Supabase
  // (rate limit, 5xx) never does: the cookies stay and the next request retries.
  const tokenIsDead = (status) => status === 400 || status === 401 || status === 403 || status === 404 || status === 422;

  async function getSession(request, response) {
    const accessToken = getCookie(request, ACCESS_COOKIE);
    const refreshToken = getCookie(request, REFRESH_COOKIE);
    if (accessToken) {
      const known = verified.get(accessToken);
      if (known) return { user: known, accessToken };
      const current = await authRequest("user", { method: "GET", accessToken });
      if (current.response.ok) {
        verified.set(accessToken, current.payload);
        forget(verified, accessToken, VERIFIED_MEMORY_MS);
        return { user: current.payload, accessToken };
      }
      if (current.response.status >= 500 || current.response.status === 429) {
        throw Object.assign(new Error("Supabase Auth could not verify the session."), { status: 502 });
      }
    }
    if (!refreshToken) {
      clearSessionCookies(request, response);
      return null;
    }
    const refreshed = await refreshOnce(refreshToken);
    if (!refreshed.response.ok) {
      if (!tokenIsDead(refreshed.response.status)) {
        throw Object.assign(new Error("Supabase Auth could not refresh the session."), { status: 502 });
      }
      clearSessionCookies(request, response);
      return null;
    }
    if (!refreshed.payload.access_token || !refreshed.payload.refresh_token) {
      throw Object.assign(new Error("Supabase Auth returned an incomplete session."), { status: 502 });
    }
    setSessionCookies(request, response, refreshed.payload);
    return refreshed.payload.user
      ? { user: refreshed.payload.user, accessToken: refreshed.payload.access_token }
      : null;
  }

  return {
    async handle(request, response, url) {
      if (request.method === "GET" && url.pathname === "/api/auth/session") {
        const session = await getSession(request, response);
        return sendJson(response, 200, { authenticated: Boolean(session) });
      }
      if (request.method === "GET" && url.pathname === "/api/auth/google") {
        // Authorization-code flow with PKCE: the verifier never leaves the server and a short-lived cookie.
        const settings = await authRequest("settings", { method: "GET" });
        if (settings.response.ok && settings.payload.external?.google === false) {
          return authErrorRedirect(response, "La connexion Google n’est pas activée sur ce site.");
        }
        const verifier = randomBytes(48).toString("base64url");
        const challenge = createHash("sha256").update(verifier).digest("base64url");
        const authorize = new URL(`${baseUrl}/auth/v1/authorize`);
        authorize.searchParams.set("provider", "google");
        authorize.searchParams.set("redirect_to", `${requestOrigin(request, publicUrl)}/api/auth/callback`);
        authorize.searchParams.set("code_challenge", challenge);
        authorize.searchParams.set("code_challenge_method", "s256");
        return redirect(response, authorize.toString(), [
          `${VERIFIER_COOKIE}=${encodeURIComponent(verifier)}; ${cookieSettings(request)}; Max-Age=600`
        ]);
      }
      if (request.method === "GET" && url.pathname === "/api/auth/callback") {
        const clearVerifier = `${VERIFIER_COOKIE}=; ${cookieSettings(request)}; Max-Age=0`;
        const verifier = getCookie(request, VERIFIER_COOKIE);
        const code = url.searchParams.get("code") || "";
        const providerError = url.searchParams.get("error_description") || url.searchParams.get("error");
        if (providerError) return authErrorRedirect(response, "Connexion Google annulée ou refusée.", [clearVerifier]);
        if (!code || !verifier) {
          return authErrorRedirect(response, "La connexion Google a expiré. Réessaie.", [clearVerifier]);
        }
        const result = await authRequest("token?grant_type=pkce", { body: { auth_code: code, code_verifier: verifier } });
        if (!result.response.ok || !result.payload.access_token || !result.payload.refresh_token) {
          return authErrorRedirect(response, "Connexion Google impossible. Réessaie.", [clearVerifier]);
        }
        setSessionCookies(request, response, result.payload, [clearVerifier]);
        response.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
        return response.end();
      }
      if (request.method === "POST" && url.pathname === "/api/auth/signup") {
        const payload = await readJson(request);
        const email = typeof payload.email === "string" ? payload.email.trim() : "";
        const password = typeof payload.password === "string" ? payload.password : "";
        if (!email || email.length > 254 || !password || password.length < 6 || password.length > 128) {
          throw Object.assign(new Error("Entre une adresse courriel valide et un mot de passe d’au moins six caractères."), { status: 400 });
        }
        const reason = suspiciousEmail(email);
        if (reason) {
          onAlert("signup-suspicious-email", email.toLowerCase(), { ...describeRequest(request), raison: reason });
          return sendJson(response, 400, { error: SUSPICIOUS_MESSAGE });
        }
        const signupLimit = signupAttempts.hit(email.toLowerCase());
        if (signupLimit.limited) {
          onAlert("signup-throttled", email.toLowerCase(), describeRequest(request));
          return tooMany(response, signupLimit);
        }
        const result = await authRequest("signup", { body: { email, password } });
        if (!result.response.ok) {
          return sendJson(response, Math.min(result.response.status, 500), {
            error: getErrorMessage(result.payload, "Impossible de créer le compte.")
          });
        }
        if (result.payload.access_token && result.payload.refresh_token) {
          setSessionCookies(request, response, result.payload);
        }
        return sendJson(response, 201, {
          authenticated: Boolean(result.payload.access_token),
          confirmationRequired: !result.payload.access_token
        });
      }
      if (request.method === "POST" && url.pathname === "/api/auth/login") {
        const payload = await readJson(request);
        const email = typeof payload.email === "string" ? payload.email.trim() : "";
        const password = typeof payload.password === "string" ? payload.password : "";
        if (!email || email.length > 254 || !password || password.length > 128) {
          throw Object.assign(new Error("Adresse courriel ou mot de passe invalide."), { status: 400 });
        }
        const loginKey = email.toLowerCase();
        const loginLimit = loginAttempts.hit(loginKey);
        if (loginLimit.limited) {
          onAlert("login-throttled", loginKey, describeRequest(request));
          return tooMany(response, loginLimit);
        }
        const result = await authRequest("token?grant_type=password", { body: { email, password } });
        if (result.response.ok) loginAttempts.reset(loginKey);
        if (!result.response.ok) {
          return sendJson(response, result.response.status === 400 ? 401 : Math.min(result.response.status, 500), {
            error: getErrorMessage(result.payload, "Connexion impossible.")
          });
        }
        if (!result.payload.access_token || !result.payload.refresh_token) {
          throw Object.assign(new Error("Supabase Auth returned an incomplete session."), { status: 502 });
        }
        setSessionCookies(request, response, result.payload);
        return sendJson(response, 200, { authenticated: true });
      }
      if (request.method === "POST" && url.pathname === "/api/auth/logout") {
        const accessToken = getCookie(request, ACCESS_COOKIE);
        clearSessionCookies(request, response);
        if (accessToken) {
          verified.delete(accessToken);
          const result = await authRequest("logout", { accessToken });
          if (!result.response.ok && result.response.status >= 500) {
            throw Object.assign(new Error("La session locale est fermée, mais Supabase n’a pas confirmé la déconnexion."), { status: 502 });
          }
        }
        return sendJson(response, 200, { authenticated: false });
      }
      return false;
    },
    async user(request, response) {
      return getSession(request, response);
    }
  };
}
