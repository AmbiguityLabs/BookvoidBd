/**
 * PDFGate v5.1.0 (Cloudflare Worker) — e-bookBd
 * Strict Headless PDF Backend:
 * - NO Cloudflare Edge Cache (Direct Device Caching + optional R2 hot tier)
 * - 500 MB max upload + Resumable Multipart Upload (UPLOAD_TTL_SEC)
 * - Resumable Download (DL_TTL_SEC + unified sha256 ETag + If-Range)
 * - Strict read-only byte-range streaming (anti-bypass for frontend UI + Ad layers)
 * - Moderation, quotas, cover uploads, owner visibility/delete, reading progress, and guest embed tickets
 */

const DEFAULTS = {
  HF_REPO: "mdmahbub2024/e-bookBd",
  ALLOW_ANON: "false",
  ALLOWED_ORIGINS: "*",
  SUPABASE_URL: "https://msuetondmaoivismldpy.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1zdWV0b25kbWFvaXZpc21sZHB5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5MTgwODMsImV4cCI6MjEwODQ5NDA4M30.WfZtHf2N6mV7uGnXQIVWRbSjK4jEcgPN_z_TrNgMpWo",
};

const LFS = "application/vnd.git-lfs+json";
const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enc = new TextEncoder();
const r2Warming = new Set();
const r2Cooldown = new Map();
const hmacKeyCache = new Map();
const authCache = new Map();
const authInflight = new Map();
const hfConfInflight = new Map();
const hfSignedCache = new Map();
const hfResolveInflight = new Map();
const approvedBookCache = new Map();
const jwksKeyCache = new Map();
let jwksInflight = null;

const AUTH_CACHE_MS = 60 * 1000;
const HF_SIGNED_TTL_MS = 4 * 60 * 1000;
const R2_FAIL_COOLDOWN_MS = 10 * 60 * 1000;
const APPROVED_CACHE_MS = 60 * 1000;

function cacheSet(map, key, val, max = 500) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= max) map.delete(map.keys().next().value);
  map.set(key, val);
}

class HttpError extends Error {
  constructor(code, detail) {
    super(detail);
    this.code = code;
    this.detail = detail;
  }
}

const J = (code, body, h = {}) =>
  new Response(JSON.stringify(body), {
    status: code,
    headers: { "Content-Type": "application/json", ...h },
  });

const limitEnv = (v, def) => {
  const t = String(v ?? "").trim().toLowerCase();
  if (t === "0" || t === "unlimited") return Infinity;
  const n = parseInt(t);
  return n > 0 ? n : def;
};

function conf(env) {
  const dc = parseInt(env.DEVICE_CACHE_SEC);
  return {
    ep: (env.HF_ENDPOINT || "https://huggingface.co").replace(/\/+$/, ""),
    repo: env.HF_REPO || DEFAULTS.HF_REPO,
    token: env.HF_TOKEN,
    maxBytes: (parseInt(env.MAX_UPLOAD_MB) || 500) * 1024 * 1024,
    strictEOF: (env.STRICT_EOF || "true").toLowerCase() === "true",
    origins: (env.ALLOWED_ORIGINS || "*").split(",").map((s) => s.trim()).filter(Boolean),
    allowAnon: (env.ALLOW_ANON || "false").toLowerCase() === "true",
    sessionSec: parseInt(env.UPLOAD_TTL_SEC) || 6 * 3600,
    proxyMax: (parseInt(env.PROXY_MAX_MB) || 95) * 1024 * 1024,
    dlSec: parseInt(env.DL_TTL_SEC) || 12 * 3600,
    readSec: parseInt(env.READ_TTL_SEC) || 2 * 3600,
    devCacheSec: Number.isFinite(dc) && dc >= 0 ? dc : 7 * 24 * 3600,
    readStrict: String(env.READ_STRICT_RANGE || "on").toLowerCase() !== "off",
    readMaxChunk: Math.max(1, parseInt(env.READ_CHUNK_MB) || 2) * 1024 * 1024,
    dlPerDay: limitEnv(env.DL_PER_DAY, 30),
    viewPerDay: limitEnv(env.VIEW_PER_DAY, 100),
    upHour: parseInt(env.UPLOADS_PER_HOUR) || 100,
    upDay: parseInt(env.UPLOADS_PER_DAY) || 1000,
    upUserDay: parseInt(env.UPLOADS_PER_USER_DAY) || 20,
    r2MaxBytes: Math.max(1, parseInt(env.R2_MAX_MB) || 100) * 1024 * 1024,
    r2Promote: Number.isFinite(parseInt(env.R2_PROMOTE_HITS)) && parseInt(env.R2_PROMOTE_HITS) >= 0 ? parseInt(env.R2_PROMOTE_HITS) : 5,
    r2IdleDays: parseInt(env.R2_IDLE_DAYS) > 0 ? parseInt(env.R2_IDLE_DAYS) : 30,
  };
}

// ───────── HMAC-SHA256 Token Helpers ─────────
const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const unb64u = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const hmacKey = (secret, usage) => {
  const k = `${secret}|${usage.join(",")}`;
  let p = hmacKeyCache.get(k);
  if (!p) {
    p = crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      usage
    );
    cacheSet(hmacKeyCache, k, p, 32);
  }
  return p;
};

async function sign(env, payload) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(env.SIGN_KEY, ["sign"]),
    enc.encode(body)
  );
  return body + "." + b64u(sig);
}

async function unsign(env, tok) {
  const [body, sig] = String(tok || "").split(".");
  if (!body || !sig) throw new HttpError(400, "সেশন টোকেন ভুল");
  let ok = false;
  try {
    ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(env.SIGN_KEY, ["verify"]),
      unb64u(sig),
      enc.encode(body)
    );
  } catch {}
  if (!ok) throw new HttpError(400, "সেশন টোকেন ভুল");
  const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
  if (Date.now() / 1000 > p.exp) throw new HttpError(410, "সেশনের মেয়াদ শেষ, আবার শুরু করুন");
  return p;
}

// ───────── Upload-part tickets (fallback proxy authorisation) ─────────
async function partSigner(env) {
  const key = await hmacKey(env.SIGN_KEY, ["sign"]);
  return async (url, exp) => b64u(await crypto.subtle.sign("HMAC", key, enc.encode(`part|${exp}|${url}`)));
}

const HOP_HEADERS = new Set([
  "host", "content-length", "connection", "transfer-encoding", "keep-alive", "upgrade", "te", "trailer",
  "expect", "origin", "referer", "cookie", "user-agent", "accept-encoding",
]);

// ───────── Authentication ─────────
function parseJwtParts(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  try {
    const hdr = JSON.parse(new TextDecoder().decode(unb64u(parts[0])));
    const pl = JSON.parse(new TextDecoder().decode(unb64u(parts[1])));
    return { hdr, pl, signingInput: parts[0] + "." + parts[1], sig: parts[2] };
  } catch {
    return null;
  }
}

async function authUser(req, env, c) {
  if (c.allowAnon && !(req.headers.get("Authorization") || "").startsWith("Bearer ")) return "anon";
  if (!env.SUPABASE_URL) {
    if (c.allowAnon) return "anon";
    throw new HttpError(500, "সার্ভার কনফিগ অসম্পূর্ণ (SUPABASE_URL)");
  }
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new HttpError(401, "লগইন করুন");
  const jwt = auth.slice(7).trim();
  const parsed = parseJwtParts(jwt);
  const nowSec = Math.floor(Date.now() / 1000);
  if (parsed && parsed.pl && typeof parsed.pl.exp === "number" && parsed.pl.exp <= nowSec) {
    throw new HttpError(401, "লগইন মেয়াদোত্তীর্ণ বা ভুল");
  }

  // Optional zero-network local HS256 verification if SUPABASE_JWT_SECRET is provided
  if (env.SUPABASE_JWT_SECRET && parsed && parsed.hdr && parsed.hdr.alg === "HS256" && parsed.pl && parsed.pl.sub) {
    let ok = false;
    try {
      ok = await crypto.subtle.verify(
        "HMAC",
        await hmacKey(env.SUPABASE_JWT_SECRET, ["verify"]),
        unb64u(parsed.sig),
        enc.encode(parsed.signingInput)
      );
    } catch {}
    if (!ok) throw new HttpError(401, "লগইন মেয়াদোত্তীর্ণ বা ভুল");
    return String(parsed.pl.sub);
  }

  // Auto JWKS local verification for ES256 / RS256 Supabase projects
  if (parsed && parsed.hdr && (parsed.hdr.alg === "ES256" || parsed.hdr.alg === "RS256") && parsed.pl && parsed.pl.sub) {
    try {
      const kid = parsed.hdr.kid || parsed.hdr.alg;
      let keyEntry = jwksKeyCache.get(kid);
      if (!keyEntry || keyEntry.until <= Date.now()) {
        if (!jwksInflight) {
          jwksInflight = (async () => {
            const jr = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/auth/v1/.well-known/jwks.json");
            if (!jr.ok) return null;
            const body = await jr.json();
            const keys = Array.isArray(body && body.keys) ? body.keys : [];
            const until = Date.now() + 10 * 60 * 1000;
            for (const jwk of keys) {
              const alg = jwk.kty === "EC" ? { name: "ECDSA", namedCurve: jwk.crv || "P-256" } : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
              const k = await crypto.subtle.importKey("jwk", jwk, alg, false, ["verify"]).catch(() => null);
              if (k) cacheSet(jwksKeyCache, jwk.kid || (jwk.kty === "EC" ? "ES256" : "RS256"), { key: k, kty: jwk.kty, until }, 32);
            }
            return true;
          })().finally(() => { jwksInflight = null; });
        }
        await jwksInflight;
        keyEntry = jwksKeyCache.get(kid) || jwksKeyCache.get(parsed.hdr.alg);
      }
      if (keyEntry && keyEntry.key) {
        const verifyAlg = parsed.hdr.alg === "ES256"
          ? { name: "ECDSA", hash: "SHA-256" }
          : { name: "RSASSA-PKCS1-v1_5" };
        const ok = await crypto.subtle.verify(verifyAlg, keyEntry.key, unb64u(parsed.sig), enc.encode(parsed.signingInput)).catch(() => false);
        if (!ok) throw new HttpError(401, "লগইন মেয়াদোত্তীর্ণ বা ভুল");
        return String(parsed.pl.sub);
      }
    } catch (e) {
      if (e instanceof HttpError) throw e;
    }
  }

  const th = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(jwt))))
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  const hit = authCache.get(th);
  if (hit && hit.until > Date.now()) return hit.uid;

  let inflight = authInflight.get(th);
  if (!inflight) {
    inflight = (async () => {
      const r = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/auth/v1/user", {
        headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY || DEFAULTS.SUPABASE_ANON_KEY },
      });
      if (!r.ok) throw new HttpError(401, "লগইন মেয়াদোত্তীর্ণ বা ভুল");
      const u = await r.json();
      if (!u.id) throw new HttpError(401, "লগইন ভুল");
      const expMs = parsed && parsed.pl && typeof parsed.pl.exp === "number"
        ? parsed.pl.exp * 1000
        : Date.now() + AUTH_CACHE_MS;
      cacheSet(authCache, th, { uid: u.id, until: Math.min(Date.now() + AUTH_CACHE_MS, expMs) }, 1000);
      return u.id;
    })().finally(() => authInflight.delete(th));
    authInflight.set(th, inflight);
  }
  return inflight;
}

