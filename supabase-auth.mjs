const ACCESS_COOKIE = "matchlight_access";
const REFRESH_COOKIE = "matchlight_refresh";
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

function setSessionCookies(request, response, session) {
  const settings = cookieSettings(request);
  const expiresIn = Math.max(60, Math.min(Number(session.expires_in) || 3600, 86_400));
  response.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=${encodeURIComponent(session.access_token)}; ${settings}; Max-Age=${expiresIn}`,
    `${REFRESH_COOKIE}=${encodeURIComponent(session.refresh_token)}; ${settings}; Max-Age=31536000`
  ]);
}

function clearSessionCookies(request, response) {
  const settings = cookieSettings(request);
  response.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=; ${settings}; Max-Age=0`,
    `${REFRESH_COOKIE}=; ${settings}; Max-Age=0`
  ]);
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

export function createSupabaseAuthHandler({ supabaseUrl, anonKey, fetchImpl = fetch }) {
  const baseUrl = supabaseUrl.replace(/\/+$/, "");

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

  async function getSession(request, response) {
    const accessToken = getCookie(request, ACCESS_COOKIE);
    const refreshToken = getCookie(request, REFRESH_COOKIE);
    if (accessToken) {
      const current = await authRequest("user", { method: "GET", accessToken });
      if (current.response.ok) return { user: current.payload, accessToken };
      if (current.response.status >= 500) {
        throw Object.assign(new Error("Supabase Auth could not verify the session."), { status: 502 });
      }
    }
    if (!refreshToken) {
      clearSessionCookies(request, response);
      return null;
    }
    const refreshed = await authRequest("token?grant_type=refresh_token", {
      body: { refresh_token: refreshToken }
    });
    if (!refreshed.response.ok) {
      if (refreshed.response.status >= 500) {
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
      if (request.method === "POST" && url.pathname === "/api/auth/signup") {
        const payload = await readJson(request);
        const email = typeof payload.email === "string" ? payload.email.trim() : "";
        const password = typeof payload.password === "string" ? payload.password : "";
        if (!email || email.length > 254 || !password || password.length < 6 || password.length > 128) {
          throw Object.assign(new Error("Entre une adresse courriel valide et un mot de passe d’au moins six caractères."), { status: 400 });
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
        const result = await authRequest("token?grant_type=password", { body: { email, password } });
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
