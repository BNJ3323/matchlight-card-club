// Shared hardening helpers: response headers, same-origin check and a small in-memory rate limiter.

// The pages load only their own scripts and styles. Inline style attributes are used by the card
// markup, so styles allow 'unsafe-inline'; scripts do not. Player photos come from Supabase Storage.
export function securityHeaders({ supabaseUrl = "", secure = false } = {}) {
  const imageSources = ["'self'", "data:", "blob:", supabaseUrl].filter(Boolean).join(" ");
  const headers = {
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      `img-src ${imageSources}`,
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join("; "),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin"
  };
  if (secure) headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  return headers;
}

export function isSecureRequest(request) {
  const forwardedProtocol = request.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
  return Boolean(request.socket?.encrypted) || forwardedProtocol === "https";
}

// Browsers send Origin on cross-site writes. A write whose Origin names another host is refused;
// requests without an Origin (scripts, curl, same-origin GETs) are left alone.
export function isSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  const host = request.headers["x-forwarded-host"]?.split(",")[0]?.trim() || request.headers.host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

// Fixed-window counter per key. Keys are account ids or e-mail addresses, never client IPs, because
// behind a proxy the IP is not reliable enough to avoid blocking everyone at once.
export function createRateLimiter({ windowMs, max, now = Date.now }) {
  const buckets = new Map();
  let lastSweep = now();
  return {
    hit(key) {
      const time = now();
      if (time - lastSweep > windowMs) {
        for (const [bucketKey, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(bucketKey);
        lastSweep = time;
      }
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= time) {
        bucket = { count: 0, resetAt: time + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return { limited: bucket.count > max, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - time) / 1000)) };
    },
    // A successful sign-in forgives earlier failed attempts for that key.
    reset(key) { buckets.delete(key); },
    get size() { return buckets.size; }
  };
}