// ───────── Supabase REST (service_role) ─────────
async function sb(env, path, init = {}) {
  const key = env.SUPABASE_SERVICE_KEY;
  return fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function sbGet(env, path) {
  const r = await sb(env, path);
  if (!r.ok) throw new Error(`Supabase ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// ───────── Multi-account Hugging Face storage ─────────
const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const GIB = 1024 ** 3;
const TOKEN_CACHE_MS = 5 * 60 * 1000;
const tokenCache = new Map();

async function tokKey(env, usage) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("hf-token|" + (env.TOKEN_KEY || env.SIGN_KEY)));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, usage);
}

async function encryptToken(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokKey(env, ["encrypt"]), enc.encode(token));
  return "v1." + b64u(iv) + "." + b64u(ct);
}

async function decryptToken(env, s) {
  const [v, iv, ct] = String(s || "").split(".");
  if (v !== "v1" || !iv || !ct) throw new Error("token_enc ফরম্যাট ভুল");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, await tokKey(env, ["decrypt"]), unb64u(ct));
  return new TextDecoder().decode(pt);
}

async function hfConfFor(env, c, repo) {
  repo = repo || c.repo;
  if (!REPO_RE.test(repo)) throw new HttpError(400, "স্টোরেজ রেপো ভুল");
  const hit = tokenCache.get(repo);
  if (hit && hit.until > Date.now()) return { ...c, repo, token: hit.token };
  let p = hfConfInflight.get(repo);
  if (!p) {
    p = (async () => {
      let row = null, qerr = false;
      const kvKey = "hf:" + repo;
      if (env.KV) {
        try {
          const kvEnc = await env.KV.get(kvKey);
          if (kvEnc) row = { token_enc: kvEnc };
        } catch {}
      }
      if (!row) {
        try {
          [row] = await sbGet(env, `hf_accounts?repo=eq.${encodeURIComponent(repo)}&select=token_enc&limit=1`);
          if (row && row.token_enc && env.KV) {
            env.KV.put(kvKey, row.token_enc, { expirationTtl: 3600 }).catch(() => {});
          }
        } catch (e) {
          qerr = true;
          console.log("hf_accounts পড়া যায়নি:", String(e).slice(0, 150));
        }
      }
      let token = null;
      if (row) token = await decryptToken(env, row.token_enc);
      else if (repo === c.repo && c.token) token = c.token;
      else if (qerr) throw new Error("hf_accounts পড়া যায়নি");
      if (!token) throw new HttpError(404, "এই বইয়ের স্টোরেজ অ্যাকাউন্ট নিবন্ধিত নেই");
      cacheSet(tokenCache, repo, { token, until: Date.now() + TOKEN_CACHE_MS }, 100);
      return token;
    })().finally(() => hfConfInflight.delete(repo));
    hfConfInflight.set(repo, p);
  }
  return { ...c, repo, token: await p };
}

async function pickAccount(env, c, size) {
  let rows = [];
  try {
    rows = await sbGet(env, "hf_accounts?active=eq.true&select=repo,used_bytes,capacity_bytes");
  } catch (e) {
    console.log("hf_accounts তালিকা পড়া যায়নি, পুরনো অ্যাকাউন্ট ব্যবহার হচ্ছে:", String(e).slice(0, 150));
  }
  if (!rows.length) return c.repo;
  const free = (r) => Number(r.capacity_bytes) - Number(r.used_bytes);
  const best = rows.filter((r) => free(r) >= size).sort((a, b) => free(b) - free(a))[0];
  if (!best) throw new HttpError(503, "স্টোরেজ এখন ভরে গেছে, অ্যাডমিনের সাথে যোগাযোগ করুন");
  return best.repo;
}

async function adminOnly(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`);
  if (!me || me.banned || me.role !== "admin") throw new HttpError(403, "শুধু অ্যাডমিন");
  return uid;
}

async function verifyHfAccount(c, repo, token) {
  const acc = { ...c, repo, token };
  const who = await hfFetch(acc, `${c.ep}/api/whoami-v2`);
  if (!who.ok) {
    await who.arrayBuffer().catch(() => {});
    throw new HttpError(400, "HF টোকেন ভুল বা মেয়াদোত্তীর্ণ");
  }
  const me = await who.json().catch(() => ({}));
  const [ns, name] = repo.split("/");
  const r = await hfFetch(acc, `${c.ep}/api/datasets/${repo}`);
  await r.arrayBuffer().catch(() => {});
  if (r.status === 404) {
    const body = { type: "dataset", name, private: true };
    if (me.name && me.name !== ns) body.organization = ns;
    const mk = await hfFetch(acc, `${c.ep}/api/repos/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const t = await mk.text().catch(() => "");
    if (!mk.ok && mk.status !== 409) {
      console.log("HF repo create ব্যর্থ", mk.status, t.slice(0, 200));
      throw new HttpError(400, `ডেটাসেট বানানো যায়নি (${mk.status})`);
    }
  } else if (!r.ok) {
    throw new HttpError(400, `ডেটাসেটে অ্যাক্সেস নেই (${r.status})`);
  }
  const probe = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode("probe"))))
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  try {
    await lfsBatch(acc, probe, 5);
  } catch (e) {
    console.log("write probe ব্যর্থ", String(e).slice(0, 200));
    throw new HttpError(400, "টোকেনে এই ডেটাসেটে লেখার (Write) অনুমতি নেই");
  }
}

async function hfAccountList(req, env, c) {
  await adminOnly(req, env, c);
  const rows = await sbGet(env, "hf_accounts?select=repo,label,used_bytes,capacity_bytes,active,created_at&order=id.asc");
  return J(200, {
    ok: true,
    accounts: rows.map((r) => ({
      ...r,
      used_gb: +(Number(r.used_bytes) / GIB).toFixed(2),
      free_gb: +((Number(r.capacity_bytes) - Number(r.used_bytes)) / GIB).toFixed(2),
    })),
  });
}

async function hfAccountSave(req, env, c) {
  await adminOnly(req, env, c);
  const b = await readJSON(req);
  const repo = String(b.repo || "").trim();
  if (!REPO_RE.test(repo)) throw new HttpError(400, "repo ভুল (username/dataset-নাম)");
  const gb = (v, name, min) => {
    if (v === undefined || v === null) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min) throw new HttpError(400, name + " ভুল");
    return Math.round(n * GIB);
  };
  const patch = {};
  const cap = gb(b.capacity_gb, "capacity_gb", 0.001);
  const used = gb(b.used_gb, "used_gb", 0);
  if (cap !== undefined) patch.capacity_bytes = cap;
  if (used !== undefined) patch.used_bytes = used;
  if (b.label !== undefined) patch.label = clip(b.label, 60);
  if (b.active !== undefined) {
    if (typeof b.active !== "boolean") throw new HttpError(400, "active ভুল");
    patch.active = b.active;
  }
  let row;
  if (b.token !== undefined) {
    const token = String(b.token).trim();
    if (token.length < 10 || token.length > 300 || /\s/.test(token)) throw new HttpError(400, "token ভুল");
    await verifyHfAccount(c, repo, token);
    patch.repo = repo;
    patch.token_enc = await encryptToken(env, token);
    const r = await sb(env, "hf_accounts?on_conflict=repo", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error(`Supabase hf_accounts ${r.status} ${(await r.text()).slice(0, 200)}`);
    row = (await r.json())[0];
  } else {
    if (!Object.keys(patch).length) throw new HttpError(400, "বদলানোর কিছু দেওয়া হয়নি");
    const r = await sb(env, `hf_accounts?repo=eq.${encodeURIComponent(repo)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error(`Supabase hf_accounts ${r.status} ${(await r.text()).slice(0, 200)}`);
    row = (await r.json())[0];
    if (!row) throw new HttpError(404, "এই অ্যাকাউন্ট নিবন্ধিত নেই");
  }
  tokenCache.delete(repo);
  if (env.KV) env.KV.delete("hf:" + repo).catch(() => {});
  return J(200, {
    ok: true,
    repo,
    active: row.active,
    used_gb: +(Number(row.used_bytes) / GIB).toFixed(2),
    capacity_gb: +(Number(row.capacity_bytes) / GIB).toFixed(2),
  });
}

async function findBySha(env, oid) {
  const rows = await sbGet(env, `books?sha256=eq.${oid}&select=id,status&limit=1`);
  return rows[0] || null;
}

async function insertBook(env, c, s, total) {
  const isPrivate = s.uid === "anon" ? false : Boolean(s.meta.is_private);
  const row = {
    title: s.meta.title || s.name.replace(/\.pdf$/i, ""),
    author: s.meta.author || null,
    category: s.cname || s.meta.category || null,
    category_id: s.cid || null,
    description: s.meta.description || null,
    ...(s.meta.cover_url ? { cover_url: s.meta.cover_url } : {}),
    is_private: isPrivate,
    size_bytes: total,
    sha256: s.oid,
    file_url: `${c.ep}/datasets/${c.repo}/resolve/main/${s.path}`,
    source_type: "file",
    status: "pending",
    uploader_id: s.uid === "anon" ? null : s.uid,
    hf_repo: c.repo,
    hf_path: s.path,
    rights_confirmed: true,
  };
  const r = await sb(env, "books", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(row),
  });
  if (r.status === 409) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");
  if (!r.ok) throw new Error(`Supabase insert ${r.status} ${(await r.text()).slice(0, 300)}`);
  const book = (await r.json())[0];
  if (s.tids && s.tids.length) {
    const tr = await sb(env, "book_tags", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(s.tids.map((t) => ({ book_id: book.id, tag_id: t }))),
    });
    if (!tr.ok) console.log("ট্যাগ বসেনি", await tr.text());
  }
  return book;
}

// ───────── Hugging Face LFS & Storage ─────────
async function hfFetch(c, url, init = {}, auth = true) {
  const headers = { ...(init.headers || {}) };
  if (auth && c.token) headers.Authorization = "Bearer " + c.token;
  return fetch(url, { ...init, headers });
}

async function hfJSON(c, url, body, headers, auth = true) {
  const r = await hfFetch(
    c,
    url,
    {
      method: "POST",
      headers: { "Content-Type": LFS, Accept: LFS, ...headers },
      body: JSON.stringify(body),
    },
    auth
  );
  if (!r.ok) throw new Error(`HF ${r.status} ${(await r.text()).slice(0, 300)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function lfsBatch(c, oid, size) {
  const out = await hfJSON(c, `${c.ep}/datasets/${c.repo}.git/info/lfs/objects/batch`, {
    operation: "upload",
    transfers: ["basic", "multipart"],
    objects: [{ oid, size }],
    hash_algo: "sha256",
    ref: { name: "main" },
  });
  const o = out && out.objects && out.objects[0];
  if (!o) throw new Error("HF LFS: খালি রেসপন্স");
  if (o.error) throw new Error(`HF LFS: ${o.error.code} ${o.error.message}`);
  return o;
}

function planFrom(o, size) {
  const up = o.actions && o.actions.upload;
  if (!up) return { plan: { mode: "exists" }, multi: false, completeHref: null };
  const h = up.header || {};
  if (h.chunk_size !== undefined) {
    const chunk = parseInt(h.chunk_size);
    if (!(chunk > 0)) throw new Error("HF LFS: chunk_size ভুল");
    const urls = Object.keys(h)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => a - b)
      .map((k) => String(h[k]));
    const need = Math.ceil(size / chunk);
    if (urls.length < need) throw new Error("HF LFS: পার্টের সংখ্যা অপর্যাপ্ত");
    return { plan: { mode: "multi", chunk, urls: urls.slice(0, need) }, multi: true, completeHref: up.href };
  }
  const headers = {};
  for (const [k, v] of Object.entries(h)) headers[k] = String(v);
  return { plan: { mode: "single", url: up.href, headers }, multi: false, completeHref: null };
}

async function lfsFinish(c, s, etags) {
  if (s.multi) {
    const parts = etags.map((etag, i) => ({ partNumber: i + 1, etag }));
    await hfJSON(c, s.completeHref, { oid: s.oid, parts }, {}, false);
  }
  if (s.verify) await hfJSON(c, s.verify.href, { oid: s.oid, size: s.size }, s.verify.header || {}, false);
}

async function commitOps(c, msg, ...ops) {
  const body =
    [{ key: "header", value: { summary: msg, description: "" } }, ...ops]
      .map((o) => JSON.stringify(o))
      .join("\n") + "\n";
  let last;
  for (let i = 0; i < 6; i++) {
    const r = await hfFetch(c, `${c.ep}/api/datasets/${c.repo}/commit/main`, {
      method: "POST",
      headers: { "Content-Type": "application/x-ndjson" },
      body,
    });
    if (r.ok) {
      await r.arrayBuffer();
      return;
    }
    last = `HF commit ${r.status} ${(await r.text()).slice(0, 200)}`;
    if (r.status === 429) throw new HttpError(429, "সার্ভার এখন ব্যস্ত, কিছুক্ষণ পরে আবার আপলোড করুন");
    if (![409, 412, 429, 500, 502, 503].includes(r.status)) break;
    await new Promise((res) => setTimeout(res, 400 * 2 ** i + Math.random() * 300));
  }
  throw new Error(last);
}

const commitLFS = (c, path, oid, size) =>
  commitOps(c, "add " + path, { key: "lfsFile", value: { path, algo: "sha256", oid, size } });

const deleteFile = (c, path) =>
  commitOps(c, "remove " + path, { key: "deletedFile", value: { path } });

async function readUpTo(resp, n) {
  const reader = resp.body.getReader();
  const chunks = [];
  let got = 0;
  while (got < n) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
  }
  reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(got, n));
  let o = 0;
  for (const ch of chunks) {
    const part = ch.subarray(0, out.length - o);
    out.set(part, o);
    o += part.length;
    if (o >= out.length) break;
  }
  return out;
}

async function peek(c, path) {
  const url = `${c.ep}/datasets/${c.repo}/resolve/main/${path}`;
  const get = async (rng) => {
    const r = await hfFetch(c, url, { headers: { Range: rng } });
    if (r.status !== 200 && r.status !== 206) throw new Error(`HF peek ${r.status}`);
    return { r, b: await readUpTo(r, 1024) };
  };
  const tailP = get("bytes=-1024");
  tailP.catch(() => {});
  const { r, b: head } = await get("bytes=0-1023");
  let total = 0;
  const cr = r.headers.get("Content-Range");
  if (r.status === 206 && cr && cr.includes("/")) total = parseInt(cr.split("/").pop());
  else total = parseInt(r.headers.get("Content-Length") || "0");
  if (!(total > 0)) throw new Error("সাইজ জানা যায়নি");
  if (total <= 1024) return { head, tail: head, total };
  const t = await tailP;
  return { head, tail: t.r.status === 206 ? t.b : null, total };
}

// ───────── Validation Helpers ─────────
const has = (buf, str) => {
  const n = enc.encode(str);
  outer: for (let i = 0; i + n.length <= buf.length; i++) {
    for (let j = 0; j < n.length; j++) if (buf[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
};

function validatePDF(head, tail, strictEOF) {
  if (!has(head.subarray(0, 1024), "%PDF-")) return "এটি PDF ফাইল নয়";
  if (strictEOF && tail && !has(tail, "%%EOF")) return "PDF অসম্পূর্ণ বা নষ্ট (শেষ অংশ পাওয়া যায়নি)";
  return null;
}

const validName = (n) =>
  typeof n === "string" && n.length > 4 && n.length <= 255 && n.toLowerCase().endsWith(".pdf");
const clip = (s, n) => Array.from(String(s ?? "").trim()).slice(0, n).join("");
const safeCoverUrl = (u) => {
  const s = String(u ?? "").trim();
  if (!s || s.length > 500 || /\s/.test(s)) return null;
  try {
    const p = new URL(s);
    return p.protocol === "https:" ? p.href : null;
  } catch {
    return null;
  }
};
const randId = () => b64u(crypto.getRandomValues(new Uint8Array(12))).replace(/[-_]/g, "x");

async function readJSON(req) {
  const t = await req.text();
  if (t.length > 65536) throw new HttpError(413, "অনুরোধ বড়");
  let v;
  try {
    v = JSON.parse(t);
  } catch {
    throw new HttpError(400, "অনুরোধ ভুল");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "অনুরোধ ভুল");
  return v;
}

function normalizeReadRange(rng, maxChunk) {
  if (!rng) return null;
  const m = rng.match(/^bytes=(\d+)-(\d+)$/);
  if (m) {
    const start = Number(m[1]), end = Number(m[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return null;
    const clampedEnd = Math.min(end, start + maxChunk - 1);
    return `bytes=${start}-${clampedEnd}`;
  }
  const open = rng.match(/^bytes=(\d+)-$/);
  if (open) {
    const start = Number(open[1]);
    if (!Number.isSafeInteger(start)) return null;
    return `bytes=${start}-${start + maxChunk - 1}`;
  }
  const suf = rng.match(/^bytes=-(\d+)$/);
  if (suf) {
    const n = Number(suf[1]);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    return `bytes=-${Math.min(n, maxChunk)}`;
  }
  return null;
}

// ───────── Upload budget (site-wide + per-user) ─────────
async function checkUploadBudget(env, c, uid, withUser) {
  const since = (ms) => encodeURIComponent(new Date(Date.now() - ms).toISOString());
  const q = (ms, extra, max) => sbGet(env, `books?created_at=gt.${since(ms)}${extra}&select=id&limit=${max}`);
  const [h, d, u] = await Promise.all([
    q(3600 * 1000, "", c.upHour),
    q(86400 * 1000, "", c.upDay),
    withUser && uid !== "anon" ? q(86400 * 1000, `&uploader_id=eq.${uid}`, c.upUserDay) : null,
  ]);
  if (h.length >= c.upHour) throw new HttpError(429, "এই মুহূর্তে অনেক আপলোড চলছে, ১০-১৫ মিনিট পরে আবার চেষ্টা করুন");
  if (d.length >= c.upDay) throw new HttpError(429, "আজকের মতো আপলোডের সীমা শেষ, কাল আবার চেষ্টা করুন");
  if (u && u.length >= c.upUserDay) throw new HttpError(429, "আপনার দৈনিক আপলোড সীমা শেষ, কাল আবার চেষ্টা করুন");
}

// ───────── App Helpers: /app/config & /me/quota ─────────
function appConfig(env, c) {
  const emb = embedCfg(env);
  return J(
    200,
    {
      ok: true,
      version: "PDFGate v5.1.0",
      max_upload_mb: Math.floor(c.maxBytes / 1048576),
      proxy_max_mb: Math.floor(c.proxyMax / 1048576),
      allow_anon: c.allowAnon,
      edge_cache: false,
      device_cache_sec: c.devCacheSec,
      turnstile_sitekey: env.TURNSTILE_SITEKEY || null,
      turnstile_download: !!env.TURNSTILE_SECRET,
      turnstile_upload: String(env.UPLOAD_TURNSTILE || "off").toLowerCase() === "on" && !!env.TURNSTILE_SECRET,
      resumable: {
        upload_ttl_sec: c.sessionSec,
        download_ttl_sec: c.dlSec,
      },
      read: {
        strict_range: c.readStrict,
        max_chunk_mb: Math.floor(c.readMaxChunk / 1048576),
        ticket_ttl_sec: c.readSec,
      },
      quotas: {
        dl_per_day: Number.isFinite(c.dlPerDay) ? c.dlPerDay : null,
        view_per_day: Number.isFinite(c.viewPerDay) ? c.viewPerDay : null,
        uploads_per_user_day: c.upUserDay,
        max_pending: parseInt(env.MAX_PENDING) || 10,
      },
      embed: { enabled: emb.on, guest_ready: guestReady(env) },
    },
    { "Cache-Control": "public, max-age=60, s-maxage=300" }
  );
}

async function meQuota(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const since = encodeURIComponent(new Date(Date.now() - 86400 * 1000).toISOString());
  const maxPending = parseInt(env.MAX_PENDING) || 10;
  const [[me], pend, ups, dls, views] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`),
    sbGet(env, `books?uploader_id=eq.${uid}&status=eq.pending&select=id&limit=${maxPending}`),
    sbGet(env, `books?uploader_id=eq.${uid}&created_at=gt.${since}&select=id&limit=${c.upUserDay}`),
    countQuota(env, uid, "download", c.dlPerDay),
    countQuota(env, uid, "view", c.viewPerDay),
  ]);
  if (!me) throw new HttpError(404, "প্রোফাইল পাওয়া যায়নি");
  const staff = ["admin", "moderator"].includes(me.role);
  return J(200, {
    ok: true,
    user_id: uid,
    role: me.role,
    banned: !!me.banned,
    unlimited: staff,
    downloads: { used: dls, limit: staff || !Number.isFinite(c.dlPerDay) ? null : c.dlPerDay },
    views: { used: views, limit: staff || !Number.isFinite(c.viewPerDay) ? null : c.viewPerDay },
    uploads: { used: ups.length, limit: staff ? null : c.upUserDay },
    pending: { count: pend.length, limit: staff ? null : maxPending },
  });
}

