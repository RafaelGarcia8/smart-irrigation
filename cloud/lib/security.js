// lib/security.js: small defensive pieces shared by the whole app, written by hand so the
// project needs no extra packages:
//   securityHeaders  response headers that tell the browser to be strict with our pages
//   rateLimit        refuses a client that sends too many requests to a costly or guessable route
//   clientIp         the caller's address, for rate limiting

// Sent with every response. The site loads only its own files (no CDN, no inline scripts), so
// the Content-Security-Policy can be strict: an injected <script> or an outside file won't run.
//   default-src 'self'       scripts, styles, fetch() calls and fonts only from this site
//   img-src 'self' data:     plus the small SVG mark that style.css embeds as a data: URL
//   object-src 'none'        no plugins
//   base-uri / form-action   an injected <base> or <form> can't redirect links or form posts
//   frame-ancestors 'none'   no other site may show ours in a frame (stops clickjacking)
const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

function securityHeaders(req, res, next) {
  res.set("Content-Security-Policy", CSP);
  res.set("X-Content-Type-Options", "nosniff");          // don't guess a file's type from its content
  res.set("X-Frame-Options", "DENY");                    // same as frame-ancestors, for older browsers
  res.set("Referrer-Policy", "no-referrer");             // don't tell other sites which page a link came from
  res.set("Strict-Transport-Security", "max-age=31536000");   // browsers keep using HTTPS for this host
  res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");   // features the site never uses
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");      // never cache account or room data
  next();
}

// The caller's IP address. Behind API Gateway the real address is the LAST entry of
// X-Forwarded-For (the gateway appends it); earlier entries are sent by the client and could be
// faked, so they are ignored. Locally there is no such header and the socket address is used.
function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  return forwarded.length ? forwarded[forwarded.length - 1] : (req.socket && req.socket.remoteAddress) || "unknown";
}

// Returns middleware that allows `max` requests per `windowMs` for each key, then answers 429
// with a Retry-After header until the window ends.
//   keyOf(req)  what to count by: the caller's IP for login, the username for the assistant
// The counts live in this process's memory. On AWS Lambda each running copy of the function
// counts separately and a new copy starts from zero, so this slows down guessing and runaway
// use rather than being an exact limit. An exact one would need a shared store (for example a
// DynamoDB table) or a limit set on the API Gateway route.
function rateLimit(max, windowMs, keyOf) {
  const hits = new Map();   // key → { count, resetAt }
  return function (req, res, next) {
    const now = Date.now();
    if (hits.size > 5000) {   // keep memory bounded: drop the windows that have ended
      hits.forEach(function (h, k) { if (h.resetAt <= now) hits.delete(k); });
    }
    const key = keyOf(req);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      const wait = Math.ceil((entry.resetAt - now) / 1000);
      res.set("Retry-After", String(wait));
      return res.status(429).json({ error: "Too many requests. Try again in " + Math.ceil(wait / 60) + " minute(s)." });
    }
    next();
  };
}

module.exports = { securityHeaders, rateLimit, clientIp };