// ───────── Route: /upload/init ─────────
async function uploadInit(req, env, c) {
  const ip = clientIP(req);
  await rateLimit(env, "RL_IP", ipKey(ip));
  const uid = await authUser(req, env, c);
  if (uid !== "anon") await rateLimit(env, "RL_USER", uid);
  const b = await readJSON(req);
  if (String(env.UPLOAD_TURNSTILE || "off").toLowerCase() === "on") await verifyTurnstile(env, b.turnstile, ip);
  const size = b.size;
  if (!validName(b.name)) throw new HttpError(400, "শুধু .pdf ফাইল গ্রহণযোগ্য");
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "ফাইল খালি বা সাইজ ভুল");
  if (size > c.maxBytes) throw new HttpError(413, `ফাইল সর্বোচ্চ ${Math.floor(c.maxBytes / 1048576)} MB পর্যন্ত`);
  const oid = String(b.sha256 || "").toLowerCase();
  if (!HEX64.test(oid)) throw new HttpError(400, "sha256 ভুল");
  if (b.head) {
    let hb;
    try {
      hb = Uint8Array.from(atob(b.head), (ch) => ch.charCodeAt(0));
    } catch {
      hb = new Uint8Array();
    }
    if (validatePDF(hb, null, false)) throw new HttpError(415, "এটি PDF ফাইল নয়");
  }
  if (b.rights_confirmed !== true) throw new HttpError(400, "আপলোডের অধিকার/কপিরাইট নিশ্চিত করতে হবে");
  if (b.category_id !== undefined && b.category_id !== null) {
    if (!Number.isInteger(b.category_id) || b.category_id <= 0) throw new HttpError(400, "category_id ভুল");
  }
  let tids = [];
  if (b.tag_ids !== undefined && b.tag_ids !== null) {
    if (!Array.isArray(b.tag_ids) || b.tag_ids.length > 5 || !b.tag_ids.every((n) => Number.isInteger(n) && n > 0)) {
      throw new HttpError(400, "tag_ids ভুল (সর্বোচ্চ ৫টি)");
    }
    tids = [...new Set(b.tag_ids)];
  }
  const hasCat = b.category_id !== undefined && b.category_id !== null;
  const maxPending = parseInt(env.MAX_PENDING) || 10;
  const [dup, catRows, tagRows, meRows, pend, acct] = await Promise.all([
    findBySha(env, oid),
    hasCat ? sbGet(env, `categories?id=eq.${b.category_id}&is_active=eq.true&select=id,name&limit=1`) : null,
    tids.length ? sbGet(env, `tags?id=in.(${tids.join(",")})&select=id`) : null,
    uid !== "anon" ? sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`) : null,
    uid !== "anon"
      ? sbGet(env, `books?uploader_id=eq.${uid}&status=eq.pending&select=id&limit=${maxPending}`)
      : null,
    pickAccount(env, c, size),
  ]);

  if (dup) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");

  let cid = null, cname = null;
  if (hasCat) {
    const cat = catRows[0];
    if (!cat) throw new HttpError(400, "ক্যাটাগরি পাওয়া যায়নি");
    cid = cat.id;
    cname = cat.name;
  }
  if (tids.length && tagRows.length !== tids.length) throw new HttpError(400, "কোনো ট্যাগ পাওয়া যায়নি");

  if (uid !== "anon") {
    const me = meRows[0];
    if (me && me.banned) throw new HttpError(403, "আপনার অ্যাকাউন্ট নিষিদ্ধ");
    if (!me || !["admin", "moderator"].includes(me.role)) {
      if (pend.length >= maxPending) throw new HttpError(429, `অনুমোদনের অপেক্ষায় ${maxPending}টি বই আছে; অনুমোদন হলে আবার আপলোড করুন`);
    }
  }

  const staffUp = uid !== "anon" && meRows[0] && ["admin", "moderator"].includes(meRows[0].role);
  await checkUploadBudget(env, c, uid, !staffUp);

  const cr = await hfConfFor(env, c, acct);
  const o = await lfsBatch(cr, oid, size);
  const { plan, multi, completeHref } = planFrom(o, size);
  const id = randId();
  const exp = Math.floor(Date.now() / 1000) + c.sessionSec;

  plan.pexp = exp;
  if (plan.mode === "multi") {
    plan.canProxy = plan.chunk <= c.proxyMax;
    if (plan.canProxy) {
      const signUrl = await partSigner(env);
      plan.psigs = await Promise.all(plan.urls.map((u) => signUrl(u, exp)));
    }
  } else if (plan.mode === "single") {
    plan.canProxy = size <= c.proxyMax;
    if (plan.canProxy) plan.psig = await (await partSigner(env))(plan.url, exp);
  }
  plan.proxyMax = c.proxyMax;

  const coverUrl = safeCoverUrl(b.cover_url);
  const isPrivate = uid !== "anon" && b.is_private === true;

  const session = {
    typ: "up",
    uid,
    hr: acct,
    oid,
    size,
    multi,
    completeHref,
    parts: plan.urls ? plan.urls.length : 0,
    verify: o.actions && o.actions.verify ? { href: o.actions.verify.href, header: o.actions.verify.header || {} } : null,
    cid,
    cname,
    tids,
    path: `pdf/${id.slice(0, 2)}/${id}.pdf`,
    name: clip(b.name, 255),
    meta: {
      title: clip(b.title, 200),
      author: clip(b.author, 100),
      category: clip(b.category, 50),
      description: clip(b.description, 1000),
      ...(coverUrl ? { cover_url: coverUrl } : {}),
      is_private: isPrivate,
    },
    exp,
  };
  return J(200, { token: await sign(env, session), session_exp: exp, plan });
}

// ───────── Route: PUT /upload/part (fallback streaming proxy to storage) ─────────
async function uploadPart(req, env, c) {
  const ip = clientIP(req);
  await rateLimit(env, "RL_IP", ipKey(ip));
  const q = new URL(req.url).searchParams;
  const target = q.get("u") || "";
  const sig = q.get("s") || "";
  const exp = parseInt(q.get("e"));
  if (!target || !sig || !Number.isFinite(exp)) throw new HttpError(400, "অনুরোধ ভুল");
  if (Date.now() / 1000 > exp) throw new HttpError(410, "সেশনের মেয়াদ শেষ, আবার শুরু করুন");

  let ok = false;
  try {
    ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(env.SIGN_KEY, ["verify"]),
      unb64u(sig),
      enc.encode(`part|${exp}|${target}`)
    );
  } catch {}
  if (!ok) throw new HttpError(403, "আপলোড অনুমতি ভুল");

  let t;
  try {
    t = new URL(target);
  } catch {
    throw new HttpError(400, "স্টোরেজ ঠিকানা ভুল");
  }
  if (t.protocol !== "https:") throw new HttpError(400, "স্টোরেজ ঠিকানা ভুল");

  const len = parseInt(req.headers.get("content-length") || "");
  if (!(len > 0)) throw new HttpError(411, "Content-Length প্রয়োজন");
  if (len > c.proxyMax || len > c.maxBytes) {
    throw new HttpError(413, `প্রক্সি দিয়ে একবারে সর্বোচ্চ ${Math.floor(c.proxyMax / 1048576)} MB পাঠানো যায়`);
  }
  if (!req.body) throw new HttpError(400, "খালি অনুরোধ");

  const fh = {};
  const raw = req.headers.get("x-forward-headers");
  if (raw && raw.length <= 8192) {
    try {
      const p = JSON.parse(raw);
      if (p && typeof p === "object" && !Array.isArray(p)) {
        for (const [k, v] of Object.entries(p)) {
          const lk = k.toLowerCase();
          if (HOP_HEADERS.has(lk) || lk.startsWith("cf-") || lk.startsWith("x-forwarded")) continue;
          if (v === null || typeof v === "object") continue;
          fh[k] = String(v);
        }
      }
    } catch {}
  }
  if (!Object.keys(fh).some((k) => k.toLowerCase() === "content-type")) fh["Content-Type"] = "application/octet-stream";

  let body = req.body;
  if (typeof FixedLengthStream === "function") {
    const f = new FixedLengthStream(len);
    req.body.pipeTo(f.writable).catch(() => {});
    body = f.readable;
  } else {
    fh["Content-Length"] = String(len);
  }

  const r = await fetch(t.href, { method: "PUT", headers: fh, body, redirect: "manual", duplex: "half" });
  if (r.status >= 200 && r.status < 300) {
    await r.arrayBuffer().catch(() => {});
    const h = { "Content-Type": "application/json" };
    const et = r.headers.get("ETag");
    if (et) h.ETag = et;
    return new Response(JSON.stringify({ ok: true, etag: et || null }), { status: 200, headers: h });
  }
  const txt = (await r.text().catch(() => "")).slice(0, 300);
  console.log("পার্ট আপলোড ব্যর্থ", r.status, txt);
  throw new HttpError(r.status >= 400 && r.status < 600 ? r.status : 502, `স্টোরেজে পার্ট আপলোড ব্যর্থ (${r.status})`);
}

// ───────── Route: /upload/complete ─────────
async function uploadComplete(req, env, c) {
  const uid = await authUser(req, env, c);
  const b = await readJSON(req);
  const s = await unsign(env, b.token);
  if (s.typ !== undefined && s.typ !== "up") throw new HttpError(403, "টোকেনের ধরন ভুল");
  if (s.uid !== uid) throw new HttpError(403, "এই সেশন আপনার নয়");
  c = await hfConfFor(env, c, s.hr || c.repo);

  const [done] = await sbGet(env, `books?hf_path=eq.${s.path}&select=id,status,file_url,size_bytes&limit=1`);
  const doneResp = (d) =>
    J(200, {
      ok: true, book_id: d.id, status: d.status, repo: c.repo, path: s.path, size: d.size_bytes,
      sha256: s.oid, name: s.name, meta: s.meta, url: d.file_url,
    });
  if (done) return doneResp(done);
  const etags = Array.isArray(b.etags) ? b.etags.map(String) : [];
  if (s.multi && etags.length !== s.parts) throw new HttpError(400, "পার্টের ETag সংখ্যা মেলেনি");

  await checkUploadBudget(env, c, uid, false);
  await lfsFinish(c, s, etags);
  await commitLFS(c, s.path, s.oid, s.size);
  const { head, tail, total } = await peek(c, s.path);
  let bad = null;
  if (total !== s.size) bad = "সাইজ মেলেনি, আপলোড অসম্পূর্ণ";
  else bad = validatePDF(head, tail, c.strictEOF);
  if (bad) {
    try {
      await deleteFile(c, s.path);
    } catch (e) {
      console.log("খারাপ ফাইল মোছা যায়নি", s.path, String(e));
    }
    throw new HttpError(422, bad);
  }
  let book;
  try {
    book = await insertBook(env, c, s, total);
  } catch (e) {
    let existing = null, verified = true;
    try {
      [existing] = await sbGet(env, `books?hf_path=eq.${s.path}&select=id,status,file_url,size_bytes&limit=1`);
    } catch {
      verified = false;
    }
    if (existing) return doneResp(existing);
    if (verified) {
      try {
        await deleteFile(c, s.path);
      } catch (e2) {
        console.log("রোলব্যাকে ফাইল মোছা যায়নি", s.path, String(e2));
      }
    }
    throw e;
  }
  const ur = await sb(env, "rpc/hf_usage_add", { method: "POST", body: JSON.stringify({ p_repo: c.repo, p_delta: total }) });
  if (!ur.ok) console.log("স্টোরেজ ব্যবহার গণনা ব্যর্থ", ur.status);
  return J(200, {
    ok: true,
    book_id: book.id,
    status: book.status,
    repo: c.repo,
    path: s.path,
    size: total,
    sha256: s.oid,
    name: s.name,
    meta: s.meta,
    url: book.file_url,
  });
}

// ───────── Bot protection: IP-bound signed tickets ─────────
function clientIP(req) {
  const ip = (req.headers.get("CF-Connecting-IP") || "").trim();
  if (!ip) throw new HttpError(400, "IP শনাক্ত করা যায়নি");
  return ip;
}

function ipKey(ip) {
  const m = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (m) return m[1];
  if (!ip.includes(":")) return ip;
  const [h, t] = ip.toLowerCase().split("::");
  const a = h ? h.split(":") : [];
  const b = t ? t.split(":") : [];
  const g = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return g.slice(0, 4).map((x) => (parseInt(x || "0", 16) || 0).toString(16)).join(":");
}

async function rateLimit(env, binding, key) {
  const b = env[binding];
  if (!b || typeof b.limit !== "function") return;
  const { success } = await b.limit({ key });
  if (!success) throw new HttpError(429, "অনেক বেশি অনুরোধ, একটু পরে চেষ্টা করুন");
}

async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return;
  if (typeof token !== "string" || !token || token.length > 2048) throw new HttpError(403, "বট যাচাই প্রয়োজন");
  const fd = new FormData();
  fd.append("secret", env.TURNSTILE_SECRET);
  fd.append("response", token);
  fd.append("remoteip", ip);
  let j = null;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: fd });
    j = await r.json();
  } catch {}
  if (!j || j.success !== true) throw new HttpError(403, "বট যাচাই ব্যর্থ");
}

async function countQuota(env, uid, action, max) {
  const limit = Number.isFinite(max) ? max : 1000;
  const since = encodeURIComponent(new Date(Date.now() - 86400 * 1000).toISOString());
  const q = `user_id=eq.${uid}&action=eq.${action}&created_at=gt.${since}&select=id&limit=${limit}`;
  let rows;
  try {
    rows = await sbGet(env, `file_tickets?${q}`);
  } catch (e) {
    console.log("file_tickets পড়া যায়নি, history দিয়ে চলছে (SQL চালান):", String(e).slice(0, 120));
    rows = await sbGet(env, `history?${q}`);
  }
  return rows.length;
}

async function checkQuota(env, uid, action, max) {
  if (!Number.isFinite(max)) return;
  const used = await countQuota(env, uid, action, max);
  if (used >= max) throw new HttpError(429, "দৈনিক সীমা শেষ, কাল আবার চেষ্টা করুন");
}

async function recordEvent(env, uid, bid, action, ctx) {
  const since = encodeURIComponent(new Date(Date.now() - 3600 * 1000).toISOString());
  const [dup, ft, r] = await Promise.all([
    sbGet(
      env,
      `history?user_id=eq.${uid}&book_id=eq.${bid}&action=eq.${action}&created_at=gt.${since}&select=id&limit=1`
    ),
    sb(env, "file_tickets", { method: "POST", body: JSON.stringify({ user_id: uid, book_id: bid, action }) }),
    sb(env, "history", {
      method: "POST",
      body: JSON.stringify({ user_id: uid, book_id: bid, action, last_page: null }),
    }),
  ]);
  if (!ft.ok) console.log("file_tickets লেখা যায়নি", ft.status);
  if (!r.ok) throw new Error(`Supabase history ${r.status} ${(await r.text()).slice(0, 200)}`);
  if (dup.length === 0) {
    const col = action === "view" ? "view_count" : "download_count";
    const incP = sb(env, "rpc/inc_book_counter", { method: "POST", body: JSON.stringify({ bid, col }) })
      .then(async (rr) => { if (!rr.ok) console.log("কাউন্টার বাড়েনি", await rr.text()); })
      .catch((e) => console.log("কাউন্টার বাড়েনি", String(e)));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(incP);
    else await incP;
  }
}

// ───────── Route: POST /download/ticket ─────────
async function downloadTicket(req, env, c, ctx) {
  const ip = clientIP(req);
  await rateLimit(env, "RL_IP", ipKey(ip));
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  await rateLimit(env, "RL_USER", uid);
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  if (b.scope !== "download" && b.scope !== "read") throw new HttpError(400, "scope ভুল");
  await verifyTurnstile(env, b.turnstile, ip);

  const action = b.scope === "download" ? "download" : "view";
  const maxQuota = action === "download" ? c.dlPerDay : c.viewPerDay;
  const [[me], [bk], hist, usedQuota] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`),
    sbGet(env, `books?id=eq.${bid}&select=id,status,is_private,uploader_id,title,author,size_bytes,sha256,hf_repo,hf_path,file_url&limit=1`),
    b.scope === "read"
      ? sbGet(env, `history?user_id=eq.${uid}&book_id=eq.${bid}&action=eq.read&order=created_at.desc&limit=1&select=last_page`).catch(() => [])
      : Promise.resolve([]),
    Number.isFinite(maxQuota) ? countQuota(env, uid, action, maxQuota) : Promise.resolve(0),
  ]);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  if (!bk) throw new HttpError(404, "বইটি খুঁজে পাওয়া যায়নি");
  const staff = ["admin", "moderator"].includes(me.role);
  const pv = staff || bk.uploader_id === uid;
  if (bk.is_private && !pv) throw new HttpError(403, "এই বইটি ব্যক্তিগত, অ্যাক্সেস অনুমোদিত নয়");
  if (bk.status !== "approved" && !pv) throw new HttpError(403, "বইটি এখনও অনুমোদনের অপেক্ষায় আছে");

  const hs = hfSource(c, bk);
  if (!hs.path) throw new HttpError(404, "ফাইল পাথ পাওয়া যায়নি");

  if (!staff && Number.isFinite(maxQuota) && usedQuota >= maxQuota) {
    throw new HttpError(429, "দৈনিক সীমা শেষ, কাল আবার চেষ্টা করুন");
  }
  const [, hot] = await Promise.all([recordEvent(env, uid, bid, action, ctx), bookHit(env, c, bid)]);

  const exp = Math.floor(Date.now() / 1000) + (b.scope === "download" ? c.dlSec : c.readSec);
  const t = await sign(env, {
    typ: "dl", sc: b.scope, uid, bid, ip: ipKey(ip), asn: Number(req.cf && req.cf.asn) || 0, pv, exp,
    r2: hot.r2 ? 1 : undefined,
    sh: bk.sha256 || undefined,
    hr: hs.repo === c.repo ? undefined : hs.repo, hp: hs.path, ti: String(bk.title || "book").slice(0, 80),
  });
  const u = new URL(req.url);
  const sizeBytes = Number(bk.size_bytes) > 0 ? Number(bk.size_bytes) : null;
  const lastPage =
    b.scope === "read" && hist && hist[0] && Number.isInteger(hist[0].last_page) && hist[0].last_page >= 1
      ? hist[0].last_page
      : 1;

  return J(200, {
    ok: true,
    scope: b.scope,
    book_id: bid,
    title: bk.title || "book",
    author: bk.author || null,
    size_bytes: sizeBytes,
    sha256: bk.sha256 || null,
    last_page: b.scope === "read" ? lastPage : undefined,
    read_strict: b.scope === "read" ? c.readStrict : undefined,
    max_chunk_bytes: b.scope === "read" && c.readStrict ? c.readMaxChunk : undefined,
    device_cache_sec: b.scope === "read" ? c.devCacheSec : undefined,
    exp,
    url: `${u.origin}/file/${bid}?t=${t}${b.scope === "download" ? "&dl=1" : ""}`,
  });
}

// ───────── R2 Warm Helper (non-blocking) ─────────
async function resolveHfSignedUrl(acc, repo, path, forceRefresh = false) {
  const key = `${repo}|${path}`;
  if (!forceRefresh) {
    const hit = hfSignedCache.get(key);
    if (hit && hit.exp > Date.now()) return hit;
  } else {
    hfSignedCache.delete(key);
  }

  let inflight = hfResolveInflight.get(key);
  if (!inflight) {
    inflight = (async () => {
      let curUrl = `${acc.ep}/datasets/${repo}/resolve/main/${path}`;
      let sendAuth = true;
      const epOrigin = new URL(acc.ep).origin;
      for (let hop = 0; hop < 4; hop++) {
        const r = await hfFetch(
          acc,
          curUrl,
          { headers: { Range: "bytes=0-0" }, redirect: "manual" },
          sendAuth
        );
        if (r.body) await r.body.cancel().catch(() => {});
        if (r.status >= 300 && r.status < 400) {
          const loc = r.headers.get("Location");
          if (!loc) break;
          const next = new URL(loc, curUrl);
          sendAuth = next.origin === epOrigin;
          curUrl = next.href;
          if (!sendAuth) {
            const entry = { url: curUrl, auth: false, exp: Date.now() + HF_SIGNED_TTL_MS };
            cacheSet(hfSignedCache, key, entry, 500);
            return entry;
          }
          continue;
        }
        if (r.ok || r.status === 206) {
          const entry = { url: curUrl, auth: sendAuth, exp: Date.now() + HF_SIGNED_TTL_MS };
          cacheSet(hfSignedCache, key, entry, 500);
          return entry;
        }
        throw new HttpError(r.status, "হাগিং ফেস প্রাইভেট স্টোরেজ থেকে ফাইল লোড করা যায়নি");
      }
      return { url: `${acc.ep}/datasets/${repo}/resolve/main/${path}`, auth: true, exp: 0 };
    })().finally(() => hfResolveInflight.delete(key));
    hfResolveInflight.set(key, inflight);
  }
  return inflight;
}

async function hfStreamFetch(acc, repo, path, rangeHeader, maxNonPartialBytes = 0) {
  let lastStatus = 502;
  for (let attempt = 0; attempt < 3; attempt++) {
    const force = attempt > 0;
    try {
      const target = await resolveHfSignedUrl(acc, repo, path, force);
      const headers = rangeHeader ? { Range: rangeHeader } : {};
      const r = await hfFetch(acc, target.url, { headers }, target.auth);
      if (r.ok || r.status === 206) {
        if (rangeHeader && r.status === 200 && maxNonPartialBytes > 0) {
          const cl = Number(r.headers.get("Content-Length") || 0);
          if (cl > maxNonPartialBytes) {
            if (r.body) await r.body.cancel().catch(() => {});
            throw new HttpError(502, "স্টোরেজ সার্ভার রেঞ্জ সমর্থন করছে না");
          }
        }
        return r;
      }
      if (r.body) await r.body.cancel().catch(() => {});
      if ((r.status === 401 || r.status === 403) && !force && target.exp > 0) {
        hfSignedCache.delete(`${repo}|${path}`);
        continue;
      }
      lastStatus = r.status;
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.code === 502 && e.detail === "স্টোরেজ সার্ভার রেঞ্জ সমর্থন করছে না") throw e;
        lastStatus = e.code;
      } else {
        lastStatus = 502;
      }
    }
    if (![429, 500, 502, 503, 504].includes(lastStatus)) break;
    await new Promise((res) => setTimeout(res, 150 * 2 ** attempt + Math.random() * 150));
  }
  throw new HttpError(lastStatus, "হাগিং ফেস প্রাইভেট স্টোরেজ থেকে ফাইল লোড করা যায়নি");
}

async function warmR2(env, hc, bid, repo, path) {
  if (!env.BUCKET || r2Warming.has(bid)) return false;
  if ((r2Cooldown.get(bid) || 0) > Date.now()) return false;
  r2Warming.add(bid);
  try {
    return await ensureInR2(env, await hc(), bid, repo, path);
  } catch (e) {
    cacheSet(r2Cooldown, bid, Date.now() + R2_FAIL_COOLDOWN_MS, 500);
    throw e;
  } finally {
    r2Warming.delete(bid);
  }
}

// ───────── Route: /file/:book_id (Private Dataset Stream / Download / HEAD) ─────────
async function streamBookFile(req, env, c, bookId, isDownload, tok, ctx) {
  if (!UUID.test(bookId)) throw new HttpError(400, "বইয়ের আইডি সঠিক নয়");

  if (!tok) throw new HttpError(401, "ডাউনলোড টিকেট প্রয়োজন");
  const ip = clientIP(req);
  const p = await unsign(env, tok);
  if (p.typ !== "dl") throw new HttpError(403, "টিকেট ভুল");
  if (p.bid !== bookId.toLowerCase()) throw new HttpError(403, "টিকেট এই বইয়ের নয়");

  const cur = ipKey(ip);
  if (p.ip !== cur) {
    const strict = String(env.IP_LOCK || "").toLowerCase() === "strict";
    const crossFamily = p.ip.includes(":") !== cur.includes(":");
    const asn = Number(req.cf && req.cf.asn) || 0;
    const sameIsp = !!p.asn && p.asn === asn;
    if (!(sameIsp && (!strict || crossFamily))) throw new HttpError(403, "আইপি মেলেনি, নতুন টিকেট নিন");
  }
  if (isDownload && p.sc !== "download") throw new HttpError(403, "টিকেটের ধরন ভুল");
  if (!p.hp) throw new HttpError(410, "টিকেট পুরনো, নতুন টিকেট নিন");

  const isHead = req.method === "HEAD";
  const rawRange = req.headers.get("Range");
  let effectiveRange = rawRange;

  if (p.sc === "read" && c.readStrict && !isHead) {
    const fetchDest = (req.headers.get("Sec-Fetch-Dest") || "").toLowerCase();
    if (["document", "iframe", "object", "embed"].includes(fetchDest)) {
      throw new HttpError(403, "সরাসরি ব্রাউজার ট্যাব বা আইফ্রেমে খোলা যাবে না, রিডার ব্যবহার করুন");
    }
    effectiveRange = normalizeReadRange(rawRange || "", c.readMaxChunk);
    if (!effectiveRange) {
      throw new HttpError(403, "শুধু রিডার দিয়ে নির্দিষ্ট রেঞ্জে পড়া যাবে");
    }
  }

  const repo = p.hr || c.repo;
  const path = p.hp;
  const title = p.ti || "book";
  let hcP;
  const hc = () => (hcP ||= hfConfFor(env, c, repo));

  const strongEtag = p.sh ? `"${p.sh}"` : null;
  const cacheControl =
    !isDownload && p.sc === "read" && c.devCacheSec > 0
      ? `private, max-age=${c.devCacheSec}`
      : "private, no-store";

  const headers = new Headers({
    "Content-Type": "application/pdf",
    "Accept-Ranges": "bytes",
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  if (strongEtag) headers.set("ETag", strongEtag);

  if (isDownload) {
    const cleanAscii = title.replace(/[^a-zA-Z0-9 ._-]+/g, "").trim();
    const fallbackName = /[a-zA-Z0-9]{2,}/.test(cleanAscii) ? cleanAscii : "book";
    const t = encodeURIComponent(title);
    headers.set("Content-Disposition", `attachment; filename="${fallbackName}.pdf"; filename*=UTF-8''${t}.pdf`);
  } else {
    headers.set("Content-Disposition", "inline");
  }

  // Conditional revalidation for device cache (non-range requests)
  if (!rawRange && strongEtag) {
    const inm = (req.headers.get("If-None-Match") || "").trim();
    if (inm === strongEtag || inm === `W/${strongEtag}`) {
      return new Response(null, { status: 304, headers });
    }
  }

  // Resumable download If-Range verification (download scope only)
  let ignoreRange = false;
  const ifRange = (req.headers.get("If-Range") || "").trim();
  if (!isHead && p.sc === "download" && rawRange && ifRange && strongEtag && ifRange !== strongEtag && ifRange !== `W/${strongEtag}`) {
    ignoreRange = true;
  }

  // ── Tier 1: R2 (if bound, non-blocking promotion) ──
  if (env.BUCKET) {
    const key = r2Key(bookId.toLowerCase());
    if (isHead) {
      try {
        const obj = await env.BUCKET.head(key);
        if (obj) {
          headers.set("Content-Length", String(obj.size));
          if (!strongEtag && obj.httpEtag) headers.set("ETag", obj.httpEtag);
          return new Response(null, { status: 200, headers });
        }
      } catch {}
    } else {
      try {
        const r2Opts = ignoreRange
          ? {}
          : effectiveRange
            ? { range: new Headers({ Range: effectiveRange }) }
            : {};
        const obj = await env.BUCKET.get(key, r2Opts);
        if (obj) {
          const size = obj.size;
          let off = 0, len = size;
          const r = obj.range;
          if (r) {
            if (r.suffix !== undefined) {
              len = Math.min(r.suffix, size);
              off = size - len;
            } else {
              off = r.offset || 0;
              len = Math.min(r.length === undefined ? size - off : r.length, size - off);
            }
            if (off >= size || len <= 0) {
              if (obj.body) await obj.body.cancel().catch(() => {});
              return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
            }
            headers.set("Content-Range", `bytes ${off}-${off + len - 1}/${size}`);
          }
          headers.set("Content-Length", String(len));
          if (!strongEtag && obj.httpEtag) headers.set("ETag", obj.httpEtag);
          return new Response(obj.body, { status: r ? 206 : 200, headers });
        }
      } catch {}
      if (p.r2) {
        ctx.waitUntil(warmR2(env, hc, bookId.toLowerCase(), repo, path).catch((e) => console.log("R2 কপি ব্যর্থ:", String(e))));
      }
    }
  }

  // ── Direct Private Hugging Face Stream (using cached signed CDN URL + retry) ──
  if (isHead) {
    const hfRes = await hfStreamFetch(await hc(), repo, path, "bytes=0-0");
    if (hfRes.body) await hfRes.body.cancel().catch(() => {});
    const cr = hfRes.headers.get("Content-Range");
    const total = hfRes.status === 206 && cr && cr.includes("/") ? cr.split("/").pop() : hfRes.headers.get("Content-Length");
    if (total) headers.set("Content-Length", String(total));
    const et = hfRes.headers.get("ETag");
    if (!strongEtag && et) headers.set("ETag", et);
    return new Response(null, { status: 200, headers });
  }

  const reqRange = !ignoreRange && effectiveRange ? effectiveRange : null;
  const maxNonPartial = p.sc === "read" && c.readStrict ? c.readMaxChunk : 0;
  const hfRes = await hfStreamFetch(await hc(), repo, path, reqRange, maxNonPartial);
  for (const k of ["Content-Length", "Content-Range", "ETag"]) {
    if (k === "ETag" && strongEtag) continue;
    const v = hfRes.headers.get(k);
    if (v) headers.set(k, v);
  }
  return new Response(hfRes.body, { status: hfRes.status, headers });
}

// ───────── R2 hot store helpers ─────────
const r2Key = (bid) => `books/${bid}.pdf`;
const coverKey = (bid) => `covers/${bid}`;

const hfSource = (c, bk) => {
  const repo = bk.hf_repo || c.repo;
  let path = bk.hf_path || (bk.file_url ? bk.file_url.split("/resolve/main/").pop() : null);
  if (!REPO_RE.test(repo) || !path || /(^|\/)\.\.?(\/|$)|^\/|[?#\\]/.test(path)) path = null;
  return { repo, path };
};

async function ensureInR2(env, c, bid, repo, path) {
  const key = r2Key(bid);
  if (await env.BUCKET.head(key)) return true;
  const hfRes = await hfFetch(c, `${c.ep}/datasets/${repo}/resolve/main/${path}`);
  if (!hfRes.ok) {
    if (hfRes.body) await hfRes.body.cancel().catch(() => {});
    throw new Error(`HF ${hfRes.status}`);
  }
  const size = Number(hfRes.headers.get("Content-Length")) || 0;
  if (!size || (c.r2MaxBytes > 0 && size > c.r2MaxBytes)) {
    if (hfRes.body) await hfRes.body.cancel().catch(() => {});
    return false;
  }
  const { readable, writable } = new FixedLengthStream(size);
  await Promise.all([
    hfRes.body.pipeTo(writable),
    env.BUCKET.put(key, readable, { httpMetadata: { contentType: "application/pdf" } }),
  ]);
  return true;
}

// ───────── Route: /book/event (Analytics & Reading Progress) ─────────
async function bookEvent(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  if (!["view", "download", "read"].includes(b.action)) throw new HttpError(400, "action ভুল");
  if (b.action !== "read") return J(200, { ok: true, note: "recorded at ticket" });
  const page = b.last_page;
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(400, "last_page ভুল");

  const bkCached = (approvedBookCache.get(bid) || 0) > Date.now();
  const [[me], bkRows] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=banned&limit=1`),
    bkCached ? Promise.resolve([{ id: bid }]) : sbGet(env, `books?id=eq.${bid}&status=eq.approved&select=id&limit=1`),
  ]);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  if (!bkRows || !bkRows[0]) throw new HttpError(404, "বই পাওয়া যায়নি");
  if (!bkCached) cacheSet(approvedBookCache, bid, Date.now() + APPROVED_CACHE_MS, 500);

  const r = await sb(env, "history", {
    method: "POST",
    body: JSON.stringify({ user_id: uid, book_id: bid, action: b.action, last_page: page }),
  });
  if (!r.ok) throw new Error(`Supabase history ${r.status} ${(await r.text()).slice(0, 200)}`);
  return J(200, { ok: true });
}

// ───────── Route: /admin/approve, /admin/reject & /admin/delete ─────────
async function moderate(req, env, c, action, ctx) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`);
  if (!me || me.banned || !["admin", "moderator"].includes(me.role)) throw new HttpError(403, "অনুমতি নেই");
  const b = await readJSON(req);
  if (!UUID.test(String(b.book_id || ""))) throw new HttpError(400, "book_id ভুল");
  const [bk] = await sbGet(env, `books?id=eq.${b.book_id}&select=id,status,hf_repo,hf_path,file_url&limit=1`);
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  const now = new Date().toISOString();
  let patch;
  if (action === "approve") {
    patch = { status: "approved", reject_reason: null, approved_at: now, moderated_by: uid, moderated_at: now };
  } else {
    const reason = clip(b.reason, 500);
    if (!reason) throw new HttpError(400, "প্রত্যাখ্যানের কারণ লিখুন");
    patch = { status: "rejected", reject_reason: reason, moderated_by: uid, moderated_at: now };
  }
  const r = await sb(env, `books?id=eq.${b.book_id}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error(`Supabase update ${r.status} ${(await r.text()).slice(0, 300)}`);
  const [out] = await r.json();
  const hs = hfSource(c, bk);
  if (action === "reject") approvedBookCache.delete(out.id.toLowerCase());
  if (action === "reject" && env.BUCKET) {
    ctx.waitUntil(Promise.resolve(env.BUCKET.delete(r2Key(out.id.toLowerCase()))).catch((e) => console.log("R2 মোছা ব্যর্থ", String(e))));
  }
  if (action === "approve" && env.BUCKET && c.r2Promote === 0 && hs.path) {
    ctx.waitUntil(
      hfConfFor(env, c, hs.repo)
        .then((hc) => ensureInR2(env, hc, out.id.toLowerCase(), hs.repo, hs.path))
        .catch((e) => console.log("R2 warm ব্যর্থ", String(e)))
    );
  }
  return J(200, { ok: true, book_id: out.id, status: out.status });
}

async function deleteBookAssetsAndRow(env, c, bid, bk, ctx) {
  const hs = hfSource(c, bk);
  if (env.BUCKET) {
    ctx.waitUntil(
      Promise.allSettled([
        Promise.resolve(env.BUCKET.delete(r2Key(bid))),
        Promise.resolve(env.BUCKET.delete(coverKey(bid))),
      ]).catch((e) => console.log("R2 মোছা ব্যর্থ", String(e)))
    );
  }

  approvedBookCache.delete(bid);
  const dr = await sb(env, `books?id=eq.${bid}`, { method: "DELETE" });
  if (!dr.ok) throw new Error(`Supabase delete ${dr.status} ${(await dr.text()).slice(0, 200)}`);

  let hfDeleted = false;
  if (hs.path) {
    try {
      const hc = await hfConfFor(env, c, hs.repo);
      await deleteFile(hc, hs.path);
      hfDeleted = true;
    } catch (e) {
      console.log("HF ফাইল মোছা যায়নি:", hs.path, String(e));
    }
  }
  if (hfDeleted && Number(bk.size_bytes) > 0) {
    const ur = await sb(env, "rpc/hf_usage_add", {
      method: "POST",
      body: JSON.stringify({ p_repo: hs.repo, p_delta: -Number(bk.size_bytes) }),
    });
    if (!ur.ok) console.log("স্টোরেজ ব্যবহার কমানো যায়নি", ur.status);
  }
  return J(200, { ok: true, book_id: bid, deleted: true, hf_deleted: hfDeleted });
}

async function adminDeleteBook(req, env, c, ctx) {
  await adminOnly(req, env, c);
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  const [bk] = await sbGet(env, `books?id=eq.${bid}&select=id,size_bytes,hf_repo,hf_path,file_url&limit=1`);
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  return deleteBookAssetsAndRow(env, c, bid, bk, ctx);
}

// ───────── Cover Upload/Serve/Delete & Owner Book Controls ─────────
async function uploadBookCoverRoute(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const fd = await req.formData().catch(() => null);
  if (!fd) throw new HttpError(400, "অনুরোধ ভুল");
  const bid = String(fd.get("book_id") || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  const file = fd.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new HttpError(400, "কভার ফাইল প্রয়োজন");
  const ct = String(file.type || "").toLowerCase();
  const extMap = {
    "image/webp": "webp",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/avif": "avif",
  };
  const ext = extMap[ct];
  if (!ext) throw new HttpError(415, "শুধুমাত্র WebP, JPG, PNG বা AVIF ছবি গ্রহণযোগ্য");
  const buf = await file.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > 5 * 1024 * 1024) {
    throw new HttpError(413, "কভার ছবির সাইজ সর্বোচ্চ ৫ MB");
  }

  const [[me], [bk]] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`),
    sbGet(env, `books?id=eq.${bid}&select=id,uploader_id&limit=1`),
  ]);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  const staff = ["admin", "moderator"].includes(me.role);
  if (!staff && bk.uploader_id !== uid) throw new HttpError(403, "অনুমতি নেই");

  let coverUrl = null;
  const supaBase = env.SUPABASE_URL.replace(/\/+$/, "");
  const upRes = await fetch(`${supaBase}/storage/v1/object/covers/${bid}.${ext}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": ct,
      "x-upsert": "true",
    },
    body: buf,
  }).catch(() => null);

  if (upRes && upRes.ok) {
    coverUrl = `${supaBase}/storage/v1/object/public/covers/${bid}.${ext}?v=${Date.now()}`;
    if (env.BUCKET) env.BUCKET.delete(coverKey(bid)).catch(() => {});
  } else if (env.BUCKET) {
    await env.BUCKET.put(coverKey(bid), buf, { httpMetadata: { contentType: ct } });
    coverUrl = `${new URL(req.url).origin}/cover/${bid}?v=${Date.now()}`;
  } else {
    throw new HttpError(502, "কভার ছবি সংরক্ষণ করা যায়নি");
  }

  const pr = await sb(env, `books?id=eq.${bid}`, {
    method: "PATCH",
    body: JSON.stringify({ cover_url: coverUrl }),
  });
  if (!pr.ok) throw new Error(`Supabase cover patch ${pr.status} ${(await pr.text()).slice(0, 200)}`);
  return J(200, { ok: true, book_id: bid, cover_url: coverUrl, content_type: ct, size: buf.byteLength });
}

async function serveBookCoverRoute(env, bookId) {
  const bid = bookId.toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  if (!env.BUCKET) return J(404, { detail: "Not Found" });
  const obj = await env.BUCKET.get(coverKey(bid));
  if (!obj) return J(404, { detail: "কভার পাওয়া যায়নি" });
  return new Response(obj.body, {
    status: 200,
    headers: {
      "Content-Type": (obj.httpMetadata && obj.httpMetadata.contentType) || "image/webp",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function deleteBookCoverRoute(req, env, c, ctx) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");

  const [[me], [bk]] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`),
    sbGet(env, `books?id=eq.${bid}&select=id,uploader_id,cover_url&limit=1`),
  ]);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  const staff = ["admin", "moderator"].includes(me.role);
  if (!staff && bk.uploader_id !== uid) throw new HttpError(403, "অনুমতি নেই");

  if (env.BUCKET) {
    ctx.waitUntil(Promise.resolve(env.BUCKET.delete(coverKey(bid))).catch(() => {}));
  }
  const supaPrefix = "/storage/v1/object/public/covers/";
  if (typeof bk.cover_url === "string" && bk.cover_url.includes(supaPrefix)) {
    const objPath = bk.cover_url.split(supaPrefix)[1]?.split("?")[0];
    if (objPath && !objPath.includes("..")) {
      const supaBase = env.SUPABASE_URL.replace(/\/+$/, "");
      ctx.waitUntil(
        fetch(`${supaBase}/storage/v1/object/covers/${objPath}`, {
          method: "DELETE",
          headers: {
            apikey: env.SUPABASE_SERVICE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
          },
        }).catch(() => {})
      );
    }
  }

  const pr = await sb(env, `books?id=eq.${bid}`, {
    method: "PATCH",
    body: JSON.stringify({ cover_url: null }),
  });
  if (!pr.ok) throw new Error(`Supabase cover delete ${pr.status} ${(await pr.text()).slice(0, 200)}`);
  return J(200, { ok: true, book_id: bid });
}

async function setBookVisibilityRoute(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  if (typeof b.is_private !== "boolean") throw new HttpError(400, "is_private ভুল");

  const [[me], [bk]] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`),
    sbGet(env, `books?id=eq.${bid}&select=id,uploader_id&limit=1`),
  ]);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  const staff = ["admin", "moderator"].includes(me.role);
  if (!staff && bk.uploader_id !== uid) throw new HttpError(403, "অনুমতি নেই");

  const pr = await sb(env, `books?id=eq.${bid}`, {
    method: "PATCH",
    body: JSON.stringify({ is_private: b.is_private }),
  });
  if (!pr.ok) throw new Error(`Supabase visibility ${pr.status} ${(await pr.text()).slice(0, 200)}`);
  approvedBookCache.delete(bid);
  return J(200, { ok: true, book_id: bid, is_private: b.is_private });
}

async function deleteOwnBookRoute(req, env, c, ctx) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");

  const [[me], [bk]] = await Promise.all([
    sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`),
    sbGet(env, `books?id=eq.${bid}&select=id,uploader_id,size_bytes,hf_repo,hf_path,file_url&limit=1`),
  ]);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  if (me.role !== "admin" && bk.uploader_id !== uid) throw new HttpError(403, "অনুমতি নেই");

  return deleteBookAssetsAndRow(env, c, bid, bk, ctx);
}

// ───────── Embeddable download button (guest, no login) ─────────
const escHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

const embedCfg = (env) => ({
  on: String(env.EMBED_ENABLED || "on").toLowerCase() !== "off",
  perIpDay: limitEnv(env.EMBED_PER_IP_DAY, 3),
});

const bookPageUrl = (env, id) => {
  const t = String(env.BOOK_PAGE_URL || "");
  return /^https:\/\//i.test(t) ? t.split("{id}").join(id) : "";
};

const guestReady = (env) => !!(env.TURNSTILE_SECRET && env.TURNSTILE_SITEKEY);

async function ipHash(env, ip) {
  const key = await hmacKey(env.SIGN_KEY, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode("ip|" + ipKey(ip))));
  return Array.from(sig.subarray(0, 16)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function verifyTurnstileStrict(env, token, ip) {
  if (!guestReady(env)) throw new HttpError(503, "গেস্ট ডাউনলোড এখন চালু নেই");
  await verifyTurnstile(env, token, ip);
}

function embedScript(origin) {
  return `(function(){
var d=document,s=d.currentScript,O=${JSON.stringify(origin)};
function mk(el){
  if(el.getAttribute("data-eb-loaded"))return;
  var id=el.getAttribute("data-book");
  if(!id||!/^[0-9a-fA-F-]{36}$/.test(id))return;
  el.setAttribute("data-eb-loaded","1");
  var m=el.getAttribute("data-mode")||"",th=el.getAttribute("data-theme")||"light";
  var f=d.createElement("iframe");
  f.src=O+"/embed/"+id+"?h="+encodeURIComponent(location.hostname)+(m?"&m="+encodeURIComponent(m):"")+"&th="+encodeURIComponent(th);
  f.title="e-bookBd";f.loading="lazy";f.referrerPolicy="no-referrer";
  f.style.cssText="border:0;width:100%;max-width:420px;height:132px;display:block;background:transparent;color-scheme:normal";
  el.parentNode.insertBefore(f,el.nextSibling);
  addEventListener("message",function(e){
    if(e.source!==f.contentWindow||!e.data||e.data.ebookbd!==1)return;
    var h=parseInt(e.data.h);if(h>40&&h<600)f.style.height=h+"px";
  });
}
if(s&&s.getAttribute("data-book"))mk(s);
var a=d.querySelectorAll(".ebookbd-embed[data-book]");
for(var i=0;i<a.length;i++)mk(a[i]);
})();`;
}

const EMBED_CSS = `
:root{--bg:#fff;--fg:#1a1a1a;--mut:#666;--bd:#e2e2e2;--ac:#0b6b3a;--acfg:#fff}
body.dark{--bg:#17191c;--fg:#f1f1f1;--mut:#a0a0a0;--bd:#2c2f33;--ac:#2fb36b;--acfg:#06210f}
*{box-sizing:border-box}html,body{margin:0}
body{font:15px/1.45 system-ui,-apple-system,"Noto Sans Bengali","Segoe UI",sans-serif;background:transparent;color:var(--fg)}
.card{border:1px solid var(--bd);border-radius:12px;padding:12px 14px;background:var(--bg);max-width:420px}
.t{font-weight:600;margin:0 0 2px;word-break:break-word}
.s{color:var(--mut);font-size:13px;margin:0 0 10px}
.btn{display:block;width:100%;text-align:center;text-decoration:none;border:0;border-radius:9px;padding:10px 12px;font:inherit;font-weight:600;background:var(--ac);color:var(--acfg);cursor:pointer}
.btn[disabled]{opacity:.55;cursor:not-allowed}
.m{color:var(--mut);font-size:12.5px;min-height:1em;margin:8px 0 0}
.f{color:var(--mut);font-size:11px;margin-top:6px}
.cf-turnstile{margin-top:8px}
`;

function embedHtml({ nonce, dark, title, sub, body, script }) {
  return `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escHtml(title || "e-bookBd")}</title><style>${EMBED_CSS}</style></head>
<body class="${dark ? "dark" : ""}"><div class="card"><p class="t">${escHtml(title || "")}</p><p class="s">${escHtml(sub || "")}</p>${body}<div class="f">e-bookBd</div></div>${script || ""}</body></html>`;
}

function embedResponse(html, nonce, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; ` +
        `frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; ` +
        `style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors *`,
    },
  });
}

async function embedPageRoute(req, env, c, bookId) {
  const e = embedCfg(env);
  const ip = clientIP(req);
  await rateLimit(env, "RL_IP", ipKey(ip));
  const q = new URL(req.url).searchParams;
  const nonce = randId() + randId();
  const dark = q.get("th") === "dark";
  const id = bookId.toLowerCase();
  const gone = (msg, st) => embedResponse(embedHtml({ nonce, dark, title: "e-bookBd", sub: msg, body: "" }), nonce, st);
  if (!e.on) return gone("এম্বেড এখন বন্ধ আছে", 503);

  const [bk] = await sbGet(env, `books?id=eq.${id}&status=eq.approved&is_private=eq.false&select=id,title,size_bytes,embed_allowed&limit=1`);
  if (!bk) return gone("বইটি পাওয়া যায়নি", 404);

  const pageUrl = bookPageUrl(env, id);
  const want = String(q.get("m") || "").toLowerCase();
  let mode = want === "download" || want === "page" ? want : pageUrl ? "page" : "download";
  if (mode === "download" && (!bk.embed_allowed || !guestReady(env))) mode = pageUrl ? "page" : "none";
  if (mode === "page" && !pageUrl) mode = "none";
  if (mode === "none") return gone("এই বইয়ের এম্বেড বাটন চালু নেই", 403);

  const mb = bk.size_bytes ? (bk.size_bytes / 1048576).toFixed(1) + " MB · PDF" : "PDF";
  if (mode === "page") {
    const body = `<a class="btn" href="${escHtml(pageUrl)}" target="_blank" rel="noopener">বইটি দেখুন ও ডাউনলোড করুন</a>`;
    const script = `<script nonce="${nonce}">function p(){parent.postMessage({ebookbd:1,h:document.documentElement.scrollHeight},"*")}p();addEventListener("load",p)</script>`;
    return embedResponse(embedHtml({ nonce, dark, title: bk.title, sub: mb, body, script }), nonce);
  }

  const host = clip(q.get("h"), 100).toLowerCase().replace(/[^a-z0-9.\-:]/g, "");
  const body =
    `<button class="btn" id="b" disabled>ডাউনলোড</button>` +
    `<div class="cf-turnstile" data-sitekey="${escHtml(env.TURNSTILE_SITEKEY)}" data-callback="onTs" data-appearance="interaction-only"></div>` +
    `<p class="m" id="m"></p>`;
  const script =
    `<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` +
    `<script nonce="${nonce}">
var BID=${JSON.stringify(id)},HOST=${JSON.stringify(host)},tok="",b=document.getElementById("b"),m=document.getElementById("m");
function p(){parent.postMessage({ebookbd:1,h:document.documentElement.scrollHeight},"*")}
window.onTs=function(t){tok=t;b.disabled=false;m.textContent="";p()};
b.onclick=async function(){
  if(!tok)return;
  var t=tok;tok="";b.disabled=true;m.textContent="অপেক্ষা করুন…";
  try{
    var r=await fetch("/embed/ticket",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({book_id:BID,turnstile:t,host:HOST})});
    var j=await r.json().catch(function(){return{}});
    if(!r.ok||!j.url)throw new Error(j.detail||"ব্যর্থ হয়েছে, আবার চেষ্টা করুন");
    m.textContent="ডাউনলোড শুরু হচ্ছে…";
    location.href=j.url;
  }catch(e){m.textContent=e.message}
  try{turnstile.reset()}catch(_){}
  p();
};
if(window.ResizeObserver)new ResizeObserver(p).observe(document.body);p();
</script>`;
  return embedResponse(embedHtml({ nonce, dark, title: bk.title, sub: mb, body, script }), nonce);
}

async function embedTicket(req, env, c) {
  const e = embedCfg(env);
  if (!e.on) throw new HttpError(503, "এম্বেড এখন বন্ধ আছে");
  const ip = clientIP(req);
  await rateLimit(env, "RL_IP", ipKey(ip));
  const b = await readJSON(req);
  const bid = String(b.book_id || "").toLowerCase();
  if (!UUID.test(bid)) throw new HttpError(400, "book_id ভুল");
  await verifyTurnstileStrict(env, b.turnstile, ip);

  const [bk] = await sbGet(
    env,
    `books?id=eq.${bid}&status=eq.approved&is_private=eq.false&embed_allowed=eq.true&select=id,title,sha256,hf_repo,hf_path,file_url&limit=1`
  );
  if (!bk) throw new HttpError(404, "এই বই গেস্ট ডাউনলোডের জন্য চালু নেই");
  const hs = hfSource(c, bk);
  if (!hs.path) throw new HttpError(404, "ফাইল পাথ পাওয়া যায়নি");

  const ih = await ipHash(env, ip);
  const since = encodeURIComponent(new Date(Date.now() - 86400 * 1000).toISOString());
  if (Number.isFinite(e.perIpDay)) {
    const used = await sbGet(env, `embed_events?ip_hash=eq.${ih}&created_at=gt.${since}&select=id&limit=${e.perIpDay}`);
    if (used.length >= e.perIpDay) throw new HttpError(429, "আজকের গেস্ট ডাউনলোড সীমা শেষ। লগইন করে ডাউনলোড করুন");
  }

  const host = clip(b.host, 100).toLowerCase().replace(/[^a-z0-9.\-:]/g, "");
  const r = await sb(env, "embed_events", {
    method: "POST",
    body: JSON.stringify({ book_id: bid, ip_hash: ih, host: host || null }),
  });
  if (!r.ok) throw new Error(`Supabase embed_events ${r.status} ${(await r.text()).slice(0, 200)}`);
  const rr = await sb(env, "rpc/inc_book_counter", { method: "POST", body: JSON.stringify({ bid, col: "download_count" }) });
  if (!rr.ok) console.log("কাউন্টার বাড়েনি", await rr.text());
  const hot = await bookHit(env, c, bid);

  const exp = Math.floor(Date.now() / 1000) + c.dlSec;
  const t = await sign(env, {
    typ: "dl", sc: "download", uid: "guest", bid, ip: ipKey(ip), asn: Number(req.cf && req.cf.asn) || 0, pv: false, exp,
    r2: hot.r2 ? 1 : undefined,
    sh: bk.sha256 || undefined,
    hr: hs.repo === c.repo ? undefined : hs.repo, hp: hs.path, ti: String(bk.title || "book").slice(0, 80),
  });
  return J(200, { ok: true, exp, url: `${new URL(req.url).origin}/file/${bid}?t=${t}&dl=1` });
}

// ───────── R2 tiering: hit counter + idle eviction ─────────
async function bookHit(env, c, bid) {
  if (!env.BUCKET) return { r2: false };
  if (c.r2Promote === 0) return { r2: true };
  try {
    const r = await sb(env, "rpc/book_hit", { method: "POST", body: JSON.stringify({ p_bid: bid, p_idle_days: c.r2IdleDays }) });
    if (!r.ok) throw new Error(`book_hit ${r.status} ${(await r.text()).slice(0, 150)}`);
    const rows = await r.json();
    const row = Array.isArray(rows) ? rows[0] : rows;
    return { r2: !!row && Number(row.hits) >= c.r2Promote };
  } catch (e) {
    console.log("hit গণনা ব্যর্থ:", String(e));
    return { r2: false };
  }
}

async function evictIdle(env, c) {
  const mode = String(env.R2_EVICT || "on").toLowerCase();
  if (!env.BUCKET || mode === "off") return { skipped: true };
  const dry = mode === "dry";
  const idleMs = c.r2IdleDays * 86400 * 1000;
  const now = Date.now();
  const MAX_CALLS = 40, CHUNK = 80;
  let cursor, calls = 0, listed = 0, removed = 0, kept = 0, more = false;
  do {
    const page = await env.BUCKET.list({ prefix: "books/", limit: 500, cursor });
    const objs = page.objects
      .map((o) => ({ key: o.key, id: (o.key.match(/^books\/([0-9a-f-]{36})\.pdf$/i) || [])[1], up: new Date(o.uploaded).getTime() || 0 }))
      .filter((o) => o.id);
    listed += objs.length;
    for (let i = 0; i < objs.length; i += CHUNK) {
      if (calls >= MAX_CALLS) { more = true; break; }
      const chunk = objs.slice(i, i + CHUNK);
      calls++;
      const rows = await sbGet(env, `book_hot?book_id=in.(${chunk.map((o) => o.id.toLowerCase()).join(",")})&select=book_id,last_hit_at`);
      const last = new Map(rows.map((r) => [String(r.book_id).toLowerCase(), new Date(r.last_hit_at).getTime() || 0]));
      const del = chunk.filter((o) => now - Math.max(last.get(o.id.toLowerCase()) || 0, o.up) > idleMs).map((o) => o.key);
      if (del.length && !dry) await env.BUCKET.delete(del);
      removed += del.length;
      kept += chunk.length - del.length;
    }
    cursor = page.truncated && !more ? page.cursor : undefined;
  } while (cursor);
  return { dry, listed, removed, kept, supabase_calls: calls, more_next_run: more };
}

// ───────── Cloudflare Worker Main Fetch Router ─────────
export default {
  async fetch(req, env0, ctx) {
    const env = { ...DEFAULTS, ...env0 };
    const c = conf(env);
    const origin = req.headers.get("Origin");
    const okOrigin = origin && (c.origins.includes("*") || c.origins.includes(origin));
    const cors = okOrigin
      ? {
          "Access-Control-Allow-Origin": origin,
          Vary: "Origin",
          "Access-Control-Expose-Headers": "ETag, Content-Range, Content-Length, Content-Disposition, Accept-Ranges",
        }
      : {};
    const url = new URL(req.url);

    // Handle CORS Preflight
    if (req.method === "OPTIONS" && req.headers.get("Access-Control-Request-Method")) {
      if (!okOrigin) return new Response("Disallowed CORS origin", { status: 400 });
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, Range, If-Range, If-None-Match, X-Forward-Headers",
          "Access-Control-Expose-Headers": "Content-Range, Content-Length, Content-Disposition, ETag, Accept-Ranges",
          "Access-Control-Max-Age": "3600",
        },
      });
    }

    try {
      const missing = [
        !c.repo && "HF_REPO",
        !c.token && "HF_TOKEN",
        !env.SIGN_KEY && "SIGN_KEY",
        !env.SUPABASE_URL && "SUPABASE_URL",
        !env.SUPABASE_SERVICE_KEY && "SUPABASE_SERVICE_KEY",
      ].filter(Boolean);
      if (missing.length) throw new HttpError(500, "সার্ভার কনফিগ অসম্পূর্ণ, নেই: " + missing.join(", "));

      // Health Check
      if (req.method === "GET" && url.pathname === "/health") {
        const full = !env.HEALTH_KEY || url.searchParams.get("k") === env.HEALTH_KEY;
        if (!full) return J(200, { ok: true }, cors);
        return J(200, {
          ok: true,
          version: "PDFGate v5.1.0",
          edge_cache: false,
          device_cache_sec: c.devCacheSec,
          upload_ttl_sec: c.sessionSec,
          dl_ttl_sec: c.dlSec,
          read_strict: c.readStrict,
          read_chunk_mb: Math.floor(c.readMaxChunk / 1048576),
          token_key: !!env.TOKEN_KEY,
          ip_lock: (env.IP_LOCK || "isp").toLowerCase(),
          turnstile: !!env.TURNSTILE_SECRET,
          rl_ip: !!env.RL_IP,
          rl_user: !!env.RL_USER,
          r2: !!env.BUCKET,
          r2_max_mb: Math.floor(c.r2MaxBytes / 1048576),
          r2_promote_hits: c.r2Promote,
          r2_idle_days: c.r2IdleDays,
          r2_evict: (env.R2_EVICT || "on").toLowerCase(),
          kv: !!env.KV,
          jwks: true,
          embed: { on: embedCfg(env).on, guest_ready: guestReady(env), page_url: !!bookPageUrl(env, "x") },
          timestamp: new Date().toISOString(),
        }, cors);
      }

      // Public App Config
      if (req.method === "GET" && url.pathname === "/app/config") {
        const r = appConfig(env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Current User Quota & Limits
      if (req.method === "GET" && url.pathname === "/me/quota") {
        const r = await meQuota(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Embed loader script
      if (req.method === "GET" && url.pathname === "/embed.js") {
        return new Response(embedScript(url.origin), {
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      // Embed iframe page
      const embedMatch = url.pathname.match(/^\/embed\/([0-9a-f-]{36})$/i);
      if (req.method === "GET" && embedMatch) {
        if (!UUID.test(embedMatch[1])) throw new HttpError(400, "বইয়ের আইডি সঠিক নয়");
        return await embedPageRoute(req, env, c, embedMatch[1]);
      }

      // Guest download ticket
      if (req.method === "POST" && url.pathname === "/embed/ticket") {
        const r = await embedTicket(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Stream / Download / HEAD Book File (GET|HEAD /file/:book_id)
      const fileMatch = url.pathname.match(/^\/file\/([0-9a-f-]{36})$/i);
      if ((req.method === "GET" || req.method === "HEAD") && fileMatch) {
        const bookId = fileMatch[1];
        const isDownload = url.searchParams.get("dl") === "1" || url.searchParams.get("download") === "1";
        const res = await streamBookFile(req, env, c, bookId, isDownload, url.searchParams.get("t"), ctx);
        Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v));
        return res;
      }

      // Download / read ticket
      if (req.method === "POST" && url.pathname === "/download/ticket") {
        const r = await downloadTicket(req, env, c, ctx);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Upload Init
      if (req.method === "POST" && url.pathname === "/upload/init") {
        const r = await uploadInit(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Upload Part (fallback streaming proxy)
      if (req.method === "PUT" && url.pathname === "/upload/part") {
        const r = await uploadPart(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Upload Complete
      if (req.method === "POST" && url.pathname === "/upload/complete") {
        const r = await uploadComplete(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Admin Moderation & Hard Delete
      if (req.method === "POST" && (url.pathname === "/admin/approve" || url.pathname === "/admin/reject")) {
        const r = await moderate(req, env, c, url.pathname.endsWith("approve") ? "approve" : "reject", ctx);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }
      if (req.method === "POST" && url.pathname === "/admin/delete") {
        const r = await adminDeleteBook(req, env, c, ctx);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // HF storage accounts (admin only)
      if (req.method === "GET" && url.pathname === "/admin/hf-accounts") {
        const r = await hfAccountList(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }
      if (req.method === "POST" && url.pathname === "/admin/hf-account") {
        const r = await hfAccountSave(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Cover Upload / Serve / Delete
      const coverMatch = url.pathname.match(/^\/cover\/([0-9a-f-]{36})$/i);
      if (req.method === "GET" && coverMatch) {
        const res = await serveBookCoverRoute(env, coverMatch[1]);
        Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v));
        return res;
      }
      if (req.method === "POST" && url.pathname === "/cover/upload") {
        const r = await uploadBookCoverRoute(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }
      if (req.method === "POST" && url.pathname === "/cover/delete") {
        const r = await deleteBookCoverRoute(req, env, c, ctx);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Book Visibility & Owner Delete
      if (req.method === "POST" && url.pathname === "/book/visibility") {
        const r = await setBookVisibilityRoute(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }
      if (req.method === "POST" && url.pathname === "/book/delete") {
        const r = await deleteOwnBookRoute(req, env, c, ctx);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Book Interaction Events
      if (req.method === "POST" && url.pathname === "/book/event") {
        const r = await bookEvent(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      return J(404, { detail: "Not Found" }, cors);
    } catch (e) {
      if (e instanceof HttpError) return J(e.code, { detail: e.detail }, cors);
      console.log("এরর:", String(e));
      return J(502, { detail: "স্টোরেজে সমস্যা হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন" }, cors);
    }
  },

  async scheduled(event, env0, ctx) {
    const env = { ...DEFAULTS, ...env0 };
    ctx.waitUntil(
      evictIdle(env, conf(env))
        .then((r) => console.log("R2 eviction:", JSON.stringify(r)))
        .catch((e) => console.log("R2 eviction ব্যর্থ (কিছু মোছা হয়নি):", String(e)))
    );
  },
};
